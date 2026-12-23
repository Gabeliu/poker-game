import { afterAll, beforeAll, expect, it } from "vitest";
import { Brain } from "@/server/ai/solver/brain";
import type { Spot } from "@/server/ai/solver/spot";
import { think, thinkInline } from "@/server/ai/solver/thinker";

/**
 * The solver on its real thread (every other test thinks in place). The
 * thread has to load itself: it once leaned on the server's own loader,
 * which worked here and not on the older Node the live site runs.
 */

const card = (s: string) => "23456789TJQKA".indexOf(s[0]) * 4 + "cdhs".indexOf(s[1]);

/** Ace-king on the button, first to act at 160 big blinds. */
const spot: Spot = {
  table: "THREAD", hand: 1, me: "a", hole: ["Ah", "Kd"].map(card), board: [], bigBlind: 50,
  players: [{ id: "b", chips: 8000, blind: 50 }, { id: "a", chips: 8000, blind: 25 }],
  log: [], reads: { b: { hands: 0, vpip: 0.3, pfr: 0.2, aggression: 0.4, foldToBet: 0.4, bluffiness: 0.3 } },
  pot: 75, toCall: 25, minRaise: 100, maxRaise: 8000,
};

beforeAll(() => thinkInline(null));
afterAll(() => thinkInline(new Brain()));

it("answers from a thread of its own", async () => {
  const { moves } = await think(spot, { ms: 500 });
  expect(moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1, 1);
  expect(moves.filter((m) => m.kind === "raise").reduce((sum, m) => sum + m.share, 0)).toBeGreaterThan(0.6);
}, 20_000);
