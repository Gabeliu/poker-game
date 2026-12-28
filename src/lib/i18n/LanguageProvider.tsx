"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DICTS, setActiveLang, type Dict } from "./index";
import { HTML_LANG, LANG_COOKIE, LANGS, type Lang } from "./lang";

/** A page's own tab title in another language, in this one; null when there
 * is nothing to change (the "Your turn!" blink, say). */
function titleIn(lang: Lang, title: string): string | null {
  for (const other of LANGS) {
    if (other === lang) continue;
    for (const page of ["title", "ownerTitle", "backRoomTitle", "academyTitle"] as const) {
      if (title === DICTS[other].meta[page]) return DICTS[lang].meta[page];
    }
  }
  return null;
}

interface LanguageContextValue {
  lang: Lang;
  t: Dict;
  setLang: (lang: Lang) => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  t: DICTS.en,
  setLang: () => {},
});

/** Holds the player's language for the whole app. `initial` comes from the
 * cookie the root layout read, so the first client render matches the HTML
 * the server sent. */
export function LanguageProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);

  // Code outside React (toasts from the room store, copy-link messages)
  // reads the language from here.
  useEffect(() => {
    setActiveLang(lang);
  }, [lang]);

  // The tab's title comes from the server, in the language of that request,
  // and can land after the player has already switched: keep it in step.
  useEffect(() => {
    const sync = () => {
      const title = titleIn(lang, document.title);
      if (title !== null) document.title = title;
    };
    sync();
    const head = new MutationObserver(sync);
    head.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => head.disconnect();
  }, [lang]);

  const current = useRef(initial);
  const setLang = useCallback((next: Lang) => {
    if (current.current === next) return;
    current.current = next;
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = HTML_LANG[next];
    setActiveLang(next);
    setLangState(next);
  }, []);

  const value = useMemo(() => ({ lang, t: DICTS[lang], setLang }), [lang, setLang]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** The current language's words. */
export function useT(): Dict {
  return useContext(LanguageContext).t;
}

/** The current language, and the way to change it. */
export function useLang(): { lang: Lang; setLang: (lang: Lang) => void } {
  const { lang, setLang } = useContext(LanguageContext);
  return { lang, setLang };
}
