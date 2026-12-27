import path from "node:path";
import { Worker } from "node:worker_threads";
import { Brain, type Advice, type Limits } from "./brain";
import "./files";
import type { Spot } from "./spot";
import { tsWorker } from "./tsWorker";
import type { Ask, Told } from "./worker";

/**
 * Asks the solver, on its own thread. The thread is started the first time
 * someone needs it and stopped again once nobody has for a while, so a
 * server without a boss or an assistant at any table never has one.
 */

const FILE = path.join(process.cwd(), "src/server/ai/solver/worker.ts");
/** Already packed, when the server itself is (scripts/build-server.mjs). */
const PACKED = process.env.SOLVER_FILE;
const IDLE_MS = 3 * 60_000;
/** How long past its own limit an answer may still come: the first one has
 * the thread to start and the blueprint to read. */
const GRACE_MS = 9_000;

let worker: Worker | null = null;
let next = 1;
let idle: ReturnType<typeof setTimeout> | null = null;
const waiting = new Map<number, { resolve: (a: Advice) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

/** Tests think where they are: no thread to wait for. */
let inline: Brain | null = process.env.VITEST ? new Brain() : null;
export function thinkInline(brain: Brain | null): void {
  inline = brain;
}

function stop(why?: Error): void {
  if (idle) clearTimeout(idle);
  idle = null;
  const old = worker;
  worker = null;
  for (const [id, w] of waiting) {
    clearTimeout(w.timer);
    waiting.delete(id);
    w.reject(why ?? new Error("the solver stopped"));
  }
  void old?.terminate();
}

function start(): Worker {
  const w = PACKED ? new Worker(PACKED, { execArgv: [] }) : tsWorker(FILE);
  // Never what keeps the server from stopping.
  w.unref();
  w.on("message", (told: Told) => {
    const one = waiting.get(told.id);
    if (!one) return;
    clearTimeout(one.timer);
    waiting.delete(told.id);
    if (told.advice) one.resolve(told.advice);
    else one.reject(new Error(told.error ?? "no answer"));
  });
  w.on("error", (err) => {
    console.error("[solver]", err);
    if (worker === w) stop(err instanceof Error ? err : new Error(String(err)));
  });
  w.on("exit", () => {
    if (worker === w) stop();
  });
  return w;
}

export function think(spot: Spot, limits: Limits): Promise<Advice> {
  if (inline) {
    const brain = inline;
    return Promise.resolve().then(() => brain.think(spot, limits));
  }
  worker ??= start();
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => stop(), IDLE_MS);
  idle.unref();
  const id = next++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error("the solver took too long"));
    }, limits.ms + GRACE_MS);
    waiting.set(id, { resolve, reject, timer });
    worker!.postMessage({ id, kind: "think", spot, limits } satisfies Ask);
  });
}

/** Starts it now, so the first answer doesn't have to wait for it. */
export function wakeSolver(): void {
  if (inline || worker) return;
  worker = start();
  idle = setTimeout(() => stop(), IDLE_MS);
  idle.unref();
}

export function forgetThoughts(table: string): void {
  if (inline) inline.forget(table);
  else worker?.postMessage({ id: 0, kind: "forget", table } satisfies Ask);
}
