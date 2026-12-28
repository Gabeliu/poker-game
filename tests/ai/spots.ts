import type { CoachStudy } from "@/lib/academy";
import type { LoggedMove } from "@/server/ai/observer";
import { randomFrom } from "@/server/ai/solver/cards";
import { Coach, type Decision } from "@/server/ai/solver/coach";
import type { Spot } from "@/server/ai/solver/spot";

/** "Ah Kd" as the solver's card numbers. */
export const cards = (text: string): number[] => text.split(" ").filter(Boolean).map((c) => "23456789TJQKA".indexOf(c[0]) * 4 + "cdhs".indexOf(c[1]));

/**
 * A decision written out by hand. Seats are named as they act before the
 * flop, the last three always "btn sb bb" ("btn bb" one against one), and
 * the betting is "who does what": f, k (check), c, r12.5 (raise to so many
 * big blinds), a (all in). Streets are parted by a bar.
 */
export function spotOf(o: { seats: string; me: string; hole: string; board?: string; log: string; stack?: number; stacks?: Record<string, number>; table?: string; hand?: number }): Spot {
  const bb = 10, order = o.seats.split(" "), n = order.length;
  const turn = n === 2 ? ["bb", "btn"] : ["sb", "bb", ...order.filter((s) => s !== "sb" && s !== "bb")];
  const players = turn.map((id) => ({ id, chips: (o.stacks?.[id] ?? o.stack ?? 100) * bb, blind: id === "bb" ? bb : id === "sb" || (n === 2 && id === "btn") ? bb / 2 : 0 }));
  const put = new Map(players.map((p) => [p.id, p.blind])), total = new Map(put), log: LoggedMove[] = [];
  let bet = bb, raise = bb, street = 0;
  for (const part of o.log.split("|")) {
    if (street) { put.forEach((_, id) => put.set(id, 0)); bet = 0; raise = bb; }
    for (const [player, act] of part.trim().split(/\s*,\s*/).filter(Boolean).map((x) => x.split(" "))) {
      const had = put.get(player)!, left = players.find((p) => p.id === player)!.chips - total.get(player)!;
      let to = had;
      if (act === "c") to = Math.min(bet, had + left);
      if (act[0] === "r") to = Math.round(Number(act.slice(1)) * bb);
      if (act === "a") to = had + left;
      const kind = act === "f" ? "fold" : act === "k" ? "check" : act === "c" || to <= bet ? "call" : "raise";
      if (kind === "raise") { raise = Math.max(raise, to - bet); bet = to; }
      put.set(player, to);
      total.set(player, total.get(player)! + to - had);
      log.push({ player, street, kind, to, put: to - had, allIn: to - had >= left && to > had });
    }
    street++;
  }
  const mine = players.find((p) => p.id === o.me)!, left = mine.chips - total.get(o.me)!, had = put.get(o.me)!;
  const max = had + left;
  return {
    table: o.table ?? "test", hand: o.hand ?? 1, me: o.me, hole: cards(o.hole), board: cards(o.board ?? ""), bigBlind: bb, players, log, reads: {},
    pot: [...total.values()].reduce((a, b) => a + b, 0), toCall: Math.min(left, Math.max(0, bet - had)),
    minRaise: max > bet ? Math.min(max, bet + raise) : null, maxRaise: max > bet ? max : null,
  };
}

/** Everything there is to work out, worked out. */
export function settle(coach: Coach, spot: Spot, until: "done" | "ready" = "done"): Decision {
  const d = coach.open(spot);
  while (!d.step(until === "done" ? 1000 : 100)) if (until === "ready" && d.ready) break;
  return d;
}
export const study = (spot: Spot, seed = 1): CoachStudy => settle(new Coach(randomFrom(seed)), spot).study(true);
export const share = (s: CoachStudy, kind: string): number => s.moves.reduce((sum, m) => sum + (m.kind === kind ? m.share : 0), 0);
export const worth = (s: CoachStudy, kind: string): number => Math.max(...s.moves.filter((m) => m.kind === kind).map((m) => m.ev));
