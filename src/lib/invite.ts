import { toast } from "sonner";
import { GAME_NAME } from "@/lib/brand";
import { tr } from "@/lib/i18n";

/** Copies the room's invite link, showing a toast either way. Shared by the
 * header's "Invite Friends" button and empty-seat "+ Invite" placeholders. */
export async function copyInviteLink(roomId: string): Promise<void> {
  const url = `${window.location.origin}/table/${roomId}`;
  try {
    await navigator.clipboard.writeText(url);
    toast.success(tr().invite.linkCopied);
  } catch {
    toast.error(tr().invite.linkFailed);
  }
}

/** Asks friends over: a phone opens its own share sheet (straight into their
 * chat), anything else copies the link. */
export async function inviteFriends(roomId: string, roomName: string): Promise<void> {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (!touch || typeof navigator.share !== "function") return copyInviteLink(roomId);
  try {
    await navigator.share({ title: GAME_NAME, text: tr().invite.shareText(roomName), url: `${window.location.origin}/table/${roomId}` });
  } catch (e) {
    // Closing the sheet is an answer too; only a real failure falls back.
    if ((e as Error)?.name !== "AbortError") await copyInviteLink(roomId);
  }
}

/** Copies just the room code — what a friend types into "Join table" on the
 * home page. If the clipboard isn't available (it needs a secure context),
 * the toast still spells the code out so it can be read off the screen. */
export async function copyRoomCode(roomId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(roomId);
    toast.success(tr().invite.codeCopied(roomId));
  } catch {
    toast(tr().invite.codeShown(roomId));
  }
}
