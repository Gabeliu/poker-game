import type { ClientRoomView } from "@/lib/types";
import { getLegalActions } from "@/server/engine/betting";
import { cardCode } from "../fastEval";
import { readsOf, type LoggedMove, type Reads, type TableNotes } from "../observer";

/**
 * A decision, written down for the solver: whose it is, their own cards, the
 * board as it stands, and what everyone has been seen to do. It is made from
 * the view that player was sent and the notes of someone watching, so there
 * is nothing in it about anyone else's cards or the cards to come. It's all
 * the solver ever gets.
 */
export interface Spot {
  /** Which table and hand, to keep the work done on earlier streets. */
  table: string;
  hand: number;
  me: string;
  /** Their own cards (one of them, while Ghost's lights are out). */
  hole: number[];
  board: number[];
  bigBlind: number;
  /** Everyone dealt in, in the order they act after the flop: the button last. */
  players: { id: string; chips: number; blind: number }[];
  log: LoggedMove[];
  reads: Record<string, Reads & { hands: number }>;
  pot: number;
  toCall: number;
  /** The street totals a raise may go to, if there can be one. */
  minRaise: number | null;
  maxRaise: number | null;
}

/** Null when it isn't their turn, or the hand wasn't seen from its start. */
export function spotFrom(view: ClientRoomView, notes: TableNotes | undefined, playerId: string): Spot | null {
  const { hand } = view;
  const me = view.players.find((p) => p.id === playerId);
  if (!me || !notes || hand.activePlayerId !== playerId || view.you.playerId !== playerId) return null;
  if (!view.you.holeCards.length || notes.hand.handNumber !== hand.handNumber || notes.hand.dealt.length < 2) return null;
  const { dealt, log } = notes.hand;
  // What was seen has to add up to what's on the table.
  for (const d of dealt) {
    const p = view.players.find((x) => x.id === d.id);
    const put = d.blind + log.reduce((sum, m) => sum + (m.player === d.id ? m.put : 0), 0);
    if (!p || Math.abs(put - p.totalCommittedThisHand) > 0.5) return null;
  }
  const legal = getLegalActions(me, hand, view.settings.bigBlind);
  if (!legal.legalActions.length) return null;
  const after = (seat: number) => (seat - hand.dealerSeat + 7) % 8;
  return {
    table: view.id,
    hand: hand.handNumber,
    me: playerId,
    hole: view.you.holeCards.map(cardCode),
    board: hand.communityCards.map(cardCode),
    bigBlind: view.settings.bigBlind,
    players: [...dealt].sort((a, b) => after(a.seat) - after(b.seat)).map(({ id, chips, blind }) => ({ id, chips, blind })),
    log: log.map((m) => ({ ...m })),
    reads: Object.fromEntries(dealt.filter((d) => d.id !== playerId).map((d) => {
      const stats = notes.stats.get(d.id);
      return [d.id, { ...readsOf(stats), hands: stats?.hands ?? 0 }];
    })),
    pot: view.players.reduce((sum, p) => sum + p.totalCommittedThisHand, 0),
    toCall: legal.callAmount,
    minRaise: legal.minRaiseToAmount,
    maxRaise: legal.maxRaiseToAmount,
  };
}
