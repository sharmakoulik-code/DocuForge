import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { execFileSync } from "child_process";
import { compileMotionFilter, MotionScene, probeMedia } from "./motion";
import { sha256File, toolVersion, writeRenderManifest } from "./manifest";

export interface SceneValidation {
  ok: boolean;
  errors: string[];
  probe: ReturnType<typeof probeMedia> | null;
}

export function validateRenderedMedia(filePath: string): SceneValidation {
  if (!fs.existsSync(filePath)) return { ok: false, errors: ["Output file does not exist."], probe: null };
  try {
    const probe = probeMedia(filePath);
    const errors: string[] = [];
    if (probe.width !== 1920 || probe.height !== 1080) errors.push(`Invalid resolution: ${probe.width}x${probe.height}`);
    if (Math.abs(probe.width / probe.height - 16 / 9) > 0.01) errors.push("Invalid 16:9 aspect ratio.");
    if (Math.abs(probe.fps - 30) > 0.1) errors.push(`Invalid frame rate: ${probe.fps}`);
    if (probe.videoCodec !== "h264") errors.push(`Invalid video codec: ${probe.videoCodec}`);
    if (probe.audioCodec !== "aac") errors.push(`Invalid audio codec: ${probe.audioCodec ?? "missing"}`);
    if (!(probe.durationSeconds > 0)) errors.push("Output duration is missing or zero.");
    return { ok: errors.length === 0, errors, probe };
  } catch (err) {
    return { ok: false, errors: [(err as Error).message], probe: null };
  }
}

export function renderMotionScene(scene: MotionScene, outputPath: string): SceneValidation {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const tempPath = path.join(path.dirname(outputPath), `.${path.basename(outputPath)}.${process.pid}.tmp.mp4`);
  try {
    if (scene.assetPath && fs.existsSync(scene.assetPath) && (scene.type === "image" || scene.type === "video")) {
      const args = scene.type === "image"
        ? [
            "-y", "-loop", "1", "-i", scene.assetPath,
            "-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo:d=${scene.durationSeconds.toFixed(3)}`,
            "-vf", `scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,zoompan=z='min(zoom+0.0005,1.08)':d=${Math.round(scene.durationSeconds * 30)}:s=1920x1080:fps=30,format=yuv420p`,
          ]
        : [
            "-y", "-i", scene.assetPath,
            "-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo:d=${scene.durationSeconds.toFixed(3)}`,
            "-vf", "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,format=yuv420p",
            "-t", scene.durationSeconds.toFixed(3),
          ];
      args.push(
        "-map", "0:v", "-map", "1:a",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-b:a", "128k",
        "-t", scene.durationSeconds.toFixed(3),
        "-movflags", "+faststart", tempPath
      );
      execFileSync("ffmpeg", args, { stdio: "inherit", timeout: 600_000 });
    } else {
      const filter = compileMotionFilter(scene);
      execFileSync("ffmpeg", [
        "-y",
        "-f", "lavfi", "-i", filter,
        "-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo:d=${scene.durationSeconds.toFixed(3)}`,
        "-map", "0:v", "-map", "1:a",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-b:a", "128k",
        "-t", scene.durationSeconds.toFixed(3),
        "-movflags", "+faststart",
        tempPath,
      ], { stdio: "inherit", timeout: 600_000 });
    }
  } catch (err) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    return { ok: false, errors: [(err as Error).message], probe: null };
  }
  const validation = validateRenderedMedia(tempPath);
  if (!validation.ok) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    return validation;
  }
  fs.renameSync(tempPath, outputPath);
  return validation;
}

export function assembleScenes(
  projectDir: string,
  scenes: Array<{ id: string; durationSeconds: number; type: MotionScene["type"]; text?: string; assetPath?: string }>,
  narrationPath: string | null
): SceneValidation & { outputPath: string } {
  const renderDir = path.join(projectDir, "renders");
  fs.mkdirSync(renderDir, { recursive: true });
  const scenePaths: string[] = [];
  const inputHashes: Record<string, string> = {};
  if (narrationPath && fs.existsSync(narrationPath)) {
    inputHashes[narrationPath] = sha256File(narrationPath);
  }
  for (const scene of scenes) {
    if (scene.assetPath && fs.existsSync(scene.assetPath)) {
      inputHashes[scene.assetPath] = sha256File(scene.assetPath);
    }
    const scenePath = path.join(renderDir, `${scene.id}.mp4`);
    const result = renderMotionScene({
      id: scene.id,
      type: scene.type,
      durationSeconds: scene.durationSeconds,
      text: scene.text,
      assetPath: scene.assetPath,
    }, scenePath);
    if (!result.ok) return { ...result, outputPath: scenePath };
    scenePaths.push(scenePath);
  }
  const concatPath = path.join(renderDir, "scene-list.txt");
  fs.writeFileSync(concatPath, scenePaths.map((item) => `file '${item.replace(/'/g, "'\\''")}'`).join("\n") + "\n", "utf8");
  const finalDir = path.join(projectDir, "final");
  fs.mkdirSync(finalDir, { recursive: true });
  const finalPath = path.join(finalDir, "final.mp4");
  const tempFinal = path.join(finalDir, `.final.${process.pid}.tmp.mp4`);
  const args = [
    "-y", "-f", "concat", "-safe", "0", "-i", concatPath,
  ];
  if (narrationPath && fs.existsSync(narrationPath)) {
    args.push("-i", narrationPath);
  }
  args.push(
    "-map", "0:v",
    "-map", narrationPath && fs.existsSync(narrationPath) ? "1:a" : "0:a",
    "-c:v", "copy",
  );
  if (narrationPath && fs.existsSync(narrationPath)) {
    args.push("-c:a", "aac", "-b:a", "192k", "-shortest");
  } else {
    args.push("-c:a", "aac", "-b:a", "192k");
  }
  args.push("-movflags", "+faststart", tempFinal);
  try {
    execFileSync("ffmpeg", args, { stdio: "inherit", timeout: 1_800_000 });
  } catch (err) {
    if (fs.existsSync(tempFinal)) fs.unlinkSync(tempFinal);
    return { ok: false, errors: [(err as Error).message], probe: null, outputPath: finalPath };
  }
  const validation = validateRenderedMedia(tempFinal);
  if (!validation.ok) {
    if (fs.existsSync(tempFinal)) fs.unlinkSync(tempFinal);
    return { ...validation, outputPath: finalPath };
  }
  if (fs.existsSync(finalPath)) {
    fs.copyFileSync(finalPath, `${finalPath}.previous`);
  }
  fs.renameSync(tempFinal, finalPath);
  const manifest = {
    projectName: path.basename(projectDir),
    createdAt: new Date().toISOString(),
    ffmpegVersion: toolVersion("ffmpeg"),
    ffprobeVersion: toolVersion("ffprobe"),
    outputPath: finalPath,
    outputSha256: fs.existsSync(finalPath) ? sha256File(finalPath) : null,
    inputHashes,
    scenes: scenes.map(({ id, durationSeconds, type }) => ({ id, durationSeconds, type })),
    validation: validation as unknown as Record<string, unknown>,
  };
  writeRenderManifest(projectDir, manifest);
  fs.rmSync(concatPath, { force: true });
  return { ...validation, outputPath: finalPath };
}
