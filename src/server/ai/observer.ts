import type { ActionLabel } from "@/lib/tableMotion";
import { tableCues } from "@/lib/tableMotion";
import type { ClientRoomView, HandPhase } from "@/lib/types";

/**
 * What the AI players have noticed about everyone at a table, from what
 * anyone watching could see: who put chips in, who raised, who folded to a
 * bet, what was shown down. It is fed the view a spectator gets (no hole
 * cards but the ones turned face up), one broadcast at a time, and works
 * out the actions from consecutive views with the same code that drives the
 * table's own action labels (tableCues), so it never knows more than the
 * table showed.
 */

export interface PlayerStats {
  /** Hands seen dealt in. */
  hands: number;
  /** Hands they put chips in before the flop of their own accord. */
  vpip: number;
  /** Hands they raised before the flop. */
  pfr: number;
  /** Bets and raises after the flop. */
  aggressive: number;
  /** Calls after the flop. */
  passive: number;
  /** Times they had a bet to answer, and how many of those they folded. */
  facedBet: number;
  foldedToBet: number;
  /** Hands they showed down, and how many of those were weak after betting. */
  showdowns: number;
  bluffsShown: number;
}

/** One thing someone did in the hand being played. */
export interface LoggedMove {
  player: string;
  /** 0 before the flop … 3 the river. */
  street: number;
  kind: "fold" | "check" | "call" | "raise";
  /** Their chips in on the street once it's done, and how many of those
   * this put in. */
  to: number;
  put: number;
  allIn: boolean;
}

/** Someone dealt in: what they had, and the blind they put in. */
export interface DealtIn {
  id: string;
  seat: number;
  chips: number;
  blind: number;
}

export interface HandNotes {
  handNumber: number;
  /** Everyone dealt in and everything done since, in order. Empty when the
   * hand was already going when the table was first looked at. */
  dealt: DealtIn[];
  log: LoggedMove[];
  street: HandPhase;
  /** Bets and raises on the street being played. */
  raisesThisStreet: number;
  /** Put chips in before the flop of their own accord. */
  voluntary: Set<string>;
  /** Raises before the flop, by player. */
  raisedPreflop: Map<string, number>;
  /** Bets and raises after the flop, by player. */
  aggressionPostflop: Map<string, number>;
  /** The last action anyone took, and when (pacing: a raise has a show). */
  lastAction: { player: string; label: ActionLabel; at: number } | null;
}

export interface TableNotes {
  last: ClientRoomView | null;
  stats: Map<string, PlayerStats>;
  hand: HandNotes;
}

const tables = new Map<string, TableNotes>();

function freshHand(view: ClientRoomView): HandNotes {
  return {
    handNumber: view.hand.handNumber,
    dealt: [],
    log: [],
    street: view.hand.phase,
    raisesThisStreet: 0,
    voluntary: new Set(),
    raisedPreflop: new Map(),
    aggressionPostflop: new Map(),
    lastAction: null,
  };
}

function statsFor(notes: TableNotes, id: string): PlayerStats {
  let s = notes.stats.get(id);
  if (!s) {
    s = { hands: 0, vpip: 0, pfr: 0, aggressive: 0, passive: 0, facedBet: 0, foldedToBet: 0, showdowns: 0, bluffsShown: 0 };
    notes.stats.set(id, s);
  }
  return s;
}

const STREETS: Partial<Record<HandPhase, number>> = { preflop: 0, flop: 1, turn: 2, river: 3 };
const VOLUNTARY: ReadonlySet<ActionLabel> = new Set(["Call", "Bet", "Raise", "All in"]);

/** A copy of what the next view will be compared with. On the server a
 * view shares the live hand with the room (a client's arrives as its own
 * copy, over the wire), so without this "before" would change along with
 * the table. Only what the comparison reads is kept. */
function snapshot(view: ClientRoomView): ClientRoomView {
  return {
    ...view,
    hand: structuredClone(view.hand),
    players: view.players.map((p) => ({ ...p })),
    chatMessages: [],
    ledger: [],
    buyInRequests: [],
    club: undefined,
  };
}

/** Takes in the next public view of a table. Views must come in the order
 * they were broadcast; one seen twice changes nothing. */
export function observeTable(view: ClientRoomView, now: number = Date.now()): TableNotes {
  let notes = tables.get(view.id);
  if (!notes) {
    notes = { last: null, stats: new Map(), hand: freshHand(view) };
    tables.set(view.id, notes);
  }
  const before = notes.last;
  if (before && view.stateVersion <= before.stateVersion) return notes;
  notes.last = snapshot(view);
  if (!before) return notes;

  if (view.hand.handNumber !== before.hand.handNumber) {
    notes.hand = freshHand(view);
    for (const p of view.players) {
      if (!p.hasHoleCards) continue;
      statsFor(notes, p.id).hands++;
      notes.hand.dealt.push({ id: p.id, seat: p.seat ?? 0, chips: p.chips + p.totalCommittedThisHand, blind: p.totalCommittedThisHand });
    }
    return notes;
  }

  const hand = notes.hand;
  // An action belongs to the street it was taken on, even when it's the
  // call that closes it (the view after it is already on the next street).
  const street = before.hand.phase;
  if (hand.street !== street) {
    hand.street = street;
    hand.raisesThisStreet = 0;
  }

  for (const cue of tableCues(before, view)) {
    if (cue.kind !== "action" || cue.label === "Offline") continue;
    const prev = before.players.find((p) => p.id === cue.player);
    const now_ = view.players.find((p) => p.id === cue.player);
    if (!prev || !now_) continue;
    const s = statsFor(notes, cue.player);
    const owed = Math.max(0, before.hand.currentBetAmount - prev.currentBet);
    const put = now_.totalCommittedThisHand - prev.totalCommittedThisHand;
    const raised = cue.label === "Bet" || cue.label === "Raise" || (cue.label === "All in" && put > owed);

    if (hand.dealt.length && street in STREETS) {
      const kind = cue.label === "Fold" ? "fold" : cue.label === "Check" ? "check" : raised ? "raise" : "call";
      hand.log.push({ player: cue.player, street: STREETS[street]!, kind, to: prev.currentBet + Math.max(0, put), put: Math.max(0, put), allIn: now_.handStatus === "all-in" });
    }
    if (owed > 0) {
      s.facedBet++;
      if (cue.label === "Fold") s.foldedToBet++;
    }
    if (street === "preflop") {
      if (VOLUNTARY.has(cue.label) && !hand.voluntary.has(cue.player)) {
        hand.voluntary.add(cue.player);
        s.vpip++;
      }
      if (raised) {
        if (!hand.raisedPreflop.has(cue.player)) s.pfr++;
        hand.raisedPreflop.set(cue.player, (hand.raisedPreflop.get(cue.player) ?? 0) + 1);
      }
    } else if (raised) {
      s.aggressive++;
      hand.aggressionPostflop.set(cue.player, (hand.aggressionPostflop.get(cue.player) ?? 0) + 1);
    } else if (cue.label === "Call" || cue.label === "All in") {
      s.passive++;
    }
    if (raised) hand.raisesThisStreet++;
    hand.lastAction = { player: cue.player, label: cue.label, at: now };
  }

  // The check that ends a hand: the table turns the cards over rather than
  // say so, but it's a decision like any other. It was their turn on the
  // river with nothing to pay, they've put nothing in, and it came to a
  // showdown.
  if (street === "river" && Object.keys(view.hand.result?.revealedHands ?? {}).length > 1 && !before.hand.result && hand.dealt.length) {
    const was = before.players.find((p) => p.id === before.hand.activePlayerId), is = view.players.find((p) => p.id === was?.id);
    if (was && is && is.handStatus !== "folded" && was.currentBet >= before.hand.currentBetAmount && is.totalCommittedThisHand === was.totalCommittedThisHand) {
      hand.log.push({ player: is.id, street: 3, kind: "check", to: was.currentBet, put: 0, allIn: false });
    }
  }

  const result = view.hand.result;
  if (result && !before.hand.result) {
    for (const [id, shown] of Object.entries(result.revealedHands)) {
      const s = statsFor(notes, id);
      s.showdowns++;
      // A high card or a pair after betting it: that was a bluff, or close.
      if (shown.rank <= 1 && (hand.aggressionPostflop.get(id) ?? 0) > 0) s.bluffsShown++;
    }
  }

  if (view.hand.phase !== street && view.hand.phase !== "hand-complete") {
    hand.street = view.hand.phase;
    hand.raisesThisStreet = 0;
  }
  return notes;
}

export function tableNotes(roomId: string): TableNotes | undefined {
  return tables.get(roomId);
}

/** The table's gone back to an earlier moment (the Academy: having another
 * go): what had been seen by then, and `view`, what there is to see now. */
export function rewindTable(view: ClientRoomView, hand: HandNotes, stats: Map<string, PlayerStats>): void {
  tables.set(view.id, { last: snapshot(view), stats, hand });
}

export function forgetTable(roomId: string): void {
  tables.delete(roomId);
}

/** What the notes on a player add up to, leaning on ordinary play until
 * there's enough seen to go on (each figure starts from a typical player's
 * and moves towards what this one has actually done). */
export interface Reads {
  vpip: number;
  pfr: number;
  /** Share of their actions after the flop that were bets or raises. */
  aggression: number;
  foldToBet: number;
  bluffiness: number;
}

export function readsOf(stats: PlayerStats | undefined): Reads {
  const s = stats ?? { hands: 0, vpip: 0, pfr: 0, aggressive: 0, passive: 0, facedBet: 0, foldedToBet: 0, showdowns: 0, bluffsShown: 0 };
  return {
    vpip: (s.vpip + 0.3 * 6) / (s.hands + 6),
    pfr: (s.pfr + 0.15 * 6) / (s.hands + 6),
    aggression: (s.aggressive + 1) / (s.aggressive + s.passive + 2),
    foldToBet: (s.foldedToBet + 0.45 * 4) / (s.facedBet + 4),
    bluffiness: (s.bluffsShown + 0.2 * 3) / (s.showdowns + 3),
  };
}
