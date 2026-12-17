/**
 * G-Money: the owner's name at the table (any capitals, spaces or dashes:
 * "g money", "GMONEY"). Taking it needs the G-Money passcode, checked by the
 * server (src/server/vipPass.ts), which then marks the player `vip`: gold
 * chat, a gold name plate, an entrance, a shower of coins on a win and their
 * own thing to throw. Looks only: it never touches chips, cards or turns.
 */
export const VIP_NAME = "G-Money";

export function isVip(name: string | null | undefined): boolean {
  return typeof name === "string" && name.toLowerCase().replace(/[^a-z0-9]/g, "") === "gmoney";
}

const PASS_KEY = "felt:vip-pass";

/** The passcode as saved on this device ("" if none). Browser only. */
export function getVipPass(): string {
  try {
    return localStorage.getItem(PASS_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setVipPass(pass: string): void {
  try {
    if (pass) localStorage.setItem(PASS_KEY, pass);
    else localStorage.removeItem(PASS_KEY);
  } catch {
    // Private mode: it's simply typed again next time.
  }
}
