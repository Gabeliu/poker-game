import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Spot } from "@/server/ai/solver/spot";

/**
 * The server as the live site runs it (scripts/build-server.mjs): packed
 * into plain JavaScript, with the solver's thread in a file beside it.
 */

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "noirante-"));
  execFileSync(process.execPath, ["scripts/build-server.mjs"], { env: { ...process.env, NEXT_DIST_DIR: dir } });
}, 30_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it("needs nothing of ours, or tsx, once it's packed", () => {
  const server = readFileSync(path.join(dir, "noirante/server.cjs"), "utf8");
  const asked = new Set([...server.matchAll(/\brequire\("([^"]+)"\)/g)].map((m) => m[1]));
  expect([...asked].filter((name) => name.startsWith(".") || name.startsWith("@/"))).toEqual([]);
  expect(asked).toContain("next");
  // The start command, everywhere a host might get it from.
  const file = ".next/noirante/server.cjs";
  expect(JSON.parse(readFileSync("package.json", "utf8")).scripts.start).toBe(`node ${file}`);
  for (const blueprint of ["render.yaml", "noirante.yaml"]) expect(readFileSync(blueprint, "utf8")).toContain(`startCommand: node ${file}`);
  expect(readFileSync("Dockerfile", "utf8")).toContain(`CMD ["node", "${file}"]`);
});

it("the solver answers from its packed thread", async () => {
  const file = path.join(dir, "noirante/solver.cjs");
  expect(existsSync(file)).toBe(true);
  const card = (s: string) => "23456789TJQKA".indexOf(s[0]) * 4 + "cdhs".indexOf(s[1]);
  const spot: Spot = {
    table: "PACKED", hand: 1, me: "a", hole: ["Ah", "Kd"].map(card), board: [], bigBlind: 50,
    players: [{ id: "b", chips: 8000, blind: 50 }, { id: "a", chips: 8000, blind: 25 }],
    log: [], reads: { b: { hands: 0, vpip: 0.3, pfr: 0.2, aggression: 0.4, foldToBet: 0.4, bluffiness: 0.3 } },
    pot: 75, toCall: 25, minRaise: 100, maxRaise: 8000,
  };
  const worker = new Worker(file, { execArgv: [] });
  try {
    const told = await new Promise<{ advice?: { moves: { share: number }[] } }>((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.postMessage({ id: 1, kind: "think", spot, limits: { ms: 300 } });
    });
    expect(told.advice!.moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1, 1);
  } finally {
    await worker.terminate();
  }
}, 20_000);
