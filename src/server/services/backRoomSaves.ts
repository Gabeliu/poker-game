import { randomInt } from "node:crypto";
import { cleanProgress, mergeProgress, parseProgress, type Progress } from "@/lib/backRoom";
import { cleanTicket, type TicketError } from "@/lib/backRoomTicket";
import { limiter } from "@/server/guessLimit";
import { upstash, type Pipeline } from "@/server/upstash";

/**
 * The Back Room's coat check: someone's progress, kept under a short code
 * (a ticket, "FOX-4821") so it can follow them to another device. There are
 * no accounts: whoever types the ticket shares that progress. Nothing about
 * the person is stored with it, and nothing in the game depends on it, so
 * the worst a guessed ticket can do is add wins to it.
 *
 * Devices only ever send what they have and get back the two put together
 * (mergeProgress), which can be repeated in any order without harm. Kept for
 * a year after it was last used, in Upstash or else in memory.
 */
const KEEP_SECONDS = 365 * 24 * 60 * 60;
const KEY = "felt:back-room:";
/** In memory only: a server without Upstash is somebody's own computer. */
const MAX_IN_MEMORY = 5000;

/** Short, easy to say out loud and to spell. */
const WORDS = [
  "ACE", "ANT", "BAT", "BEAR", "BEE", "BULL", "CAT", "CLUB", "COIN", "CRAB", "CROW", "CROWN", "DEER", "DEUCE", "DICE", "DOG", "DOVE",
  "DUCK", "EAGLE", "FELT", "FISH", "FLOP", "FLUSH", "FOX", "FROG", "GOAT", "GOOSE", "HARE", "HAWK", "HEART", "HORSE", "JACK", "JOKER",
  "KING", "LION", "LUCK", "LYNX", "MOLE", "MOOSE", "MOTH", "MOUSE", "NEWT", "OTTER", "OWL", "PANDA", "PEARL", "PIKE", "PONY", "POT",
  "QUEEN", "RAVEN", "RIVER", "ROOK", "RUBY", "SEAL", "SHARK", "SMOKE", "SNAKE", "SPADE", "STAG", "STAR", "SWAN", "TIGER", "TOAD",
  "TROUT", "TURN", "VIPER", "WASP", "WHALE", "WOLF", "WREN", "ZEBRA",
] as const;

interface Store {
  /** What's under a ticket, which also keeps it for another year. */
  read(ticket: string): Promise<Progress | null>;
  write(ticket: string, progress: Progress): Promise<void>;
  /** Only if nobody has that ticket: whether it was free. */
  claim(ticket: string, progress: Progress): Promise<boolean>;
}

class MemoryStore implements Store {
  private kept = new Map<string, Progress>();
  async read(ticket: string) {
    return this.kept.get(ticket) ?? null;
  }
  async write(ticket: string, progress: Progress) {
    this.kept.delete(ticket); // back in at the end, so the oldest is first
    this.kept.set(ticket, progress);
    if (this.kept.size > MAX_IN_MEMORY) this.kept.delete(this.kept.keys().next().value!);
  }
  async claim(ticket: string, progress: Progress) {
    if (this.kept.has(ticket)) return false;
    await this.write(ticket, progress);
    return true;
  }
}

class UpstashStore implements Store {
  constructor(private run: Pipeline) {}
  async read(ticket: string) {
    const [raw] = await this.run([["GET", KEY + ticket], ["EXPIRE", KEY + ticket, KEEP_SECONDS]]);
    return typeof raw === "string" ? parseProgress(raw) : null;
  }
  async write(ticket: string, progress: Progress) {
    await this.run([["SET", KEY + ticket, JSON.stringify(progress), "EX", KEEP_SECONDS]]);
  }
  async claim(ticket: string, progress: Progress) {
    const [set] = await this.run([["SET", KEY + ticket, JSON.stringify(progress), "EX", KEEP_SECONDS, "NX"]]);
    return set === "OK";
  }
}

let store: Store | null = null;
function getStore(): Store {
  if (!store) {
    const run = upstash();
    store = run ? new UpstashStore(run) : new MemoryStore();
  }
  return store;
}

/** Per address: tickets printed, and tickets tried that don't exist (they
 * can be guessed by trying enough of them). Counted apart from passcodes. */
const printed = limiter(10, 10 * 60 * 1000);
const missed = limiter(15, 10 * 60 * 1000);

export class TicketRefused extends Error {
  constructor(readonly code: TicketError) {
    super(`ticket ${code}`);
  }
}

/** Keeps this progress and answers with the ticket for it. */
export async function printTicket(progress: unknown, from: string): Promise<string> {
  if (printed.usedUp(from)) throw new TicketRefused("slow");
  printed.note(from);
  const kept = cleanProgress(progress);
  for (let tries = 0; tries < 8; tries++) {
    const ticket = `${WORDS[randomInt(WORDS.length)]}-${String(randomInt(10_000)).padStart(4, "0")}`;
    if (await getStore().claim(ticket, kept)) return ticket;
  }
  throw new TicketRefused("down");
}

/**
 * Puts a device's progress together with what's kept under a ticket, and
 * answers with both. `mine`: the device already goes by this ticket, so if
 * it's gone (a year unused, or a server without Upstash restarted) it's kept
 * again under the same one, not refused.
 */
export async function handInTicket(typed: unknown, progress: unknown, from: string, mine = false): Promise<{ ticket: string; progress: Progress }> {
  const ticket = cleanTicket(typed);
  if (missed.usedUp(from)) throw new TicketRefused("slow");
  const kept = ticket ? await getStore().read(ticket) : null;
  if (!ticket || !kept) {
    missed.note(from);
    if (!ticket || !mine) throw new TicketRefused("unknown");
  }
  const both = mergeProgress(kept ?? cleanProgress(null), cleanProgress(progress));
  if (!kept || JSON.stringify(both) !== JSON.stringify(kept)) await getStore().write(ticket, both);
  return { ticket, progress: both };
}

export function resetBackRoomSavesForTests(): void {
  store = null;
  printed.reset();
  missed.reset();
}
