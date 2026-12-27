import { parentPort } from "node:worker_threads";
import { Brain, type Advice, type Limits } from "./brain";
import "./files";
import type { Spot } from "./spot";

/** The solver on a thread of its own, so nobody's table waits for it
 * (thinker.ts starts it and talks to it). */

export type Ask =
  | { id: number; kind: "think"; spot: Spot; limits: Limits }
  | { id: number; kind: "forget"; table: string };
export type Told = { id: number; advice?: Advice; error?: string };

const brain = new Brain();

parentPort?.on("message", (ask: Ask) => {
  if (ask.kind === "forget") return brain.forget(ask.table);
  try {
    parentPort!.postMessage({ id: ask.id, advice: brain.think(ask.spot, ask.limits) } satisfies Told);
  } catch (err) {
    parentPort!.postMessage({ id: ask.id, error: err instanceof Error ? err.message : String(err) } satisfies Told);
  }
});
