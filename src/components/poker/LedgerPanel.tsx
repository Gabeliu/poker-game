"use client";

import { Receipt } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { formatChips, formatSignedChips } from "@/lib/format";
import type { BuyInSummary, LedgerEntry } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import { BuyInHistory, BuyInsTable } from "./BuyInsTable";

/** The buy-in sheet, the same for everyone at the table: who has bought in
 * for what, every buy-in with its time, and your own chips hand by hand.
 * In the Back Room (no buy-ins but your own) it's only the last. */
export function LedgerPanel({ entries, currentChips, buyIns, meId }: {
  entries: LedgerEntry[];
  currentChips: number;
  buyIns?: BuyInSummary[];
  meId: string | null;
}) {
  const t = useT();
  const title = buyIns ? t.buyIns.title : t.ledger.title;
  const mine = <OwnChips entries={entries} currentChips={currentChips} />;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" className="border-white/15 bg-card/80" data-testid="ledger-trigger" aria-label={title} title={title}>
          <Receipt className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="ledger-sheet sm:max-w-md" data-testid="ledger-sheet">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={buyIns ? undefined : "sr-only"}>{buyIns ? t.buyIns.everyoneSees : t.ledger.title}</DialogDescription>
        </DialogHeader>
        {buyIns ? (
          <Tabs defaultValue="totals" className="ledger-tabs">
            <TabsList className="w-full max-md:!h-11">
              <TabsTrigger value="totals" data-testid="buyins-tab-totals">{t.buyIns.tabTotals}</TabsTrigger>
              <TabsTrigger value="history" data-testid="buyins-tab-history">{t.buyIns.tabHistory}</TabsTrigger>
              <TabsTrigger value="mine" data-testid="buyins-tab-mine">{t.buyIns.tabMine}</TabsTrigger>
            </TabsList>
            <TabsContent forceMount value="totals"><BuyInsTable rows={buyIns} meId={meId} /></TabsContent>
            <TabsContent forceMount value="history"><BuyInHistory rows={buyIns} meId={meId} /></TabsContent>
            <TabsContent forceMount value="mine">{mine}</TabsContent>
          </Tabs>
        ) : mine}
      </DialogContent>
    </Dialog>
  );
}

function OwnChips({ entries, currentChips }: { entries: LedgerEntry[]; currentChips: number }) {
  const t = useT();
  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div className="ledger" data-testid="own-chips">
      <p className="ledger-now"><span>{t.ledger.current}</span><b>{formatChips(currentChips)}</b></p>
      {sorted.length === 0 ? <p className="ledger-empty">{t.ledger.empty}</p> : (
        <ul className="ledger-list">
          {sorted.map((e) => (
            <li key={e.id}>
              <span>{t.ledger.types[e.type]}</span>
              <b data-up={e.amount > 0 || undefined} data-down={e.amount < 0 || undefined}>{formatSignedChips(e.amount)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
