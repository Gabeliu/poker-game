import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { brotliDecompressSync } from "node:zlib";
import { BLUEPRINT_FILE, BOOK_FILE, HEADS_FILE } from "@/server/ai/solver/files";

/**
 * The strategies the coach goes by, worked out ahead of time, for the
 * browser it runs in: about a megabyte, asked for once and then kept on the
 * device. Only with a pass, which only someone who has the Academy is given
 * (over their own connection, in socket/handlers.ts), good for a while.
 */

export const DATA_PATH = "/academy/data/";
const FILES: Record<string, string> = { blueprint: BLUEPRINT_FILE, book: BOOK_FILE, heads: HEADS_FILE };
const PASS_MS = 30 * 60 * 1000, MAX_PASSES = 200;
const passes = new Map<string, number>();

/** A pass, and which edition of the files it's for: a device that already
 * has that one needn't ask again. */
export function dataPass(now = Date.now()): { pass: string; edition: string; bytes: number } {
  for (const [key, until] of passes) if (until < now) passes.delete(key);
  if (passes.size >= MAX_PASSES) passes.delete(passes.keys().next().value!);
  const pass = randomBytes(18).toString("base64url");
  passes.set(pass, now + PASS_MS);
  return { pass, ...edition() };
}

let known: { edition: string; bytes: number } | null = null;
function edition() {
  if (!known) {
    const sizes = Object.values(FILES).map((file) => (existsSync(file) ? statSync(file).size : 0));
    known = { edition: sizes.map((n) => n.toString(36)).join("-"), bytes: sizes.reduce((a, b) => a + b, 0) };
  }
  return known;
}

/** Answers a request for one of them; false if it's for something else. */
export function answeredData(req: IncomingMessage, res: ServerResponse, now = Date.now()): boolean {
  if (!req.url?.startsWith(DATA_PATH)) return false;
  const [name, query] = req.url.slice(DATA_PATH.length).split("?");
  const until = passes.get(new URLSearchParams(query).get("pass") ?? "") ?? 0;
  const refuse = (status: number) => void res.writeHead(status, { "cache-control": "no-store" }).end();
  if (req.method !== "GET") refuse(405);
  else if (until < now) refuse(403);
  else if (!Object.hasOwn(FILES, name) || !existsSync(FILES[name])) refuse(404);
  else {
    const packed = readFileSync(FILES[name]);
    // They're kept packed the way browsers unpack for themselves. One that
    // can't (over plain http, on a phone at home) gets them unpacked.
    const asIs = /\bbr\b/.test(String(req.headers["accept-encoding"] ?? ""));
    const body = asIs ? packed : brotliDecompressSync(packed);
    res.writeHead(200, {
      "content-type": "application/octet-stream", "content-length": body.length, "cache-control": "private, no-store", "x-robots-tag": "noindex",
      ...(asIs && { "content-encoding": "br" }), vary: "accept-encoding",
    });
    res.end(body);
  }
  return true;
}
