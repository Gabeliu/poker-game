"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import { Music, Play, RotateCcw, Spade } from "lucide-react";
import { PokerTable } from "@/components/poker/PokerTable";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { HAND_TITLES } from "@/lib/tableMotion";
import { CHARACTERS, type CharacterId } from "@/lib/characters";
import { ABILITY_MODES, type AbilityMode } from "@/lib/presentationPrefs";
import { audioManager } from "@/audio/AudioManager";
import type { MusicMood } from "@/audio/music";
import { useAudioSettings } from "@/hooks/useAudioSettings";
import { preview, scenes, type Scene } from "./fixtures";
import { SEQUENCES, type SequenceId } from "./scenario";
import type { FrameConfig } from "./frame/StudioFrame";
import "./playground.css";

const noop = () => {};
const NAMES = ["You", "Clover", "Scout", "Mako", "Juno", "Rook", "Vega", "Bix"];
const VIEWPORTS = {
  fit: { label: "Fit window", w: 0, h: 0 },
  laptop: { label: "Laptop 1366×768", w: 1366, h: 768 },
  desktop: { label: "Desktop 1920×1080", w: 1920, h: 1080 },
  narrow: { label: "Narrow 1024×700", w: 1024, h: 700 },
  tablet: { label: "Tablet 820×1180", w: 820, h: 1180 },
  phone: { label: "Phone 390×844", w: 390, h: 844 },
  landscape: { label: "Phone landscape 844×390", w: 844, h: 390 },
} as const;
type ViewportId = keyof typeof VIEWPORTS;
const MODES = ABILITY_MODES.map((m) => m.id);
const modeLabel = (id: AbilityMode) => ABILITY_MODES.find((m) => m.id === id)?.label ?? id;

interface CharacterSettings extends Omit<FrameConfig, "audio"> {
  viewport: ViewportId;
  compare: boolean;
}

/** A frame drawn at a real device size, scaled down to fit its cell. */
function DeviceFrame({ config, viewport, label }: { config: FrameConfig; viewport: ViewportId; label?: string }) {
  const cell = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = cell.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const vp = VIEWPORTS[viewport];
  const w = vp.w || box.w;
  const h = vp.h || box.h;
  const scale = vp.w ? Math.min(box.w / w, box.h / h, 1) : 1;
  const src = `/motion/frame#${encodeURIComponent(JSON.stringify(config))}`;
  return (
    <div className="studio-cell" ref={cell}>
      {label && <span className="studio-cell-label">{label}</span>}
      {box.w > 0 && (
        <div className="studio-device" style={{ width: w * scale, height: h * scale } as CSSProperties}>
          <iframe
            title={label ?? "Table"}
            src={src}
            style={{ width: w, height: h, transform: `scale(${scale})` }}
          />
        </div>
      )}
      {vp.w > 0 && <span className="studio-cell-size">{vp.w}×{vp.h} · {Math.round(scale * 100)}%</span>}
    </div>
  );
}

function CharacterBench() {
  const [s, setS] = useState<CharacterSettings>({
    players: 8, actor: 3, sequence: "raise", character: "ace", run: 1,
    mode: "full", variant: "auto", timeScale: 1, reducedMotion: false, viewport: "laptop", compare: false,
  });
  const play = (changes: Partial<CharacterSettings> = {}) => setS((x) => ({ ...x, ...changes, run: x.run + 1 }));
  const { viewport, compare, ...base } = s;

  return (
    <>
      <div className="studio-controls">
        <label>Regular
          <select value={s.character} onChange={(e) => play({ character: e.target.value as CharacterId | "mixed" })}>
            {CHARACTERS.map((c) => <option key={c.id} value={c.id} disabled={!c.ready}>{c.name}{c.ready ? "" : " · in the studio"}</option>)}
            <option value="mixed">Every finished Regular, in turn</option>
          </select>
        </label>
        <label>Sequence
          <select value={s.sequence} onChange={(e) => play({ sequence: e.target.value as SequenceId })}>
            {Object.entries(SEQUENCES).map(([id, q]) => <option key={id} value={id}>{q.label}</option>)}
          </select>
        </label>
        <label>Players · {s.players}
          <input type="range" min={2} max={8} value={s.players} onChange={(e) => play({ players: Number(e.target.value), actor: Math.min(s.actor, Number(e.target.value) - 1) })} />
        </label>
        <label>First to act
          <select value={s.actor} onChange={(e) => play({ actor: Number(e.target.value) })}>
            {NAMES.slice(0, s.players).map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label>Animations
          <select value={s.mode} disabled={compare} onChange={(e) => play({ mode: e.target.value as AbilityMode })}>
            {MODES.map((m) => <option key={m} value={m}>{modeLabel(m)}</option>)}
          </select>
        </label>
        <label>Size
          <select value={s.variant} onChange={(e) => play({ variant: e.target.value as FrameConfig["variant"] })}>
            <option value="auto">Auto (adaptive)</option><option value="full">Full</option><option value="lite">Lite</option><option value="stamp">Stamp</option>
          </select>
        </label>
        <label>Length · {s.timeScale}×
          <input type="range" min={0.5} max={3} step={0.25} value={s.timeScale} onChange={(e) => play({ timeScale: Number(e.target.value) })} />
        </label>
        <label>Viewport
          <select value={viewport} onChange={(e) => play({ viewport: e.target.value as ViewportId })}>
            {Object.entries(VIEWPORTS).map(([id, v]) => <option key={id} value={id}>{v.label}</option>)}
          </select>
        </label>
        <label className="studio-check"><input type="checkbox" checked={s.reducedMotion} onChange={(e) => play({ reducedMotion: e.target.checked })} />Reduced motion</label>
        <label className="studio-check"><input type="checkbox" checked={compare} onChange={(e) => play({ compare: e.target.checked })} />Compare all four modes</label>
        <button type="button" className="replay" onClick={() => play()}><RotateCcw size={16} />Replay</button>
      </div>
      <div className={compare ? "studio-grid" : "studio-single"}>
        {compare
          ? MODES.map((mode, i) => (
              <DeviceFrame key={mode} viewport={viewport} label={modeLabel(mode)}
                config={{ ...base, mode, audio: i === 0 }} />
            ))
          : <DeviceFrame viewport={viewport} config={{ ...base, audio: true }} />}
      </div>
    </>
  );
}

/** Music and stingers, heard on their own and over each other. */
function AudioBench() {
  const settings = useAudioSettings();
  const [mood, setMood] = useState<MusicMood | null>(null);
  useEffect(() => {
    audioManager.attachUnlockListeners();
    audioManager.preloadCharacters(CHARACTERS.filter((c) => c.ready).map((c) => c.id));
  }, []);
  useEffect(() => {
    audioManager.setMood(mood, "overlay");
    return () => audioManager.setMood(null, "overlay");
  }, [mood]);
  const now = audioManager.nowPlaying();
  return (
    <div className="studio-audio">
      <span><Music size={16} /> Band</span>
      {(["home", "select", "table"] as const).map((m) => (
        <button type="button" key={m} aria-pressed={mood === m} onClick={() => setMood(mood === m ? null : m)}>{m}</button>
      ))}
      <em>{now ? `${now.title} — ${now.artist}` : settings.musicEnabled ? "silent" : "music off in Sound settings"}</em>
      <span className="studio-audio-gap" />
      {CHARACTERS.filter((c) => c.ready).map((c) => (
        <span key={c.id} className="studio-stingers" style={{ "--c": c.color } as CSSProperties}>
          {c.name}
          {(["select", "skill", "ultimate", "win"] as const).map((k) => (
            <button type="button" key={k} onClick={() => audioManager.playStinger(c.id, k)}><Play size={12} />{k}</button>
          ))}
        </span>
      ))}
      <button type="button" onClick={() => audioManager.playConfirm()}><Play size={12} />confirm</button>
      <span className="studio-audio-gap" />
      {(["allin-showdown", "runit-once", "runit-twice", "run-two"] as const).map((name) => (
        <button type="button" key={name} onClick={() => audioManager.play(name)}><Play size={12} />{name}</button>
      ))}
    </div>
  );
}

interface SceneSettings {
  scene: Scene;
  actor: number;
  rank: number;
  variant: string;
  character: CharacterId | "";
  rate: number;
  replay: number;
}

function Take({ scene, actor, rank, rate, character }: SceneSettings) {
  const [frames] = useState(() => preview(scene, rank, actor).map((view) => ({
    ...view,
    players: view.players.map((p) => ({ ...p, character: character || null })),
  })));
  const [played, setPlayed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = setTimeout(() => setPlayed(true), 160);
    return () => clearTimeout(id);
  }, []);
  useLayoutEffect(() => {
    if (!played) return;
    for (const animation of ref.current?.getAnimations({ subtree: true }) ?? []) {
      animation.playbackRate = rate;
    }
  }, [played, rate]);

  return (
    // Inside the game's own frame class, so the preview wears the live look.
    <div className="game-client motion-client">
      <DocumentFlag name="game" />
      <div ref={ref} className="table-stage">
        <div className="stage-decor" aria-hidden><b /><b /><b /><b /><i /><i /></div>
        <PokerTable room={frames[Number(played)]} isHost={false}
          onRemovePlayer={noop} onSit={noop} onStartHand={noop} />
      </div>
    </div>
  );
}

function SceneBench() {
  const [settings, setSettings] = useState<SceneSettings>({
    scene: "Showdown", actor: 0, rank: 6, variant: "Flick", character: "ace", rate: 1, replay: 1,
  });
  const reduced = useReducedMotion();
  function play(changes: Partial<SceneSettings> = {}) {
    setSettings((s) => ({ ...s, ...changes, replay: s.replay + 1 }));
  }
  return (
    <div className="studio-scenes" data-variant={settings.variant}>
      <nav aria-label="Animations">
        {scenes.map((scene) => (
          <button type="button" key={scene} aria-pressed={settings.scene === scene} onClick={() => play({ scene })}>{scene}</button>
        ))}
        <button type="button" className="replay" onClick={() => play()}><RotateCcw size={16} />Replay</button>
      </nav>
      <Take key={settings.replay} {...settings} />
      <footer>
        <label>Style
          <select value={settings.variant} onChange={(e) => play({ variant: e.target.value })}>
            <option>Flick</option><option>Glide</option>
          </select>
        </label>
        <label>Player
          <select value={settings.actor} onChange={(e) => play({ actor: Number(e.target.value) })}>
            {NAMES.slice(0, 3).map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
        <label>Regular
          <select value={settings.character} onChange={(e) => play({ character: e.target.value as CharacterId | "" })}>
            <option value="">None</option>
            {CHARACTERS.filter((c) => c.ready).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Winning hand
          <select value={settings.rank} onChange={(e) => play({ scene: "Showdown", rank: Number(e.target.value) })}>
            {HAND_TITLES.map((title, i) => <option key={title} value={i}>{i === 8 ? "Royal flush" : title}</option>)}
          </select>
        </label>
        <label>Speed · {settings.rate}×
          <input type="range" min=".25" max="2" step=".25" value={settings.rate}
            onChange={(e) => play({ rate: Number(e.target.value) })} />
        </label>
        {reduced && <span>Reduced motion is on</span>}
      </footer>
    </div>
  );
}

/** Dev-only. Everything here drives the production components. */
export function Playground() {
  const [tab, setTab] = useState<"characters" | "table">("characters");
  const tabs = useMemo(() => [["characters", "Regulars"], ["table", "Table motion"]] as const, []);
  return (
    <main className="motion-lab">
      <header>
        <h1><Spade size={22} fill="currentColor" />Motion Studio</h1>
        <div className="studio-tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      </header>
      {tab === "characters" ? <><CharacterBench /><AudioBench /></> : <SceneBench />}
    </main>
  );
}
