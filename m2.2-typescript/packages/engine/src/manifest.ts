import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { execFileSync } from "child_process";

export interface RenderManifest {
  projectName: string;
  createdAt: string;
  ffmpegVersion: string;
  ffprobeVersion: string;
  outputPath: string;
  outputSha256: string | null;
  inputHashes: Record<string, string>;
  scenes: Array<{ id: string; durationSeconds: number; type: string }>;
  validation: Record<string, unknown>;
}

export function sha256File(filePath: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

export function toolVersion(command: string): string {
  try {
    return execFileSync(command, ["-version"], { encoding: "utf8", timeout: 10_000 }).split("\n")[0].trim();
  } catch {
    return "NOT AVAILABLE";
  }
}

export function writeRenderManifest(projectDir: string, manifest: RenderManifest): string {
  const manifestPath = path.join(projectDir, "renders", "render-manifest.json");
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifestPath;
}
