"use client";

import type { AiMood } from "@/lib/banter";
import { useT } from "@/lib/i18n/LanguageProvider";

/**
 * How an AI player is taking the evening, in the free corner of its own
 * picture: a cross vein once it's needled, steam on top of that when it
 * has really lost its temper, bubbles when it's had a few. Everyone sees
 * the same, and it says something real: it plays the way it looks.
 */
export function MoodMark({ mood }: { mood: AiMood }) {
  const t = useT();
  return (
    <span className="mood-mark" data-mood={mood} data-testid="mood-mark" role="img" aria-label={t.bots.moods[mood]} title={t.bots.moods[mood]}>
      {mood === "merry" ? (
        <svg viewBox="0 0 24 24" aria-hidden>
          <circle cx="9" cy="15" r="6" /><circle cx="17" cy="8" r="4" /><circle cx="7" cy="5" r="2.6" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M9 2.5C10 6.5 6.5 10 2.5 9M15 2.5c-1 4 2.5 7.5 6.5 6.5M9 21.5c1-4-2.5-7.5-6.5-6.5M15 21.5c-1-4 2.5-7.5 6.5-6.5" />
        </svg>
      )}
      {mood === "steaming" && <><i /><i /></>}
    </span>
  );
}
