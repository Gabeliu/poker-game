/**
 * Two names at the table are special, however they're typed (any capitals,
 * spaces or dashes): G-Money, the owner, who turns everything to gold, and
 * Cindy, a fairy come down to earth (仙女下凡). Each takes its own passcode,
 * checked by the server (src/server/vipPass.ts), which then marks the player
 * `vip`: their own look for name, seat and chat, an entrance, a shower when
 * they win and a thing only they can throw (VIP_THROWS in club.ts). Looks
 * only: it never touches chips, cards or turns.
 */
export const VIP_NAMES = { gmoney: "G-Money", cindy: "Cindy" } as const;
export type VipKind = keyof typeof VIP_NAMES;

/** Whose name this is, if it's one of theirs. Only punctuation, spaces and
 * emoji are ignored: "Cindy王" is someone else, "Cindy ✨" isn't. */
export function vipOf(name: string | null | undefined): VipKind | null {
  if (typeof name !== "string") return null;
  const plain = name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return plain === "gmoney" || plain === "cindy" ? plain : null;
}

const PASS_KEYS: Record<VipKind, string> = { gmoney: "felt:vip-pass", cindy: "felt:vip-pass:cindy" };

/** The passcode as saved on this device ("" if none). Browser only. */
export function getVipPass(kind: VipKind): string {
  try {
    return localStorage.getItem(PASS_KEYS[kind]) ?? "";
  } catch {
    return "";
  }
}

export function setVipPass(kind: VipKind, pass: string): void {
  try {
    if (pass) localStorage.setItem(PASS_KEYS[kind], pass);
    else localStorage.removeItem(PASS_KEYS[kind]);
  } catch {
    // Private mode: it's simply typed again next time.
  }
}
