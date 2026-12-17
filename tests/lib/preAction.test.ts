import { describe, expect, it } from "vitest";
import type { LegalActionInfo } from "@/server/engine/betting";
import { makePreAction, preActionStillValid, resolvePreAction } from "@/lib/preAction";
import type { ClientRoomView } from "@/lib/types";

const room = (handNumber: number, phase: string) => ({ hand: { handNumber, phase } }) as unknown as ClientRoomView;
const free: LegalActionInfo = { legalActions: ["fold", "check", "bet", "all-in"], callAmount: 0, minRaiseToAmount: 10, maxRaiseToAmount: 500 };
const facing = (callAmount: number): LegalActionInfo => ({ legalActions: ["fold", "call", "raise", "all-in"], callAmount, minRaiseToAmount: 40, maxRaiseToAmount: 500 });

describe("acting in advance", () => {
  it("check/fold checks when it's free and folds to a bet", () => {
    const pre = makePreAction("check-fold", room(3, "flop"), 0);
    expect(resolvePreAction(pre, free)).toEqual({ action: "check" });
    expect(resolvePreAction(pre, facing(20))).toEqual({ action: "fold" });
  });

  it("check is dropped the moment someone bets", () => {
    const pre = makePreAction("check", room(3, "flop"), 0);
    expect(preActionStillValid(pre, room(3, "flop"), 0)).toBe(true);
    expect(preActionStillValid(pre, room(3, "flop"), 20)).toBe(false);
    expect(resolvePreAction(pre, facing(20))).toBeNull();
  });

  it("call X calls exactly X, and is dropped if the price changes", () => {
    const pre = makePreAction("call", room(3, "turn"), 20);
    expect(resolvePreAction(pre, facing(20))).toEqual({ action: "call" });
    expect(preActionStillValid(pre, room(3, "turn"), 60)).toBe(false);
    expect(resolvePreAction(pre, facing(60))).toBeNull();
  });

  it("call any calls whatever it costs, or checks when it's free", () => {
    const pre = makePreAction("call-any", room(3, "river"), 20);
    expect(resolvePreAction(pre, facing(480))).toEqual({ action: "call" });
    expect(resolvePreAction(pre, free)).toEqual({ action: "check" });
    expect(preActionStillValid(pre, room(3, "river"), 480)).toBe(true);
  });

  it("never carries into the next hand", () => {
    const pre = makePreAction("call-any", room(3, "river"), 0);
    expect(preActionStillValid(pre, room(4, "preflop"), 0)).toBe(false);
  });
});
