import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { secondsToAudioSamples, audioSamplesToSeconds, videoFramesToAudioSamples, audioSamplesToVideoFrames } from "../packages/engine/src/timing";
import { AudioMixConfig, validateAudioMixConfig } from "../packages/engine/src/audio-timeline";
import { buildAutomationFilter, renderAudioMix } from "../packages/engine/src/audio-mix";
import { decodeWaveform } from "../packages/engine/src/waveform";
import { analyzeAudio } from "../packages/engine/src/audio-analysis";

let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "docuforge-m22-"));
  fs.mkdirSync(path.join(tmpRoot, "audio"), { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function sine(filePath: string, duration = 2, frequency = 440, volume = 0.1) {
  execFileSync("ffmpeg", [
    "-y", "-f", "lavfi",
    "-i", `sine=frequency=${frequency}:duration=${duration}:sample_rate=48000`,
    "-af", `volume=${volume}`,
    "-c:a", "pcm_s16le",
    filePath,
  ], { stdio: "ignore", timeout: 60_000 });
}

function decodeRms(filePath: string, start: number, duration: number, filter?: string): number {
  const args = [
    "-v", "error",
    "-ss", String(start),
    "-i", filePath,
    "-t", String(duration),
    "-ac", "1",
    "-ar", "48000",
  ];
  if (filter) args.push("-af", filter);
  args.push("-f", "f32le", "pipe:1");
  const pcm = execFileSync("ffmpeg", args, { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }) as unknown as Buffer;
  let sum = 0;
  let count = 0;
  for (let offset = 0; offset + 4 <= pcm.length; offset += 4) {
    const sample = pcm.readFloatLE(offset);
    if (Number.isFinite(sample)) {
      sum += sample * sample;
      count++;
    }
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
}

describe("M2.2 audio timing", () => {
  it("converts display seconds, audio samples and video frames without drift", () => {
    expect(secondsToAudioSamples(1.25)).toBe(60000);
    expect(audioSamplesToSeconds(60000)).toBe(1.25);
    expect(videoFramesToAudioSamples(30)).toBe(48000);
    expect(audioSamplesToVideoFrames(48000)).toBe(30);
  });

  it("validates ordered automation keyframes", () => {
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "music",
        name: "Music",
        type: "music",
        sourcePath: "music.wav",
        timelineStartSample: 0,
        sourceInSample: 0,
        durationSamples: 96000,
        gainDb: -18,
        pan: 0,
        muted: false,
        solo: false,
        chapterId: null,
        sceneId: null,
        fadeInSamples: 4800,
        fadeOutSamples: 4800,
        crossfadeAfterSamples: 0,
        automation: [
          { samplePosition: 0, gainDb: -18 },
          { samplePosition: 48000, gainDb: -12 },
        ],
      }],
      masterGainDb: 0,
      ducking: {
        mode: "narration-envelope",
        enabled: false,
        thresholdDb: -24,
        ratio: 8,
        attackSamples: 7200,
        releaseSamples: 38400,
        gainReductionDb: 12,
      },
    };
    expect(validateAudioMixConfig(config)).toHaveLength(0);
    expect(buildAutomationFilter(config.tracks[0])).toContain("lt(t");
  });
});

describe("M2.2 real audio", () => {
  it("builds real waveform peaks and measures sample peak and clipping", () => {
    const source = path.join(tmpRoot, "audio", "wave.wav");
    sine(source, 1, 440, 0.5);
    const waveform = decodeWaveform(source, 48000, 0.1);
    expect(waveform.points.length).toBeGreaterThan(5);
    expect(waveform.points.some((point) => Number.isFinite(point.peakDbfs))).toBe(true);
    const analysis = analyzeAudio(source);
    expect(analysis.durationSeconds).toBeCloseTo(1, 2);
    expect(analysis.samplePeakDbfs).not.toBeNull();
  });

  it("renders a real fade and crossfade mix", () => {
    const a = path.join(tmpRoot, "audio", "a.wav");
    const b = path.join(tmpRoot, "audio", "b.wav");
    sine(a, 2, 440, 0.2);
    sine(b, 2, 880, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [
        {
          id: "a", name: "A", type: "music", sourcePath: a,
          timelineStartSample: 0, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 24000, fadeOutSamples: 24000, crossfadeAfterSamples: 24000,
          automation: [],
        },
        {
          id: "b", name: "B", type: "music", sourcePath: b,
          timelineStartSample: 48000, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 24000, fadeOutSamples: 24000, crossfadeAfterSamples: 24000,
          automation: [],
        },
      ],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    expect(fs.existsSync(result.outputPath)).toBe(true);
    expect(decodeRms(result.outputPath, 0.1, 0.5)).toBeGreaterThan(0);
  });

  it("renders automation and narration ducking fixtures measurably", () => {
    const narration = path.join(tmpRoot, "audio", "narration.wav");
    sine(narration, 2, 1000, 0.15);
    const music = path.join(tmpRoot, "audio", "music.wav");
    sine(music, 2, 200, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "music", name: "Music", type: "music", sourcePath: music,
        timelineStartSample: 0, sourceInSample: 0, durationSamples: 96000,
        gainDb: -6, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
        fadeInSamples: 4800, fadeOutSamples: 4800, crossfadeAfterSamples: 0,
        automation: [
          { samplePosition: 0, gainDb: -6 },
          { samplePosition: 48000, gainDb: -12 },
          { samplePosition: 96000, gainDb: -6 },
        ],
      }],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: true, thresholdDb: -30, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, narration, false);
    expect(result.ok).toBe(true);
    expect(fs.existsSync(result.outputPath)).toBe(true);
    const duckedRms = decodeRms(result.outputPath, 0.5, 1.0, "lowpass=f=300");
    const noDuckingConfig = {
      ...config,
      ducking: { ...config.ducking, enabled: false },
    };
    const noDucking = renderAudioMix(tmpRoot, noDuckingConfig, narration, false);
    expect(noDucking.ok).toBe(true);
    const unduckedRms = decodeRms(noDucking.outputPath, 0.5, 1.0, "lowpass=f=300");
    expect(duckedRms).toBeLessThan(unduckedRms);
    console.log(`Measured narration-envelope RMS ducked=${duckedRms.toFixed(6)} unducked=${unduckedRms.toFixed(6)} attenuationDb=${(20*Math.log10(duckedRms/unduckedRms)).toFixed(3)}dB`);
  });

  it("measures fade-in and fade-out in decoded audio", () => {
    const source = path.join(tmpRoot, "audio", "fade.wav");
    sine(source, 2, 440, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "fade", name: "Fade", type: "music", sourcePath: source,
        timelineStartSample: 0, sourceInSample: 0, durationSamples: 96000,
        gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
        fadeInSamples: 24000, fadeOutSamples: 24000, crossfadeAfterSamples: 0,
        automation: [],
      }],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    const early = decodeRms(result.outputPath, 0.05, 0.1);
    const middle = decodeRms(result.outputPath, 0.8, 0.2);
    const late = decodeRms(result.outputPath, 1.85, 0.1);
    console.log(`Measured fade RMS early=${early.toFixed(6)} middle=${middle.toFixed(6)} late=${late.toFixed(6)}`);
    expect(early).toBeLessThan(middle);
    expect(late).toBeLessThan(middle);
  });

  it("measures overlapping crossfade frequencies in decoded audio", () => {
    const a = path.join(tmpRoot, "audio", "cross-a.wav");
    const b = path.join(tmpRoot, "audio", "cross-b.wav");
    sine(a, 2, 440, 0.2);
    sine(b, 2, 880, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [
        {
          id: "a", name: "A", type: "music", sourcePath: a,
          timelineStartSample: 0, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 0, fadeOutSamples: 48000, crossfadeAfterSamples: 48000, automation: [],
        },
        {
          id: "b", name: "B", type: "music", sourcePath: b,
          timelineStartSample: 48000, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 48000, fadeOutSamples: 0, crossfadeAfterSamples: 0, automation: [],
        },
      ],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    const lowA = decodeRms(result.outputPath, 0.5, 0.25, "lowpass=f=600");
    const highB = decodeRms(result.outputPath, 1.25, 0.25, "highpass=f=600");
    expect(lowA).toBeGreaterThan(0);
    expect(highB).toBeGreaterThan(0);
    console.log(`Measured crossfade low-frequency-A=${lowA.toFixed(6)} high-frequency-B=${highB.toFixed(6)}`);
  });

  it("measures smooth automation interpolation and track placement", () => {
    const source = path.join(tmpRoot, "audio", "automation.wav");
    sine(source, 2, 440, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "automation", name: "Automation", type: "music", sourcePath: source,
        timelineStartSample: 48000, sourceInSample: 0, durationSamples: 96000,
        gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
        fadeInSamples: 0, fadeOutSamples: 0, crossfadeAfterSamples: 0,
        automation: [
          { samplePosition: 0, gainDb: -18 },
          { samplePosition: 48000, gainDb: -6 },
          { samplePosition: 96000, gainDb: -18 },
        ],
      }],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    const beforePlacement = decodeRms(result.outputPath, 0.1, 0.2);
    const early = decodeRms(result.outputPath, 1.1, 0.2);
    const middle = decodeRms(result.outputPath, 2.1, 0.2);
    expect(beforePlacement).toBeLessThan(0.001);
    expect(middle).toBeGreaterThan(early);
    console.log(`Measured placement/automation RMS before=${beforePlacement.toFixed(6)} early=${early.toFixed(6)} middle=${middle.toFixed(6)}`);
  });

  it("uses the same timeline graph for preview and final while differing only codec quality", () => {
    const source = path.join(tmpRoot, "audio", "preview.wav");
    sine(source, 1, 440, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "preview", name: "Preview", type: "music", sourcePath: source,
        timelineStartSample: 0, sourceInSample: 0, durationSamples: 48000,
        gainDb: -12, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
        fadeInSamples: 4800, fadeOutSamples: 4800, crossfadeAfterSamples: 0,
        automation: [{ samplePosition: 0, gainDb: -12 }, { samplePosition: 48000, gainDb: -6 }],
      }],
      masterGainDb: -3,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const preview = renderAudioMix(tmpRoot, config, null, true);
    const final = renderAudioMix(tmpRoot, config, null, false);
    expect(preview.ok).toBe(true);
    expect(final.ok).toBe(true);
    expect(preview.durationSeconds).toBe(final.durationSeconds);
    const previewEarly = decodeRms(preview.outputPath, 0.25, 0.25);
    const finalEarly = decodeRms(final.outputPath, 0.25, 0.25);
    const previewLate = decodeRms(preview.outputPath, 0.75, 0.25);
    const finalLate = decodeRms(final.outputPath, 0.75, 0.25);
    expect(Math.abs(previewEarly - finalEarly)).toBeLessThan(0.01);
    expect(Math.abs(previewLate - finalLate)).toBeLessThan(0.01);
    console.log(`Measured preview/final duration=${preview.durationSeconds.toFixed(6)}/${final.durationSeconds.toFixed(6)} earlyRms=${previewEarly.toFixed(6)}/${finalEarly.toFixed(6)} lateRms=${previewLate.toFixed(6)}/${finalLate.toFixed(6)} codecPreview=aac codecFinal=pcm-wav`);
  });

  it("preserves the previous output and source on invalid input failure", () => {
    const valid = path.join(tmpRoot, "audio", "final-mix.wav");
    fs.writeFileSync(valid, "previous-valid-output");
    const before = fs.readFileSync(valid).toString();
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "invalid", name: "Invalid", type: "music", sourcePath: path.join(tmpRoot, "missing.wav"),
        timelineStartSample: 0, sourceInSample: 0, durationSamples: 48000,
        gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
        fadeInSamples: 0, fadeOutSamples: 0, crossfadeAfterSamples: 0, automation: [],
      }],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(false);
    expect(fs.readFileSync(valid).toString()).toBe(before);
  });

  it("measures multiple automation keyframes continuously over several windows", () => {
    const source = path.join(tmpRoot, "audio", "automation-many.wav");
    sine(source, 3, 440, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [{
        id: "automation-many",
        name: "Automation many",
        type: "music",
        sourcePath: source,
        timelineStartSample: 0,
        sourceInSample: 0,
        durationSamples: 144000,
        gainDb: -18,
        pan: 0,
        muted: false,
        solo: false,
        chapterId: null,
        sceneId: null,
        fadeInSamples: 0,
        fadeOutSamples: 0,
        crossfadeAfterSamples: 0,
        automation: [
          { samplePosition: 0, gainDb: -18 },
          { samplePosition: 48000, gainDb: -6 },
          { samplePosition: 96000, gainDb: -12 },
          { samplePosition: 144000, gainDb: -18 },
        ],
      }],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    const before = decodeRms(result.outputPath, 0.25, 0.25);
    const betweenOne = decodeRms(result.outputPath, 0.75, 0.25);
    const firstKey = decodeRms(result.outputPath, 1.25, 0.25);
    const secondKey = decodeRms(result.outputPath, 2.25, 0.25);
    const after = decodeRms(result.outputPath, 2.75, 0.25);
    expect(before).toBeGreaterThan(0);
    expect(betweenOne).toBeGreaterThan(before);
    expect(firstKey).toBeGreaterThan(secondKey);
    expect(after).toBeLessThan(secondKey);
    console.log(`Measured automation windows before=${before.toFixed(6)} rising=${betweenOne.toFixed(6)} first-key=${firstKey.toFixed(6)} second-key=${secondKey.toFixed(6)} after=${after.toFixed(6)}`);
  });

  it("measures crossfade source levels before during and after overlap", () => {
    const a = path.join(tmpRoot, "audio", "xfade-a.wav");
    const b = path.join(tmpRoot, "audio", "xfade-b.wav");
    sine(a, 2, 440, 0.2);
    sine(b, 2, 880, 0.2);
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [
        {
          id: "xfade-a", name: "440 Hz", type: "music", sourcePath: a,
          timelineStartSample: 0, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 0, fadeOutSamples: 48000, crossfadeAfterSamples: 48000, automation: [],
        },
        {
          id: "xfade-b", name: "880 Hz", type: "music", sourcePath: b,
          timelineStartSample: 48000, sourceInSample: 0, durationSamples: 96000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 48000, fadeOutSamples: 0, crossfadeAfterSamples: 48000, automation: [],
        },
      ],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, null, false);
    expect(result.ok).toBe(true);
    const beforeLow = decodeRms(result.outputPath, 0.5, 0.25, "lowpass=f=600");
    const beforeHigh = decodeRms(result.outputPath, 0.5, 0.25, "highpass=f=600");
    const overlapLow = decodeRms(result.outputPath, 1.25, 0.25, "lowpass=f=600");
    const overlapHigh = decodeRms(result.outputPath, 1.25, 0.25, "highpass=f=600");
    const afterLow = decodeRms(result.outputPath, 2.25, 0.25, "lowpass=f=600");
    const afterHigh = decodeRms(result.outputPath, 2.25, 0.25, "highpass=f=600");
    expect(beforeLow).toBeGreaterThan(0);
    expect(beforeHigh).toBeLessThan(beforeLow);
    expect(overlapLow).toBeGreaterThan(0);
    expect(overlapHigh).toBeGreaterThan(0);
    expect(afterLow).toBeLessThan(overlapLow);
    expect(afterHigh).toBeGreaterThan(afterLow);
    console.log(`Measured crossfade before(low=${beforeLow.toFixed(6)},high=${beforeHigh.toFixed(6)}) overlap(low=${overlapLow.toFixed(6)},high=${overlapHigh.toFixed(6)}) after(low=${afterLow.toFixed(6)},high=${afterHigh.toFixed(6)})`);
  });

  it("compares independent waveform buckets against decoded PCM", () => {
    const source = path.join(tmpRoot, "audio", "waveform-compare.wav");
    sine(source, 1, 440, 0.5);
    const generated = decodeWaveform(source, 48000, 0.1);
    const independent = execFileSync("ffmpeg", [
      "-v", "error",
      "-i", source,
      "-ac", "1",
      "-ar", "48000",
      "-f", "f32le",
      "pipe:1",
    ], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }) as unknown as Buffer;
    let independentPeak = 0;
    let independentSquares = 0;
    let independentCount = 0;
    for (let offset = 0; offset + 4 <= independent.length; offset += 4) {
      const sample = independent.readFloatLE(offset);
      if (Number.isFinite(sample)) {
        independentPeak = Math.max(independentPeak, Math.abs(sample));
        independentSquares += sample * sample;
        independentCount++;
      }
    }
    const independentRms = independentCount > 0 ? Math.sqrt(independentSquares / independentCount) : 0;
    const generatedPeak = Math.max(...generated.points.map((point) => point.peakDbfs));
    const generatedPeakLinear = Math.pow(10, generatedPeak / 20);
    expect(Math.abs(generatedPeakLinear - independentPeak)).toBeLessThan(0.01);
    let generatedSquareSum = 0;
    let generatedSquareCount = 0;
    for (const point of generated.points) {
      if (Number.isFinite(point.rmsDbfs)) {
        const rmsLinear = Math.pow(10, point.rmsDbfs / 20);
        const count = point.endSample - point.startSample;
        generatedSquareSum += rmsLinear * rmsLinear * count;
        generatedSquareCount += count;
      }
    }
    const generatedRmsLinear = generatedSquareCount > 0
      ? Math.sqrt(generatedSquareSum / generatedSquareCount)
      : 0;
    expect(Math.abs(generatedRmsLinear - independentRms)).toBeLessThan(0.01);
    console.log(`Measured waveform independentPeak=${independentPeak.toFixed(6)} bucketPeak=${generatedPeakLinear.toFixed(6)} independentRms=${independentRms.toFixed(6)} generatedAggregatedRms=${generatedRmsLinear.toFixed(6)}`);
  });

  it("preserves previous output and source files after a failure that starts mixing", () => {
    const valid = path.join(tmpRoot, "audio", "valid.wav");
    const narration = path.join(tmpRoot, "audio", "original-narration.wav");
    const music = path.join(tmpRoot, "audio", "original-music.wav");
    sine(valid, 1, 440, 0.1);
    sine(narration, 1, 1000, 0.1);
    sine(music, 1, 200, 0.1);
    const previousMix = path.join(tmpRoot, "audio", "mixes", "final-mix.wav");
    fs.mkdirSync(path.dirname(previousMix), { recursive: true });
    fs.writeFileSync(previousMix, "previous-valid-mix");
    const previousBefore = fs.readFileSync(previousMix);
    const narrationBefore = fs.readFileSync(narration);
    const musicBefore = fs.readFileSync(music);
    const bad = path.join(tmpRoot, "audio", "bad.wav");
    fs.writeFileSync(bad, "not an audio file");
    const config: AudioMixConfig = {
      sampleRate: 48000,
      tracks: [
        {
          id: "valid-first", name: "Valid first", type: "music", sourcePath: valid,
          timelineStartSample: 0, sourceInSample: 0, durationSamples: 48000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 0, fadeOutSamples: 0, crossfadeAfterSamples: 0, automation: [],
        },
        {
          id: "bad-second", name: "Bad second", type: "music", sourcePath: bad,
          timelineStartSample: 48000, sourceInSample: 0, durationSamples: 48000,
          gainDb: 0, pan: 0, muted: false, solo: false, chapterId: null, sceneId: null,
          fadeInSamples: 0, fadeOutSamples: 0, crossfadeAfterSamples: 0, automation: [],
        },
      ],
      masterGainDb: 0,
      ducking: { mode: "narration-envelope", enabled: false, thresholdDb: -24, ratio: 8, attackSamples: 7200, releaseSamples: 38400, gainReductionDb: 12 },
    };
    const result = renderAudioMix(tmpRoot, config, narration, false);
    expect(result.ok).toBe(false);
    expect(fs.readFileSync(previousMix).equals(previousBefore)).toBe(true);
    expect(fs.readFileSync(narration).equals(narrationBefore)).toBe(true);
    expect(fs.readFileSync(music).equals(musicBefore)).toBe(true);
    expect(fs.existsSync(valid)).toBe(true);
    console.log("Measured failure safety previousMix=unchanged narration=unchanged music=unchanged");
  });
});
