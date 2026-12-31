import type { CharacterId } from "./characters";
import type { ClientRoomView } from "./types";

/** What somebody's done so far tonight, as the server counts it at the end of
 * every hand (server/services/clubService.ts). */
export interface NightTally {
  hands: number;
  /** Hands they came out of with more than they went in with. */
  won: number;
  /** The most they've made in one hand. */
  best: number;
  folds: number;
  allIns: number;
  /** Things thrown at people. */
  throws: number;
}

export const newTally = (): NightTally => ({ hands: 0, won: 0, best: 0, folds: 0, allIns: 0, throws: 0 });

/** What the paper has a column for. */
export type ColumnId = "pot" | "shove" | "arm" | "rock" | "streak";
export interface Column { id: ColumnId; name: string; character: CharacterId | null; n: number; of: number }

/** The front page of the table's own paper: who's having the best night, who
 * paid for it, and who else did something worth a column. */
export interface Edition {
  star: { name: string; character: CharacterId | null; net: number };
  /** Whoever's down the most. */
  payer: string | null;
  hands: number;
  columns: Column[];
}

/** Which of `n` headlines a night gets: the same one all night, so everybody
 * at the table reads the same paper. */
export const headlineOf = (roomId: string, star: string, n: number): number =>
  [...(roomId + star)].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7) % n;

/** Tonight's paper, or null while there's no news: nobody's up yet. */
export function edition(room: Pick<ClientRoomView, "buyIns" | "players" | "club">): Edition | null {
  const rows = (room.buyIns ?? []).map((r) => ({ ...r, net: r.stack - r.total })).sort((a, b) => b.net - a.net);
  const first = rows[0], last = rows[rows.length - 1];
  if (!first || first.net <= 0) return null;
  const face = (id: string) => room.players.find((p) => p.id === id)?.character ?? null;
  const tallies = rows.flatMap((r) => {
    const tally = room.club?.night?.[r.playerId];
    return tally ? [{ ...r, tally }] : [];
  });

  const named = new Set<string>();
  /** Whoever did the most of it; level, whoever hasn't had a column yet. */
  const column = (id: ColumnId, count: (t: NightTally) => number, atLeast: number, rank = count): Column[] => {
    const [top] = tallies
      .filter((r) => count(r.tally) >= atLeast)
      .sort((a, b) => rank(b.tally) - rank(a.tally) || Number(named.has(a.playerId)) - Number(named.has(b.playerId)));
    if (!top) return [];
    named.add(top.playerId);
    return [{ id, name: top.name, character: face(top.playerId), n: count(top.tally), of: top.tally.hands }];
  };
  return {
    star: { name: first.name, character: face(first.playerId), net: first.net },
    payer: last.net < 0 ? last.name : null,
    hands: Math.max(0, ...tallies.map((r) => r.tally.hands)),
    columns: [
      ...column("pot", (t) => t.best, 1),
      ...column("shove", (t) => t.allIns, 2),
      ...column("arm", (t) => t.throws, 5),
      ...column("rock", (t) => t.folds, 4, (t) => t.folds / t.hands),
      ...column("streak", (t) => t.won, 3),
    ].slice(0, 3),
  };
}
