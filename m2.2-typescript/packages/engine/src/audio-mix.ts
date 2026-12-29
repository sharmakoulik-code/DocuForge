import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { AUDIO_SAMPLE_RATE } from "./timing";
import { AudioMixConfig, AudioTrack, validateAudioMixConfig } from "./audio-timeline";

export interface AudioMixResult {
  ok: boolean;
  outputPath: string;
  previewPath: string | null;
  durationSeconds: number;
  errors: string[];
}

function resolveSafeSource(projectDir: string, sourcePath: string): string {
  const absolute = path.isAbsolute(sourcePath) ? path.resolve(sourcePath) : path.resolve(projectDir, sourcePath);
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw new Error(`Audio source not found: ${absolute}`);
  }
  const relative = path.relative(projectDir, absolute);
  if (relative.startsWith("..") && !path.isAbsolute(relative)) {
    throw new Error(`Audio source is outside the project: ${absolute}`);
  }
  return absolute;
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function buildAutomationFilter(track: AudioTrack): string {
  if (track.automation.length === 0) return `volume=${dbToLinear(track.gainDb).toFixed(6)}:eval=frame`;

  const unique = [{ samplePosition: 0, gainDb: track.gainDb }];
  for (const keyframe of track.automation) {
    if (keyframe.samplePosition === 0) {
      unique[0] = { samplePosition: 0, gainDb: keyframe.gainDb };
    } else if (keyframe.samplePosition > (unique[unique.length - 1]?.samplePosition ?? -1)) {
      unique.push({ samplePosition: keyframe.samplePosition, gainDb: keyframe.gainDb });
    }
  }

  let expression = dbToLinear(unique[unique.length - 1].gainDb).toFixed(8);
  for (let index = unique.length - 2; index >= 0; index--) {
    const a = unique[index];
    const b = unique[index + 1];
    const start = a.samplePosition / AUDIO_SAMPLE_RATE;
    const end = b.samplePosition / AUDIO_SAMPLE_RATE;
    const aGain = dbToLinear(a.gainDb);
    const bGain = dbToLinear(b.gainDb);
    const interpolated =
      `${aGain.toFixed(8)}+(${bGain.toFixed(8)}-${aGain.toFixed(8)})*` +
      `((t-${start.toFixed(6)})/${Math.max(end - start, 1 / AUDIO_SAMPLE_RATE).toFixed(6)})`;
    expression =
      `if(lt(t,${end.toFixed(6)}),${interpolated},${expression})`;
  }
  return `volume='${expression}':eval=frame`;
}

export function readAudioMixConfig(projectDir: string): AudioMixConfig {
  const configPath = path.join(projectDir, "audio", "music-tracks.json");
  if (!fs.existsSync(configPath)) {
    return {
      sampleRate: AUDIO_SAMPLE_RATE,
      tracks: [],
      masterGainDb: 0,
      ducking: {
        mode: "narration-envelope",
        enabled: true,
        thresholdDb: -24,
        ratio: 8,
        attackSamples: Math.round(0.15 * AUDIO_SAMPLE_RATE),
        releaseSamples: Math.round(0.8 * AUDIO_SAMPLE_RATE),
        gainReductionDb: 12,
      },
    };
  }
  const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as AudioMixConfig;
  if (!config.ducking.mode) config.ducking.mode = "narration-envelope";
  return config;
}

export function saveAudioMixConfig(projectDir: string, config: AudioMixConfig): string {
  const errors = validateAudioMixConfig(config);
  if (errors.length > 0) throw new Error(`Invalid audio mix: ${errors.join(" ")}`);
  fs.mkdirSync(path.join(projectDir, "audio"), { recursive: true });
  const configPath = path.join(projectDir, "audio", "music-tracks.json");
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return configPath;
}

export function renderAudioMix(
  projectDir: string,
  config: AudioMixConfig,
  narrationPath: string | null,
  preview = false
): AudioMixResult {
  const errors = validateAudioMixConfig(config);
  if (errors.length > 0) return { ok: false, outputPath: "", previewPath: null, durationSeconds: 0, errors };

  const mixDir = path.join(projectDir, "audio", "mixes");
  fs.mkdirSync(mixDir, { recursive: true });
  const outputName = preview ? "preview-mix.m4a" : "final-mix.wav";
  const outputPath = path.join(mixDir, outputName);
  const tempPath = path.join(mixDir, `.${outputName}.${process.pid}.tmp${preview ? ".m4a" : ".wav"}`);

  const args: string[] = ["-y"];
  let durationSeconds = 0;
  let inputIndex = 0;
  let narrationLabel: string | null = null;
  if (narrationPath && fs.existsSync(narrationPath)) {
    const safeNarration = resolveSafeSource(projectDir, narrationPath);
    args.push("-i", safeNarration);
    narrationLabel = "[0:a]";
    inputIndex++;
    try {
      const durationText = execFileSync("ffprobe", [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1",
        safeNarration,
      ], { encoding: "utf8", timeout: 30_000 }).trim();
      durationSeconds = Number(durationText);
    } catch {
      return { ok: false, outputPath, previewPath: preview ? outputPath : null, durationSeconds: 0, errors: ["Could not measure active narration duration."] };
    }
  }

  const safeTracks: Array<{ track: AudioTrack; inputIndex: number }> = [];
  for (const track of config.tracks) {
    if (track.muted) continue;
    let source: string;
    try {
      source = resolveSafeSource(projectDir, track.sourcePath);
    } catch (err) {
      return { ok: false, outputPath, previewPath: preview ? outputPath : null, durationSeconds: 0, errors: [(err as Error).message] };
    }
    args.push("-i", source);
    safeTracks.push({ track, inputIndex });
    inputIndex++;
  }

  const filters: string[] = [];
  if (narrationLabel) {
    filters.push(`${narrationLabel}aresample=${AUDIO_SAMPLE_RATE},aformat=channel_layouts=stereo[narr]`);
  }

  const musicLabels: string[] = [];
  safeTracks.forEach(({ track, inputIndex: trackInput }, index) => {
    const sourceIn = track.sourceInSample / AUDIO_SAMPLE_RATE;
    const duration = track.durationSamples !== null
      ? track.durationSamples / AUDIO_SAMPLE_RATE
      : null;
    const endOption = duration !== null
      ? `:end_sample=${track.sourceInSample + track.durationSamples!}`
      : "";
    let filter = `[${trackInput}:a]atrim=start_sample=${track.sourceInSample}${endOption},asetpts=PTS-STARTPTS,aresample=${AUDIO_SAMPLE_RATE}`;
    filter += `,${buildAutomationFilter(track)}`;
    if (narrationLabel && config.ducking.enabled && track.type === "music") {
      const duckLinear = dbToLinear(-config.ducking.gainReductionDb);
      const narrationEnd = durationSeconds.toFixed(6);
      filter += `,volume='if(between(t,0,${narrationEnd}),${duckLinear.toFixed(8)},1)':eval=frame`;
    }
    if (track.fadeInSamples > 0) {
      filter += `,afade=t=in:st=0:d=${(track.fadeInSamples / AUDIO_SAMPLE_RATE).toFixed(6)}`;
    }
    const effectiveDuration = duration ?? Math.max(track.fadeOutSamples / AUDIO_SAMPLE_RATE, 0);
    const crossfadeOutSamples = track.crossfadeAfterSamples > 0
      ? track.crossfadeAfterSamples
      : track.fadeOutSamples;
    if (crossfadeOutSamples > 0 && effectiveDuration > 0) {
      const fadeStart = Math.max(0, effectiveDuration - crossfadeOutSamples / AUDIO_SAMPLE_RATE);
      filter += `,afade=t=out:st=${fadeStart.toFixed(6)}:d=${(crossfadeOutSamples / AUDIO_SAMPLE_RATE).toFixed(6)}`;
    }
    if (track.pan !== 0) {
      const left = 0.5 - track.pan * 0.5;
      const right = 0.5 + track.pan * 0.5;
      filter += `,pan=stereo|c0=${left.toFixed(6)}*c0|c1=${right.toFixed(6)}*c1`;
    } else {
      filter += ",aformat=channel_layouts=stereo";
    }
    const placedStart = track.timelineStartSample / AUDIO_SAMPLE_RATE;
    if (track.timelineStartSample > 0) {
      filter += `,adelay=${track.timelineStartSample}S:all=1`;
    }
    const trackEnd = placedStart + (duration ?? effectiveDuration);
    durationSeconds = Math.max(durationSeconds, trackEnd);
    const label = `[t${index}]`;
    filters.push(`${filter}${label}`);
    if (track.type === "music" || track.type === "sound_effect" || track.type === "other") musicLabels.push(label);
  });

  if (musicLabels.length > 0) {
    const music = musicLabels.join("");
    filters.push(`${music}amix=inputs=${musicLabels.length}:duration=longest:normalize=0[music]`);
    filters.push(narrationLabel ? "[music][narr]amix=inputs=2:duration=longest:normalize=0[mix]" : "[music]anull[mix]");
  } else if (narrationLabel) {
    filters.push("[narr]anull[mix]");
  } else {
    filters.push("anullsrc=r=48000:cl=stereo:d=1[mix]");
  }

  filters.push(`[mix]volume=${dbToLinear(config.masterGainDb).toFixed(6)},aresample=${AUDIO_SAMPLE_RATE}[out]`);

  args.push("-filter_complex", filters.join(";"));
  args.push("-map", "[out]");
  args.push("-vn");
  args.push("-c:a", preview ? "aac" : "pcm_s16le");
  if (!preview) args.push("-b:a", "192k");
  if (durationSeconds > 0) args.push("-t", durationSeconds.toFixed(6));
  args.push("-y", tempPath);

  try {
    execFileSync("ffmpeg", args, { stdio: "inherit", timeout: 1_800_000 });
  } catch (err) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    return { ok: false, outputPath, previewPath: preview ? outputPath : null, durationSeconds: 0, errors: [(err as Error).message] };
  }

  if (fs.existsSync(outputPath)) fs.copyFileSync(outputPath, `${outputPath}.previous`);
  fs.renameSync(tempPath, outputPath);
  return { ok: true, outputPath, previewPath: preview ? outputPath : null, durationSeconds, errors: [] };
}
