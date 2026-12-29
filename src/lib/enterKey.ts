import type { KeyboardEvent } from "react";

/** Enter, meant as "send". While a Chinese (or Japanese, Korean) keyboard is
 * putting a word together, Enter only settles the word: the line isn't done.
 * (Safari says so a moment too late, with the key code 229 instead.) */
export function enterPressed(e: KeyboardEvent): boolean {
  return e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;
}
