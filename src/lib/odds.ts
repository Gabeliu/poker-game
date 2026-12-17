/** A share of the pot (0–1) as a whole percentage for a seat, never
 * showing a sure thing (0% or 100%) that isn't one. */
export function formatOdds(share: number): string {
  const pct = Math.round(share * 100);
  if (pct >= 100 && share < 1) return "99%";
  if (pct <= 0 && share > 0) return "<1%";
  return `${pct}%`;
}
