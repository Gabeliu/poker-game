import { describe, expect, it } from "vitest";
import { paceMove, type PaceInput } from "@/server/socket/botDriver";

const base: PaceInput = {
  thinkMs: 1000, effort: 0.3, firstOnStreet: false, preflop: false, afterShow: false, timeLeftMs: 30_000, watching: false,
};
const mid = () => 0.5;

describe("when an AI player acts", () => {
  it("is its own think time when nothing else is going on", () => {
    expect(paceMove(base, mid)).toBe(1000);
  });

  it("waits for a new hand's or street's cards to land first", () => {
    expect(paceMove({ ...base, firstOnStreet: true, preflop: true }, mid)).toBe(2000);
    expect(paceMove({ ...base, firstOnStreet: true }, mid)).toBe(1700);
  });

  it("takes in a bet or raise before answering, a junk fold less than a real decision", () => {
    const fold = paceMove({ ...base, thinkMs: 500, effort: 0, afterShow: true }, mid);
    const think = paceMove({ ...base, thinkMs: 500, effort: 0.4, afterShow: true }, mid);
    expect(fold).toBe(850);
    expect(think).toBe(1400);
  });

  it("goes quicker when only AI players are left in the hand", () => {
    expect(paceMove({ ...base, watching: true }, mid)).toBe(600);
    expect(paceMove({ ...base, thinkMs: 3000, watching: true }, mid)).toBeLessThan(paceMove({ ...base, thinkMs: 3000 }, mid));
  });

  it("is never instant and always leaves time on the turn clock", () => {
    expect(paceMove({ ...base, thinkMs: 10 }, mid)).toBe(450);
    expect(paceMove({ ...base, thinkMs: 9000 }, mid)).toBe(6000);
    expect(paceMove({ ...base, thinkMs: 9000, timeLeftMs: 4000 }, mid)).toBe(2500);
    // Hardly any clock left: as soon as a person-like moment allows.
    expect(paceMove({ ...base, thinkMs: 3000, timeLeftMs: 1000 }, mid)).toBe(450);
  });
});
