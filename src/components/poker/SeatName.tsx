"use client";

import { useCallback, useLayoutEffect, useRef, useState, type HTMLAttributes, type Ref } from "react";
import { cn } from "@/lib/utils";
import { fitName, type NameFit } from "@/lib/nameFit";
import type { VipKind } from "@/lib/vip";

let pen: CanvasRenderingContext2D | null | undefined;

/** Widths in ems for the font an element is drawn in. */
function emsIn(style: CSSStyleDeclaration): (text: string) => number {
  if (pen === undefined) pen = document.createElement("canvas").getContext("2d");
  if (!pen) return (text) => text.length * 0.7;
  const size = parseFloat(style.fontSize) || 12;
  const spacing = (parseFloat(style.letterSpacing) || 0) / size;
  const font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
  const upper = style.textTransform === "uppercase";
  return (text) => {
    pen!.font = font;
    return pen!.measureText(upper ? text.toUpperCase() : text).width / 100 + text.length * spacing;
  };
}

/** A player's name on their plate, always in full: it shrinks a little or
 * takes two lines before anything is left off (see lib/nameFit). The plate's
 * CSS says how: --name-max, --name-one and --name-two, in px. */
export function SeatName({ name, suffix, vip, className, ref: outerRef, ...rest }: {
  name: string;
  suffix?: string;
  vip?: VipKind;
  className: string;
  /** For a menu that opens from the name (see HostPlayerMenu). */
  ref?: Ref<HTMLSpanElement>;
} & Omit<HTMLAttributes<HTMLSpanElement>, "className" | "children">) {
  const ref = useRef<HTMLSpanElement>(null);
  const setRef = useCallback((el: HTMLSpanElement | null) => {
    ref.current = el;
    if (typeof outerRef === "function") outerRef(el);
    else if (outerRef) outerRef.current = el;
  }, [outerRef]);
  const [fit, setFit] = useState<NameFit | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const size = (prop: string, fallback: number) => parseFloat(style.getPropertyValue(prop)) || fallback;
      const inName = emsIn(style);
      const small = el.querySelector("small");
      const inSuffix = small ? emsIn(getComputedStyle(small)) : inName;
      // Slanted capitals lean a little past their own width.
      const room = el.clientWidth - 2;
      if (room <= 0) return;
      const next = fitName(name, suffix ? ` ${suffix}` : "", room, (text, part) => (part === "name" ? inName(text) : inSuffix(text)), {
        max: size("--name-max", 12.5), one: size("--name-one", 10.5), two: size("--name-two", 11),
      });
      setFit((now) => (now?.size === next.size && now.breakAt === next.breakAt ? now : next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => { if (live) measure(); });
    return () => {
      live = false;
      watch.disconnect();
    };
  }, [name, suffix]);

  const at = fit?.breakAt ?? null;
  return (
    <span {...rest} ref={setRef} className={cn("fit-name", className)} data-lines={at === null ? 1 : 2} data-vip={vip} style={fit ? { fontSize: fit.size } : undefined}>
      {at === null ? name : <>{name.slice(0, at)}<br />{name.slice(at)}</>}
      {suffix && <> <small>{suffix}</small></>}
    </span>
  );
}
