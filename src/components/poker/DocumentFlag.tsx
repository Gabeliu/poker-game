"use client";

import { useLayoutEffect } from "react";

const mounted = new Map<string, number>();

/**
 * Marks the whole document (`<html data-{name}>`) while this is on screen,
 * for styles that reach outside the element that sets them, like dialogs
 * portalled into the body.
 *
 * Use it instead of a `body:has(...)` rule: one of those makes every element
 * added anywhere on the page restyle the whole page, which costs a phone a
 * frame or more each time a card, chip or cue appears.
 */
export function DocumentFlag({ name }: { name: "game" | "opening" | "raising" | "coaching" | "asking" | "claiming" | "chatting" }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    mounted.set(name, (mounted.get(name) ?? 0) + 1);
    root.dataset[name] = "";
    return () => {
      const left = (mounted.get(name) ?? 1) - 1;
      mounted.set(name, left);
      if (!left) delete root.dataset[name];
    };
  }, [name]);
  return null;
}
