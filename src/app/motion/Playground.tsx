"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { RotateCcw, Spade } from "lucide-react";
import { PokerTable } from "@/components/poker/PokerTable";
import { HAND_TITLES } from "@/lib/tableMotion";
import { preview, scenes, type Scene } from "./fixtures";
import "./playground.css";

const noop = () => {};

interface Settings {
  scene: Scene;
  local: boolean;
  rank: number;
  variant: string;
  rate: number;
  replay: number;
}

function Take({ scene, local, rank, rate }: Settings) {
  const [frames] = useState(() => preview(scene, rank, local));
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
      <div ref={ref} className="table-stage">
        <div className="stage-decor" aria-hidden><b /><b /><b /><b /><i /><i /></div>
        <PokerTable room={frames[Number(played)]} isHost={false}
          onRemovePlayer={noop} onSit={noop} onStartHand={noop} />
      </div>
    </div>
  );
}

export function Playground() {
  const [settings, setSettings] = useState<Settings>({
    scene: "Showdown", local: true, rank: 6, variant: "Flick", rate: 1, replay: 1,
  });
  const reduced = useReducedMotion();
  function play(changes: Partial<Settings> = {}) {
    setSettings(s => ({ ...s, ...changes, replay: s.replay + 1 }));
  }
  return (
    <main className="motion-lab" data-variant={settings.variant}>
      <header>
        <h1><Spade size={22} fill="currentColor"/>Motion Studio</h1>
        <button type="button" className="replay" onClick={() => play()}><RotateCcw size={16}/>Replay</button>
      </header>
      <nav aria-label="Animations">
        {scenes.map(scene => (
          <button type="button" key={scene} aria-pressed={settings.scene === scene} onClick={() => play({ scene })}>{scene}</button>
        ))}
      </nav>
      <Take key={settings.replay} {...settings} />
      <footer>
        <label>Style
          <select value={settings.variant} onChange={e => play({ variant: e.target.value })}>
            <option>Flick</option><option>Glide</option>
          </select>
        </label>
        <label>Player
          <select value={String(settings.local)} onChange={e => play({ local: e.target.value === "true" })}>
            <option value="true">You</option><option value="false">Clover</option>
          </select>
        </label>
        <label>Winning hand
          <select value={settings.rank} onChange={e => play({ scene: "Showdown", rank: Number(e.target.value) })}>
            {HAND_TITLES.map((title, i) => <option key={title} value={i}>{i === 8 ? "Royal flush" : title}</option>)}
          </select>
        </label>
        <label>Speed · {settings.rate}×
          <input type="range" min=".25" max="2" step=".25" value={settings.rate}
            onChange={e => play({ rate: Number(e.target.value) })} />
        </label>
        {reduced && <span>Reduced motion is on</span>}
      </footer>
    </main>
  );
}
