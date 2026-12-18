import { en, type Dict } from "./en";
import { zh } from "./zh";
import type { Lang } from "./lang";

export type { Dict } from "./en";
export type { Lang } from "./lang";

export const DICTS: Record<Lang, Dict> = { en, zh };

let active: Lang = "en";

/** Set by the LanguageProvider on the client. Never called on the server,
 * where every request would share it. */
export function setActiveLang(lang: Lang): void {
  active = lang;
}

export function activeLang(): Lang {
  return active;
}

/** The words for code outside React: toasts from the room store, the copy-
 * link messages. Components use useT() so they re-render on a switch. */
export function tr(): Dict {
  return DICTS[active];
}
