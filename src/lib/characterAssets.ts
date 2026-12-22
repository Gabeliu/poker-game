import { characterById, type CharacterId } from "./characters";

const ART = ["head", "head-win", "head-lose", "skill", "allin", "eyes", "win"] as const;
/** Kept referenced so the decoded images stay in the memory cache. */
const warmed = new Map<string, HTMLImageElement>();

/**
 * Fetches and decodes a Regular's art ahead of their first move. A cold
 * first performance otherwise waits on the decode, and since a performance
 * runs on a fixed clock, that wait would eat most of it. Best effort:
 * failures are ignored (missing art is simply not drawn).
 */
export function warmCharacterArt(ids: readonly CharacterId[]): void {
  if (typeof window === "undefined") return;
  for (const id of ids) {
    const right = (characterById(id)?.written ?? []).map((name) => `${name}-right`);
    for (const name of [...ART, ...right]) {
      const src = `/characters/${id}/${name}.svg`;
      if (warmed.has(src)) continue;
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      img.decode?.().catch(() => {});
      warmed.set(src, img);
    }
  }
}
