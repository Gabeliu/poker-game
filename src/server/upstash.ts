/** Redis commands, as Upstash's REST API takes them. */
export type Command = (string | number)[];
/** Runs a batch in one HTTP request; answers each command's result. */
export type Pipeline = (commands: Command[]) => Promise<unknown[]>;

/**
 * The Upstash Redis this server was given (UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN), or null without one: whatever would have been
 * kept there is then kept in memory until the server stops. A free host
 * wipes its own disk and memory whenever it sleeps, so anything that has to
 * outlive that goes here. Throws when it's down or slow; callers decide what
 * that means.
 */
export function upstash(): Pipeline | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return async (commands) => {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Upstash answered ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    const failed = out.find((r) => r.error);
    if (failed) throw new Error(`Upstash: ${failed.error}`);
    return out.map((r) => r.result);
  };
}
