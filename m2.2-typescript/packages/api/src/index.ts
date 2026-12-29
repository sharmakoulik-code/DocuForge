/**
 * DocuForge Fastify API (P1).
 *
 * The web UI never touches FFmpeg/renderers directly. It submits
 * jobs here. Project files are the source of truth; this API
 * reads/writes them. SQLite (index + job store only) arrives
 * with the persistent job queue in a later milestone.
 *
 * Endpoints (P1):
 *   GET  /api/health
 *   GET  /api/projects
 *   POST /api/projects
 *   GET  /api/projects/:name
 *   GET  /api/projects/:name/script
 *   PUT  /api/projects/:name/script
 *   GET  /api/projects/:name/script/analysis
 *   GET  /api/projects/:name/factcheck
 *   PUT  /api/projects/:name/factcheck
 */

import Fastify from "fastify";
import * as fs from "fs";
import * as path from "path";
import {
  createProject,
  listProjects,
  readProject,
  analyzeScript,
  defaultProjectsRoot,
  validateProjectName,
  importScript,
  importNarration,
  buildProductionGraph,
  saveProductionGraph,
  assembleScenes,
  validateRenderedMedia,
  detectKokoro,
  configureKokoro,
  generateKokoroNarration,
  readNarrationRegistry,
  readAudioMixConfig,
  saveAudioMixConfig,
  renderAudioMix,
  analyzeAudio,
  decodeWaveform,
} from "@docuforge/engine";

const PORT = parseInt(process.env.PORT ?? "3001", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

export function buildApp(projectsRoot = defaultProjectsRoot()) {
  const app = Fastify({ logger: true });

  app.get("/api/health", async () => ({ ok: true, service: "docuforge-api", version: "0.2.0" }));

  app.get("/api/projects", async () => {
    return { projects: listProjects(projectsRoot) };
  });

  app.post<{ Body: { name: string; title?: string; runtime_target_minutes?: number; language?: string; theme?: string; strict_mode?: boolean } }>(
    "/api/projects",
    async (req, reply) => {
      const b = req.body ?? ({} as never);
      if (!b.name) {
        return reply.code(400).send({ error: "name is required" });
      }
      try {
        const { project } = createProject(b.name, {
          title: b.title,
          runtimeTargetMinutes: b.runtime_target_minutes,
          language: b.language,
          theme: b.theme,
          strictMode: b.strict_mode,
          projectsRoot,
        });
        return reply.code(201).send({ project });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.get<{ Params: { name: string } }>("/api/projects/:name", async (req, reply) => {
    try {
      const project = readProject(projectsRoot, req.params.name);
      return { project };
    } catch (err) {
      return reply.code(404).send({ error: (err as Error).message });
    }
  });

  app.get<{ Params: { name: string } }>("/api/projects/:name/script", async (req, reply) => {
    const p = path.join(projectsRoot, req.params.name, "script", "script.md");
    if (!fs.existsSync(p)) return reply.code(404).send({ error: "Script not found" });
    return { markdown: fs.readFileSync(p, "utf8") };
  });

  app.put<{ Params: { name: string }; Body: { markdown: string } }>(
    "/api/projects/:name/script",
    async (req, reply) => {
      try {
        validateProjectName(req.params.name);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      const p = path.join(projectsRoot, req.params.name, "script", "script.md");
      if (!fs.existsSync(path.dirname(p))) return reply.code(404).send({ error: "Project not found" });
      const md = (req.body as { markdown?: string })?.markdown ?? "";
      fs.writeFileSync(p, md, "utf8");
      return { ok: true };
    }
  );

  app.post<{ Params: { name: string }; Body: { source_path: string } }>(
    "/api/projects/:name/script/import",
    async (req, reply) => {
      try {
        const result = importScript(projectsRoot, req.params.name, req.body.source_path);
        return reply.code(200).send(result);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post<{ Params: { name: string }; Body: { source_path: string; segment_id?: string } }>(
    "/api/projects/:name/narration/import",
    async (req, reply) => {
      try {
        const result = importNarration(projectsRoot, req.params.name, req.body.source_path, req.body.segment_id ?? null);
        return reply.code(201).send({ recording: result });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.get<{ Params: { name: string } }>("/api/projects/:name/narration", async (req, reply) => {
    const projectDir = path.join(projectsRoot, req.params.name);
    if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
    return { registry: readNarrationRegistry(projectDir), kokoro: detectKokoro(projectDir) };
  });

  app.put<{ Params: { name: string }; Body: { command: string | null; voiceId: string; speed: number } }>(
    "/api/projects/:name/narration/kokoro/config",
    async (req, reply) => {
      const projectDir = path.join(projectsRoot, req.params.name);
      if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
      try {
        const configPath = configureKokoro(projectDir, req.body);
        return { configPath, status: detectKokoro(projectDir) };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post<{ Params: { name: string }; Body: { text: string; scope: "chapter" | "paragraph" | "sentence"; scopeId: string } }>(
    "/api/projects/:name/narration/kokoro/generate",
    async (req, reply) => {
      const projectDir = path.join(projectsRoot, req.params.name);
      if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
      try {
        const result = generateKokoroNarration(projectDir, req.body.text, req.body.scope, req.body.scopeId);
        return reply.code(201).send(result);
      } catch (err) {
        return reply.code(422).send({ error: (err as Error).message });
      }
    }
  );

  app.get<{ Params: { name: string } }>("/api/projects/:name/audio", async (req, reply) => {
    const projectDir = path.join(projectsRoot, req.params.name);
    if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
    return { config: readAudioMixConfig(projectDir) };
  });

  app.put<{ Params: { name: string }; Body: { sampleRate: number; tracks: unknown[]; masterGainDb: number; ducking: unknown } }>(
    "/api/projects/:name/audio",
    async (req, reply) => {
      const projectDir = path.join(projectsRoot, req.params.name);
      if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
      try {
        const config = req.body as Parameters<typeof saveAudioMixConfig>[1];
        const configPath = saveAudioMixConfig(projectDir, config);
        return { configPath, config };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post<{ Params: { name: string }; Body: { source_path: string } }>(
    "/api/projects/:name/audio/import",
    async (req, reply) => {
      const projectDir = path.join(projectsRoot, req.params.name);
      if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
      const source = path.resolve(req.body.source_path);
      if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
        return reply.code(400).send({ error: `Audio source not found: ${source}` });
      }
      const musicDir = path.join(projectDir, "audio", "music");
      fs.mkdirSync(musicDir, { recursive: true });
      const safeName = path.basename(source).replace(/[^a-z0-9_.-]/gi, "_");
      const destination = path.join(musicDir, safeName);
      fs.copyFileSync(source, destination);
      const analysis = analyzeAudio(destination);
      return { storedPath: destination, originalPath: source, analysis };
    }
  );

  app.post<{ Params: { name: string }; Body: { preview?: boolean } }>(
    "/api/projects/:name/audio/mix",
    async (req, reply) => {
      const projectDir = path.join(projectsRoot, req.params.name);
      if (!fs.existsSync(path.join(projectDir, "project.json"))) return reply.code(404).send({ error: "Project not found" });
      const registry = readNarrationRegistry(projectDir);
      let narrationPath: string | null = null;
      if (registry.activeRecordingId) {
        const active = registry.recordings.find((recording) => recording.id === registry.activeRecordingId)
          ?? registry.generated.find((recording) => recording.id === registry.activeRecordingId);
        if (active) narrationPath = active.storedPath;
      }
      const config = readAudioMixConfig(projectDir);
      const result = renderAudioMix(projectDir, config, narrationPath, Boolean(req.body.preview));
      if (!result.ok) return reply.code(422).send({ error: "Audio mix failed", result });
      return { result, analysis: analyzeAudio(result.outputPath) };
    }
  );

  app.post<{ Params: { name: string }; Body: { source_path: string } }>(
    "/api/projects/:name/audio/analyze",
    async (req, reply) => {
      const source = path.resolve(req.body.source_path);
      if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
        return reply.code(400).send({ error: `Audio source not found: ${source}` });
      }
      return { analysis: analyzeAudio(source), waveform: decodeWaveform(source) };
    }
  );

  app.post<{ Params: { name: string } }>(
    "/api/projects/:name/storyboard",
    async (req, reply) => {
      try {
        const scriptPath = path.join(projectsRoot, req.params.name, "script", "script.md");
        if (!fs.existsSync(scriptPath)) return reply.code(404).send({ error: "Script not found" });
        const graph = buildProductionGraph(fs.readFileSync(scriptPath, "utf8"));
        const output = saveProductionGraph(projectsRoot, req.params.name, graph);
        return { graph, output };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post<{ Params: { name: string }; Body: { scenes: Array<{ id: string; durationSeconds: number; type: "title" | "kinetic_text" | "image" | "video" | "chart" | "timeline" | "map" | "quote" | "chapter_transition"; text?: string; assetPath?: string }>; narration_path?: string } }>(
    "/api/projects/:name/render",
    async (req, reply) => {
      try {
        const projectDir = path.join(projectsRoot, req.params.name);
        if (!fs.existsSync(path.join(projectDir, "project.json"))) {
          return reply.code(404).send({ error: "Project not found" });
        }
        let narrationPath = req.body.narration_path ?? null;
        if (!narrationPath) {
          const registry = readNarrationRegistry(projectDir);
          if (registry.activeRecordingId) {
            const active = registry.recordings.find((recording) => recording.id === registry.activeRecordingId)
              ?? registry.generated.find((recording) => recording.id === registry.activeRecordingId);
            if (active) narrationPath = active.storedPath;
          }
        }
        let mixedAudioPath: string | null = narrationPath;
        if (narrationPath) {
          const config = readAudioMixConfig(projectDir);
          const mix = renderAudioMix(projectDir, config, narrationPath, false);
          if (!mix.ok) return reply.code(422).send({ error: "Audio mix failed", result: mix });
          mixedAudioPath = mix.outputPath;
        }
        const result = assembleScenes(projectDir, req.body.scenes ?? [], mixedAudioPath);
        if (!result.ok) return reply.code(422).send({ error: "Render validation failed", result });
        return { result };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.get<{ Params: { name: string } }>("/api/projects/:name/script/analysis", async (req, reply) => {
    const p = path.join(projectsRoot, req.params.name, "script", "script.md");
    if (!fs.existsSync(p)) return reply.code(404).send({ error: "Script not found" });
    let runtimeTarget = 25;
    try {
      runtimeTarget = readProject(projectsRoot, req.params.name).runtime_target_minutes;
    } catch {
      // keep default
    }
    const analysis = analyzeScript(fs.readFileSync(p, "utf8"), runtimeTarget);
    return { analysis };
  });

  app.get<{ Params: { name: string } }>("/api/projects/:name/factcheck", async (req, reply) => {
    const p = path.join(projectsRoot, req.params.name, "script", "factcheck.json");
    if (!fs.existsSync(p)) return reply.code(404).send({ error: "Factcheck file not found" });
    return JSON.parse(fs.readFileSync(p, "utf8"));
  });

  app.put<{ Params: { name: string } }>("/api/projects/:name/factcheck", async (req, reply) => {
    const p = path.join(projectsRoot, req.params.name, "script", "factcheck.json");
    if (!fs.existsSync(path.dirname(p))) return reply.code(404).send({ error: "Project not found" });
    const body = req.body ?? { claims: [] };
    fs.writeFileSync(p, JSON.stringify(body, null, 2) + "\n", "utf8");
    return { ok: true };
  });

  return app;
}

if (require.main === module) {
  const app = buildApp();
  app.listen({ port: PORT, host: HOST }, (err) => {
    if (err) {
      app.log.error(err);
      process.exit(1);
    }
    console.log(`DocuForge API listening on http://${HOST}:${PORT}`);
  });
}
