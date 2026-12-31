/** What nothing decorative may cover, on the table or over it. */
const KEEP_CLEAR = [
  ".player-seat .seat-panel", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".empty-seat", ".self-seat",
  ".self-bet", ".community-board", ".pot-display", ".table-lobby", "[data-keep-clear]",
].join(", ");
/** Breathing room kept between it and anything it mustn't cover. */
const GAP = 6;

/** For somebody's small entrance, with cards out: along the top edge, in the
 * middle or to one side of whoever sits there. The rail is the mission's own
 * strip on a sideways phone (MissionTicket), which steps aside for it; the
 * smallest size, just their face, fits there whatever's going on. */
export const ENTRANCE_FITS = ["full", "short", "tight", "mini"] as const;
export const ENTRANCE_SPOTS = ["middle", "left", "right", "rail"] as const;

/** Puts an element in the first spot of the stage, at the largest size,
 * where it covers nothing that matters: the sizes and spots are CSS, picked
 * by `data-fit` and `data-spot`. With nowhere left, `data-fit` is "hidden".
 * `tilt`: how far it leans, in degrees; its corners reach past its own box.
 * Works on the element directly, so a resize never re-renders the room. */
export function findClearSpot(el: HTMLElement, stage: HTMLElement, fits: readonly string[], spots: readonly string[], gap = GAP, tilt = 0): void {
  const lean = (tilt * Math.PI) / 180, sin = Math.sin(lean), cos = Math.cos(lean);
  const s = stage.getBoundingClientRect();
  const blockers = [...document.querySelectorAll(KEEP_CLEAR)]
    .filter((b) => !el.contains(b))
    .map((b) => b.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  for (const fit of fits) {
    for (const spot of spots) {
      el.dataset.fit = fit;
      el.dataset.spot = spot;
      // Layout box, so an entrance animation's transform doesn't count.
      const w = el.offsetWidth, h = el.offsetHeight;
      const outX = (w * cos + h * sin - w) / 2, outY = (w * sin + h * cos - h) / 2;
      const left = s.left + el.offsetLeft - outX, top = s.top + el.offsetTop - outY;
      const right = left + w + 2 * outX, bottom = top + h + 2 * outY;
      const inside = left >= s.left && top >= s.top && right <= s.right && bottom <= s.bottom;
      const clear = blockers.every((r) =>
        r.right + gap <= left || r.left - gap >= right || r.bottom + gap <= top || r.top - gap >= bottom);
      if (inside && clear) return;
    }
  }
  el.dataset.fit = "hidden";
}
