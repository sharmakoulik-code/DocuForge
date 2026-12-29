import { useCallback, useEffect, useState } from "react";
import { api, type Analysis, type Claim, type Project } from "./api";

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [markdown, setMarkdown] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [status, setStatus] = useState("Loading…");
  const [newName, setNewName] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [scriptPath, setScriptPath] = useState("");
  const [narrationPath, setNarrationPath] = useState("");
  const [kokoroCommand, setKokoroCommand] = useState("");
  const [kokoroVoice, setKokoroVoice] = useState("default");
  const [kokoroStatus, setKokoroStatus] = useState("Not configured");
  const [kokoroText, setKokoroText] = useState("");
  const [audioPath, setAudioPath] = useState("");
  const [audioStatus, setAudioStatus] = useState("No audio mix analyzed");
  const [masterGain, setMasterGain] = useState(0);
  const [duckingEnabled, setDuckingEnabled] = useState(true);

  const refreshProjects = useCallback(async () => {
    try {
      const { projects: ps } = await api.listProjects();
      setProjects(ps);
      if (ps.length > 0 && !selected) setSelected(ps[0].name);
    } catch (e) {
      setStatus(`API error: ${(e as Error).message}. Is the API running? (npm run dev:api)`);
    }
  }, [selected]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    if (!selected) return;
    (async () => {
      try {
        const [{ markdown: md }, { analysis: an }, fc] = await Promise.all([
          api.getScript(selected),
          api.getAnalysis(selected),
          api.getFactcheck(selected),
        ]);
        setMarkdown(md);
        setAnalysis(an);
        setClaims(fc.claims ?? []);
        const narration = await api.getNarration(selected);
        const status = narration.kokoro as { installed: boolean; reason: string };
        setKokoroStatus(status.installed ? "Kokoro available" : status.reason);
        const audio = await api.getAudio(selected);
        const config = audio.config as {
          masterGainDb: number;
          ducking: { mode: "narration-envelope" | "off"; enabled: boolean };
        };
        setMasterGain(config.masterGainDb);
        setDuckingEnabled(config.ducking.enabled);
        setStatus("Ready");
      } catch (e) {
        setStatus(`Error loading project: ${(e as Error).message}`);
      }
    })();
  }, [selected]);

  // Live word count + runtime estimate (client-side, 150 wpm planning figure).
  const liveWords = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
  const liveMinutes = liveWords / 150;

  async function save() {
    if (!selected) return;
    try {
      setStatus("Saving…");
      await api.saveScript(selected, markdown);
      const { analysis: an } = await api.getAnalysis(selected);
      setAnalysis(an);
      setStatus("Saved");
    } catch (e) {
      setStatus(`Save failed: ${(e as Error).message}`);
    }
  }

  async function create() {
    if (!newName.trim()) return;
    try {
      setStatus("Creating…");
      await api.createProject({ name: newName.trim(), title: newTitle.trim() || undefined });
      setNewName("");
      setNewTitle("");
      await refreshProjects();
      setSelected(newName.trim());
      setStatus("Created");
    } catch (e) {
      setStatus(`Create failed: ${(e as Error).message}`);
    }
  }

  async function addClaim() {
    const id = `c${Date.now()}`;
    const next: Claim[] = [...claims, { id, claim: "", source: "", status: "unverified", chapter: null }];
    setClaims(next);
    if (selected) await api.saveFactcheck(selected, next);
  }

  async function updateClaim(id: string, patch: Partial<Claim>) {
    const next = claims.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setClaims(next);
    if (selected) await api.saveFactcheck(selected, next);
  }

  async function removeClaim(id: string) {
    const next = claims.filter((c) => c.id !== id);
    setClaims(next);
    if (selected) await api.saveFactcheck(selected, next);
  }

  async function importScript() {
    if (!selected || !scriptPath.trim()) return;
    try {
      setStatus("Importing script…");
      await api.importScript(selected, scriptPath.trim());
      const [{ markdown: md }, { analysis: an }] = await Promise.all([
        api.getScript(selected),
        api.getAnalysis(selected),
      ]);
      setMarkdown(md);
      setAnalysis(an);
      setStatus("Script imported");
    } catch (e) {
      setStatus(`Script import failed: ${(e as Error).message}`);
    }
  }

  async function importNarration() {
    if (!selected || !narrationPath.trim()) return;
    try {
      setStatus("Importing narration…");
      await api.importNarration(selected, narrationPath.trim());
      setStatus("Narration imported");
    } catch (e) {
      setStatus(`Narration import failed: ${(e as Error).message}`);
    }
  }

  async function buildStoryboard() {
    if (!selected) return;
    try {
      setStatus("Building storyboard…");
      await api.buildStoryboard(selected);
      setStatus("Storyboard saved");
    } catch (e) {
      setStatus(`Storyboard failed: ${(e as Error).message}`);
    }
  }

  async function configureKokoro() {
    if (!selected) return;
    try {
      setStatus("Saving Kokoro configuration…");
      const result = await api.configureKokoro(selected, {
        command: kokoroCommand.trim() || null,
        voiceId: kokoroVoice.trim() || "default",
        speed: 1,
      });
      const status = result.status as { installed: boolean; reason: string };
      setKokoroStatus(status.installed ? "Kokoro available" : status.reason);
      setStatus("Kokoro configuration saved");
    } catch (e) {
      setStatus(`Kokoro configuration failed: ${(e as Error).message}`);
    }
  }

  async function generateKokoro() {
    if (!selected || !kokoroText.trim()) return;
    try {
      setStatus("Generating Kokoro narration…");
      const result = await api.generateKokoro(selected, {
        text: kokoroText,
        scope: "paragraph",
        scopeId: `p-${Date.now()}`,
      });
      setStatus(`Kokoro narration generated: ${result.durationSeconds.toFixed(3)} seconds`);
    } catch (e) {
      setStatus(`Kokoro generation failed: ${(e as Error).message}`);
    }
  }

  async function importAudio() {
    if (!selected || !audioPath.trim()) return;
    try {
      setStatus("Importing audio…");
      const result = await api.importAudio(selected, audioPath.trim());
      const current = await api.getAudio(selected);
      const config = current.config as {
        sampleRate: number;
        tracks: Array<Record<string, unknown>>;
        masterGainDb: number;
        ducking: Record<string, unknown>;
      };
      config.tracks.push({
        id: `track-${Date.now()}`,
        name: "Imported audio",
        type: "music",
        sourcePath: result.storedPath,
        timelineStartSample: 0,
        sourceInSample: 0,
        durationSamples: null,
        gainDb: -18,
        pan: 0,
        muted: false,
        solo: false,
        chapterId: null,
        sceneId: null,
        fadeInSamples: 4800,
        fadeOutSamples: 4800,
        crossfadeAfterSamples: 0,
        automation: [],
      });
      await api.saveAudio(selected, config);
      setAudioStatus(`Imported: ${result.storedPath}`);
      setStatus("Audio source imported");
    } catch (e) {
      setStatus(`Audio import failed: ${(e as Error).message}`);
    }
  }

  async function previewMix() {
    if (!selected) return;
    try {
      setStatus("Rendering audio preview…");
      const result = await api.mixAudio(selected, true);
      setAudioStatus(`Preview rendered. ${JSON.stringify(result.analysis)}`);
      setStatus("Audio preview rendered");
    } catch (e) {
      setStatus(`Audio preview failed: ${(e as Error).message}`);
    }
  }

  async function renderMix() {
    if (!selected) return;
    try {
      setStatus("Rendering final audio mix…");
      const result = await api.mixAudio(selected, false);
      setAudioStatus(`Final mix rendered. ${JSON.stringify(result.analysis)}`);
      setStatus("Final audio mix rendered");
    } catch (e) {
      setStatus(`Final audio mix failed: ${(e as Error).message}`);
    }
  }

  async function saveAudioSettings() {
    if (!selected) return;
    try {
      const current = await api.getAudio(selected);
      const config = current.config as {
        sampleRate: number;
        tracks: Array<Record<string, unknown>>;
        masterGainDb: number;
        ducking: Record<string, unknown>;
      };
      config.masterGainDb = masterGain;
      config.ducking = { ...config.ducking, mode: duckingEnabled ? "narration-envelope" : "off", enabled: duckingEnabled };
      await api.saveAudio(selected, config);
      setStatus("Audio settings saved");
    } catch (e) {
      setStatus(`Audio settings failed: ${(e as Error).message}`);
    }
  }

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 1200, margin: "0 auto", padding: 16 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h1>DocuForge</h1>
        <span style={{ color: "#666" }}>{status}</span>
      </header>
      <p style={{ color: "#555", marginTop: -8 }}>
        Local-first documentary production. The script is authoritative — AI may only propose accept/reject diffs.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          {projects.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name} — {p.title}
            </option>
          ))}
        </select>
        <input placeholder="new-project-name" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <input placeholder="Title (optional)" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
        <button onClick={create}>New project</button>
        <button onClick={save} disabled={!selected}>
          Save script
        </button>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <input
          aria-label="Script file path"
          placeholder="C:\\path\\script.md or script.txt"
          value={scriptPath}
          onChange={(e) => setScriptPath(e.target.value)}
        />
        <button onClick={() => void importScript()} disabled={!selected}>Import script</button>
        <input
          aria-label="Narration file path"
          placeholder="C:\\path\\narration.wav"
          value={narrationPath}
          onChange={(e) => setNarrationPath(e.target.value)}
        />
        <button onClick={() => void importNarration()} disabled={!selected}>Import narration</button>
        <button onClick={() => void buildStoryboard()} disabled={!selected}>Build storyboard</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
        <div>
          <h2>Kokoro narration</h2>
          <p style={{ color: "#555" }}>{kokoroStatus}</p>
          <input
            aria-label="Kokoro command"
            placeholder="Optional Kokoro executable or script path"
            value={kokoroCommand}
            onChange={(e) => setKokoroCommand(e.target.value)}
            style={{ width: "100%", marginBottom: 4 }}
          />
          <input
            aria-label="Kokoro voice"
            placeholder="Voice ID"
            value={kokoroVoice}
            onChange={(e) => setKokoroVoice(e.target.value)}
            style={{ width: "100%", marginBottom: 4 }}
          />
          <button onClick={() => void configureKokoro()} disabled={!selected}>Save Kokoro config</button>
        </div>
        <div>
          <textarea
            aria-label="Kokoro narration text"
            placeholder="Narration text for Kokoro paragraph generation"
            value={kokoroText}
            onChange={(e) => setKokoroText(e.target.value)}
            rows={5}
            style={{ width: "100%", marginBottom: 4 }}
          />
          <button onClick={() => void generateKokoro()} disabled={!selected || !kokoroText.trim()}>
            Generate Kokoro paragraph
          </button>
        </div>
      </div>
      <div style={{ border: "1px solid #333", padding: 12, marginBottom: 12 }}>
        <h2>Audio production</h2>
        <p style={{ color: "#555" }}>{audioStatus}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            aria-label="Audio source path"
            placeholder="C:\\path\\music.wav"
            value={audioPath}
            onChange={(e) => setAudioPath(e.target.value)}
            style={{ minWidth: 280 }}
          />
          <button onClick={() => void importAudio()} disabled={!selected}>Import music/SFX</button>
          <button onClick={() => void previewMix()} disabled={!selected}>Preview audio mix</button>
          <button onClick={() => void renderMix()} disabled={!selected}>Render final audio mix</button>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
          <label>
            Master gain (dB)
            <input
              type="number"
              min={-60}
              max={60}
              value={masterGain}
              onChange={(e) => setMasterGain(Number(e.target.value))}
              style={{ marginLeft: 8, width: 80 }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={duckingEnabled}
              onChange={(e) => setDuckingEnabled(e.target.checked)}
            />{" "}
            Narration-duration ducking envelope
          </label>
          <button onClick={() => void saveAudioSettings()} disabled={!selected}>Save audio settings</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: 16 }}>
        <div>
          <h2>Script editor</h2>
          <p style={{ color: "#555" }}>
            Markdown with <code>## Chapter N: title</code> headings. Live: {liveWords} words ≈ {liveMinutes.toFixed(1)} min
            (150 wpm planning figure only).
          </p>
          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            rows={24}
            style={{ width: "100%", fontFamily: "monospace", fontSize: 14 }}
            placeholder="# Title&#10;&#10;## Chapter 1: Introduction&#10;&#10;Write narration here…"
          />
        </div>

        <div>
          <h2>Chapter outline</h2>
          {analysis ? (
            <>
              <p>
                <strong>{analysis.totalWords}</strong> words ≈ <strong>{analysis.estimatedRuntime}</strong> (target{" "}
                {analysis.runtimeTargetMinutes} min)
              </p>
              <ol>
                {analysis.chapters.map((c) => (
                  <li key={c.number}>
                    {c.title} <span style={{ color: "#777" }}>({c.wordCount}w, {c.estimatedRuntime})</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p>No analysis yet.</p>
          )}

          <h2>Sources / claims</h2>
          <p style={{ color: "#555" }}>Link each claim to a source. No fabrication — every fact needs a source.</p>
          {claims.map((c) => (
            <div key={c.id} style={{ border: "1px solid #ddd", padding: 8, marginBottom: 8 }}>
              <input
                placeholder="Claim"
                value={c.claim}
                onChange={(e) => void updateClaim(c.id, { claim: e.target.value })}
                style={{ width: "100%", marginBottom: 4 }}
              />
              <input
                placeholder="Source (URL / citation)"
                value={c.source}
                onChange={(e) => void updateClaim(c.id, { source: e.target.value })}
                style={{ width: "100%", marginBottom: 4 }}
              />
              <select
                value={c.status}
                onChange={(e) => void updateClaim(c.id, { status: e.target.value as Claim["status"] })}
              >
                <option value="unverified">unverified</option>
                <option value="verified">verified</option>
                <option value="disputed">disputed</option>
              </select>{" "}
              <button onClick={() => void removeClaim(c.id)}>Remove</button>
            </div>
          ))}
          <button onClick={() => void addClaim()}>Add claim</button>
        </div>
      </div>
    </div>
  );
}
