import { describe, expect, it } from "vitest";
import { buildScenario, SEQUENCES, type SequenceId } from "@/app/motion/scenario";
import { tableCues } from "@/lib/tableMotion";

const sequences = Object.keys(SEQUENCES) as SequenceId[];

describe("Motion Studio scenarios behave like a real table's broadcasts", () => {
  for (const sequence of sequences) {
    for (const players of [2, 5, 8]) {
      it(`${sequence}, ${players} players: versions and server time only move forward; no one else's cards leak`, () => {
        const frames = buildScenario({ players, actor: 1, sequence, character: "mixed", run: 1 }, 1_000_000);
        expect(frames.length).toBeGreaterThan(1);
        for (let i = 1; i < frames.length; i++) {
          expect(frames[i].view.stateVersion).toBeGreaterThan(frames[i - 1].view.stateVersion);
          expect(frames[i].view.serverNow).toBeGreaterThanOrEqual(frames[i - 1].view.serverNow);
        }
        for (const { view } of frames) {
          expect(view.players).toHaveLength(players);
          // Someone else's cards only ever arrive shown down at the end of a hand.
          for (const p of view.players.slice(1)) {
            if (p.holeCardsRevealed) expect(view.hand.phase).toBe("hand-complete");
            else expect(p.holeCards).toEqual([]);
          }
          expect(view.players.every((p) => p.chips >= 0)).toBe(true);
        }
      });
    }
  }

  it("rapid raises really are six raises", () => {
    const frames = buildScenario({ players: 8, actor: 2, sequence: "rapid", character: "ace", run: 1 }, 0);
    const labels = frames.slice(1).flatMap((f, i) => tableCues(frames[i].view, f.view)).filter((c) => c.kind === "action").map((c) => c.kind === "action" && c.label);
    expect(labels.filter((l) => l === "Raise")).toHaveLength(6);
  });

  it("consecutive all-ins come from different players", () => {
    const frames = buildScenario({ players: 6, actor: 1, sequence: "allin-allin", character: "shark", run: 1 }, 0);
    const actors = frames.slice(1).flatMap((f, i) => tableCues(frames[i].view, f.view))
      .flatMap((c) => (c.kind === "action" && c.label === "All in" ? [c.player] : []));
    expect(actors).toHaveLength(3);
    expect(new Set(actors).size).toBe(3);
  });
});
