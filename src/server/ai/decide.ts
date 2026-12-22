import type { ActionRequest, ClientRoomView, PublicPlayer, RunItChoice } from "@/lib/types";
import { getLegalActions, type LegalActionInfo } from "@/server/engine/betting";
import { cardCode } from "./fastEval";
import { preflopPercentile } from "./preflop";
import { estimateEquity, type OpponentRange } from "./simulate";
import type { Personality, Skill } from "./personalities";
import { readsOf, type TableNotes } from "./observer";

/**
 * An AI player's turn: from the view of the table it was sent — exactly
 * what a person in its seat would see (its own two cards, the board so far,
 * everyone's chips and bets, and what they've done) — to one legal action.
 *
 * Pure apart from `random`: no clock, no I/O, nothing about the room but
 * the view. The driver (socket/botDriver.ts) submits the answer through the
 * same submitAction every person's click goes through, so the hand engine
 * checks it like anyone else's.
 */

/** What it's holding, roughly, in its own opinion. */
export type Holding = "strong" | "fair" | "weak";

export interface BotDecision {
  action: ActionRequest;
  /** How long a person might take over this (ms), before pacing. */
  thinkMs: number;
  /** How hard the decision was, 0 (nothing to think about: a junk fold, a
   * free check with nothing) to 1 (a close call for a big share of the stack). */
  effort: number;
  /** The bot's sense of its share of the pot, when it worked one out. */
  equity?: number;
  /** For its tell in the Back Room (tells.ts). Never sent to a client. */
  holding: Holding;
  /** A word on why, for tests and debugging. Never sent to a client. */
  why: string;
}

type Intent =
  | { kind: "fold" }
  | { kind: "check" }
  | { kind: "call" }
  | { kind: "raise"; to: number }
  | { kind: "shove" };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The personality as it plays this one decision: a little drift for
 * everyone, a lot for the wild ones. */
function moodOf(p: Personality, random: () => number): Personality {
  const drift = (v: number, spread: number) => clamp(v * (1 + (random() * 2 - 1) * spread), 0, 1);
  return {
    ...p,
    vpip: drift(p.vpip, 0.08 + p.chaos * 0.6),
    pfr: drift(p.pfr, 0.08 + p.chaos * 0.8),
    aggression: drift(p.aggression, 0.06 + p.chaos * 0.7),
    bluff: drift(p.bluff, 0.1 + p.chaos),
    stickiness: drift(p.stickiness, 0.06 + p.chaos * 0.6),
    trap: drift(p.trap, p.chaos),
  };
}

/** How much wider everyone plays with few at the table, by how many were
 * dealt in: heads up, folding all but the good hands just pays the blinds.
 * With five or more, exactly their usual selves. */
const SHORT_HANDED: Record<number, number> = { 2: 0.42, 3: 0.2, 4: 0.08 };

function shortHanded(p: Personality, view: ClientRoomView): Personality {
  const dealtIn = view.players.filter((o) => o.handStatus === "active" || o.handStatus === "all-in" || o.handStatus === "folded").length;
  const wider = SHORT_HANDED[dealtIn];
  if (!wider) return p;
  const vpip = p.vpip + (1 - p.vpip) * wider;
  return { ...p, vpip, pfr: vpip * (p.pfr / p.vpip) };
}

interface Spot {
  view: ClientRoomView;
  me: PublicPlayer;
  legal: LegalActionInfo;
  hole: number[];
  board: number[];
  bigBlind: number;
  smallBlind: number;
  pot: number;
  toCall: number;
  /** All the chips it could put in this street (its bet plus its stack). */
  ceiling: number;
  opponents: PublicPlayer[];
  /** 0 acts first after the flop, 1 acts last (the button). */
  position: number;
  /** Chips behind that are actually at stake against the deepest opponent. */
  effective: number;
  street: ClientRoomView["hand"]["phase"];
  /** Bets and raises already made on this street (the blinds don't count). */
  raises: number;
}

function spotOf(view: ClientRoomView, botId: string, notes: TableNotes | undefined): Spot | null {
  const me = view.players.find((p) => p.id === botId);
  const { hand } = view;
  if (!me || me.seat === null || hand.activePlayerId !== botId) return null;
  if (view.you.playerId !== botId || view.you.holeCards.length !== 2) return null;
  const bigBlind = view.settings.bigBlind;
  const legal = getLegalActions(me, hand, bigBlind);
  if (legal.legalActions.length === 0) return null;

  const inHand = view.players.filter(
    (p) => p.seat !== null && (p.handStatus === "active" || p.handStatus === "all-in")
  );
  const opponents = inHand.filter((p) => p.id !== botId);
  const order = [...inHand].sort(
    (a, b) => ((a.seat! - hand.dealerSeat + 7) % 8) - ((b.seat! - hand.dealerSeat + 7) % 8)
  );
  const index = order.findIndex((p) => p.id === botId);
  const deepest = Math.max(0, ...opponents.map((o) => o.chips + o.currentBet));

  return {
    view,
    me,
    legal,
    hole: view.you.holeCards.map(cardCode),
    board: hand.communityCards.map(cardCode),
    bigBlind,
    smallBlind: view.settings.smallBlind,
    pot: view.players.reduce((sum, p) => sum + p.totalCommittedThisHand, 0),
    toCall: legal.callAmount,
    ceiling: me.chips + me.currentBet,
    opponents,
    position: order.length > 1 ? index / (order.length - 1) : 1,
    effective: Math.min(me.chips + me.currentBet, deepest),
    street: hand.phase,
    raises: raisesSoFar(view, notes),
  };
}

/** How many bets and raises this street has seen, from the table's notes
 * (or, before there are any, from the size of the bet). */
function raisesSoFar(view: ClientRoomView, notes: TableNotes | undefined): number {
  const hand = notes?.hand;
  if (hand && hand.handNumber === view.hand.handNumber && hand.street === view.hand.phase) return hand.raisesThisStreet;
  if (view.hand.phase === "preflop") return view.hand.currentBetAmount > view.settings.bigBlind ? 1 : 0;
  return view.hand.currentBetAmount > 0 ? 1 : 0;
}

/** What each opponent's betting this hand says about their cards, for the
 * simulation: a preflop raiser holds something, a caller something less,
 * anyone else could have anything. How much a bot believes it is its skill. */
function rangesFor(spot: Spot, notes: TableNotes | undefined, skill: Skill): OpponentRange[] {
  const hand = notes && notes.hand.handNumber === spot.view.hand.handNumber ? notes.hand : undefined;
  return spot.opponents.map((o) => {
    const reads = readsOf(notes?.stats.get(o.id));
    const raised = hand?.raisedPreflop.get(o.id) ?? 0;
    const called = hand?.voluntary.has(o.id) ?? false;
    const confidence = 0.2 + 0.6 * skill.reads;
    if (raised > 0) {
      // Each re-raise narrows it again.
      const share = clamp((skill.reads ? reads.pfr : 0.18) * Math.pow(0.55, raised - 1), 0.03, 0.5);
      return { minPercentile: 1 - share, confidence: skill.reads ? confidence : 0.25 };
    }
    if (called) {
      const share = clamp(skill.reads ? reads.vpip : 0.35, 0.12, 0.8);
      return { minPercentile: 1 - share, confidence: skill.reads ? confidence * 0.8 : 0.15 };
    }
    return { minPercentile: 0, confidence: 0 };
  });
}

/** Bets and raises after the flop usually mean strength — less so from a
 * player who's been caught bluffing, bets all the time or plays every hand,
 * and most of all from one who hardly plays any — so a reading bot shades
 * its equity down for each one it faces. (Tuned by simulation: with less,
 * careful players' bets got paid off and Hard only broke even with them.) */
function aggressionDiscount(spot: Spot, notes: TableNotes | undefined, skill: Skill): number {
  if (!notes || notes.hand.handNumber !== spot.view.hand.handNumber || skill.reads === 0) return 0;
  let discount = 0;
  for (const o of spot.opponents) {
    const shots = notes.hand.aggressionPostflop.get(o.id) ?? 0;
    if (!shots) continue;
    const reads = readsOf(notes.stats.get(o.id));
    discount += Math.min(shots, 3) * 0.17 * skill.reads * (1 - reads.bluffiness) * (1.25 - reads.aggression * 0.6) * (1.3 - Math.min(1, reads.vpip * 1.6));
  }
  return Math.min(discount, 0.4);
}

/** How likely a bet gets everyone to fold, as far as this bot can tell. */
function foldChance(spot: Spot, notes: TableNotes | undefined, skill: Skill): number {
  if (!spot.opponents.length) return 0;
  const per = spot.opponents.map((o) =>
    o.handStatus === "all-in" ? 0 : skill.reads ? readsOf(notes?.stats.get(o.id)).foldToBet : 0.45
  );
  return per.reduce((all, f) => all * f, 1);
}

/** Rounds a bet to chips a person would pick: steps of the small blind,
 * or of the big blind once it's big. */
function tidyAmount(amount: number, spot: Spot): number {
  const step = amount > spot.bigBlind * 25 ? spot.bigBlind : Math.max(1, spot.smallBlind);
  return Math.round(amount / step) * step;
}

function raiseTo(spot: Spot, target: number): Intent {
  const { legal } = spot;
  if (legal.minRaiseToAmount === null || legal.maxRaiseToAmount === null) {
    return legal.legalActions.includes("all-in") && target >= spot.ceiling ? { kind: "shove" } : { kind: "call" };
  }
  const to = clamp(tidyAmount(target, spot), legal.minRaiseToAmount, legal.maxRaiseToAmount);
  // Most of the stack would go in anyway: put it all in.
  if (to >= legal.maxRaiseToAmount * 0.8) return { kind: "shove" };
  return { kind: "raise", to };
}

/** A bet or raise worth `fraction` of the pot (after calling what's owed). */
function potBet(spot: Spot, fraction: number): Intent {
  const behind = spot.pot + spot.toCall;
  return raiseTo(spot, spot.view.hand.currentBetAmount + Math.max(fraction * behind, spot.bigBlind));
}

function betFraction(p: Personality, strength: number, random: () => number, bluff = false): number {
  const base = bluff ? p.sizing * 0.9 : p.sizing * (0.75 + strength * 0.5);
  return clamp(base * (1 + (random() * 2 - 1) * p.sizingSpread * 0.5), 0.25, 2);
}

/** Turns what the bot wants into an action the rules allow right now. */
function toAction(intent: Intent, spot: Spot): ActionRequest {
  const can = (a: string) => spot.legal.legalActions.includes(a as never);
  // Everyone left is all in: there's nobody to raise against (the rules
  // would only hand the extra back), so the most it does is call.
  if ((intent.kind === "raise" || intent.kind === "shove") && !spot.opponents.some((o) => o.handStatus === "active")) {
    intent = { kind: "call" };
  }
  switch (intent.kind) {
    case "fold":
      // Never folds when it could check for free.
      return can("check") ? { action: "check" } : { action: "fold" };
    case "check":
      return can("check") ? { action: "check" } : can("call") ? { action: "call" } : { action: "fold" };
    case "call":
      return can("call") ? { action: "call" } : can("check") ? { action: "check" } : { action: "fold" };
    case "shove":
      if (can("all-in")) return { action: "all-in" };
      return can("call") ? { action: "call" } : { action: "check" };
    case "raise": {
      const kind = spot.view.hand.currentBetAmount === 0 ? "bet" : "raise";
      if (can(kind)) return { action: kind, amount: intent.to };
      return can("call") ? { action: "call" } : { action: "check" };
    }
  }
}

/** What a decision came to, with what's needed to tell how hard it was. */
interface Choice {
  intent: Intent;
  equity?: number;
  /** The share of the pot it needed to carry on, when it faced a bet. */
  need?: number;
  why: string;
  /** Nothing to think about: a junk hand folded, a free check with nothing. */
  trivial?: boolean;
}

/** How hard a decision is (see BotDecision.effort): how close it was, how
 * much of the stack rides on it, how big the pot is, and the river last. */
function effortOf(spot: Spot, choice: Choice): number {
  if (choice.trivial) return 0;
  const { intent } = choice;
  const putIn =
    intent.kind === "shove" ? spot.ceiling - spot.me.currentBet
      : intent.kind === "raise" ? intent.to - spot.me.currentBet
        : 0;
  // What it's choosing to risk, or choosing not to call.
  const stakes = clamp(Math.max(spot.toCall, putIn) / Math.max(1, spot.ceiling), 0, 1);
  const potShare = clamp(spot.pot / Math.max(1, spot.pot + spot.ceiling), 0, 1);
  const close =
    choice.equity !== undefined && choice.need !== undefined
      ? 1 - clamp(Math.abs(choice.equity - choice.need) / 0.18, 0, 1)
      : 0.25;
  const street = spot.street === "river" ? 0.1 : spot.street === "preflop" ? -0.05 : 0;
  return clamp(0.08 + 0.42 * close + 0.32 * Math.sqrt(stakes) + 0.18 * potShare + street, 0, 1);
}

function holdingOf(spot: Spot, choice: Choice): Holding {
  if (spot.street === "preflop") {
    const pct = preflopPercentile(spot.hole[0], spot.hole[1]);
    return pct >= 0.85 ? "strong" : pct < 0.55 ? "weak" : "fair";
  }
  if (choice.equity === undefined) return "fair";
  return choice.equity >= 0.7 ? "strong" : choice.equity < 0.45 ? "weak" : "fair";
}

/** How long a person would take: an obvious fold or check well under a
 * second, a close call for a lot of chips a few seconds, now and then a
 * long tank. Its Regular's tempo stretches the hard ones more than the
 * easy ones: even a slow player folds junk quickly. */
function thinkTime(effort: number, p: Personality, random: () => number): number {
  let ms = 420 + random() * 380 + effort * (450 + random() * 2600);
  if (effort > 0.75 && random() < 0.25) ms += 1000 + random() * 1500;
  const tempo = p.tempo * (1 + (random() * 2 - 1) * p.chaos * 0.6);
  return ms * Math.max(0.45, 1 + (tempo - 1) * (0.35 + 0.65 * effort));
}

function decidePreflop(spot: Spot, p: Personality, skill: Skill, notes: TableNotes | undefined, random: () => number): Choice {
  const { bigBlind } = spot;
  const pct = preflopPercentile(spot.hole[0], spot.hole[1]);
  const positionLean = (spot.position - 0.5) * 0.16 * skill.position;
  const facingRaise = spot.view.hand.currentBetAmount > bigBlind;
  const stackInBlinds = spot.ceiling / bigBlind;

  // Short stacked: all in or out.
  if (stackInBlinds <= 12) {
    const share = facingRaise ? p.vpip * 0.45 + p.shove * 0.1 : p.vpip * 0.85 + p.shove * 0.25 + positionLean;
    if (pct >= 1 - clamp(share, 0.05, 0.7)) return { intent: { kind: "shove" }, why: "short-stack shove" };
    return { intent: { kind: "fold" }, why: "short-stack fold", trivial: true };
  }

  if (!facingRaise) {
    const raiseCut = 1 - clamp(p.pfr + positionLean, 0.03, 0.9);
    const playCut = 1 - clamp(p.vpip + positionLean, 0.05, 0.95);
    const limpers = spot.opponents.filter((o) => o.currentBet >= bigBlind).length;
    const open = () =>
      raiseTo(spot, bigBlind * (2.2 + p.sizing * 1.5) * (1 + (random() * 2 - 1) * p.sizingSpread * 0.3) + limpers * bigBlind);
    if (pct >= raiseCut) return { intent: open(), why: "open raise" };
    if (pct >= playCut) {
      return random() < p.aggression * 0.45 ? { intent: open(), why: "raise to play" } : { intent: { kind: "call" }, why: "limp" };
    }
    if (random() < p.bluff * 0.12 * (0.5 + spot.position)) return { intent: open(), why: "steal" };
    return { intent: { kind: "fold" }, why: "not playing this", trivial: true };
  }

  // Facing a raise: what the raise says about their cards, against the price.
  const equity = estimateEquity({
    hole: spot.hole,
    board: [],
    opponents: rangesFor(spot, notes, skill),
    iterations: Math.round(skill.iterations * 0.6),
    random,
  }) + (random() * 2 - 1) * skill.equityNoise;
  const potOdds = spot.toCall / (spot.pot + spot.toCall);
  const need =
    potOdds * skill.potOdds + (1 - skill.potOdds) * 0.42 - p.stickiness * 0.08 + (spot.toCall > spot.ceiling * 0.4 ? 0.05 : 0);
  // Each re-raise asks for a better hand to go again.
  const premium = pct >= 1 - clamp(p.pfr * 0.28 * Math.pow(0.5, Math.max(0, spot.raises - 1)), 0.01, 0.2);
  const willing = pct >= 1 - clamp(p.vpip * 0.6 + positionLean, 0.04, 0.8);
  const reraise = () => raiseTo(spot, spot.view.hand.currentBetAmount * (2.6 + p.sizing * 0.8 - spot.position * 0.3));

  if (premium) {
    // All in with the best hands only when stacks are short enough for it
    // to make sense: nobody shoves 300 big blinds over a raise.
    const shoveable = spot.effective <= bigBlind * 40 || spot.effective < spot.pot * 3;
    return shoveable || (random() < p.shove * 0.4 && spot.effective <= bigBlind * 100)
      ? { intent: { kind: "shove" }, equity, need, why: "premium shove" }
      : { intent: reraise(), equity, need, why: "premium re-raise" };
  }
  if (willing && equity >= need) {
    return random() < p.aggression * 0.25 && equity > need + 0.12
      ? { intent: reraise(), equity, need, why: "re-raise" }
      : { intent: { kind: "call" }, equity, need, why: "call the raise" };
  }
  if (equity >= need && random() < p.stickiness) return { intent: { kind: "call" }, equity, need, why: "sticky call" };
  if (willing && random() < p.bluff * 0.1 && spot.toCall <= spot.ceiling * 0.12) {
    return { intent: reraise(), equity, need, why: "light re-raise" };
  }
  return { intent: { kind: "fold" }, equity, need, why: "fold to the raise" };
}

function decidePostflop(spot: Spot, p: Personality, skill: Skill, notes: TableNotes | undefined, random: () => number): Choice {
  const raw = estimateEquity({
    hole: spot.hole,
    board: spot.board,
    opponents: rangesFor(spot, notes, skill),
    iterations: skill.iterations,
    random,
  });
  const equity = clamp(raw - aggressionDiscount(spot, notes, skill) + (random() * 2 - 1) * skill.equityNoise, 0, 1);
  const opponents = Math.max(1, spot.opponents.length);
  const valueCut = clamp(0.56 + 0.09 * (opponents - 1), 0.56, 0.85);
  const lastCard = spot.street === "river";
  const folds = foldChance(spot, notes, skill);
  // Committed already: with little behind next to the pot, any decent hand goes in.
  const committed = spot.effective <= spot.pot * 0.8;
  // Deep enough that moving all in would be a wild overbet.
  const shoveable = spot.effective <= spot.pot * 4;

  if (spot.toCall === 0) {
    if (equity >= valueCut) {
      if (equity > 0.8 && !lastCard && random() < p.trap) return { intent: { kind: "check" }, equity, why: "trap" };
      if (committed && equity > 0.6) return { intent: { kind: "shove" }, equity, why: "get it in" };
      if (random() < 0.3 + p.aggression * 0.7) {
        if (shoveable && random() < p.shove * 0.12 && equity > 0.75) return { intent: { kind: "shove" }, equity, why: "value shove" };
        return { intent: potBet(spot, betFraction(p, equity, random)), equity, why: "value bet" };
      }
      return { intent: { kind: "check" }, equity, why: "check a good hand" };
    }
    if (!lastCard && equity >= 0.34 && random() < p.aggression * p.bluff * 1.1 + 0.05) {
      return { intent: potBet(spot, betFraction(p, equity, random, true)), equity, why: "semi-bluff" };
    }
    const bluffChance =
      p.bluff * (0.4 + folds) * (opponents === 1 ? 1 : 0.45 / (opponents - 1)) * (spot.position >= 0.5 ? 1.15 : 0.8);
    if (equity < 0.34 && random() < bluffChance) {
      return { intent: potBet(spot, betFraction(p, equity, random, true)), equity, why: "bluff" };
    }
    return { intent: { kind: "check" }, equity, why: "check" };
  }

  const potOdds = spot.toCall / (spot.pot + spot.toCall);
  const need = potOdds * skill.potOdds + (1 - skill.potOdds) * 0.38 - p.stickiness * 0.08 - (lastCard ? 0 : 0.02);
  // A raise war needs a better hand at every step, and after three only
  // the very best goes again.
  const raiseCut = clamp(valueCut + 0.1 + spot.raises * 0.07, 0.65, 0.95);
  const mayRaise = spot.raises < 3 || equity > 0.92;

  if (mayRaise && equity >= raiseCut && random() < 0.25 + p.aggression * 0.6) {
    if (!lastCard && random() < p.trap * 0.5) return { intent: { kind: "call" }, equity, need, why: "slow-play" };
    if (committed || (shoveable && random() < p.shove * 0.15)) return { intent: { kind: "shove" }, equity, need, why: "raise all in" };
    return { intent: potBet(spot, betFraction(p, equity, random)), equity, need, why: "value raise" };
  }
  if (equity >= need) {
    return committed && equity > 0.5
      ? { intent: { kind: "shove" }, equity, need, why: "committed" }
      : { intent: { kind: "call" }, equity, need, why: "priced in" };
  }
  if (opponents === 1 && spot.toCall < spot.ceiling * 0.25 && random() < p.bluff * 0.12 * (0.4 + folds)) {
    return { intent: potBet(spot, betFraction(p, equity, random, true)), equity, need, why: "bluff raise" };
  }
  if (spot.toCall <= spot.pot * 0.1 && random() < p.stickiness) return { intent: { kind: "call" }, equity, need, why: "too cheap to fold" };
  return { intent: { kind: "fold" }, equity, need, why: "fold" };
}

/** An easy bot's slip: what a beginner does without thinking it through. */
function slip(spot: Spot, random: () => number): Intent {
  if (spot.toCall === 0) return random() < 0.7 ? { kind: "check" } : potBet(spot, 0.3 + random() * 0.4);
  // Calling off a whole stack on a whim is more than a slip.
  if (spot.toCall > spot.ceiling * 0.5) return { kind: "fold" };
  return random() < 0.65 ? { kind: "call" } : { kind: "fold" };
}

export function decideAction(
  view: ClientRoomView,
  botId: string,
  personality: Personality,
  skill: Skill,
  notes: TableNotes | undefined,
  random: () => number
): BotDecision | null {
  const spot = spotOf(view, botId, notes);
  if (!spot) return null;
  const p = moodOf(shortHanded(personality, view), random);

  const choice: Choice = random() < skill.mistakes
    ? { intent: slip(spot, random), why: "slip" }
    : spot.street === "preflop"
      ? decidePreflop(spot, p, skill, notes, random)
      : decidePostflop(spot, p, skill, notes, random);
  const action = toAction(choice.intent, spot);
  // A check takes as long whatever it holds: a quick check with nothing and
  // a slow one with something would tell the table which is which.
  const effort = action.action === "check"
    ? effortOf(spot, { intent: { kind: "check" }, why: choice.why })
    : effortOf(spot, choice);
  return {
    action,
    thinkMs: thinkTime(effort, p, random),
    effort,
    equity: choice.equity,
    holding: holdingOf(spot, choice),
    why: choice.why,
  };
}

/** Run it once or twice, when an all-in leaves it and one other player to decide. */
export function decideRunIt(personality: Personality, random: () => number): { choice: RunItChoice; thinkMs: number } {
  return {
    choice: random() < personality.runTwice ? "twice" : "once",
    thinkMs: (900 + random() * 1400) * personality.tempo,
  };
}
