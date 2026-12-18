/** How a name is set on its plate so that all of it shows: on one line, as
 * large as fits, or, when that would be too small to read, on two. Names are
 * never cut short with "…". */

export interface NameFit {
  /** px */
  size: number;
  /** Characters on the first line when there are two. */
  breakAt: number | null;
}

export interface NameSizes {
  /** The plate's normal size, for a name that fits easily. */
  max: number;
  /** One line is kept down to this size; smaller than that, two lines. */
  one: number;
  /** The most each of two lines can be, for the plate's height. */
  two: number;
}

/** Letters as a reader counts them, so a break never splits an accent or an
 * emoji from what it belongs to. */
function graphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/** Good places to break: after a space, a hyphen and the like, before a
 * capital or a number that starts a new part, and between Chinese characters. */
function breaksWell(before: string, after: string): boolean {
  return /[\s\-_.·&]$/u.test(before)
    || (/\p{Ll}$/u.test(before) && /^[\p{Lu}\p{Nd}]/u.test(after))
    || /[\u2e80-\u9fff\uf900-\ufaff]$/u.test(before)
    || /^[\u2e80-\u9fff\uf900-\ufaff]/u.test(after);
}

/**
 * @param suffix what follows the name on the same plate, e.g. " (you)".
 * @param width the plate's room for text, px.
 * @param ems how wide a piece of the name (or the suffix) runs, in ems.
 */
export function fitName(
  name: string,
  suffix: string,
  width: number,
  ems: (text: string, part: "name" | "suffix") => number,
  sizes: NameSizes,
): NameFit {
  const round = (n: number) => Math.floor(n * 10) / 10;
  const tail = suffix ? ems(suffix, "suffix") : 0;
  const one = Math.min(sizes.max, width / Math.max(0.1, ems(name, "name") + tail));
  if (one >= sizes.one) return { size: round(one), breakAt: null };

  let best: { size: number; breakAt: number; score: number } | null = null;
  const parts = graphemes(name);
  let at = 0;
  for (let i = 1; i <= parts.length; i++) {
    at += parts[i - 1].length;
    const first = name.slice(0, at).trimEnd(), rest = name.slice(at).trimStart();
    // The last turn puts the whole name on line one and the suffix under it.
    if (!rest && !suffix) break;
    const longest = Math.max(ems(first, "name"), (rest ? ems(rest, "name") : 0) + tail);
    const fits = width / Math.max(0.1, longest);
    const size = Math.min(sizes.two, fits);
    const whole = !rest || breaksWell(name.slice(0, at), name.slice(at));
    // Splitting a word costs a quarter of the size; evenness breaks ties.
    const score = size * (whole ? 1 : 0.75) + Math.min(fits, 100) * 0.001;
    if (!best || score > best.score) best = { size, breakAt: at, score };
  }
  if (!best || best.score <= one) return { size: round(one), breakAt: null };
  return { size: round(best.size), breakAt: best.breakAt };
}
