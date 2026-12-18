import { afterEach, describe, expect, it, vi } from "vitest";
import type { TableThrow } from "@/lib/club";
import { broadcastThrow } from "@/server/socket/broadcast";

afterEach(() => vi.useRealTimers());

describe("broadcastThrow", () => {
  it("sends the first throw at once and gathers the rest, losing none", () => {
    vi.useFakeTimers();
    const sent: string[][] = [];
    const emit = vi.fn((event: string, p: { roomId: string; throws: TableThrow[] }) => {
      expect([event, p.roomId]).toEqual(["club:thrown", "r1"]);
      sent.push(p.throws.map((t) => t.id));
    });
    const io = { to: () => ({ emit }) } as unknown as Parameters<typeof broadcastThrow>[0];
    const toss = (id: number) => broadcastThrow(io, "r1", { id: String(id), from: "a", to: "b", item: "fish", at: 0, n: 1, since: 0 });

    toss(0);
    expect(sent).toEqual([["0"]]);
    // A whole table holding the button down for a second.
    for (let i = 1; i <= 100; i++) {
      vi.advanceTimersByTime(10);
      toss(i);
    }
    vi.advanceTimersByTime(1_000);
    expect(sent.length).toBeLessThanOrEqual(12);
    expect(sent.flat()).toEqual(Array.from({ length: 101 }, (_, i) => String(i)));
    expect(vi.getTimerCount()).toBe(0);
  });
});
