"use client";

import { useState } from "react";

/** Character art: an image that fails to load draws nothing (never a
 * broken-image icon), and the tile, panel or button around it carries on.
 * Plain SVG illustrations, so there's nothing for next/image to optimise. */
export function SafeImg({ src, className, alt = "" }: { src: string; className?: string; alt?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={src} alt={alt} draggable={false} decoding="async" onError={() => setFailed(src)} />;
}
