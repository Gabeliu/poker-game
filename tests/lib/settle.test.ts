import { describe, expect, it } from "vitest";
import { settleUp } from "@/lib/settle";
import type { BuyInSummary } from "@/lib/types";

const row = (name: string, net: number, extra: Partial<BuyInSummary> = {}): BuyInSummary =>
  ({ playerId: name, name, buys: [{ amount: 2_000, at: 1 }], total: 2_000, stack: 2_000 + net, ...extra });
const said = (rows: BuyInSummary[]) => settleUp(rows).map((p) => `${p.from.name}>${p.to.name} ${p.amount}`);

describe("settling up", () => {
  it("is nobody owing anybody while everyone's level", () => {
    expect(said([row("Ana", 0), row("Ben", 0)])).toEqual([]);
    expect(said([])).toEqual([]);
  });

  it("pairs off whoever owes exactly what somebody is up", () => {
    expect(said([row("Ana", 300), row("Ben", -500), row("Cy", 500), row("Di", -300)])).toEqual(["Ben>Cy 500", "Di>Ana 300"]);
  });

  it("splits the biggest debt over the biggest winners, and counts people who've left", () => {
    expect(said([row("Ana", 900), row("Ben", -1_500, { left: true }), row("Cy", 600)])).toEqual(["Ben>Ana 900", "Ben>Cy 600"]);
  });

  it("always puts everyone back to nothing, with fewer payments than people", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round++) {
      const nets = Array.from({ length: 2 + Math.floor(rand() * 7) }, () => Math.round((rand() - 0.5) * 8_000));
      nets[0] -= nets.reduce((a, b) => a + b, 0);
      const rows = nets.map((n, i) => row(`p${i}`, n)), left = new Map(rows.map((r, i) => [r.name, nets[i]]));
      const payments = settleUp(rows);
      for (const p of payments) {
        expect(p.amount).toBeGreaterThan(0);
        left.set(p.from.name, left.get(p.from.name)! + p.amount);
        left.set(p.to.name, left.get(p.to.name)! - p.amount);
      }
      expect([...left.values()].every((n) => n === 0)).toBe(true);
      expect(payments.length).toBeLessThan(Math.max(1, nets.filter(Boolean).length) || 1);
    }
  });

  it("says nothing with an AI player up or down, or when the chips don't add up", () => {
    expect(said([row("Ana", 300), row("Riot", -300, { bot: true })])).toEqual([]);
    expect(said([row("Ana", 300), row("Ben", -200)])).toEqual([]);
    expect(said([row("Ana", 300), row("Ben", -300), row("Riot", 0, { bot: true })])).toEqual(["Ben>Ana 300"]);
  });
});
