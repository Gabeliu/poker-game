import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import type { DrillKind, Leak } from "@/lib/academy";
import type { Card } from "@/lib/types";
import { Deck, createOrderedDeck, shuffleDeck } from "@/server/engine/deck";
import type { LoggedMove } from "@/server/ai/observer";
import { cardCode, cardOf } from "@/server/ai/fastEval";

/**
 * Practice situations: real decisions out of hands our own solver played
 * against itself (scripts/make-drills.ts), kept where a wrong turn costs
 * something and which wrong turn is known. Everything is in big blinds, so
 * one fits any table. They stay on the server, since each says what the
 * others are holding.
 */

export interface Drill {
  id: number;
  /** How many were dealt in, and how deep, in big blinds. */
  seats: number;
  deep: number;
  /** Whose decision it is: a place in the order they act after the flop
   * (the button last; one against one, the button is 1). */
  hero: number;
  /** Everyone's cards, in that order, and the board as far as it goes. */
  hands: [number, number][];
  board: number[];
  /** What's happened: who, what, and how much their bet on the street comes
   * to, in big blinds. */
  log: { at: number; kind: LoggedMove["kind"]; to: number; allIn: boolean }[];
  street: number;
  /** How many are still in. */
  left: number;
  /** It's an all-in: to call one, or for everything. */
  allIn: boolean;
  /** What's easy to get wrong here, and about what it costs, as a share of
   * the pot. */
  traps: Partial<Record<Leak, number>>;
}

export const DRILL_FILE = path.join(process.cwd(), "src/server/academy/drills.bin");

const RANKS = "23456789TJQKA", SUITS = "cdhs", KINDS = { f: "fold", k: "check", c: "call", r: "raise", a: "raise" } as const;
const name = (code: number) => RANKS[code >> 2] + SUITS[code & 3];
const codes = (text: string) => Array.from({ length: text.length / 2 }, (_, i) => RANKS.indexOf(text[i * 2]) * 4 + SUITS.indexOf(text[i * 2 + 1]));
const LEAK_MARKS: Record<string, Leak> = { c: "overcall", f: "overfold", b: "bluff", o: "overplay", B: "tooBig", S: "tooSmall", v: "missedValue", m: "missedBluff" };
const MARK_OF = Object.fromEntries(Object.entries(LEAK_MARKS).map(([mark, leak]) => [leak, mark])) as Record<Leak, string>;

/** One line of text for each. */
export function writeDrill(d: Omit<Drill, "id">): string {
  const mark = (m: Drill["log"][number]) => (m.kind === "raise" ? (m.allIn ? "a" : "r") : m.kind === "call" ? (m.allIn ? "C" : "c") : m.kind === "check" ? "k" : "f");
  const log = d.log.map((m) => `${m.at}${mark(m)}${m.kind === "raise" || m.kind === "call" ? Math.round(m.to * 10) : ""}`).join(".");
  const traps = Object.entries(d.traps).map(([leak, cost]) => MARK_OF[leak as Leak] + Math.round(cost! * 100)).join("");
  return [d.seats, d.deep, d.hero, d.hands.map((h) => h.map(name).join("")).join(""), d.board.map(name).join("") || "-", log || "-", d.street, d.left, d.allIn ? 1 : 0, traps].join(" ");
}

/** How many were dealt in, off the front of one. */
export const seatsIn = (line: string): number => Number(line.split(" ")[0]);

export function readDrill(line: string, id: number): Drill {
  const [seats, deep, hero, hands, board, log, street, left, allIn, traps] = line.split(" ");
  const all = codes(hands);
  return {
    id, seats: Number(seats), deep: Number(deep), hero: Number(hero),
    hands: Array.from({ length: all.length / 2 }, (_, i) => [all[i * 2], all[i * 2 + 1]] as [number, number]),
    board: board === "-" ? [] : codes(board),
    log: log === "-" ? [] : log.split(".").map((m) => {
      const mark = m[1];
      return { at: Number(m[0]), kind: mark === "C" ? "call" : KINDS[mark as keyof typeof KINDS], to: Number(m.slice(2) || 0) / 10, allIn: mark === "a" || mark === "C" };
    }),
    street: Number(street), left: Number(left), allIn: allIn === "1",
    traps: Object.fromEntries([...(traps ?? "").matchAll(/([a-zA-Z])(\d+)/g)].map(([, mark, cost]) => [LEAK_MARKS[mark], Number(cost) / 100])),
  };
}

let all: Drill[] | null = null;
export function drills(): Drill[] {
  if (!all) {
    const text = existsSync(DRILL_FILE) ? brotliDecompressSync(readFileSync(DRILL_FILE)).toString("utf8") : "";
    all = text.split("\n").filter(Boolean).map(readDrill);
  }
  return all;
}

export interface DrillWish {
  kind: DrillKind;
  /** The most that can be dealt in, and how deep (null: any). */
  seats: number;
  deep: number | null;
  /** One where this is easy to get wrong. */
  trap?: Leak | null;
  /** Ones seen lately. */
  not?: ReadonlySet<number>;
}

/** Whether a situation is the kind asked for. */
export function fitsKind(d: Drill, kind: DrillKind): boolean {
  switch (kind) {
    case "preflop": return d.street === 0;
    case "flop": return d.street === 1;
    case "turn": return d.street === 2;
    case "river": return d.street === 3;
    case "headsUp": return d.seats === 2;
    case "multiway": return d.left >= 3 && d.street > 0;
    case "allIn": return d.allIn;
    default: return true;
  }
}

/** One to practise, or null when nothing fits even loosely. What matters
 * most goes last: how deep first, then the ones seen, then the trap. */
export function pickDrill(wish: DrillWish, random: () => number = Math.random, from: readonly Drill[] = drills()): Drill | null {
  const kind = from.filter((d) => d.seats <= wish.seats && fitsKind(d, wish.kind));
  const near = (d: Drill) => wish.deep === null || Math.abs(Math.log(d.deep / wish.deep)) < 0.45;
  // (Hardly anywhere costs much for betting too small and nothing for not
  // betting at all, so for that it's wherever there's value to be had.)
  const fresh = (d: Drill) => !wish.not?.has(d.id), trap = (d: Drill) => !wish.trap || (d.traps[wish.trap] ?? 0) > 0 || (wish.trap === "tooSmall" && (d.traps.missedValue ?? 0) > 0);
  for (const rule of [(d: Drill) => near(d) && fresh(d) && trap(d), (d: Drill) => fresh(d) && trap(d), trap, (d: Drill) => near(d) && fresh(d), fresh, () => true]) {
    const some = kind.filter(rule);
    if (!some.length) continue;
    // Any street as likely as another, and any number of players: otherwise
    // it's nearly always the commonest kind.
    const groups = Map.groupBy(some, (d) => `${d.street}:${Math.min(d.left, 3)}`), keys = [...groups.keys()];
    const group = groups.get(keys[Math.floor(random() * keys.length)])!;
    return group[Math.floor(random() * group.length)];
  }
  return null;
}



/** A deck that deals these hands (in the order they're dealt) and then this
 * board; whatever isn't said is as shuffled as ever. */
export function stackedDeck(hands: (readonly number[] | null)[], board: readonly number[]): Deck {
  const known = new Set([...hands.flatMap((h) => h ?? []), ...board]);
  const rest = shuffleDeck(createOrderedDeck()).filter((c) => !known.has(cardCode(c)));
  const order: Card[] = hands.flatMap((h) => (h ? h.map(cardOf) : [rest.pop()!, rest.pop()!]));
  // A card is burned before the flop, the turn and the river.
  const flop = [0, 1, 2, 3, 4].map((i) => (board[i] === undefined ? rest.pop()! : cardOf(board[i])));
  order.push(rest.pop()!, flop[0], flop[1], flop[2], rest.pop()!, flop[3], rest.pop()!, flop[4], ...rest);
  return Deck.fromOrderedDraws(order);
}
