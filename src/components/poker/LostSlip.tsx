"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LanguageToggle } from "@/components/poker/LanguageToggle";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { useT } from "@/lib/i18n/LanguageProvider";
import { GAME_NAME } from "@/lib/brand";

/** Somewhere that isn't there, or has stopped working: what happened, and
 * one way on. `children` goes first when there's something to try. */
export function LostSlip({ title, line, testId, children }: { title: string; line: string; testId: string; children?: ReactNode }) {
  const t = useT();
  return (
    <main className="invite-entry" data-testid={testId}>
      <DocumentFlag name="opening" />
      <LanguageToggle />
      <div className="table-wordmark" role="img" aria-label={GAME_NAME} />
      <div className="opening-dialog entry-slip" data-lost>
        <h1>{title}</h1>
        <p>{line}</p>
        {children}
        <Link href="/" className="opening-action" data-second={children ? "" : undefined}>
          {t.entry.backHome}
          <ArrowRight aria-hidden />
        </Link>
      </div>
    </main>
  );
}
