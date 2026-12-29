import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createProject } from "../packages/engine/src/project";
import { importScript } from "../packages/engine/src/script";
import { buildProductionGraph, saveProductionGraph } from "../packages/engine/src/shots";
import { compileMotionFilter, probeMedia } from "../packages/engine/src/motion";
import { renderMotionScene, validateRenderedMedia } from "../packages/engine/src/render";

let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "docuforge-m1-"));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("M1 foundation", () => {
  it("imports TXT and preserves a copy", () => {
    createProject("txt-film", { projectsRoot: tmpRoot });
    const source = path.join(tmpRoot, "source.txt");
    fs.writeFileSync(source, "A documentary paragraph.\n\nA second paragraph.", "utf8");
    const result = importScript(tmpRoot, "txt-film", source);
    expect(result.originalFormat).toBe("txt");
    expect(fs.readFileSync(path.join(tmpRoot, "txt-film", "script", "imported.txt"), "utf8")).toContain("second paragraph");
  });

  it("builds and saves the production graph", () => {
    createProject("graph-film", { projectsRoot: tmpRoot });
    const graph = buildProductionGraph("# Film\n\n## Chapter 1: Opening\n\nOne paragraph.");
    expect(graph.paragraphs).toHaveLength(1);
    expect(graph.beats).toHaveLength(1);
    expect(graph.shots).toHaveLength(1);
    expect(saveProductionGraph(tmpRoot, "graph-film", graph)).toContain("shots.json");
  });

  it("compiles mixed-documentary motion scenes", () => {
    const title = compileMotionFilter({ id: "title", type: "title", durationSeconds: 5, text: "Opening" });
    const quote = compileMotionFilter({ id: "quote", type: "quote", durationSeconds: 5, text: "A quote" });
    expect(title).toContain("1920x1080");
    expect(title).toContain("Opening");
    expect(quote).toContain("A quote");
  });

  it("renders and validates a 6-second H264/AAC scene", () => {
    const output = path.join(tmpRoot, "scene.mp4");
    const result = renderMotionScene(
      { id: "scene", type: "kinetic_text", durationSeconds: 6, text: "Measured narration timing" },
      output
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
    const validation = validateRenderedMedia(output);
    expect(validation.ok).toBe(true);
    expect(probeMedia(output).width).toBe(1920);
  });
});
