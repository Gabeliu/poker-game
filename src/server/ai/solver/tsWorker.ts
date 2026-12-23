import { Worker } from "node:worker_threads";

/**
 * A thread running one of our own .ts files. The server itself runs through
 * tsx, but a thread doesn't get that from it on every Node (not on 22.11,
 * the one Render runs), so each one loads it for itself first.
 */
export function tsWorker(file: string, workerData: Record<string, unknown> = {}): Worker {
  return new Worker('require("tsx/cjs"); require(require("node:worker_threads").workerData.file);', {
    eval: true,
    // Without the server's own way of loading tsx, which would be a second one.
    execArgv: [],
    workerData: { ...workerData, file },
  });
}
