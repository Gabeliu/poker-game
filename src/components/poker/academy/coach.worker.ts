import type { AcademyMove, CoachStudy, Verdict } from "@/lib/academy";
import { blueprintFrom } from "@/server/ai/solver/blueprint";
import { bookFrom } from "@/server/ai/solver/book";
import { Coach, type Decision } from "@/server/ai/solver/coach";
import { headsFrom } from "@/server/ai/solver/heads";
import type { Spot } from "@/server/ai/solver/spot";

/**
 * The Academy's coach, on a thread of its own in the player's browser, so a
 * street being solved never holds up the table (or a server that has other
 * tables to look after). It starts on a decision the moment it's the
 * player's turn, and by the time they've made up their mind it usually has.
 */

export type ToCoach =
  /** What it goes by, and where from: the edition is kept on the device. */
  | { type: "learn"; from: string; pass: string; edition: string }
  /** It's their turn. */
  | { type: "open"; id: string; spot: Spot }
  /** They've asked for a hint. */
  | { type: "look"; id: string }
  | { type: "judge"; id: string; spot: Spot; move: AcademyMove; helped: boolean; again: boolean }
  /** The hand's over: what the others did in it is remembered. */
  | { type: "finish"; spot: Spot };

export type FromCoach =
  | { type: "learned"; files: string[] }
  | { type: "stuck"; what: "learn" }
  /** `settled`: it won't get any better. */
  | { type: "study"; id: string; study: CoachStudy; settled: boolean }
  | { type: "verdict"; id: string; verdict: Verdict | null };

const FILES = ["blueprint", "book", "heads"] as const;
const CACHE = "noirante-academy";
/** Worked in slices, so a message never waits long; and how long a decision
 * that's been made may still be worked on before it's called. */
const SLICE_MS = 90, AFTER_MS = 2600;

const post = (message: FromCoach) => (self as unknown as { postMessage(m: FromCoach): void }).postMessage(message);
const coach = new Coach();

interface Live { id: string; decision: Decision; done: boolean; asked: boolean; told: boolean }
type Job = { by: number; decision: Decision | null; from: Extract<ToCoach, { type: "judge" }> } | { finish: Spot };
let live: Live | null = null;
const jobs: Job[] = [];
let ready = false, going = false;

/** From the device if it has this edition, else from the server. (There's
 * no cache to be had over plain http, on a phone at home.) */
async function fetched(name: string, { from, pass, edition }: Extract<ToCoach, { type: "learn" }>): Promise<Uint8Array | null> {
  const key = `${from}/academy/data/${name}?edition=${edition}`;
  const kept = await (typeof caches === "undefined" ? null : caches.open(CACHE).catch(() => null));
  const had = await kept?.match(key).catch(() => undefined);
  if (had) return new Uint8Array(await had.arrayBuffer());
  const res = await fetch(`${from}/academy/data/${name}?pass=${pass}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (kept) {
    for (const old of await kept.keys()) if (old.url.includes(`/data/${name}?`)) await kept.delete(old);
    await kept.put(key, new Response(bytes.slice())).catch(() => {});
  }
  return bytes;
}

async function learn(message: Extract<ToCoach, { type: "learn" }>): Promise<void> {
  try {
    const [blueprint, book, heads] = await Promise.all(FILES.map((name) => fetched(name, message)));
    blueprintFrom(() => blueprint);
    bookFrom(() => book);
    headsFrom(() => heads);
    ready = true;
    post({ type: "learned", files: FILES.filter((_, i) => [blueprint, book, heads][i]) });
    start();
  } catch {
    post({ type: "stuck", what: "learn" });
  }
}

function start(): void {
  if (going || !ready) return;
  going = true;
  setTimeout(work, 0);
}

/** A little of whatever's most wanted. */
function work(): void {
  going = false;
  const job = jobs[0];
  if (job) {
    if ("finish" in job) {
      jobs.shift();
      attempt(() => coach.finish(job.finish));
    } else {
      const { from } = job;
      const verdict = attempt(() => {
        job.decision ??= live?.id === from.id ? live.decision : coach.open(from.spot);
        if (!job.decision.step(SLICE_MS) && performance.now() < job.by) return undefined;
        return coach.judge(job.decision, from.move, AFTER_MS, { helped: from.helped, again: from.again });
      });
      if (verdict !== undefined) {
        jobs.shift();
        post({ type: "verdict", id: from.id, verdict });
      }
    }
    return start();
  }
  if (!live || live.done) return;
  const now = live;
  const done = attempt(() => now.decision.step(SLICE_MS));
  now.done = done !== false;
  if (done === null) return;
  // A hint as soon as there's something to say, and once more when it's sure.
  if (now.asked && (now.done || (!now.told && now.decision.ready))) tell(now);
  if (!now.done) start();
}

function tell(now: Live): void {
  now.told = true;
  const study = attempt(() => now.decision.study());
  if (study) post({ type: "study", id: now.id, study, settled: now.done });
}

/** Null when it can't be done: the game goes on without a verdict. */
function attempt<T>(what: () => T): T | null {
  try {
    return what();
  } catch (error) {
    console.error("[coach]", error);
    return null;
  }
}

self.onmessage = ({ data }: MessageEvent<ToCoach>) => {
  if (data.type === "learn") return void learn(data);
  if (data.type === "finish") jobs.push({ finish: data.spot });
  else if (data.type === "judge") jobs.push({ by: performance.now() + AFTER_MS, decision: null, from: data });
  else if (data.type === "open") {
    if (!ready) return void setTimeout(() => self.onmessage?.({ data } as MessageEvent<ToCoach>), 100);
    const decision = attempt(() => coach.open(data.spot));
    if (decision) live = { id: data.id, decision, done: false, asked: false, told: false };
  } else if (live?.id === data.id) {
    live.asked = true;
    if (live.done || live.decision.ready) tell(live);
  }
  start();
};
