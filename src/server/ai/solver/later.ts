import table from "./later.json";

/**
 * What the streets still to come are worth to a hand, beyond its plain
 * chance of winning: a strong one gets paid, a weak one gets pushed out,
 * and whoever acts last does better out of all of it. Measured by playing
 * them out with the two-handed solver (scripts/train-later.ts); used where
 * several players are taken one street at a time (crowd.ts).
 */

/** Chips behind, as so many pots. */
export const DEEP = [0.4, 1, 2.2, 5, 12] as const;
/** Steps in how much of the others' hands it's ahead of. */
export const PLACES = 12;

/** Shares of the pot, for every step of `ahead`: added to the chance of
 * winning. One row for each of the four sorts of hand by how much a card
 * to come could change it (cards.ts, SWINGS). */
export function laterRows(street: number, last: boolean, spr: number): Float32Array {
  const out = new Float32Array(4 * PLACES);
  if (street > 2 || spr <= 0) return out;
  const x = Math.log(Math.min(DEEP[DEEP.length - 1], Math.max(0.05, spr)));
  let hi = DEEP.findIndex((d) => Math.log(d) >= x);
  if (hi < 0) hi = DEEP.length - 1;
  const lo = Math.max(0, hi - 1), share = hi === lo ? 1 : (x - Math.log(DEEP[lo])) / (Math.log(DEEP[hi]) - Math.log(DEEP[lo]));
  // Next to nothing behind is next to nothing to come.
  const fade = spr < DEEP[0] ? spr / DEEP[0] : 1;
  const at = (deep: number, i: number) => (table as number[])[(((street - 1) * 2 + (last ? 1 : 0)) * DEEP.length + deep) * 4 * PLACES + i];
  for (let i = 0; i < out.length; i++) out[i] = fade * ((1 - share) * at(lo, i) + share * at(hi, i));
  return out;
}
