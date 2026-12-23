"use client";

import { Bot } from "lucide-react";
import type { BuyInSummary } from "@/lib/types";
import { exactIfShort, formatChips, formatSignedChips, shortChips } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";

/** The host's sheet: what everyone has bought in for, what they have now, and
 * so how far up or down they are. People who've left stay on it. Only the
 * host's client is ever sent this (buyInSummary on the server). */
export function BuyInsTable({ rows, meId }: { rows: BuyInSummary[]; meId: string | null }) {
  const t = useT();
  const total = rows.reduce((s, r) => s + r.total, 0);
  const now = rows.reduce((s, r) => s + r.stack, 0);
  const Net = ({ n }: { n: number }) => (
    <td className={cn("py-1.5 pl-2 text-right font-semibold", n > 0 ? "text-[var(--positive)]" : n < 0 ? "text-destructive" : "text-muted-foreground")} title={exactIfShort(Math.abs(n))}>
      {n === 0 ? "0" : `${n > 0 ? "+" : "−"}${shortChips(Math.abs(n))}`}
    </td>
  );
  return (
    <div data-testid="buyins-table">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.buyIns.title}</p>
      <p className="mb-1.5 text-[11px] text-muted-foreground">{t.buyIns.onlyYou}</p>
      <div className="max-h-[min(18rem,46dvh)] overflow-y-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-[11px] text-muted-foreground [&>th]:pb-1 [&>th]:font-medium">
              <th>{t.common.player}</th>
              <th className="pl-2 text-right">{t.buyIns.boughtIn}</th>
              <th className="pl-2 text-right">{t.buyIns.now}</th>
              <th className="pl-2 text-right">{t.buyIns.net}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.playerId} className="border-t border-white/8 align-top" data-testid="buyins-row" data-player-name={r.name} data-total={r.total} data-net={r.stack - r.total}>
                <td className="py-1.5">
                  <span className="font-medium wrap-anywhere">
                    {r.bot && <Bot className="mr-1 inline h-3 w-3 align-[-1px] text-[var(--accent-lime)]" aria-label={t.bots.tag} />}
                    {r.name}{r.playerId === meId && <span className="text-muted-foreground"> {t.table.you}</span>}
                  </span>
                  <span className="block text-[11px] leading-snug text-muted-foreground">
                    {r.left && <>{t.buyIns.left}{r.amounts.length > 1 ? " · " : ""}</>}
                    {r.amounts.length > 1 ? r.amounts.map((a) => formatChips(a)).join(" + ") : r.amounts.length === 0 && !r.left ? t.players.awaitingBuyIn : ""}
                  </span>
                </td>
                <td className="py-1.5 pl-2 text-right" title={exactIfShort(r.total)}>{shortChips(r.total)}</td>
                <td className="py-1.5 pl-2 text-right" title={exactIfShort(r.stack)}>{shortChips(r.stack)}</td>
                <Net n={r.stack - r.total} />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/20 font-semibold" data-testid="buyins-total" data-total={total}>
              <td className="pt-1.5">{t.buyIns.total}</td>
              <td className="pt-1.5 pl-2 text-right" title={exactIfShort(total)}>{shortChips(total)}</td>
              <td className="pt-1.5 pl-2 text-right" title={exactIfShort(now)}>{shortChips(now)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** One player's, in a line, for the host's menu and the settings' player list. */
export function buyInLine(row: BuyInSummary | undefined, t: ReturnType<typeof useT>): string | null {
  if (!row || row.amounts.length === 0) return null;
  return t.buyIns.line(formatChips(row.total), row.amounts.length, formatSignedChips(row.stack - row.total));
}
