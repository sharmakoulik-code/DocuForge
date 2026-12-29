import { AUDIO_SAMPLE_RATE, audioSamplesToSeconds, secondsToAudioSamples } from "./timing";

export type AudioTrackType = "narration" | "music" | "sound_effect" | "other";

export interface VolumeKeyframe {
  samplePosition: number;
  gainDb: number;
}

export interface AudioTrack {
  id: string;
  name: string;
  type: AudioTrackType;
  sourcePath: string;
  timelineStartSample: number;
  sourceInSample: number;
  durationSamples: number | null;
  gainDb: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  chapterId: string | null;
  sceneId: string | null;
  fadeInSamples: number;
  fadeOutSamples: number;
  crossfadeAfterSamples: number;
  automation: VolumeKeyframe[];
}

export interface DuckingConfig {
  mode: "narration-envelope" | "off";
  enabled: boolean;
  thresholdDb: number;
  ratio: number;
  attackSamples: number;
  releaseSamples: number;
  gainReductionDb: number;
}

export interface AudioMixConfig {
  sampleRate: number;
  tracks: AudioTrack[];
  masterGainDb: number;
  ducking: DuckingConfig;
}

export function createDefaultDucking(): DuckingConfig {
  return {
    mode: "narration-envelope",
    enabled: true,
    thresholdDb: -24,
    ratio: 8,
    attackSamples: Math.round(0.15 * AUDIO_SAMPLE_RATE),
    releaseSamples: Math.round(0.8 * AUDIO_SAMPLE_RATE),
    gainReductionDb: 12,
  };
}

export function validateAudioMixConfig(config: AudioMixConfig): string[] {
  const errors: string[] = [];
  if (config.sampleRate !== AUDIO_SAMPLE_RATE) errors.push(`Audio mix sample rate must be ${AUDIO_SAMPLE_RATE}.`);
  if (!Number.isFinite(config.masterGainDb) || config.masterGainDb < -60 || config.masterGainDb > 60) {
    errors.push("Master gain must be between -60 dB and +60 dB.");
  }
  if (config.ducking.mode !== "narration-envelope" && config.ducking.mode !== "off") {
    errors.push("Ducking mode must be narration-envelope or off.");
  }
  for (const track of config.tracks) {
    if (!track.id.trim()) errors.push("Audio track id must not be empty.");
    if (!track.sourcePath.trim()) errors.push(`Audio track ${track.id} sourcePath must not be empty.`);
    for (const field of [
      track.timelineStartSample,
      track.sourceInSample,
      track.fadeInSamples,
      track.fadeOutSamples,
      track.crossfadeAfterSamples,
    ] as number[]) {
      if (!Number.isInteger(field) || field < 0) errors.push(`Audio track ${track.id} has invalid sample position.`);
    }
    if (track.durationSamples !== null && (!Number.isInteger(track.durationSamples) || track.durationSamples <= 0)) {
      errors.push(`Audio track ${track.id} has invalid duration.`);
    }
    if (!Number.isFinite(track.pan) || track.pan < -1 || track.pan > 1) errors.push(`Audio track ${track.id} pan must be from -1 to 1.`);
    if (!Number.isFinite(track.gainDb) || track.gainDb < -60 || track.gainDb > 60) errors.push(`Audio track ${track.id} gain is out of range.`);
    let previous = -1;
    for (const keyframe of track.automation) {
      if (!Number.isInteger(keyframe.samplePosition) || keyframe.samplePosition < 0) {
        errors.push(`Audio track ${track.id} automation has an invalid sample position.`);
      }
      if (keyframe.samplePosition <= previous) errors.push(`Audio track ${track.id} automation must be strictly ordered.`);
      if (!Number.isFinite(keyframe.gainDb) || keyframe.gainDb < -60 || keyframe.gainDb > 60) {
        errors.push(`Audio track ${track.id} automation gain is out of range.`);
      }
      previous = keyframe.samplePosition;
    }
  }
  return [...new Set(errors)];
}

export function secondsToTrackPosition(seconds: number): number {
  return secondsToAudioSamples(seconds);
}

export function trackPositionToSeconds(samples: number): number {
  return audioSamplesToSeconds(samples);
}
