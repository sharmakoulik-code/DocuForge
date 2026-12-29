import * as fs from "fs";
import { execFileSync } from "child_process";

export interface WaveformPoint {
  startSample: number;
  endSample: number;
  peakDbfs: number;
  rmsDbfs: number;
}

export interface WaveformResult {
  sampleRate: number;
  blockSamples: number;
  points: WaveformPoint[];
}

export function decodeWaveform(filePath: string, sampleRate = 48000, blockSeconds = 0.1): WaveformResult {
  if (!fs.existsSync(filePath)) throw new Error(`Waveform source not found: ${filePath}`);
  const blockSamples = Math.max(1, Math.round(sampleRate * blockSeconds));
  const durationOut = execFileSync("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    filePath,
  ], { encoding: "utf8", timeout: 30_000 }).trim();
  const durationSeconds = Number(durationOut);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error(`Invalid waveform duration: ${durationOut}`);
  const points: WaveformPoint[] = [];
  for (let startSeconds = 0; startSeconds < durationSeconds; startSeconds += blockSeconds) {
    const lengthSeconds = Math.min(blockSeconds, durationSeconds - startSeconds);
    const pcm = execFileSync("ffmpeg", [
      "-v", "error",
      "-ss", startSeconds.toFixed(6),
      "-i", filePath,
      "-t", lengthSeconds.toFixed(6),
      "-ac", "1",
      "-ar", String(sampleRate),
      "-f", "f32le",
      "pipe:1",
    ], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }) as unknown as Buffer;
    let peak = 0;
    let sumSquares = 0;
    let count = 0;
    for (let offset = 0; offset + 4 <= pcm.length; offset += 4) {
      const sample = pcm.readFloatLE(offset);
      if (Number.isFinite(sample)) {
        peak = Math.max(peak, Math.abs(sample));
        sumSquares += sample * sample;
        count++;
      }
    }
    const rms = count > 0 ? Math.sqrt(sumSquares / count) : 0;
    const peakDbfs = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
    const rmsDbfs = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    const startSample = Math.round(startSeconds * sampleRate);
    const endSample = Math.min(Math.round(durationSeconds * sampleRate), Math.round((startSeconds + lengthSeconds) * sampleRate));
    points.push({ startSample, endSample, peakDbfs, rmsDbfs });
  }
  return { sampleRate, blockSamples, points };
}
