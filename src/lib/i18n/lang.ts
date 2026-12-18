/** The languages the game is played in. English is the default; a player's
 * choice is kept in a cookie so the server renders their language from the
 * first byte (no flash of English, no hydration mismatch). */
export type Lang = "en" | "zh";

export const LANGS: readonly Lang[] = ["en", "zh"];
export const LANG_COOKIE = "felt-lang";

/** Anything that isn't a language we speak means English. */
export function parseLang(value: unknown): Lang {
  return value === "zh" ? "zh" : "en";
}

/** The <html lang> value: Simplified Chinese for "zh", so the browser picks
 * Simplified glyphs and Chinese line breaking. */
export const HTML_LANG: Record<Lang, string> = { en: "en", zh: "zh-CN" };
