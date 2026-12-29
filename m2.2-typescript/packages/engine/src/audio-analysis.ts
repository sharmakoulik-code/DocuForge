import * as fs from "fs";
import * as crypto from "crypto";
import { execFileSync, spawnSync } from "child_process";

export interface AudioAnalysisResult {
  sha256: string | null;
  durationSeconds: number | null;
  samplePeakDbfs: number | null;
  truePeakDbtp: number | null;
  integratedLoudnessLufs: number | null;
  loudnessRangeLu: number | null;
  clipping: boolean | null;
  clippingSampleCount: number | null;
  measurementStatus: "PASS" | "NOT_MEASURED" | "FAIL";
  unavailableReasons: string[];
  toolVersion: string;
}

function loudnessDb(value: string | undefined): number | null {
  if (!value || value === "-inf") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function analyzeAudio(filePath: string): AudioAnalysisResult {
  if (!fs.existsSync(filePath)) {
    return {
      sha256: fs.existsSync(filePath) ? crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex") : null,
      durationSeconds: null,
      samplePeakDbfs: null,
      truePeakDbtp: null,
      integratedLoudnessLufs: null,
      loudnessRangeLu: null,
      clipping: null,
      clippingSampleCount: null,
      measurementStatus: "FAIL",
      unavailableReasons: [`Audio file not found: ${filePath}`],
      toolVersion: "NOT AVAILABLE",
    };
  }

  const unavailableReasons: string[] = [];
  let toolVersion = "NOT AVAILABLE";
  try {
    toolVersion = execFileSync("ffmpeg", ["-version"], { encoding: "utf8", timeout: 10_000 }).split("\n")[0].trim();
  } catch {
    unavailableReasons.push("FFmpeg is unavailable.");
  }

  let durationSeconds: number | null = null;
  try {
    const duration = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=nw=1:nk=1",
      filePath,
    ], { encoding: "utf8", timeout: 30_000 }).trim();
    const parsed = Number(duration);
    durationSeconds = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch (err) {
    unavailableReasons.push(`FFprobe duration unavailable: ${(err as Error).message}`);
  }

  let samplePeakDbfs: number | null = null;
  try {
    const peak = spawnSync("ffmpeg", [
      "-v", "info",
      "-i", filePath,
      "-filter:a", "volumedetect",
      "-f", "null",
      "-",
    ], { encoding: "utf8", timeout: 120_000 });
    const peakText = `${peak.stdout ?? ""}\n${peak.stderr ?? ""}`;
    const peakMatch = peakText.match(/max_volume:\s*([-+]?[0-9.]+|-inf)\s*dB/i);
    if (peakMatch) samplePeakDbfs = peakMatch[1] === "-inf" ? null : Number(peakMatch[1]);
  } catch (err) {
    unavailableReasons.push(`Sample peak unavailable: ${(err as Error).message}`);
  }

  let truePeakDbtp: number | null = null;
  let integratedLoudnessLufs: number | null = null;
  let loudnessRangeLu: number | null = null;
  try {
    const loudness = spawnSync("ffmpeg", [
      "-v", "info",
      "-i", filePath,
      "-filter:a", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
      "-f", "null",
      "-",
    ], { encoding: "utf8", timeout: 120_000 });
    const loudnessText = `${loudness.stdout ?? ""}\n${loudness.stderr ?? ""}`;
    const jsonMatch = loudnessText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const values = JSON.parse(jsonMatch[0]) as Record<string, string>;
      truePeakDbtp = loudnessDb(values.input_tp);
      integratedLoudnessLufs = loudnessDb(values.input_i);
      loudnessRangeLu = loudnessDb(values.input_lra);
      if (truePeakDbtp === null) unavailableReasons.push("True peak measurement was not emitted.");
    } else {
      unavailableReasons.push("FFmpeg loudness JSON summary was not emitted.");
    }
  } catch (err) {
    unavailableReasons.push(`EBU R128/loudness unavailable: ${(err as Error).message}`);
  }

  let clippingSampleCount: number | null = null;
  let clipping: boolean | null = null;
  if (durationSeconds !== null) {
    clippingSampleCount = 0;
    const blockSeconds = 5;
    try {
      for (let start = 0; start < durationSeconds; start += blockSeconds) {
        const length = Math.min(blockSeconds, durationSeconds - start);
        const pcm = execFileSync("ffmpeg", [
          "-v", "error",
          "-ss", start.toFixed(6),
          "-i", filePath,
          "-t", length.toFixed(6),
          "-ac", "1",
          "-ar", "48000",
          "-f", "f32le",
          "pipe:1",
        ], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }) as unknown as Buffer;
        for (let offset = 0; offset + 4 <= pcm.length; offset += 4) {
          const sample = pcm.readFloatLE(offset);
          if (Number.isFinite(sample) && Math.abs(sample) >= 1.0) clippingSampleCount++;
        }
      }
      clipping = clippingSampleCount > 0;
    } catch (err) {
      clippingSampleCount = null;
      clipping = null;
      unavailableReasons.push(`Clipping scan unavailable: ${(err as Error).message}`);
    }
  }

  const failed = unavailableReasons.length > 0;
  return {
    sha256: crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex"),
    durationSeconds,
    samplePeakDbfs,
    truePeakDbtp,
    integratedLoudnessLufs,
    loudnessRangeLu,
    clipping,
    clippingSampleCount,
    measurementStatus: failed ? "NOT_MEASURED" : "PASS",
    unavailableReasons,
    toolVersion,
  };
}
