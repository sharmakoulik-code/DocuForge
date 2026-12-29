import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { execFileSync } from "child_process";
import { validateProjectName, readProject } from "./project";

export interface NarrationMetadata {
  id: string;
  originalName: string;
  storedPath: string;
  sha256: string;
  durationSeconds: number;
  codec: string;
  sampleRate: number;
  channels: number;
  format: string;
  importedAt: string;
  segmentId: string | null;
}

export interface NarrationRegistry {
  recordings: NarrationMetadata[];
  activeRecordingId: string | null;
  generated: NarrationMetadata[];
  voice: {
    provider: "kokoro" | "none";
    voiceId: string | null;
    speed: number;
  };
}

export function readNarrationRegistry(projectDir: string): NarrationRegistry {
  const registryPath = path.join(projectDir, "audio", "narration", "narration-registry.json");
  if (!fs.existsSync(registryPath)) {
    return {
      recordings: [],
      activeRecordingId: null,
      generated: [],
      voice: { provider: "none", voiceId: null, speed: 1 },
    };
  }
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8")) as Partial<NarrationRegistry>;
  return {
    recordings: Array.isArray(registry.recordings) ? registry.recordings : [],
    activeRecordingId: registry.activeRecordingId ?? null,
    generated: Array.isArray(registry.generated) ? registry.generated : [],
    voice: registry.voice ?? { provider: "none", voiceId: null, speed: 1 },
  };
}

export function saveNarrationRegistry(projectDir: string, registry: NarrationRegistry): string {
  const narrationDir = path.join(projectDir, "audio", "narration");
  fs.mkdirSync(narrationDir, { recursive: true });
  const registryPath = path.join(narrationDir, "narration-registry.json");
  fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2) + "\n", "utf8");
  return registryPath;
}

export function probeAudio(filePath: string): Omit<NarrationMetadata, "id" | "originalName" | "storedPath" | "sha256" | "importedAt" | "segmentId"> {
  const absolute = path.resolve(filePath);
  if (!fs.existsSync(absolute)) throw new Error(`Narration file not found: ${absolute}`);
  let json: string;
  try {
    json = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration,format_name",
      "-show_entries", "stream=codec_name,sample_rate,channels",
      "-of", "json",
      absolute,
    ], { encoding: "utf8", timeout: 30_000 });
  } catch (err) {
    throw new Error(`FFprobe could not read narration: ${(err as Error).message}`);
  }
  const probe = JSON.parse(json) as {
    streams: Array<{ codec_name?: string; sample_rate?: string; channels?: number }>;
    format: { duration?: string; format_name?: string };
  };
  const audio = probe.streams.find((stream) => stream.codec_name);
  const duration = Number(probe.format.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Narration duration is missing or invalid.");
  return {
    durationSeconds: duration,
    codec: audio?.codec_name ?? "unknown",
    sampleRate: Number(audio?.sample_rate ?? 0),
    channels: audio?.channels ?? 0,
    format: probe.format.format_name ?? "unknown",
  };
}

export function importNarration(
  projectsRoot: string,
  projectName: string,
  sourcePath: string,
  segmentId: string | null = null
): NarrationMetadata {
  validateProjectName(projectName);
  readProject(projectsRoot, projectName);
  const absolute = path.resolve(sourcePath);
  const metadata = probeAudio(absolute);
  const projectDir = path.join(projectsRoot, projectName);
  const narrationDir = path.join(projectDir, "audio", "narration");
  fs.mkdirSync(narrationDir, { recursive: true });
  const base = path.basename(absolute);
  const safeName = base.replace(/[^a-z0-9_.-]/gi, "_");
  const storedPath = path.join(narrationDir, safeName);
  fs.copyFileSync(absolute, storedPath);
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(storedPath)).digest("hex");
  const id = crypto.randomUUID();
  const result: NarrationMetadata = {
    id,
    originalName: base,
    storedPath,
    sha256,
    ...metadata,
    importedAt: new Date().toISOString(),
    segmentId,
  };
  const registryPath = path.join(narrationDir, "narration-registry.json");
  const registry = fs.existsSync(registryPath)
    ? readNarrationRegistry(projectDir)
    : { recordings: [], activeRecordingId: null, generated: [], voice: { provider: "none" as const, voiceId: null, speed: 1 } };
  registry.recordings.push(result);
  registry.activeRecordingId = result.id;
  fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2) + "\n", "utf8");
  return result;
}
