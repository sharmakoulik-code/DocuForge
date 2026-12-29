import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { execFileSync } from "child_process";
import { probeAudio, NarrationMetadata, readNarrationRegistry, saveNarrationRegistry } from "./audio";

export interface KokoroStatus {
  installed: boolean;
  command: string | null;
  reason: string;
}

export interface KokoroConfig {
  command: string | null;
  voiceId: string;
  speed: number;
}

export interface KokoroGenerationResult {
  narration: NarrationMetadata;
  outputPath: string;
  durationSeconds: number;
}

export function detectKokoro(projectDir: string): KokoroStatus {
  const configPath = path.join(projectDir, "audio", "kokoro.json");
  let command: string | null = null;
  if (process.env.KOKORO_COMMAND) command = process.env.KOKORO_COMMAND;
  if (fs.existsSync(configPath)) {
    try {
      const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as { command?: string };
      if (config.command) command = config.command;
    } catch {
      return { installed: false, command: null, reason: "kokoro.json is invalid JSON." };
    }
  }
  if (!command) {
    return {
      installed: false,
      command: null,
      reason: "Kokoro is not configured. Set KOKORO_COMMAND or create audio/kokoro.json.",
    };
  }
  const absolute = path.resolve(command);
  if (!fs.existsSync(absolute) && !command.toLowerCase().endsWith(".exe")) {
    return { installed: false, command, reason: "Configured Kokoro command was not found." };
  }
  if (!fs.existsSync(absolute)) {
    try {
      execFileSync(command, ["--help"], { stdio: "ignore", timeout: 10_000 });
      return { installed: true, command, reason: "Kokoro command is available." };
    } catch {
      return { installed: false, command, reason: "Configured Kokoro command could not run --help." };
    }
  }
  return { installed: true, command: absolute, reason: "Configured Kokoro executable exists." };
}

export function configureKokoro(projectDir: string, config: KokoroConfig): string {
  if (!Number.isFinite(config.speed) || config.speed < 0.5 || config.speed > 2) {
    throw new Error("Kokoro speed must be between 0.5 and 2.");
  }
  fs.mkdirSync(path.join(projectDir, "audio"), { recursive: true });
  const configPath = path.join(projectDir, "audio", "kokoro.json");
  fs.writeFileSync(configPath, JSON.stringify({
    command: config.command,
    voiceId: config.voiceId,
    speed: config.speed,
  }, null, 2) + "\n", "utf8");
  return configPath;
}

export function generateKokoroNarration(
  projectDir: string,
  text: string,
  scope: "chapter" | "paragraph" | "sentence",
  scopeId: string,
  executor: (command: string, args: string[]) => void = (command, args) => {
    execFileSync(command, args, { stdio: "inherit", timeout: 600_000 });
  }
): KokoroGenerationResult {
  if (!text.trim()) throw new Error("Narration text must not be empty.");
  const status = detectKokoro(projectDir);
  if (!status.installed || !status.command) throw new Error(status.reason);
  const configPath = path.join(projectDir, "audio", "kokoro.json");
  const config = fs.existsSync(configPath)
    ? JSON.parse(fs.readFileSync(configPath, "utf8")) as KokoroConfig
    : { command: status.command, voiceId: "default", speed: 1 };
  const generatedDir = path.join(projectDir, "audio", "narration", "generated");
  fs.mkdirSync(generatedDir, { recursive: true });
  const id = crypto.randomUUID();
  const outputPath = path.join(generatedDir, `${scope}-${scopeId}-${id}.wav`);
  executor(status.command, [
    "--text", text,
    "--output", outputPath,
    "--voice", config.voiceId || "default",
    "--speed", String(config.speed || 1),
  ]);
  if (!fs.existsSync(outputPath)) throw new Error("Kokoro generated no output WAV.");
  const metadata = probeAudio(outputPath);
  const narration: NarrationMetadata = {
    id,
    originalName: `${scope}-${scopeId}-kokoro.wav`,
    storedPath: outputPath,
    sha256: crypto.createHash("sha256").update(fs.readFileSync(outputPath)).digest("hex"),
    ...metadata,
    importedAt: new Date().toISOString(),
    segmentId: scopeId,
  };
  const registry = readNarrationRegistry(projectDir);
  registry.generated.push(narration);
  registry.voice = { provider: "kokoro", voiceId: config.voiceId || "default", speed: config.speed || 1 };
  saveNarrationRegistry(projectDir, registry);
  return { narration, outputPath, durationSeconds: metadata.durationSeconds };
}
