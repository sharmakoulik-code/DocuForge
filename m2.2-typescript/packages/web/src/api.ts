export interface Project {
  name: string;
  title: string;
  runtime_target_minutes: number;
  language: string;
  theme: string;
  strict_mode: boolean;
}

export interface Chapter {
  number: number;
  title: string;
  wordCount: number;
  estimatedRuntime: string;
}

export interface Analysis {
  title: string;
  chapters: Chapter[];
  totalWords: number;
  estimatedRuntime: string;
  runtimeTargetMinutes: number;
  withinTarget: boolean;
}

export interface Claim {
  id: string;
  claim: string;
  source: string;
  status: "verified" | "unverified" | "disputed";
  chapter: number | null;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status} ${res.statusText}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listProjects: () => req<{ projects: Project[] }>("/api/projects"),
  createProject: (body: { name: string; title?: string; runtime_target_minutes?: number; language?: string; theme?: string; strict_mode?: boolean }) =>
    req<{ project: Project }>("/api/projects", { method: "POST", body: JSON.stringify(body) }),
  getScript: (name: string) => req<{ markdown: string }>(`/api/projects/${encodeURIComponent(name)}/script`),
  saveScript: (name: string, markdown: string) =>
    req<{ ok: boolean }>(`/api/projects/${encodeURIComponent(name)}/script`, { method: "PUT", body: JSON.stringify({ markdown }) }),
  importScript: (name: string, sourcePath: string) =>
    req<{ sourcePath: string; markdownPath: string; originalFormat: string; bytes: number }>(`/api/projects/${encodeURIComponent(name)}/script/import`, { method: "POST", body: JSON.stringify({ source_path: sourcePath }) }),
  importNarration: (name: string, sourcePath: string) =>
    req<{ recording: unknown }>(`/api/projects/${encodeURIComponent(name)}/narration/import`, { method: "POST", body: JSON.stringify({ source_path: sourcePath }) }),
  buildStoryboard: (name: string) =>
    req<{ graph: unknown; output: string }>(`/api/projects/${encodeURIComponent(name)}/storyboard`, { method: "POST" }),
  getNarration: (name: string) =>
    req<{ registry: unknown; kokoro: unknown }>(`/api/projects/${encodeURIComponent(name)}/narration`),
  configureKokoro: (name: string, body: { command: string | null; voiceId: string; speed: number }) =>
    req<{ configPath: string; status: unknown }>(`/api/projects/${encodeURIComponent(name)}/narration/kokoro/config`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  generateKokoro: (name: string, body: { text: string; scope: "chapter" | "paragraph" | "sentence"; scopeId: string }) =>
    req<{ narration: unknown; outputPath: string; durationSeconds: number }>(`/api/projects/${encodeURIComponent(name)}/narration/kokoro/generate`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getAudio: (name: string) =>
    req<{ config: unknown }>(`/api/projects/${encodeURIComponent(name)}/audio`),
  saveAudio: (name: string, config: unknown) =>
    req<{ configPath: string; config: unknown }>(`/api/projects/${encodeURIComponent(name)}/audio`, {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  importAudio: (name: string, sourcePath: string) =>
    req<{ storedPath: string; originalPath: string; analysis: unknown }>(`/api/projects/${encodeURIComponent(name)}/audio/import`, {
      method: "POST",
      body: JSON.stringify({ source_path: sourcePath }),
    }),
  mixAudio: (name: string, preview: boolean) =>
    req<{ result: unknown; analysis: unknown }>(`/api/projects/${encodeURIComponent(name)}/audio/mix`, {
      method: "POST",
      body: JSON.stringify({ preview }),
    }),
  analyzeAudio: (name: string, sourcePath: string) =>
    req<{ analysis: unknown; waveform: unknown }>(`/api/projects/${encodeURIComponent(name)}/audio/analyze`, {
      method: "POST",
      body: JSON.stringify({ source_path: sourcePath }),
    }),
  getAnalysis: (name: string) =>
    req<{ analysis: Analysis }>(`/api/projects/${encodeURIComponent(name)}/script/analysis`),
  getFactcheck: (name: string) =>
    req<{ claims: Claim[] }>(`/api/projects/${encodeURIComponent(name)}/factcheck`),
  saveFactcheck: (name: string, claims: Claim[]) =>
    req<{ ok: boolean }>(`/api/projects/${encodeURIComponent(name)}/factcheck`, {
      method: "PUT",
      body: JSON.stringify({ claims }),
    }),
};
