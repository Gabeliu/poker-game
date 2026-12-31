"use client";

import { useLayoutEffect, type RefObject } from "react";

/** The smallest table area (in CSS pixels) a full ring of eight seats is laid
 * out for without anything touching: below this, seats keep their minimum
 * size while the felt under them keeps shrinking, so they collide. The
 * height is what the seat straight across needs to keep its turned-over
 * cards below the header. */
const WIDE = { width: 760, height: 560, min: 0.5, max: 1.75 };
/** On a computer the same layout is drawn bigger, not further apart: with
 * twice the room, players used to stay the size of a thumbnail in a field of
 * felt. From this size up (a little more than it needs, so there's air round
 * the seats) it grows with the window, as far as WIDE.max. */
const ROOMY = { width: 850, height: 585 };
/** The same for a phone held upright, which has its own, smaller layout (see
 * the max-width: 767px rules). A whole screen's worth of room is more than
 * this; a small phone, or the raise panel opening, leaves less.
 *
 * `min`: past this the table is too small to read whatever is done; let it
 * clip instead of shrinking into dust. */
const UPRIGHT = { width: 340, height: 410, min: 0.6, max: 1 };
/** Which of the two. A phone on its side gets the wide one at any width: the
 * upright layout is a tall oval that left most of a sideways screen empty. */
const WIDE_QUERY = "(min-width: 768px), (orientation: landscape) and (max-height: 520px)";

/**
 * Scales the whole table, as one piece: down when its area is smaller than
 * the table was designed for (instead of letting the seats overlap each
 * other and spill out of it), and up when a big screen has room to spare.
 *
 * `wrapRef` is the element that carries the scale (`.poker-table-wrap`); the
 * space available is its parent's (`.table-stage`). The scale is published as
 * the `--table-scale` custom property, which the stylesheet turns into a
 * `transform` and a matching enlargement of the layout box, so the scaled
 * table still fills the stage exactly.
 */
export function useTableScale(wrapRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const stage = wrap?.parentElement;
    if (!wrap || !stage) return;
    const wide = window.matchMedia(WIDE_QUERY);

    const apply = () => {
      const { width, height } = stage.getBoundingClientRect();
      const design = wide.matches ? WIDE : UPRIGHT;
      const fits = Math.min(width / design.width, height / design.height);
      const grows = Math.min(design.max, width / ROOMY.width, height / ROOMY.height);
      const wanted = width > 0 && height > 0 ? Math.max(Math.min(1, fits), design.max > 1 ? grows : 0) : 1;
      // Two decimals: a pixel of window resizing shouldn't re-lay-out the table.
      const scale = Math.max(design.min, Math.round(wanted * 100) / 100);
      wrap.style.setProperty("--table-scale", String(scale));
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(stage);
    wide.addEventListener("change", apply);
    return () => {
      observer.disconnect();
      wide.removeEventListener("change", apply);
      wrap.style.removeProperty("--table-scale");
    };
  }, [wrapRef]);
}
