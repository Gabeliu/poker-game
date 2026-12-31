"use client";

import { ArrowRight, Bot, Copy } from "lucide-react";
import { toast } from "sonner";
import { GAME_NAME } from "@/lib/brand";
import { settleUp } from "@/lib/settle";
import type { BuyInSummary } from "@/lib/types";
import { exactIfShort, formatChips, formatSignedChips, shortChips } from "@/lib/format";
import { HTML_LANG } from "@/lib/i18n/lang";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";

function Who({ row, meId }: { row: BuyInSummary; meId: string | null }) {
  const t = useT();
  return (
    <span className="ledger-who">
      {row.bot && <Bot aria-label={t.bots.tag} />}
      {row.name}{row.playerId === meId && <small> {t.table.you}</small>}
    </span>
  );
}

/** What everyone has bought in for, what they have now, and so how far up or
 * down they are. People who've left stay on it. */
export function BuyInsTable({ rows, meId }: { rows: BuyInSummary[]; meId: string | null }) {
  const t = useT();
  const total = rows.reduce((s, r) => s + r.total, 0);
  const now = rows.reduce((s, r) => s + r.stack, 0);
  return (
    <div className="ledger" data-testid="buyins-table">
      <table>
        <thead>
          <tr><th>{t.common.player}</th><th>{t.buyIns.boughtIn}</th><th>{t.buyIns.now}</th><th>{t.buyIns.net}</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const net = r.stack - r.total;
            const under = r.left ? t.buyIns.left : r.buys.length === 0 ? t.players.awaitingBuyIn : r.buys.length > 1 ? t.buyIns.times(r.buys.length) : "";
            return (
              <tr key={r.playerId} data-testid="buyins-row" data-player-name={r.name} data-total={r.total} data-net={net} data-left={r.left}>
                <td><Who row={r} meId={meId} />{under && <small className="ledger-under">{under}</small>}</td>
                <td title={exactIfShort(r.total)}>{shortChips(r.total)}</td>
                <td title={exactIfShort(r.stack)}>{shortChips(r.stack)}</td>
                <td title={exactIfShort(Math.abs(net))} data-up={net > 0 || undefined} data-down={net < 0 || undefined}>
                  {net === 0 ? "0" : `${net > 0 ? "+" : "−"}${shortChips(Math.abs(net))}`}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr data-testid="buyins-total" data-total={total}>
            <td>{t.buyIns.total}</td>
            <td title={exactIfShort(total)}>{shortChips(total)}</td>
            <td title={exactIfShort(now)}>{shortChips(now)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <SettleUp rows={rows} />
    </div>
  );
}

/** Who'd hand chips to whom to put everyone back where they started, if the
 * night ended here, and the whole sheet to paste into the group chat. */
function SettleUp({ rows }: { rows: BuyInSummary[] }) {
  const t = useT();
  const payments = settleUp(rows);
  if (payments.length === 0) return null;
  const sentence = (p: (typeof payments)[number]) => t.buyIns.pays(p.from.name, p.to.name, formatChips(p.amount));
  const copy = async () => {
    const sheet = rows.flatMap((r) => { const line = buyInLine(r, t); return line ? [`${r.name}: ${line}`] : []; });
    try {
      await navigator.clipboard.writeText([`${GAME_NAME} · ${t.buyIns.title}`, ...sheet, "", t.buyIns.settle, ...payments.map(sentence)].join("\n"));
      toast.success(t.buyIns.copied);
    } catch {
      toast.error(t.buyIns.copyFailed);
    }
  };
  return (
    <section className="ledger-settle" data-testid="settle-up">
      <h3>{t.buyIns.settle}</h3>
      <ul>
        {payments.map((p) => (
          <li key={`${p.from.playerId}-${p.to.playerId}`} data-testid="settle-row" data-from={p.from.name} data-to={p.to.name} data-amount={p.amount}>
            <span className="sr-only">{sentence(p)}</span>
            <span aria-hidden>{p.from.name} <ArrowRight /> {p.to.name}</span>
            <b aria-hidden>{formatChips(p.amount)}</b>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void copy()} data-testid="settle-copy"><Copy aria-hidden /> {t.buyIns.copy}</button>
    </section>
  );
}

/** Every buy-in at the table, the latest first: when, who, and what it took
 * their total to. */
export function BuyInHistory({ rows, meId }: { rows: BuyInSummary[]; meId: string | null }) {
  const t = useT();
  const { lang } = useLang();
  const clock = new Intl.DateTimeFormat(HTML_LANG[lang], { hour: "2-digit", minute: "2-digit", hour12: false });
  const all = rows
    .flatMap((row) => row.buys.map((buy, i) => ({ row, ...buy, nth: i, sum: row.buys.slice(0, i + 1).reduce((s, b) => s + b.amount, 0) })))
    .sort((a, b) => b.at - a.at);
  if (all.length === 0) return <p className="ledger ledger-empty">{t.buyIns.none}</p>;
  return (
    <ol className="ledger ledger-list ledger-history" data-testid="buyins-history">
      {all.map((b) => (
        <li key={`${b.row.playerId}-${b.nth}`} data-testid="buyins-entry" data-player-name={b.row.name} data-amount={b.amount}>
          <time dateTime={new Date(b.at).toISOString()} title={new Date(b.at).toLocaleString(HTML_LANG[lang])}>{clock.format(b.at)}</time>
          <span>
            <Who row={b.row} meId={meId} />
            <small className="ledger-under">{b.nth === 0 ? t.buyIns.first : t.buyIns.added(formatChips(b.sum))}</small>
          </span>
          <b>{b.nth === 0 ? formatChips(b.amount) : formatSignedChips(b.amount)}</b>
        </li>
      ))}
    </ol>
  );
}

/** One player's, in a line, for the host's menu and the settings' player list. */
export function buyInLine(row: BuyInSummary | undefined, t: ReturnType<typeof useT>): string | null {
  if (!row || row.buys.length === 0) return null;
  return t.buyIns.line(formatChips(row.total), row.buys.length, formatSignedChips(row.stack - row.total));
}
