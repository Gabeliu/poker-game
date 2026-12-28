import type { Metadata } from "next";
import { DICTS } from "@/lib/i18n";
import { requestLang } from "@/lib/i18n/server";
import { AcademyBoard } from "./AcademyBoard";

export async function generateMetadata(): Promise<Metadata> {
  return { title: DICTS[await requestLang()].meta.academyTitle };
}

/** GTO Academy's front desk: what to practise, how it's been going, and how
 * the grades work. Locked for everyone but G-Money (lib/entitlements.ts). */
export default function AcademyPage() {
  return <AcademyBoard />;
}
