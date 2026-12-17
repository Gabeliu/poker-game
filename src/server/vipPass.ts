import { createHash, timingSafeEqual } from "node:crypto";
import { isVip } from "@/lib/vip";
import { RoomServiceError } from "@/server/services/roomService";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * The name G-Money is the owner's: using it (in any spelling) takes the
 * G-Money passcode, which is the server's OWNER_KEY. Returns whether this
 * player gets the gold; throws when someone tries the name without it.
 * With no OWNER_KEY set, a developer's own machine lets anyone in as G-Money
 * and a live server lets nobody.
 */
export function grantVip(displayName: string, pass: unknown): boolean {
  if (!isVip(displayName)) return false;
  const key = process.env.OWNER_KEY?.trim();
  if (!key) {
    if (process.env.NODE_ENV !== "production") return true;
    throw new RoomServiceError("That name is reserved. Pick another one.", "vip-pass");
  }
  if (typeof pass === "string" && pass && timingSafeEqual(digest(pass.trim()), digest(key))) return true;
  throw new RoomServiceError(
    pass ? "That's not the G-Money passcode." : "That name is G-Money's. Enter the passcode, or pick another name.",
    "vip-pass",
  );
}
