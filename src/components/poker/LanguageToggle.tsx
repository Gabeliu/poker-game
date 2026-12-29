"use client";

import { audioManager } from "@/audio/AudioManager";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { HTML_LANG, LANGS } from "@/lib/i18n/lang";
import { cn } from "@/lib/utils";

const NAMES = { en: "English", zh: "中文" } as const;
/** Said in the language it switches to, whichever the page is in. */
const SWITCH_TO = { en: "Switch to English", zh: "切换到中文" } as const;

/** The table's own language key, in its top bar: one tap, and it's the other
 * language. It's written in the one it switches to, so whoever can't read
 * this table finds the way out of it. Only this player's screen changes. */
export function LanguageKey() {
  const { lang, setLang } = useLang();
  const next = lang === "en" ? "zh" : "en";
  return (
    <button
      type="button"
      className="lang-key"
      lang={HTML_LANG[next]}
      aria-label={SWITCH_TO[next]}
      title={SWITCH_TO[next]}
      data-testid="table-lang"
      onClick={() => {
        audioManager.play("ui-click", { gain: 0.7 });
        setLang(next);
      }}
    >
      {next === "zh" ? "中" : "EN"}
    </button>
  );
}

/**
 * English or Chinese. "bar" is a tile for the title screen's and join
 * page's top bar; "menu" is a small switch for the table's settings menu.
 * Each option is written in its own language, so either reader can find
 * theirs.
 */
export function LanguageToggle({ variant = "bar", className }: { variant?: "bar" | "menu"; className?: string }) {
  const t = useT();
  const { lang, setLang } = useLang();
  return (
    <div
      role="group"
      aria-label={t.language.label}
      title={t.language.change}
      data-testid={variant === "bar" ? "lang-toggle" : "lang-toggle-menu"}
      className={cn(
        "lang-toggle",
        variant === "bar" && "lang-tile",
        variant === "menu" && "inline-flex shrink-0 rounded-md border border-white/15 p-0.5",
        className
      )}
    >
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          lang={HTML_LANG[l]}
          aria-label={NAMES[l]}
          aria-pressed={lang === l}
          data-testid={`lang-${l}`}
          className={cn(
            variant === "menu" &&
              "rounded px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] aria-pressed:bg-[var(--accent-lime)] aria-pressed:text-[var(--accent-lime-foreground)]"
          )}
          onClick={() => {
            if (lang === l) return;
            audioManager.play("ui-click", { gain: 0.7 });
            setLang(l);
          }}
        >
          {l === "en" ? t.language.en : t.language.zh}
        </button>
      ))}
    </div>
  );
}
