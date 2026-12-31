"use client";

import { useEffect } from "react";
import { LostSlip } from "@/components/poker/LostSlip";
import { useT } from "@/lib/i18n/LanguageProvider";

/** A page that broke while drawing itself. Seats and chips are the server's,
 * so trying again comes back to the same hand. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  useEffect(() => console.error(error), [error]);
  return (
    <LostSlip testId="page-error" title={t.entry.brokeTitle} line={t.entry.brokeLine}>
      <button type="button" className="opening-action" onClick={() => retry()}>{t.entry.tryAgain}</button>
    </LostSlip>
  );
}
