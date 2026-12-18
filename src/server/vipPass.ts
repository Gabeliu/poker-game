import { createHash, timingSafeEqual } from "node:crypto";
import { vipOf, type VipKind } from "@/lib/vip";
import { RoomServiceError } from "@/server/services/roomService";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** The server setting that holds each name's passcode, and what someone
 * without it is told. The values live in the host's settings, never here. */
const PASSES: Record<VipKind, { env: string; missing: string; wrong: string }> = {
  gmoney: {
    env: "OWNER_KEY",
    missing: "That name is G-Money's. Enter the passcode, or pick another name.",
    wrong: "That's not the G-Money passcode.",
  },
  cindy: {
    env: "CINDY_KEY",
    missing: "That name is Cindy's. Enter the passcode, or pick another name.",
    wrong: "That's not Cindy's passcode.",
  },
};

/**
 * G-Money and Cindy are spoken for: using either name (in any spelling)
 * takes its passcode. Returns whose look this player gets, or null for
 * everyone else; throws when someone tries a name without its passcode.
 * With no passcode set on the server, a developer's own machine lets anyone
 * in under the name and a live server lets nobody.
 */
export function grantVip(displayName: string, pass: unknown): VipKind | null {
  const kind = vipOf(displayName);
  if (!kind) return null;
  const { env, missing, wrong } = PASSES[kind];
  const key = process.env[env]?.trim();
  if (!key) {
    if (process.env.NODE_ENV !== "production") return kind;
    throw new RoomServiceError("That name is reserved. Pick another one.", "vip-pass");
  }
  if (typeof pass === "string" && pass && timingSafeEqual(digest(pass.trim()), digest(key))) return kind;
  throw new RoomServiceError(pass ? wrong : missing, "vip-pass");
}
