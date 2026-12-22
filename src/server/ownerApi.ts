import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readPlayLog } from "./services/playLog";
import { botTablesNow } from "./socket/botDriver";
import { clientIp } from "./connection";
import { guessesUsedUp, noteWrongGuess, TOO_MANY_GUESSES } from "./guessLimit";

/** The owner's page (/owner) reads its data from here. */
export const OWNER_API_PATH = "/owner/api/players";

const digest = (s: string) => createHash("sha256").update(s).digest();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex",
  });
  res.end(JSON.stringify(body));
}

/**
 * Who has played, for the owner only. The key is OWNER_KEY, sent in the
 * x-owner-key header. Without OWNER_KEY set, the page works on a developer's
 * own machine and is switched off everywhere else.
 */
export async function handleOwnerApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "GET") return send(res, 405, { error: "GET only." });
  const expected = process.env.OWNER_KEY?.trim();
  if (!expected) {
    if (process.env.NODE_ENV === "production") {
      return send(res, 503, { error: "This page is off. Add an OWNER_KEY setting on the server to turn it on." });
    }
  } else {
    const given = String(req.headers["x-owner-key"] ?? "");
    const from = clientIp(req.headers, req.socket.remoteAddress);
    if (guessesUsedUp(from)) return send(res, 429, { error: TOO_MANY_GUESSES });
    // Compared as digests, in constant time; a wrong guess also waits a
    // moment, so guessing is slow.
    if (!timingSafeEqual(digest(given), digest(expected))) {
      // Opening the page with no key yet isn't a guess.
      if (given) noteWrongGuess(from);
      await new Promise((r) => setTimeout(r, 600));
      return send(res, 401, { error: "Wrong key." });
    }
  }
  try {
    send(res, 200, await readPlayLog(botTablesNow()));
  } catch (err) {
    send(res, 502, { error: `Couldn't read the player log: ${err instanceof Error ? err.message : String(err)}` });
  }
}
