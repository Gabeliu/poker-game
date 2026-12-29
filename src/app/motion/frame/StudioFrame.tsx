"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { RoomControls } from "@/components/poker/RoomControls";
import { PokerTable } from "@/components/poker/PokerTable";
import { ActionDock } from "@/components/poker/ActionDock";
import { AppShell } from "@/components/poker/AppShell";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { HandHistoryPanel } from "@/components/poker/HandHistoryPanel";
import { PlayerListPanel } from "@/components/poker/PlayerListPanel";
import { ChatPanel } from "@/components/poker/ChatPanel";
import { StudioContext, type StudioOverrides } from "@/components/poker/studioOverrides";
import type { AbilityMode } from "@/lib/presentationPrefs";
import type { AbilityVariant } from "@/lib/abilityDirector";
import { buildScenario, type ScenarioInput } from "../scenario";

export interface FrameConfig extends ScenarioInput {
  mode: AbilityMode;
  variant: AbilityVariant | "auto";
  timeScale: number;
  reducedMotion: boolean;
  audio: boolean;
}

const ok = async () => ({ ok: true as const });
const noop = () => {};

/** The hash and when it was set: a new hash is a new run, on a real clock
 * (turn timers count down against it). */
let run = { hash: "", at: 0 };
function currentRun() {
  if (run.hash !== window.location.hash) run = { hash: window.location.hash, at: Date.now() };
  return run;
}
function onHashChange(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const NO_RUN = { hash: "", at: 0 };

function parseConfig(hash: string): FrameConfig | null {
  try {
    const raw = decodeURIComponent(hash.slice(1));
    return raw ? (JSON.parse(raw) as FrameConfig) : null;
  } catch {
    return null;
  }
}

/**
 * One table, laid out exactly as the real table page (header, side panels,
 * stage, action dock — all the production components), playing a Studio
 * scenario through the production TableMotion. Configured by the URL hash,
 * so the Studio can resize it as an iframe and Playwright can open it
 * directly; a new hash replays.
 */
export function StudioFrame() {
  const { hash, at } = useSyncExternalStore(onHashChange, currentRun, () => NO_RUN);
  const config = useMemo(() => parseConfig(hash), [hash]);
  const frames = useMemo(() => (config ? buildScenario(config, at) : []), [config, at]);
  const [progress, setProgress] = useState({ at: 0, step: 0 });
  const step = progress.at === at ? progress.step : 0;

  // Each view arrives after its gap, as broadcasts would.
  useEffect(() => {
    if (step + 1 >= frames.length) {
      if (frames.length) document.documentElement.dataset.studioDone = String(at);
      return;
    }
    delete document.documentElement.dataset.studioDone;
    // The first view only seeds the table; the action starts a beat later.
    const id = setTimeout(() => setProgress({ at, step: step + 1 }), step === 0 ? 700 : frames[step + 1].gap);
    return () => clearTimeout(id);
  }, [step, frames, at]);

  const overrides = useMemo<StudioOverrides>(() => config ? {
    mode: config.mode,
    reducedMotion: config.reducedMotion,
    variant: config.variant === "auto" ? undefined : config.variant,
    timeScale: config.timeScale === 1 ? undefined : config.timeScale,
    audio: config.audio,
  } : {}, [config]);

  const room = frames[Math.min(step, frames.length - 1)]?.view;
  if (!room) return <main className="ambient-page-bg game-page" />;
  return (
    <StudioContext.Provider value={overrides}>
      <main className="ambient-page-bg game-page" data-studio-step={step} data-studio-steps={frames.length}>
        <div className="game-client">
          <DocumentFlag name="game" />
          <RoomControls
            room={room} isHost onResolveBuyIn={noop} onUpdateSettings={ok}
            onRemovePlayer={noop} onTransferOwnership={noop} onLeave={noop}
          />
          <AppShell
            left={<>
              <HandHistoryPanel entries={room.you.handHistory} />
              <PlayerListPanel players={room.players} meId={room.you.playerId} handInProgress />
            </>}
            right={<ChatPanel messages={room.chatMessages} meId={room.you.playerId} onSend={noop} players={room.players} />}
          >
            <div className="table-stage">
              <div className="stage-decor" aria-hidden><b /><b /><b /><b /><i /><i /></div>
              <PokerTable room={room} isHost onSit={noop} onStartHand={noop} />
            </div>
            <div data-keep-clear className={`action-area${room.hand.activePlayerId === room.you.playerId ? " action-area-my-turn" : ""}`}>
              <ActionDock
                room={room} isHost onAction={ok} onStartHand={noop} onSitOut={noop}
                onRequestBuyIn={ok} onChooseRunIt={ok}
              />
            </div>
          </AppShell>
        </div>
      </main>
    </StudioContext.Provider>
  );
}
