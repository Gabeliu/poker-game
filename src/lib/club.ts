/**
 * The club: the game around the game. Everything here is for fun and
 * never touches chips, cards, turns or anything the hand engine decides —
 * Rep is its own score, kept for the night and gone when the room is.
 *
 * - Calls: anyone not playing the hand (folded, sitting out, between seats)
 *   calls the next card's colour, or who takes the pot. Jinx runs the book.
 * - Missions ("dares" in the code): one Regular sets one each hand. Win a
 *   pot the way it says.
 * - Fire: win pot after pot and you catch it; whoever ends the run earns Rep.
 * - Throws: tomatoes, roses and the rest, at another player's avatar.
 *
 * Shared by the server (which decides all of it) and the client (which
 * only shows it).
 */

import type { CharacterId } from "./characters";
import type { Card, Rank } from "./types";
import type { NightTally } from "./night";
import type { VipKind } from "./vip";

// ---------- Dares ----------

export const DARE_IDS = [
  "seven-deuce", "pocket-pair", "suited", "picture-cards", "low-cards", "flush-plus", "steal", "small-showdown",
  "red-cards", "big-pot", "river-fold", "blinds",
] as const;
export type DareId = (typeof DARE_IDS)[number];

export interface DareDef {
  id: DareId;
  /** The Regular who sets it. */
  patron: CharacterId;
  /** The dare, short enough for a ticket. */
  title: string;
  /** The patron, saying it. */
  line: string;
  rep: number;
  /** It's about the winner's hole cards, so a pot won without a showdown
   * only counts once the winner chooses to show them. */
  needsCards: boolean;
}

export const DARES: readonly DareDef[] = [
  { id: "seven-deuce", patron: "riot", title: "Win a pot with 7-2", line: "The worst hand in poker. Win with it. I dare you.", rep: 5, needsCards: true },
  { id: "pocket-pair", patron: "shark", title: "Win with a pocket pair", line: "Two of a kind, from the start. Then wait.", rep: 2, needsCards: true },
  { id: "suited", patron: "ghost", title: "Win with suited cards", line: "Same suit. Say nothing about it.", rep: 2, needsCards: true },
  { id: "picture-cards", patron: "ace", title: "Win with two picture cards", line: "Jacks, queens, kings. Faces sell tickets.", rep: 3, needsCards: true },
  { id: "low-cards", patron: "jinx", title: "Win with nothing above a 9", line: "Small cards, big pot. Nobody will see it coming.", rep: 3, needsCards: true },
  { id: "flush-plus", patron: "monarch", title: "Win a showdown with a flush or better", line: "Show them a proper hand. As planned.", rep: 3, needsCards: false },
  { id: "steal", patron: "zip", title: "Take a pot before the flop", line: "Everyone folds, you're gone. Fast.", rep: 2, needsCards: false },
  { id: "small-showdown", patron: "gremlin", title: "Win a showdown with one pair or less", line: "Tiny hand, big grin. Make them show first.", rep: 3, needsCards: false },
  { id: "red-cards", patron: "ace", title: "Win with two red cards", line: "Red looks good on a winner. Trust me.", rep: 2, needsCards: true },
  { id: "big-pot", patron: "monarch", title: "Win a pot of 30 big blinds", line: "I don't get up for small change.", rep: 3, needsCards: false },
  { id: "river-fold", patron: "ghost", title: "Make them all fold on the river", line: "Last card, last bet. Then nobody's there.", rep: 3, needsCards: false },
  { id: "blinds", patron: "gremlin", title: "Win from a blind", line: "You paid to sit there. Get it back.", rep: 2, needsCards: false },
];
/** How big a pot has to be for the "big-pot" one, in big blinds. */
export const BIG_POT_BLINDS = 30;
/** From one of the blinds is only worth setting with somebody who isn't. */
export const BLINDS_SEATS = 3;

export function dareById(id: string | null | undefined): DareDef | undefined {
  return DARES.find((d) => d.id === id);
}

const PICTURE: readonly Rank[] = ["J", "Q", "K"];
const LOW: readonly Rank[] = ["2", "3", "4", "5", "6", "7", "8", "9"];

/** Whether two hole cards fit a dare that's about hole cards. The server
 * decides the dare; this is also how a winner's own screen knows showing
 * their cards would complete it (it only ever looks at their own). */
export function holeCardDareMet(id: DareId, cards: readonly Card[]): boolean {
  if (cards.length !== 2) return false;
  const [a, b] = cards;
  switch (id) {
    case "seven-deuce":
      return (a.rank === "7" && b.rank === "2") || (a.rank === "2" && b.rank === "7");
    case "pocket-pair":
      return a.rank === b.rank;
    case "suited":
      return a.suit === b.suit;
    case "picture-cards":
      return PICTURE.includes(a.rank) && PICTURE.includes(b.rank);
    case "low-cards":
      return LOW.includes(a.rank) && LOW.includes(b.rank);
    case "red-cards":
      return [a, b].every((c) => c.suit === "hearts" || c.suit === "diamonds");
    default:
      return false;
  }
}

/** Where the viewer stands with the hand's mission. */
export type DareOutlook =
  /** They've done it. */
  | "done"
  /** Everything it asks for is there: win this pot. */
  | "fits"
  /** It can still happen. */
  | "open"
  /** Not this hand: they're out, or it needs something they haven't got. */
  | "off";

/** Told from what the viewer can see anyway: their own cards, their seat and
 * the board. For their screen only, and it decides nothing. */
export function dareOutlook(id: DareId, at: {
  done: boolean;
  /** Still holding cards in the hand. */
  playing: boolean;
  /** The hand's over. */
  over: boolean;
  hole: readonly Card[];
  boardCount: number;
  inBlind: boolean;
  /** What's in the middle, in big blinds. */
  potBlinds: number;
}): DareOutlook {
  if (at.done) return "done";
  if (!at.playing || at.over) return "off";
  if (dareById(id)?.needsCards) return holeCardDareMet(id, at.hole) ? "fits" : "off";
  if (id === "blinds") return at.inBlind ? "fits" : "off";
  if (id === "steal") return at.boardCount === 0 ? "open" : "off";
  if (id === "big-pot") return at.potBlinds >= BIG_POT_BLINDS ? "fits" : "open";
  if (id === "river-fold") return at.boardCount === 5 ? "fits" : "open";
  return "open";
}

// ---------- Calls ----------

export type CallKind = "color" | "winner";
export type CardColor = "red" | "black";

export const CALL_REP: Record<CallKind, number> = { color: 1, winner: 2 };
/** Correct calls in a row that earn the streak bonus, and what it's worth. */
export const STREAK_LENGTH = 3;
export const STREAK_BONUS = 2;

export interface RailCall {
  playerId: string;
  kind: CallKind;
  /** "red" | "black" for a colour call; a player id for who takes the pot. */
  pick: string;
  handNumber: number;
  /** For a colour call: how many cards were on the board when it was made,
   * so it's settled by the street that came next (the flop by its majority). */
  boardCount: number;
}

/** What the next street is called, by how many cards are already out. */
export function nextStreetName(boardCount: number): "flop" | "turn" | "river" | null {
  return boardCount === 0 ? "flop" : boardCount === 3 ? "turn" : boardCount === 4 ? "river" : null;
}

// ---------- Throws ----------

export const THROW_ITEMS = ["tomato", "rose", "ice", "fish", "drink"] as const;
/** The one thing only they can throw (lib/vip.ts): G-Money makes it rain,
 * and Cindy scatters blossoms (天女散花). */
export const VIP_THROWS = { gmoney: "cash", cindy: "petals" } as const satisfies Record<VipKind, string>;
export type ThrowItem = (typeof THROW_ITEMS)[number] | (typeof VIP_THROWS)[VipKind];

export const THROW_LABELS: Record<ThrowItem, { name: string; verb: string }> = {
  tomato: { name: "Tomato", verb: "threw a tomato at" },
  rose: { name: "Rose", verb: "threw a rose to" },
  ice: { name: "Ice", verb: "iced" },
  fish: { name: "Fish", verb: "called a fish:" },
  drink: { name: "Drink", verb: "sent a drink to" },
  cash: { name: "Make it rain", verb: "made it rain on" },
  petals: { name: "Petals", verb: "showered blossoms on" },
};

export function isThrowItem(v: unknown): v is ThrowItem {
  return typeof v === "string" && ([...THROW_ITEMS, ...Object.values(VIP_THROWS)] as readonly string[]).includes(v);
}

/** Whose special throw this is, or null for the ones everybody has. */
export function vipThrower(item: ThrowItem): VipKind | null {
  return (Object.keys(VIP_THROWS) as VipKind[]).find((kind) => VIP_THROWS[kind] === item) ?? null;
}

/** How long a throw is in the air (ms), from the thrower's picture to the
 * target's. Everything about the landing — the splat, the target's face,
 * the sound — is timed to land on this beat. */
export const THROW_FLIGHT_MS = 640;
/** Holding a throw button down throws again this often (ms). */
export const THROW_REPEAT_MS = 160;
/** Throws at the same player closer together than this (ms) are one run. */
export const THROW_RUN_MS = 1_500;

/** How long a chat line stays over its sender's picture (ms): longer lines
 * get longer to read. */
export function chatBubbleLife(text: string): number {
  return Math.round(Math.min(8000, Math.max(2800, 2200 + text.length * 75)));
}

/** One throw, sent to the table on its own ("club:thrown"): never part of
 * the room's state, so a stream of them doesn't redraw the table. */
export interface TableThrow {
  id: string;
  from: string;
  to: string;
  item: ThrowItem;
  at: number;
  /** Its place in the run hitting this player (1 is the first), and when
   * that run began. A run is everyone's throws, see THROW_RUN_MS. */
  n: number;
  since: number;
}

// ---------- Rep ----------

export interface RepAward {
  id: string;
  playerId: string;
  amount: number;
  /** Short and shown on the table: "Called it", "Dare done", "On a roll". */
  reason: string;
  at: number;
}

/** Pots won in a row before someone's on fire... */
export const FIRE_AT = 3;
/** ...and the Rep for winning the pot that puts it out. */
export const FIRE_OUT_REP = 2;

export interface ClubState {
  /** Rep earned tonight, by player id. */
  rep: Record<string, number>;
  /** Who won the last pot, and how many they've won in a row. */
  hot?: { playerId: string; wins: number } | null;
  /** Correct calls in a row, by player id. */
  streak: Record<string, number>;
  /** This hand's dare, and who has done it. */
  dare: { id: DareId; handNumber: number; doneBy: string[] } | null;
  /** Calls not settled yet. */
  calls: RailCall[];
  /** The latest awards, newest last: for the pops on the table. */
  awards: RepAward[];
  /** The last hand whose end was settled (pot calls and the dare). */
  settledHand: number;
  /** A rabbit hunt: the board that would have come, after a hand that
   * ended early. Shown until the next deal. */
  rabbit?: { handNumber: number; cards: Card[]; by: string } | null;
  /** What everybody's done so far, by player id: tonight's paper is made
   * from it (lib/night.ts). */
  night?: Record<string, NightTally>;
}

export function emptyClub(): ClubState {
  return { rep: {}, streak: {}, dare: null, calls: [], awards: [], settledHand: 0 };
}

export type RepTier = "royalty" | "legend" | "sharp" | "regular" | "new";

const TIERS: readonly [number, RepTier, string][] = [
  [30, "royalty", "Club royalty"],
  [18, "legend", "Rail legend"],
  [10, "sharp", "Card sharp"],
  [4, "regular", "Regular"],
  [0, "new", "New face"],
];

/** Which title a night's Rep earns (the client names it in the player's language). */
export function repTier(rep: number): RepTier {
  return TIERS.find(([min]) => rep >= min)![1];
}

/** How far along to the next title: null once there isn't one. */
export function repProgress(rep: number): { next: RepTier; toGo: number; share: number } | null {
  const at = TIERS.findIndex(([min]) => rep >= min);
  if (at <= 0) return null;
  const [from] = TIERS[at], [to, next] = TIERS[at - 1];
  return { next, toGo: to - rep, share: (rep - from) / (to - from) };
}

/** The title a night's Rep earns, in English (the server's table news). */
export function repTitle(rep: number): string {
  return TIERS.find(([min]) => rep >= min)![2];
}

/** Every title in English, for reading the server's news back. */
export const REP_TITLES: Record<RepTier, string> = Object.fromEntries(TIERS.map(([, tier, title]) => [tier, title])) as Record<RepTier, string>;
