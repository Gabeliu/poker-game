import type { RoomState } from "@/lib/types";
import type { AiMood } from "@/lib/banter";
import { whoPlays, type HouseId } from "@/lib/characters";
import type { ThrowItem } from "@/lib/club";
import type { Personality } from "./personalities";

/**
 * How the evening is getting to each AI player. Everything that moves it is
 * something the whole table saw: what was thrown at them, what they won and
 * lost, someone turning over the cards they folded to. It leans on how they
 * play (moodedPersonality), so there's a reason to throw that tomato: Riot
 * can be wound up into raising anything, Ghost hardly at all. It never
 * reads anyone's hidden cards, and people have no mood here: only seats the
 * server plays itself do.
 */

interface Temper {
  /** How easily it's wound up (0 never, 1 at a touch). */
  fuse: number;
  /** How well it holds its drink (1 badly). */
  thirst: number;
}

const TEMPER: Record<HouseId, Temper> = {
  ace: { fuse: 0.55, thirst: 0.6 },
  shark: { fuse: 0.3, thirst: 0.35 },
  jinx: { fuse: 0.6, thirst: 0.9 },
  ghost: { fuse: 0.2, thirst: 0.5 },
  riot: { fuse: 1, thirst: 0.8 },
  monarch: { fuse: 0.45, thirst: 0.7 },
  zip: { fuse: 0.7, thirst: 1 },
  gremlin: { fuse: 0.75, thirst: 0.75 },
  // Nothing gets to the owner. Throw what you like.
  tycoon: { fuse: 0, thirst: 0 },
};

interface Mood {
  /** 0 calm to 1 steaming. */
  heat: number;
  /** 0 sober to 1 very merry. */
  glow: number;
  /** What throws have added during this hand: past a point, more of the
   * same does nothing until the next one. */
  hand: number;
  heatThisHand: number;
  glowThisHand: number;
}

/** What each thing does to whoever it hits: [heat, glow]. */
const FEEL: Record<ThrowItem, readonly [heat: number, glow: number]> = {
  tomato: [0.13, 0],
  fish: [0.15, 0],
  ice: [-0.22, -0.12],
  rose: [-0.14, 0.05],
  drink: [-0.04, 0.17],
  cash: [-0.12, 0.08],
  petals: [-0.16, 0.08],
};
/** The most one hand's throwing can wind up (or warm up) a Regular, before
 * its own temper: nobody goes from calm to steaming on one pile-on. */
const HAND_CAP = 0.5;
const NEEDLED = 0.35;
const STEAMING = 0.68;
const MERRY = 0.45;
/** How much is left over from one hand to the next. */
const COOLING = 0.86;

const moods = new Map<string, Map<string, Mood>>();
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function moodFor(room: RoomState, botId: string): Mood {
  let table = moods.get(room.id);
  if (!table) moods.set(room.id, (table = new Map()));
  let mood = table.get(botId);
  if (!mood) table.set(botId, (mood = { heat: 0, glow: 0, hand: room.hand.handNumber, heatThisHand: 0, glowThisHand: 0 }));
  if (mood.hand !== room.hand.handNumber) {
    const hands = Math.min(40, Math.max(1, room.hand.handNumber - mood.hand));
    mood.heat *= COOLING ** hands;
    mood.glow *= COOLING ** hands;
    mood.hand = room.hand.handNumber;
    mood.heatThisHand = 0;
    mood.glowThisHand = 0;
  }
  return mood;
}

function temperOf(room: RoomState, botId: string): Temper | null {
  const bot = room.players.find((p) => p.id === botId);
  return bot?.bot ? TEMPER[whoPlays(bot)] : null;
}

/** Shows the mood on the seat, for everyone. True if it changed. */
function publish(room: RoomState, botId: string): boolean {
  const bot = room.players.find((p) => p.id === botId);
  if (!bot?.bot) return false;
  const now = moodOf(room, botId);
  if (bot.bot.mood === (now ?? undefined)) return false;
  if (now) bot.bot.mood = now;
  else delete bot.bot.mood;
  return true;
}

export function moodOf(room: RoomState, botId: string): AiMood | null {
  const m = moods.get(room.id)?.get(botId);
  if (!m) return null;
  if (m.heat >= STEAMING) return "steaming";
  if (m.glow >= MERRY && m.glow >= m.heat) return "merry";
  return m.heat >= NEEDLED ? "needled" : null;
}

/** Something hit an AI player. True if its mood changed to look at. */
export function feelThrow(room: RoomState, botId: string, item: ThrowItem): boolean {
  const temper = temperOf(room, botId);
  if (!temper) return false;
  const m = moodFor(room, botId);
  const [heat, glow] = FEEL[item];
  if (heat > 0) {
    const add = Math.min(heat * temper.fuse, Math.max(0, HAND_CAP * Math.sqrt(temper.fuse) - m.heatThisHand));
    m.heat = clamp(m.heat + add);
    m.heatThisHand += add;
  } else {
    m.heat = clamp(m.heat + heat);
  }
  if (glow > 0) {
    const add = Math.min(glow * temper.thirst, Math.max(0, HAND_CAP - m.glowThisHand));
    m.glow = clamp(m.glow + add);
    m.glowThisHand += add;
  } else {
    m.glow = clamp(m.glow + glow);
  }
  return publish(room, botId);
}

/** A hand went its way: `net` in big blinds, won or lost. */
export function feelResult(room: RoomState, botId: string, netBlinds: number): boolean {
  const temper = temperOf(room, botId);
  if (!temper) return false;
  const m = moodFor(room, botId);
  if (netBlinds >= 10) m.heat *= 0.55;
  else if (netBlinds <= -20) m.heat = clamp(m.heat + 0.34 * Math.min(1, -netBlinds / 80) * (0.3 + 0.7 * temper.fuse));
  return publish(room, botId);
}

/** Someone took the pot and then showed them what with. */
export function feelShown(room: RoomState, botId: string): boolean {
  const temper = temperOf(room, botId);
  if (!temper) return false;
  const m = moodFor(room, botId);
  m.heat = clamp(m.heat + 0.2 * (0.4 + 0.6 * temper.fuse));
  return publish(room, botId);
}

/** A new hand: everyone's a little calmer. True if any seat looks different. */
export function newHandMoods(room: RoomState): boolean {
  let changed = false;
  for (const p of room.players) {
    if (!p.bot || !moods.get(room.id)?.has(p.id)) continue;
    moodFor(room, p.id);
    if (publish(room, p.id)) changed = true;
  }
  return changed;
}

/** How it plays in the mood it's in. Calm, exactly its usual self. */
export function moodedPersonality(room: RoomState, botId: string, p: Personality): Personality {
  const m = moods.get(room.id)?.get(botId);
  if (!m) return p;
  // Below these it's keeping it to itself, so nothing changes that the
  // table can't see.
  const h = m.heat >= NEEDLED ? m.heat : 0;
  const g = m.glow >= MERRY ? m.glow : 0;
  if (!h && !g) return p;
  return {
    ...p,
    vpip: clamp(p.vpip * (1 + 0.55 * h + 0.6 * g), 0, 0.85),
    pfr: clamp(p.pfr * (1 + 0.5 * h - 0.2 * g), 0, 0.7),
    aggression: clamp(p.aggression + 0.22 * h - 0.12 * g),
    bluff: clamp(p.bluff + 0.28 * h),
    stickiness: clamp(p.stickiness + 0.25 * h + 0.35 * g),
    shove: clamp(p.shove + 0.2 * h),
    trap: clamp(p.trap * (1 - 0.6 * h)),
    sizingSpread: clamp(p.sizingSpread + 0.2 * g),
    tempo: p.tempo * (1 - 0.25 * h + 0.15 * g),
  };
}

export function forgetMoods(roomId: string): void {
  moods.delete(roomId);
}
