import { isBotDifficulty, type BotDifficulty } from "./bots";
import { REGULAR_IDS, isRegular, type CharacterId, type RegularId } from "./characters";
import { MAX_SEATS, type Card } from "./types";
import type { Spot } from "@/server/ai/solver/spot";

/**
 * GTO Academy: what the table, the coach (src/server/ai/solver/coach.ts,
 * which runs in the player's own browser) and the server all go by. How a
 * decision is graded is here, in one place, and nowhere does it look at how
 * the hand came out.
 */

// ---------------------------------------------------------------- grades

export const GRADES = ["excellent", "good", "acceptable", "mistake", "major"] as const;
export type Grade = (typeof GRADES)[number];
/** What each counts for in an accuracy score. */
export const POINTS: Record<Grade, number> = { excellent: 100, good: 90, acceptable: 70, mistake: 30, major: 0 };

/** Where the lines are: chips given up against the best move, as a share of
 * the pot before the decision (and in big blinds, where the pot's tiny). */
export const LINES = {
  /** As good as the best. */
  excellent: 0.006,
  good: 0.015,
  acceptable: 0.03,
  /** From here it's a major one, if it's half a big blind or more... */
  major: 0.1,
  majorBlinds: 0.5,
  /** ...or simply a lot of chips. */
  majorChips: 2,
  majorChipsShare: 0.04,
  /** Too few chips to call anything a mistake. */
  crumbs: 0.1,
  /** A move the balanced answer makes at least this often is part of it. */
  mixed: 0.15,
  /** And one it makes at all, where the numbers can't tell them apart. */
  sometimes: 0.05,
} as const;

export interface Judged {
  /** Chips given up against the best, and how much of that could be the
   * estimate's own error. */
  loss: number;
  margin: number;
  /** How often the balanced answer makes this move, and moves of its kind. */
  share: number;
  kindShare: number;
  /** It's the one recommended. */
  best: boolean;
  /** Just calling, first in: never better than passable (see CoachMove). */
  limp?: boolean;
  pot: number;
  bigBlind: number;
}

/** A decision's grade. It's never called a mistake on the strength of less
 * than the estimate can tell apart. */
export function gradeOf({ loss, margin, share, kindShare, best, limp = false, pot, bigBlind }: Judged): Grade {
  const of = Math.max(pot, bigBlind), lost = Math.max(0, loss) / of, sure = Math.max(0, loss - margin), surely = sure / of, blinds = sure / bigBlind;
  if (best || (lost <= LINES.excellent && !limp && (share >= 0.2 || kindShare >= 0.4))) return "excellent";
  if (!limp && (lost <= LINES.good || (lost <= LINES.acceptable && (share >= LINES.mixed || (loss <= margin && share >= LINES.sometimes))))) return "good";
  if (surely <= LINES.acceptable || blinds <= LINES.crumbs) return "acceptable";
  if ((surely >= LINES.major && blinds >= LINES.majorBlinds) || (blinds >= LINES.majorChips && surely >= LINES.majorChipsShare)) return "major";
  return "mistake";
}

// ------------------------------------------------------------- the coach's answer

export type AcademyMoveKind = "fold" | "check" | "call" | "raise";

/** Where the numbers come from, surest first. */
export type Basis =
  /** The river, one against one: every hand counted, checked against a
   * perfect opponent. */
  | "checked"
  /** Solved on the spot. */
  | "solved"
  /** Before the flop, worked out ahead of time by the same solver. */
  | "book"
  /** Several players after the flop: a street at a time. */
  | "crowd"
  /** A hand that went somewhere none of those go. */
  | "rough";

export interface CoachMove {
  kind: AcademyMoveKind;
  /** For a bet or raise: the street total, in chips. */
  to: number;
  allIn: boolean;
  /** How often the balanced answer does it, 0 to 1. */
  share: number;
  /** Chips on average, against folding now. */
  ev: number;
  /** How far that may be off, against the best move's. */
  margin: number;
  /** Bets: how often everyone lets it go, and our share against the hands
   * that don't. */
  folds: number | null;
  called: number | null;
  /** Just calling, first in and not from the small blind: something no
   * balanced player does, though what it costs is hard to put a price on. */
  limp?: boolean;
}

export type HandClass = "two" | "top" | "pair" | "draw" | "air";
export type StartClass = "bigPair" | "smallPair" | "bigCards" | "suitedAce" | "suited" | "rest";
export type Place = "sb" | "bb" | "utg" | "ep" | "mp" | "hj" | "co" | "btn";

export const SITUATIONS = ["open", "versusRaise", "versusReraise", "betOrCheck", "versusBet", "allIn"] as const;
export type Situation = (typeof SITUATIONS)[number];

export interface Rival {
  id: string;
  /** How likely each of the 169 kinds of hand is (the likeliest 1). */
  grid: number[];
  /** How much of all hands that is. */
  width: number;
  /** After the flop: what those hands come to on this board. */
  makeup: Record<HandClass, number> | null;
  /** What's been seen of them this session, where it's enough to go on. */
  habits: { what: "fold" | "raise"; seen: number; expected: number; times: number }[];
}

export interface CoachStudy {
  /** Which decision it's about. */
  turn: string;
  street: number;
  board: number[];
  hole: number[];
  basis: Basis;
  /** Chips. */
  pot: number;
  toCall: number;
  bigBlind: number;
  moves: CoachMove[];
  /** The one to make: its place in `moves`. */
  best: number;
  /** Share of the pot a call has to win to pay for itself: exact. */
  need: number | null;
  /** Our hand against what they might hold. */
  odds: { win: number; tie: number; equity: number; exact: boolean; error: number };
  /** Our own cards' chances of getting better: exact. By category (1 a
   * pair … 8 a straight flush). */
  draws: { now: number; ways: { to: number; next: number; river: number }[]; outs: number; flush: boolean; straight: "open" | "gutshot" | null } | null;
  hand: HandClass | StartClass;
  place: Place;
  /** Last to act after this among those still in; how many are still to
   * act behind on this round. */
  last: boolean;
  behind: number;
  players: number;
  situation: Situation;
  /** Chips behind, as so many big blinds and so many pots. */
  deep: number;
  spr: number;
  texture: { suits: "rainbow" | "twoTone" | "monotone"; paired: boolean; high: number; linked: boolean; wet: number } | null;
  /** Our whole range's share of the pot against theirs (one against one). */
  edge: number | null;
  /** Before the flop: how much of all hands the book raises, or calls with,
   * from this seat here. */
  usual: { raise: number; call: number } | null;
  /** How many times it's been raised on this street, and before the flop. */
  raises: number;
  potKind: number;
  rivals: Rival[];
  /** What it comes to against how these players have really been playing. */
  exploit: { rival: string; what: "fold" | "raise"; more: boolean; seen: number; expected: number; times: number; best: number; evs: number[] } | null;
  /** The river: the most a perfect opponent could win from this, as a share
   * of the pot. */
  accuracy: number | null;
  iterations: number;
  /** It has gone as far as it's worth going. */
  done: boolean;
  ms: number;
}

// ------------------------------------------------------------- the verdict

/** What a decision went wrong by. */
export const LEAKS = ["overcall", "overfold", "bluff", "overplay", "tooBig", "tooSmall", "missedValue", "missedBluff"] as const;
export type Leak = (typeof LEAKS)[number];

export interface Verdict {
  turn: string;
  grade: Grade;
  /** The move made, as a place in the study's moves. */
  chosen: number;
  /** Chips given up, and the margin of error on that. */
  loss: number;
  margin: number;
  leak: Leak | null;
  /** Not the balanced answer, but the better one against how this player
   * has been playing. */
  exploit: boolean;
  /** Made with a hint, or having another go: not counted. */
  helped: boolean;
  again: boolean;
  study: CoachStudy;
}

/** What kind of slip choosing one move over another is. */
export function leakOf(study: CoachStudy, chosen: number): Leak | null {
  const did = study.moves[chosen], best = study.moves[study.best];
  if (!did || !best || chosen === study.best) return null;
  if (did.kind === "raise" && best.kind === "raise") return did.to > best.to ? "tooBig" : "tooSmall";
  const good = study.hand === "bigPair" || study.hand === "bigCards";
  if (did.kind === "raise") {
    const strong = study.street ? study.hand === "two" || study.hand === "top" || (did.called ?? 0) >= 0.45 : good || study.hand === "smallPair";
    return strong ? "overplay" : "bluff";
  }
  if (did.kind === "fold") return "overfold";
  if (did.kind === "call" && best.kind === "fold") return "overcall";
  if (best.kind === "raise") return (study.street ? (best.called ?? study.odds.equity) >= 0.5 : good) ? "missedValue" : "missedBluff";
  return null;
}

// --------------------------------------------------------------- the table

/** Situations to practise. */
export const DRILL_KINDS = ["mixed", "preflop", "flop", "turn", "river", "headsUp", "multiway", "allIn"] as const;
export type DrillKind = (typeof DRILL_KINDS)[number];
/** What gets dealt: whole hands from the start, situations, or whatever this
 * player has been getting wrong. */
export const PRACTICES = ["hands", "mine", ...DRILL_KINDS] as const;
export type Practice = (typeof PRACTICES)[number];

/** When the coach speaks up: after every decision, only when something was
 * given away, or not until the hand's over. */
export const FEEDBACK = ["every", "mistakes", "after"] as const;
export type Feedback = (typeof FEEDBACK)[number];

export const ACADEMY_STACKS = [20, 40, 60, 100, 200] as const;
export const ACADEMY_BLINDS = [10, 50, 200, 1000] as const;

/** Tycoon thinks with the solver, so there's no level to choose. */
export interface AcademyOpponent {
  character: RegularId | "tycoon";
  difficulty: BotDifficulty;
}

export interface AcademySetup {
  /** One to seven, in the order they sit. */
  opponents: AcademyOpponent[];
  /** Big blinds each; null: different every hand. */
  stack: number | null;
  bigBlind: number;
  practice: Practice;
  /** Only situations where this goes wrong. */
  trap: Leak | null;
  feedback: Feedback;
  /** Hands that are an easy fold before the flop are dealt again. */
  lively: boolean;
}

export const DEFAULT_SETUP: AcademySetup = {
  opponents: [{ character: "tycoon", difficulty: "hard" }, { character: "ghost", difficulty: "medium" }, { character: "riot", difficulty: "medium" }],
  stack: 100, bigBlind: 50, practice: "hands", trap: null, feedback: "every", lively: true,
};

/** A setup out of whatever was sent or saved: the parts that make sense, and
 * the usual for the rest. Null when there's nobody to play. */
export function tidySetup(value: unknown): AcademySetup | null {
  const v = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<keyof AcademySetup, unknown>>;
  const wanted = Array.isArray(v.opponents) ? v.opponents.slice(0, MAX_SEATS - 1) : [], taken = new Set<string>();
  const opponents = wanted.flatMap((o: unknown): AcademyOpponent[] => {
    const { character, difficulty } = (o ?? {}) as { character?: unknown; difficulty?: unknown };
    if ((character !== "tycoon" && !isRegular(character)) || taken.has(character)) return [];
    taken.add(character);
    return [{ character, difficulty: isBotDifficulty(difficulty) ? difficulty : "hard" }];
  });
  if (!opponents.length) return null;
  return {
    opponents, stack: v.stack === null ? null : ACADEMY_STACKS.find((s) => s === v.stack) ?? 100, bigBlind: ACADEMY_BLINDS.find((b) => b === v.bigBlind) ?? ACADEMY_BLINDS[0],
    practice: PRACTICES.find((p) => p === v.practice) ?? "hands", trap: LEAKS.find((l) => l === v.trap) ?? null,
    feedback: FEEDBACK.find((f) => f === v.feedback) ?? "every", lively: v.lively === true,
  };
}

/** Who'd be there with this player at the table: nobody plays themselves
 * (but Tycoon can sit across from Tycoon, as in the Back Room). `seats`: how
 * many places have to be filled, theirs included, for an old hand to be
 * dealt again; more of the Regulars come over if it takes them. */
export function seatedWith(setup: AcademySetup, mine: CharacterId | null, seats = 2): AcademyOpponent[] {
  const others = setup.opponents.filter((o) => o.character === "tycoon" || o.character !== mine);
  if (!others.length) others.push(DEFAULT_SETUP.opponents[0]);
  const free = REGULAR_IDS.filter((id) => id !== mine && !others.some((o) => o.character === id));
  return [...others, ...free.slice(0, Math.max(0, seats - 1 - others.length)).map((character): AcademyOpponent => ({ character, difficulty: "medium" }))];
}

export interface AcademyMove {
  kind: AcademyMoveKind;
  to: number;
  allIn: boolean;
}

/** A decision they've made in this hand. */
export interface Decided {
  id: string;
  /** The table as it was, as far as they could see. */
  spot: Spot;
  move: AcademyMove;
  /** With a hint, or not the first time: it doesn't count. */
  helped: boolean;
  again: boolean;
  /** Another go at one they got wrong, and haven't put right yet. */
  mends: boolean;
}

/** The Academy's side of a table, as the player's own browser gets it. */
export interface AcademyTable {
  setup: AcademySetup;
  /** The others are waiting for the coach to have had its say. */
  waiting: boolean;
  paused: boolean;
  /** The decision that's theirs to make. */
  turn: Omit<Decided, "move"> | null;
  decided: Decided[];
  /** A set-up situation: how much of the hand had been played already, and
   * whether it's one they got wrong before. */
  drill: { street: number; moves: number; mine: boolean } | null;
  /** This is another go at a decision in a hand that was already played. */
  again: boolean;
  /** The hand's over: everything everyone did, and what everyone had. */
  over: { spot: Spot; cards: Record<string, Card[]> } | null;
  /** Hands dealt this session. */
  hands: number;
}

// ------------------------------------------------------------- the record

/** One decision, boiled down to what the record keeps. */
export interface DecisionNote {
  turn: string;
  grade: Grade;
  /** Given up, and what was in the pot: big blinds. */
  lost: number;
  pot: number;
  /** What the likeliest slip would have cost: how much there was to get
   * right. */
  stake: number;
  street: number;
  place: Place;
  hand: HandClass | StartClass;
  situation: Situation;
  basis: Basis;
  leak: Leak | null;
  exploit: boolean;
  did: AcademyMove["kind"];
  best: AcademyMove["kind"];
  /** Street totals in big blinds, for bets and raises. */
  didTo: number;
  bestTo: number;
}

export interface Tally {
  n: number;
  /** Accuracy points: over n, a score out of 100. */
  points: number;
  /** Big blinds. */
  lost: number;
  /** Mistakes, major ones included. */
  slips: number;
}

/** A session, as it's kept. */
export interface SessionNote {
  id: string;
  at: number;
  minutes: number;
  hands: number;
  tally: Tally;
  /** How the chips went: kept well away from the grades. */
  net: number;
}

/** A decision to have another go at. */
export interface KeptSpot {
  id: string;
  at: number;
  /** Drill notation (src/server/academy/drills.ts); the client never sees
   * it, since it says what the others had. */
  line?: string;
  /** How many were dealt in, for the client's sake. */
  seats?: number;
  hole: number[];
  board: number[];
  note: DecisionNote;
  /** Put right since. */
  fixed?: boolean;
}

export interface AcademyProfile {
  v: 1;
  since: number;
  updated: number;
  hands: number;
  all: Tally;
  grades: Record<Grade, number>;
  street: Tally[];
  place: Partial<Record<Place, Tally>>;
  hand: Partial<Record<HandClass | StartClass, Tally>>;
  situation: Partial<Record<Situation, Tally>>;
  leaks: Partial<Record<Leak, { n: number; lost: number }>>;
  /** Fifty decisions at a time, oldest first: how it's been going. */
  blocks: Tally[];
  sessions: SessionNote[];
  kept: KeptSpot[];
}

export interface SessionSummary extends SessionNote {
  grades: Record<Grade, number>;
  leaks: AcademyProfile["leaks"];
  street: Tally[];
  situation: AcademyProfile["situation"];
  best: KeptSpot[];
  worst: KeptSpot[];
}

export const emptyTally = (): Tally => ({ n: 0, points: 0, lost: 0, slips: 0 });
export const scoreOf = (t: Tally): number | null => (t.n ? t.points / t.n : null);

export function addTo(tally: Tally, note: Pick<DecisionNote, "grade" | "lost">): Tally {
  tally.n++;
  tally.points += POINTS[note.grade];
  tally.lost += note.lost;
  if (note.grade === "mistake" || note.grade === "major") tally.slips++;
  return tally;
}

/** What to work on: the slips that have cost the most, once they've been
 * made more than the odd time. */
export function weaknesses(leaks: AcademyProfile["leaks"], least = 3): { leak: Leak; n: number; lost: number }[] {
  return LEAKS.flatMap((leak) => { const x = leaks[leak]; return x && x.n >= least ? [{ leak, ...x }] : []; }).sort((a, b) => b.lost - a.lost);
}

/** What a verdict comes to for the record. */
export function noteOf(v: Verdict): DecisionNote {
  const { study } = v, bb = study.bigBlind, did = study.moves[v.chosen], best = study.moves[study.best], top = Math.max(...study.moves.map((m) => m.ev));
  // The nearest thing to the best of another kind.
  const others = study.moves.filter((m) => m.kind !== best.kind).map((m) => top - m.ev);
  return {
    turn: v.turn, grade: v.grade, lost: v.loss / bb, pot: study.pot / bb, stake: others.length ? Math.max(0, Math.min(...others)) / bb : 0,
    street: study.street, place: study.place, hand: study.hand, situation: study.situation, basis: study.basis, leak: v.leak, exploit: v.exploit,
    did: did.kind, best: best.kind, didTo: did.kind === "raise" ? did.to / bb : 0, bestTo: best.kind === "raise" ? best.to / bb : 0,
  };
}
