"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { DEFAULT_SETUP, noteOf, tidySetup, type AcademyProfile, type AcademySetup, type CoachStudy, type Decided, type Leak, type Practice, type SessionSummary, type Verdict } from "@/lib/academy";
import { activeLang } from "@/lib/i18n";
import { translateMessage } from "@/lib/i18n/messages";
import { getSocket } from "@/lib/socketClient";
import type { ClientRoomView } from "@/lib/types";
import { getVipPass, vipOf } from "@/lib/vip";
import type { FromCoach, ToCoach } from "@/components/poker/academy/coach.worker";

/** What the coach has had to say at this table, and what's being looked at. */
interface AcademyState {
  coach: "off" | "loading" | "ready" | "failed";
  /** By decision; null: it couldn't be worked out. */
  verdicts: Record<string, Verdict | null>;
  /** A hint: the decision still to be made, taken apart. */
  hint: { id: string; study: CoachStudy | null; settled: boolean } | null;
  /** The decision the analysis is open on; null: the latest. */
  looking: string | null;
  /** The analysis, over the table where there's no side panel for it. */
  sheet: boolean;
}
const NOTHING: AcademyState = { coach: "off", verdicts: {}, hint: null, looking: null, sheet: false };
export const useAcademyStore = create<AcademyState>(() => NOTHING);

type Done = { ok: true } | { ok: false; error: string };
const say = <T extends { ok: boolean; error?: string }>(res: T): T => (res.ok || !res.error ? res : { ...res, error: translateMessage(res.error, activeLang()) });

/** The one worker, for as long as there's a table to coach. */
let worker: Worker | null = null;
const tell = (message: ToCoach) => worker?.postMessage(message);

/** What the player can ask of the table. */
export const academy = {
  go: (roomId: string) => ask<Done>((done) => getSocket().emit("academy:go", { roomId }, done)),
  pause: (roomId: string, on: boolean) => ask<Done>((done) => getSocket().emit("academy:pause", { roomId, on }, done)),
  next: (roomId: string, what: { practice?: Practice; trap?: Leak | null; kept?: string } = {}) => {
    useAcademyStore.setState({ looking: null, sheet: false });
    return ask<Done>((done) => getSocket().emit("academy:next", { roomId, ...what }, done));
  },
  retry: (roomId: string, turn: string) => {
    useAcademyStore.setState({ looking: null, sheet: false });
    return ask<Done>((done) => getSocket().emit("academy:retry", { roomId, turn }, done));
  },
  change: (roomId: string, setup: Partial<AcademySetup>) => ask<Done>((done) => getSocket().emit("academy:change", { roomId, setup }, done)),
  hint: (room: ClientRoomView) => {
    const turn = room.academy?.turn;
    if (!turn) return;
    useAcademyStore.setState({ hint: { id: turn.id, study: null, settled: false } });
    getSocket().emit("academy:hint", { roomId: room.id }, () => {});
    tell({ type: "look", id: turn.id });
  },
  summary: (roomId: string) => ask<{ ok: true; summary: SessionSummary & { saved: boolean } } | { ok: false; error: string }>((done) => getSocket().emit("academy:summary", { roomId }, done)),
  /** How they've been doing, before there's a table. */
  record: (displayName: string) => {
    const vip = vipOf(displayName);
    return ask<{ ok: true; profile: AcademyProfile } | { ok: false; error: string; code?: string }>((done) => getSocket().emit("academy:record", { displayName, vipPass: vip ? getVipPass(vip) : undefined }, done));
  },
  /** Fetches what the coach goes by, again if it didn't work. */
  wake: (roomId: string) => {
    useAcademyStore.setState({ coach: "loading" });
    getSocket().emit("academy:pass", { roomId }, (res) => {
      if (res.ok) tell({ type: "learn", from: location.origin, pass: res.pass.pass, edition: res.pass.edition });
      else useAcademyStore.setState({ coach: "failed" });
    });
  },
};

// ------------------------------------------------------------ kept on this device

/** The table last set, and the last one sat down at. */
const SETUP_KEY = "felt:academy-setup", TABLE_KEY = "felt:academy-table";
const kept = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: it's set up again next time.
  }
};
export function academySetup(): AcademySetup {
  try {
    return tidySetup(JSON.parse(kept(SETUP_KEY) ?? "null")) ?? DEFAULT_SETUP;
  } catch {
    return DEFAULT_SETUP;
  }
}
export const rememberSetup = (setup: AcademySetup): void => keep(SETUP_KEY, JSON.stringify(setup));
export const openAcademy = (): string | null => kept(TABLE_KEY);
export const rememberAcademy = (roomId: string): void => keep(TABLE_KEY, roomId);

function ask<T extends { ok: boolean; error?: string }>(send: (done: (res: T) => void) => void): Promise<T> {
  return new Promise((resolve) => send((res) => resolve(say(res))));
}

/** A slip, or worth stopping for: what "only my mistakes" stops on. */
export const isSlip = (v: Verdict | null | undefined): boolean => v?.grade === "mistake" || v?.grade === "major";

/** Runs the coach for a table at the Academy. For one component to use,
 * while the player's there. */
export function useCoach(room: ClientRoomView): void {
  const roomId = room.id, table = room.academy, playing = Boolean(table);

  useEffect(() => {
    if (!playing) return;
    useAcademyStore.setState({ ...NOTHING });
    asked.clear();
    finished = -1;
    try {
      worker = new Worker(new URL("../components/poker/academy/coach.worker.ts", import.meta.url), { type: "module" });
    } catch {
      useAcademyStore.setState({ coach: "failed" });
      return;
    }
    worker.onerror = () => useAcademyStore.setState({ coach: "failed" });
    worker.onmessage = ({ data }: MessageEvent<FromCoach>) => {
      if (data.type === "learned") useAcademyStore.setState({ coach: "ready" });
      else if (data.type === "stuck") useAcademyStore.setState({ coach: "failed" });
      else if (data.type === "study") useAcademyStore.setState((s) => (s.hint?.id === data.id ? { hint: { id: data.id, study: data.study, settled: data.settled } } : s));
      else {
        useAcademyStore.setState((s) => ({ verdicts: { ...s.verdicts, [data.id]: data.verdict } }));
        if (data.verdict) getSocket().emit("academy:note", { roomId, note: { ...noteOf(data.verdict), turn: data.id } }, () => {});
      }
    };
    academy.wake(roomId);
    return () => {
      worker?.terminate();
      worker = null;
      useAcademyStore.setState({ ...NOTHING });
    };
  }, [roomId, playing]);

  // Their turn: it starts thinking while they do.
  const turn = table?.turn;
  useEffect(() => {
    if (turn) tell({ type: "open", id: turn.id, spot: turn.spot });
    // (The spot of a decision never changes.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn?.id]);

  const decided = table?.decided;
  useEffect(() => {
    for (const d of decided ?? []) if (!asked.has(d.id)) {
      asked.add(d.id);
      tell({ type: "judge", ...d });
    }
  }, [decided]);

  // What the others did goes into what's known of them: hands dealt from the
  // start only, and once each.
  const over = table?.over, counts = Boolean(over && !table?.drill && !table?.again);
  useEffect(() => {
    if (!over || !counts || finished === over.spot.hand) return;
    finished = over.spot.hand;
    tell({ type: "finish", spot: over.spot });
  }, [over, counts]);

  // The others wait for as long as there's something to read.
  const last = decided?.at(-1), verdict = useAcademyStore((s) => (last ? s.verdicts[last.id] : undefined)), failed = useAcademyStore((s) => s.coach === "failed");
  const waiting = Boolean(table?.waiting), feedback = table?.setup.feedback;
  useEffect(() => {
    if (!waiting) return;
    if (failed || (feedback === "mistakes" && verdict !== undefined && !isSlip(verdict))) void academy.go(roomId);
  }, [waiting, feedback, verdict, failed, roomId]);
}
const asked = new Set<string>();
let finished = -1;

/** What can be shown of a hand's decisions by now: all of them, or none
 * until it's over when that's what they've asked for. */
export function shownDecisions(room: ClientRoomView): Decided[] {
  const { academy: table } = room;
  if (!table) return [];
  return table.setup.feedback === "after" && !table.over ? [] : table.decided;
}
