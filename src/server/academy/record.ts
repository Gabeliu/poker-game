import {
  GRADES, LEAKS, SITUATIONS, addTo, emptyTally,
  type AcademyProfile, type DecisionNote, type Grade, type KeptSpot, type SessionNote,
} from "@/lib/academy";
import { upstash, type Pipeline } from "@/server/upstash";
import { seatsIn } from "./drills";

/**
 * How someone's doing at the Academy: every decision that counted, added up,
 * and the ones worth another go. Its own record, kept apart from the player
 * log, the club and the Back Room: nothing at any other table reads it.
 *
 * In Upstash when the server has one, otherwise in memory until it stops.
 * Reading it can fail and says so; writing goes on in the background, since
 * a hand never waits for it.
 */

const KEY = "felt:academy:";
export const BLOCK = 50;
const MAX_BLOCKS = 60, MAX_SESSIONS = 40, MAX_KEPT = 40;
/** Decisions come a few at a time, so a write waits for the next ones. */
const SAVE_AFTER_MS = 4_000;

export function emptyProfile(now = Date.now()): AcademyProfile {
  return {
    v: 1, since: now, updated: now, hands: 0, all: emptyTally(), grades: { excellent: 0, good: 0, acceptable: 0, mistake: 0, major: 0 },
    street: [0, 1, 2, 3].map(emptyTally), place: {}, hand: {}, situation: {}, leaks: {}, blocks: [], sessions: [], kept: [],
  };
}

// ------------------------------------------------------------ what's sent in

const PLACES = ["sb", "bb", "utg", "ep", "mp", "hj", "co", "btn"] as const;
const HANDS = ["two", "top", "pair", "draw", "air", "bigPair", "smallPair", "bigCards", "suitedAce", "suited", "rest"] as const;
const BASES = ["checked", "solved", "book", "crowd", "rough"] as const;
const MOVES = ["fold", "check", "call", "raise"] as const;

const number = (value: unknown, max: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(max, n)) * 1000) / 1000 : 0;
};
const among = <T extends string>(value: unknown, list: readonly T[]): T | null => (list.includes(value as T) ? (value as T) : null);

/** The coach works on the player's own device, so what it says is checked
 * for sense before it goes in the record. Null: not a decision at all. */
export function cleanNote(value: unknown): DecisionNote | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const grade = among(v.grade, GRADES), place = among(v.place, PLACES), hand = among(v.hand, HANDS), situation = among(v.situation, SITUATIONS), basis = among(v.basis, BASES), did = among(v.did, MOVES), best = among(v.best, MOVES);
  const street = Number(v.street);
  if (!grade || !place || !hand || !situation || !basis || !did || !best || ![0, 1, 2, 3].includes(street) || typeof v.turn !== "string") return null;
  return {
    turn: v.turn.slice(0, 24), grade, place, hand, situation, basis, did, best, street, leak: among(v.leak, LEAKS), exploit: v.exploit === true,
    lost: number(v.lost, 500), pot: number(v.pot, 5000), stake: number(v.stake, 500), didTo: number(v.didTo, 1000), bestTo: number(v.bestTo, 1000),
  };
}

// ------------------------------------------------------------ adding it up

const isSlip = (grade: Grade) => grade === "mistake" || grade === "major";

/** One more decision that counts. */
export function countDecision(profile: AcademyProfile, note: DecisionNote, now = Date.now()): void {
  profile.updated = now;
  addTo(profile.all, note);
  profile.grades[note.grade]++;
  addTo(profile.street[note.street], note);
  addTo((profile.place[note.place] ??= emptyTally()), note);
  addTo((profile.hand[note.hand] ??= emptyTally()), note);
  addTo((profile.situation[note.situation] ??= emptyTally()), note);
  if (note.leak && isSlip(note.grade)) {
    const leak = (profile.leaks[note.leak] ??= { n: 0, lost: 0 });
    leak.n++;
    leak.lost += note.lost;
  }
  let block = profile.blocks.at(-1);
  if (!block || block.n >= BLOCK) profile.blocks.push((block = emptyTally()));
  addTo(block, note);
  if (profile.blocks.length > MAX_BLOCKS) profile.blocks.splice(0, profile.blocks.length - MAX_BLOCKS);
}

/** Keeps a mistake to come back to: the newest, and of the old ones those
 * still to be put right. */
export function keepSpot(profile: AcademyProfile, spot: KeptSpot): void {
  profile.kept.push(spot);
  while (profile.kept.length > MAX_KEPT) {
    const done = profile.kept.findIndex((k) => k.fixed);
    profile.kept.splice(done >= 0 ? done : 0, 1);
  }
}

/** The session as it stands: written over itself as it goes on. */
export function countSession(profile: AcademyProfile, session: SessionNote): void {
  const at = profile.sessions.findIndex((s) => s.id === session.id);
  if (at >= 0) profile.sessions[at] = session;
  else profile.sessions.push(session);
  if (profile.sessions.length > MAX_SESSIONS) profile.sessions.splice(0, profile.sessions.length - MAX_SESSIONS);
}

/** As the player's browser gets it: without what the others were holding. */
export const shownProfile = (profile: AcademyProfile): AcademyProfile => ({ ...profile, kept: profile.kept.map(shownSpot) });
export const shownSpot = ({ line, ...spot }: KeptSpot): KeptSpot => ({ ...spot, seats: line ? seatsIn(line) : undefined });

// ------------------------------------------------------------ keeping it

const profiles = new Map<string, AcademyProfile>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();
let run: Pipeline | null | undefined;
const pipeline = () => (run === undefined ? (run = upstash()) : run);

/** Something that was a profile once, as one now: a field that's missing or
 * makes no sense starts from nothing. */
export function readProfile(text: string): AcademyProfile {
  const fresh = emptyProfile(), raw = JSON.parse(text) as Partial<AcademyProfile>;
  if (raw?.v !== 1) return fresh;
  return {
    ...fresh, ...raw, grades: { ...fresh.grades, ...raw.grades },
    street: fresh.street.map((empty, i) => ({ ...empty, ...raw.street?.[i] })),
    blocks: raw.blocks ?? [], sessions: raw.sessions ?? [], kept: raw.kept ?? [],
  };
}

/** Whoever's it is, by which special name (the only ones who get in). */
export async function loadProfile(who: string): Promise<AcademyProfile> {
  const have = profiles.get(who);
  if (have) return have;
  const [text] = (await pipeline()?.([["GET", KEY + who]])) ?? [null];
  // Someone else may have asked in the meantime: one copy for everyone.
  const profile = profiles.get(who) ?? (typeof text === "string" ? readProfile(text) : emptyProfile());
  profiles.set(who, profile);
  return profile;
}

export function saveProfile(who: string, soon = SAVE_AFTER_MS): void {
  clearTimeout(waiting.get(who));
  const timer = setTimeout(() => {
    waiting.delete(who);
    const profile = profiles.get(who);
    if (!profile) return;
    pipeline()?.([["SET", KEY + who, JSON.stringify(profile)]]).catch((err) => {
      console.warn("[academy] not saved, trying again:", err instanceof Error ? err.message : err);
      if (!waiting.has(who)) saveProfile(who, 60_000);
    });
  }, soon);
  timer.unref?.();
  waiting.set(who, timer);
}

export function resetRecordForTests(): void {
  for (const timer of waiting.values()) clearTimeout(timer);
  waiting.clear();
  profiles.clear();
  run = undefined;
}

