import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";

export interface MotionScene {
  id: string;
  type: "title" | "kinetic_text" | "image" | "video" | "chart" | "timeline" | "map" | "quote" | "chapter_transition";
  durationSeconds: number;
  text?: string;
  assetPath?: string;
  backgroundColor?: string;
}

export function escapeDrawtext(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%");
}

export function findWindowsFont(): string | null {
  const candidates = [
    "C:\\Windows\\Fonts\\arial.ttf",
    "C:\\Windows\\Fonts\\segoeui.ttf",
  ];
  return candidates.find((item) => fs.existsSync(item)) ?? null;
}

export function compileMotionFilter(scene: MotionScene): string {
  const duration = Math.max(0.033, scene.durationSeconds);
  const font = findWindowsFont();
  const fontOption = process.platform === "win32" && font
    ? `fontfile='${font.replace(/\\/g, "/").replace(/:/g, "\\:")}':`
    : "";
  const text = escapeDrawtext(scene.text ?? "");
  if (!text) return `color=c=${scene.backgroundColor ?? "0x0b1020"}:s=1920x1080:r=30:d=${duration.toFixed(3)},format=yuv420p`;
  const size = scene.type === "kinetic_text" ? 72 : scene.type === "quote" ? 60 : 96;
  const enable = `enable='between(t,0,${duration.toFixed(3)})'`;
  return `color=c=${scene.backgroundColor ?? "0x0b1020"}:s=1920x1080:r=30:d=${duration.toFixed(3)},drawtext=${fontOption}text='${text}':fontsize=${size}:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2:${enable},format=yuv420p`;
}

export interface ProbeResult {
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
}

export function probeMedia(filePath: string): ProbeResult {
  const absolute = path.resolve(filePath);
  const out = execFileSync("ffprobe", [
    "-v", "error",
    "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate",
    "-show_entries", "format=duration",
    "-of", "json",
    absolute,
  ], { encoding: "utf8", timeout: 30_000 });
  const probe = JSON.parse(out) as {
    streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string }>;
    format: { duration?: string };
  };
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  const audio = probe.streams.find((stream) => stream.codec_type === "audio");
  const [num, den] = (video?.r_frame_rate ?? "30/1").split("/").map(Number);
  return {
    durationSeconds: Number(probe.format.duration ?? 0),
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    fps: den ? num / den : num,
    videoCodec: video?.codec_name ?? "unknown",
    audioCodec: audio?.codec_name ?? null,
  };
}
