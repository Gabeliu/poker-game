export function formatChips(amount: number): string {
  return Math.round(amount).toLocaleString("en-US");
}

const SHORT_UNITS: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"]];

/** Chips where there's little room (seats, the pot, buttons): the exact
 * number up to 999,999, then 1M, 1.25M, 4.99M, 1.2B. Always rounded down, so
 * nobody reads as having more than they do: 4,999,999 is 4.99M, not 5M. */
export function shortChips(amount: number): string {
  const n = Math.round(amount);
  const unit = SHORT_UNITS.find(([size]) => Math.abs(n) >= size);
  if (!unit) return formatChips(n);
  return `${n < 0 ? "-" : ""}${Math.floor(Math.abs(n) / (unit[0] / 100)) / 100}${unit[1]}`;
}

/** The exact number for a tooltip, when what's shown is the short one. */
export function exactIfShort(amount: number): string | undefined {
  return Math.abs(Math.round(amount)) >= 1e6 ? formatChips(amount) : undefined;
}

function signed(amount: number, format: (n: number) => string): string {
  const rounded = Math.round(amount);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${format(Math.abs(rounded))}`;
}
export const formatSignedChips = (amount: number): string => signed(amount, formatChips);
export const shortSignedChips = (amount: number): string => signed(amount, shortChips);
