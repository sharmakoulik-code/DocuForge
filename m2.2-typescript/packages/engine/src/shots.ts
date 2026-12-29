import * as fs from "fs";
import * as path from "path";
import { analyzeScript } from "./script";
import { validateProjectName, readProject } from "./project";

export type VisualType = "title" | "kinetic_text" | "image" | "video" | "chart" | "timeline" | "map" | "quote" | "chapter_transition";

export interface ProductionShot {
  id: string;
  paragraphId: string;
  beatId: string;
  narrationSegmentId: string | null;
  visualAssetId: string | null;
  visualType: VisualType;
  text: string;
  durationSeconds: number | null;
  locked: boolean;
}

export interface ProductionGraph {
  paragraphs: Array<{ id: string; chapter: number; text: string }>;
  beats: Array<{ id: string; paragraphId: string; text: string }>;
  shots: ProductionShot[];
  narrationSegments: Array<{ id: string; paragraphId: string; recordingId: string | null }>;
  visualAssets: Array<{ id: string; path: string | null; type: VisualType }>;
}

export function buildProductionGraph(markdown: string, narrationDurationSeconds?: number): ProductionGraph {
  const analysis = analyzeScript(markdown);
  const paragraphs: ProductionGraph["paragraphs"] = [];
  const beats: ProductionGraph["beats"] = [];
  const shots: ProductionShot[] = [];
  const narrationSegments: ProductionGraph["narrationSegments"] = [];
  const visualAssets: ProductionGraph["visualAssets"] = [];
  let number = 1;
  for (const chapter of analysis.chapters) {
    for (const text of chapter.body.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean)) {
      const paragraphId = `p-${number}`;
      const beatId = `b-${number}`;
      const segmentId = `n-${number}`;
      paragraphs.push({ id: paragraphId, chapter: chapter.number, text });
      beats.push({ id: beatId, paragraphId, text });
      narrationSegments.push({ id: segmentId, paragraphId, recordingId: null });
      shots.push({
        id: `s-${number}`,
        paragraphId,
        beatId,
        narrationSegmentId: segmentId,
        visualAssetId: null,
        visualType: number === 1 ? "chapter_transition" : "kinetic_text",
        text,
        durationSeconds: narrationDurationSeconds && analysis.chapters.length === 1
          ? null
          : null,
        locked: false,
      });
      number++;
    }
  }
  return { paragraphs, beats, shots, narrationSegments, visualAssets };
}

export function saveProductionGraph(projectsRoot: string, projectName: string, graph: ProductionGraph): string {
  validateProjectName(projectName);
  readProject(projectsRoot, projectName);
  const output = path.join(projectsRoot, projectName, "shots", "shots.json");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(graph, null, 2) + "\n", "utf8");
  return output;
}
