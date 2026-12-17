import { describe, expect, it } from "vitest";
import { tableCues } from "@/lib/tableMotion";
import { preview } from "@/app/motion/fixtures";

describe("table motion from authoritative snapshots", () => {
  it("throws the blinds once even if the next action is on a new hand", () => {
    const [before, deal] = preview("Deal", 1, 0);
    expect(tableCues(before, deal).map(e => e.kind === "bet" && e.amount)).toEqual([25, 50]);
    const call = structuredClone(deal);
    call.stateVersion++;
    call.players[2].currentBet = 50;
    call.players[2].totalCommittedThisHand = 50;
    expect(tableCues(deal, call)).toEqual([
      { kind: "bet", player: "Scout", amount: 50, heavy: false },
      { kind: "action", player: "Scout", label: "Call" },
    ]);
  });

  it("keeps the closing call when the flop and the reset arrive together", () => {
    const [before, flop] = preview("Flop", 1, 1);
    before.players[0].totalCommittedThisHand -= 25;
    expect(tableCues(before, flop)).toContainEqual({ kind: "bet", player: "Pip", amount: 25, heavy: false });
  });

  it("never replays a duplicate, stale, or chat-only view", () => {
    const [before, after] = preview("All in", 1, 0);
    expect(tableCues(before, after)).toContainEqual({ kind: "action", player: "Pip", label: "All in" });
    expect(tableCues(after, before)).toEqual([]);
    expect(tableCues(after, structuredClone(after))).toEqual([]);
    expect(tableCues(after, { ...structuredClone(after), stateVersion: 3 })).toEqual([]);
  });

  it("pools side pots by player, but pays each board independently", () => {
    const [before, first] = preview("Showdown", 6, 0);
    const result = first.hand.result!;
    result.winners.push({ ...result.winners[0], potId: "side", amount: 40 });
    first.hand.secondBoard = { result: null, communityCards: [] };
    expect(tableCues(before, first)).toEqual([
      { kind: "showdown", title: "Full house", rank: 6, run: 1 },
      { kind: "win", player: "Pip", amount: 490, run: 1, rank: 6 },
    ]);
    const second = structuredClone(first);
    second.stateVersion++;
    second.hand.secondBoard!.result = structuredClone(result);
    const events = tableCues(first, second);
    expect(events).toHaveLength(2);
    expect(events.every(e => "run" in e && e.run === 2)).toBe(true);
    expect(tableCues(second, { ...structuredClone(second), stateVersion: 4 })).toEqual([]);
  });

  it("stamps a heads-up all-in once, on the call that sends it to the cards", () => {
    const [before, called] = preview("Face-off", 1, 0);
    expect(tableCues(before, called)).toEqual([
      { kind: "bet", player: "Pip", amount: 2350, heavy: false },
      { kind: "action", player: "Pip", label: "Call" },
      { kind: "faceoff", players: ["Pip", "Clover"] },
    ]);
    // Not again when someone picks once or twice…
    const picked = structuredClone(called);
    picked.stateVersion++;
    picked.hand.runItDecision!.choices.Pip = "twice";
    expect(tableCues(called, picked)).toEqual([]);
    // …and the same moment without a decision (run it twice switched off).
    const direct = structuredClone(called);
    direct.hand.runItDecision = null;
    direct.hand.runout = { runs: 1, streetsRemaining: 1, nextRevealAt: null, activeRun: 1 };
    expect(tableCues(before, direct)).toContainEqual({ kind: "faceoff", players: ["Pip", "Clover"] });
  });

  it("keeps the face-off to two players", () => {
    const [before, called] = preview("Face-off", 1, 2);
    expect(tableCues(before, called)).toContainEqual({ kind: "faceoff", players: ["Pip", "Scout"] });
    for (const view of [before, called]) view.players[1].handStatus = "active";
    expect(tableCues(before, called).some(e => e.kind === "faceoff")).toBe(false);
  });

  it.each([["Run once", 1], ["Run twice", 2]] as const)("stamps %s when the decision resolves", (scene, runs) => {
    const [before, after] = preview(scene, 1, 0);
    expect(tableCues(before, after)).toEqual([{ kind: "runit", runs }]);
    expect(tableCues(after, { ...structuredClone(after), stateVersion: 3 })).toEqual([]);
  });

  it.each([0,1,2,3,4,5,6,7,8])("reads rank %i from revealed hands only", rank => {
    const [before, win] = preview("Showdown", rank, 1);
    expect(tableCues(before, win)).toContainEqual(expect.objectContaining({ kind: "showdown", rank }));
    win.hand.result!.revealedHands = {};
    expect(tableCues(before, win)).toEqual([{ kind: "win", player: "Clover", amount: 450, run: 0, rank: -1 }]);
  });
});
