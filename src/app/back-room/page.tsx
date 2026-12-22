import type { Metadata } from "next";
import { DICTS } from "@/lib/i18n";
import { requestLang } from "@/lib/i18n/server";
import { BackRoomBoard } from "./BackRoomBoard";

export async function generateMetadata(): Promise<Metadata> {
  return { title: DICTS[await requestLang()].meta.backRoomTitle };
}

/** The Back Room's wall: nine games against the Regulars (lib/backRoom.ts). */
export default function BackRoomPage() {
  return <BackRoomBoard />;
}
