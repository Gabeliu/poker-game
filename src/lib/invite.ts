import { toast } from "sonner";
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
