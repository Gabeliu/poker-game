import type { Metadata } from "next";
import { DICTS } from "@/lib/i18n";
import { requestLang } from "@/lib/i18n/server";
import { OwnerBoard } from "./OwnerBoard";
import "./owner.css";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: DICTS[await requestLang()].meta.ownerTitle,
    robots: { index: false, follow: false },
  };
}

/** The owner's view of who has played. Not linked from the game; the data
 * needs the owner key (see src/server/ownerApi.ts). */
export default function OwnerPage() {
  return <OwnerBoard />;
}
