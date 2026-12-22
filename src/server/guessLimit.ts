const MAX_TRACKED = 5000;

/** Counts something per address, and says when it's happened `max` times
 * without a break of `ms`: that address is then turned away for that long. */
export function limiter(max: number, ms: number) {
  const seen = new Map<string, { count: number; until: number }>();
  return {
    usedUp(from: string, now = Date.now()): boolean {
      const s = seen.get(from);
      if (!s) return false;
      if (now >= s.until) {
        seen.delete(from);
        return false;
      }
      return s.count >= max;
    },
    note(from: string, now = Date.now()): void {
      const s = seen.get(from);
      const count = s && now < s.until ? s.count + 1 : 1;
      seen.delete(from); // back in at the end, so the oldest is always first
      seen.set(from, { count, until: now + ms });
      if (seen.size > MAX_TRACKED) seen.delete(seen.keys().next().value!);
    },
    reset(): void {
      seen.clear();
    },
  };
}

/**
 * Passcodes can be guessed by trying enough of them, so an address that gets
 * ten wrong is turned away for ten minutes. Shared by everything that checks
 * one (the owner's page and the special names), since OWNER_KEY opens both.
 */
const wrong = limiter(10, 10 * 60 * 1000);

export const TOO_MANY_GUESSES = "Too many wrong tries. Wait ten minutes, then try again.";

export const guessesUsedUp = wrong.usedUp;
export const noteWrongGuess = wrong.note;
export const resetGuessesForTests = wrong.reset;
