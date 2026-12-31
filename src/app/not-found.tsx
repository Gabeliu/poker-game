"use client";

import { LostSlip } from "@/components/poker/LostSlip";
import { useT } from "@/lib/i18n/LanguageProvider";

/** Any address the game doesn't have. */
export default function NotFound() {
  const t = useT();
  return <LostSlip testId="not-found" title={t.entry.lostTitle} line={t.entry.lostLine} />;
}
