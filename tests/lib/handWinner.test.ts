import { describe, expect, it } from "vitest";
import { handWinner } from "@/lib/tableMotion";
import { preview } from "@/app/motion/fixtures";

describe("who gets the winner's celebration", () => {
  it("the player who takes the pot at a showdown, with the cards shown", () => {
    const [before, after] = preview("Showdown", 6, 0);
    expect(handWinner(before, after)).toEqual({ player: "Pip", amount: 450, contested: true, allIn: false });
  });

  it("an uncontested pot (everyone else folded) is a win, but not a showdown", () => {
    const [before, after] = preview("Showdown", 6, 1);
    after.hand.result!.revealedHands = {};
    expect(handWinner(before, after)).toMatchObject({ player: "Clover", contested: false });
  });

  it("only on the view where the hand ends, never again, and never across hands or rooms", () => {
    const [before, after] = preview("Showdown", 6, 0);
    const later = { ...structuredClone(after), stateVersion: after.stateVersion + 1 };
    expect(handWinner(after, later)).toBeNull();
    expect(handWinner(after, before)).toBeNull();
    expect(handWinner({ ...before, hand: { ...before.hand, handNumber: 7 } }, after)).toBeNull();
    expect(handWinner({ ...before, id: "OTHER" }, after)).toBeNull();
  });

  it("nobody, when the pot is chopped or nothing was won", () => {
    const [before, after] = preview("Showdown", 6, 0);
    const result = after.hand.result!;
    result.winners = [
      { ...result.winners[0], amount: 225 },
      { ...result.winners[0], playerId: "Clover", amount: 225 },
    ];
    expect(handWinner(before, after)).toBeNull();
    // A split leaves an odd chip with one of them: still a chop.
    result.winners = [
      { ...result.winners[0], amount: 5013 },
      { ...result.winners[0], playerId: "Clover", amount: 5012 },
    ];
    expect(handWinner(before, after)).toBeNull();
    result.winners = [];
    expect(handWinner(before, after)).toBeNull();
  });

  it("adds up a player's side pots, and whoever took the most wins it", () => {
    const [before, after] = preview("Showdown", 6, 0);
    const result = after.hand.result!;
    result.winners = [
      { ...result.winners[0], playerId: "Clover", potId: "main", amount: 300 },
      { ...result.winners[0], playerId: "Pip", potId: "side", amount: 200 },
      { ...result.winners[0], playerId: "Pip", potId: "side-2", amount: 150 },
    ];
    expect(handWinner(before, after)).toMatchObject({ player: "Pip", amount: 350 });
  });

  it("counts both boards of a hand run twice, and calls it an all-in", () => {
    const [before, after] = preview("Showdown", 6, 0);
    const first = after.hand.result!;
    first.winners = [{ ...first.winners[0], amount: 225 }];
    after.hand.secondBoard = { communityCards: after.hand.communityCards, result: structuredClone(first) };
    expect(handWinner(before, after)).toEqual({ player: "Pip", amount: 450, contested: true, allIn: true });

    // Each player took one board: a chop overall, even with the odd chip
    // that went to the first board.
    after.hand.secondBoard.result!.winners = [{ ...first.winners[0], playerId: "Clover" }];
    expect(handWinner(before, after)).toBeNull();
    first.winners[0].amount = 226;
    expect(handWinner(before, after)).toBeNull();
  });

  it("knows the hand was an all-in from who was all in going into it", () => {
    const [before, after] = preview("Showdown", 6, 0);
    before.players[1].handStatus = "all-in";
    expect(handWinner(before, after)!.allIn).toBe(true);
  });
});
