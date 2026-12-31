import type { BuyInSummary } from "./types";

/** One payment that evens things out, in chips. */
export interface Payment { from: BuyInSummary; to: BuyInSummary; amount: number }

/**
 * Who'd hand how many chips to whom for everyone to be back where they
 * started, in as few payments as is easy to follow: anyone who owes exactly
 * what someone is up pays them, and then whoever's down most pays whoever's
 * up most until nobody is either.
 *
 * Nothing to say with an AI player in it (nobody can collect from one), or
 * if the sheet doesn't add up to nothing.
 */
export function settleUp(rows: readonly BuyInSummary[]): Payment[] {
  const net = rows.map((row) => ({ row, left: row.stack - row.total })).filter((r) => r.left !== 0);
  if (net.some((r) => r.row.bot) || net.reduce((sum, r) => sum + r.left, 0) !== 0) return [];
  const up = net.filter((r) => r.left > 0), down = net.filter((r) => r.left < 0);
  const payments: Payment[] = [];
  const pay = (from: (typeof net)[number], to: (typeof net)[number]) => {
    const amount = Math.min(-from.left, to.left);
    from.left += amount;
    to.left -= amount;
    payments.push({ from: from.row, to: to.row, amount });
  };
  for (const d of down) {
    const even = up.find((u) => u.left === -d.left);
    if (even) pay(d, even);
  }
  for (;;) {
    const from = down.reduce<(typeof net)[number] | null>((most, d) => (d.left < (most?.left ?? 0) ? d : most), null);
    const to = up.reduce<(typeof net)[number] | null>((most, u) => (u.left > (most?.left ?? 0) ? u : most), null);
    if (!from || !to) break;
    pay(from, to);
  }
  return payments.sort((a, b) => b.amount - a.amount);
}
