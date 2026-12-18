/**
 * Passcodes can be guessed by trying enough of them, so an address that gets
 * ten wrong is turned away for ten minutes. Shared by everything that checks
 * one (the owner's page and the special names), since OWNER_KEY opens both.
 */
const MAX_WRONG = 10;
const LOCK_MS = 10 * 60 * 1000;
const MAX_TRACKED = 5000;

const wrong = new Map<string, { count: number; until: number }>();

export const TOO_MANY_GUESSES = "Too many wrong tries. Wait ten minutes, then try again.";

export function guessesUsedUp(from: string, now = Date.now()): boolean {
  const w = wrong.get(from);
  if (!w) return false;
  if (now >= w.until) {
    wrong.delete(from);
    return false;
  }
  return w.count >= MAX_WRONG;
}

export function noteWrongGuess(from: string, now = Date.now()): void {
  const w = wrong.get(from);
  const count = w && now < w.until ? w.count + 1 : 1;
  wrong.delete(from); // back in at the end, so the oldest is always first
  wrong.set(from, { count, until: now + LOCK_MS });
  if (wrong.size > MAX_TRACKED) wrong.delete(wrong.keys().next().value!);
}

export function resetGuessesForTests(): void {
  wrong.clear();
}
