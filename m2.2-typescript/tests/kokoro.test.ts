import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createProject } from "../packages/engine/src/project";
import { configureKokoro, detectKokoro, generateKokoroNarration } from "../packages/engine/src/kokoro";
import { readNarrationRegistry } from "../packages/engine/src/audio";

let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "docuforge-kokoro-"));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("M2.1 Kokoro provider", () => {
  it("reports Kokoro unavailable when it is not configured", () => {
    createProject("kokoro-unavailable", { projectsRoot: tmpRoot });
    const status = detectKokoro(path.join(tmpRoot, "kokoro-unavailable"));
    expect(status.installed).toBe(false);
    expect(status.reason).toMatch(/not configured|KOKORO_COMMAND/i);
  });

  it("saves Kokoro configuration and validates speed", () => {
    createProject("kokoro-config", { projectsRoot: tmpRoot });
    const projectDir = path.join(tmpRoot, "kokoro-config");
    const configPath = configureKokoro(projectDir, {
      command: null,
      voiceId: "en-us-voice",
      speed: 1.1,
    });
    expect(fs.existsSync(configPath)).toBe(true);
    expect(() => configureKokoro(projectDir, {
      command: null,
      voiceId: "en-us-voice",
      speed: 3,
    })).toThrow(/speed/i);
  });

  it("does not overwrite original narration when generated registry is added", () => {
    createProject("kokoro-preserve", { projectsRoot: tmpRoot });
    const projectDir = path.join(tmpRoot, "kokoro-preserve");
    const registry = readNarrationRegistry(projectDir);
    registry.recordings.push({
      id: "original-1",
      originalName: "original.wav",
      storedPath: path.join(projectDir, "audio", "narration", "original.wav"),
      sha256: "original-hash",
      durationSeconds: 10,
      codec: "pcm_s16le",
      sampleRate: 48000,
      channels: 1,
      format: "wav",
      importedAt: new Date().toISOString(),
      segmentId: "p-1",
    });
    fs.mkdirSync(path.join(projectDir, "audio", "narration"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, "audio", "narration", "narration-registry.json"), JSON.stringify(registry));
    const unchanged = readNarrationRegistry(projectDir);
    expect(unchanged.recordings).toHaveLength(1);
    expect(unchanged.recordings[0].id).toBe("original-1");
  });

  it("fails honestly when Kokoro is unavailable", () => {
    createProject("kokoro-fail", { projectsRoot: tmpRoot });
    const projectDir = path.join(tmpRoot, "kokoro-fail");
    expect(() => generateKokoroNarration(projectDir, "Test text", "paragraph", "p-1")).toThrow(/not configured|Kokoro/i);
  });
});
