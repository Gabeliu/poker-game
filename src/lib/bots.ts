import type { AiMood } from "./banter";
import type { RegularId } from "./characters";
import type { RoomSettings } from "./types";

/**
 * AI players: seats the server plays itself (src/server/ai). Everything a
 * client needs to know about one is here, and it's all public: that the
 * seat is an AI player, how hard it plays, and (from its Regular) how it
 * plays. How it decides stays on the server.
 */

export const BOT_DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export interface BotInfo {
  difficulty: BotDifficulty;
  /** The Back Room's last opponent: thinks with the solver
   * (src/server/ai/solver), and never at an ordinary table. */
  boss?: boolean;
  /** The host asked it to go while it was in a hand: it plays that hand
   * out and leaves once it's over. */
  leaving?: boolean;
  /** How it's taking the evening, when it shows (src/server/ai/moods.ts). */
  mood?: AiMood;
}

/** What an AI player buys in for (and buys back in for): 100 big blinds,
 * within the table's buy-in limits. */
export function botBuyInFor(settings: Pick<RoomSettings, "bigBlind" | "minBuyIn" | "maxBuyIn">): number {
  let amount = settings.bigBlind * 100;
  if (settings.minBuyIn != null) amount = Math.max(amount, settings.minBuyIn);
  if (settings.maxBuyIn != null) amount = Math.min(amount, settings.maxBuyIn);
  return Math.max(1, Math.min(100_000_000, Math.floor(amount)));
}

export function isBotDifficulty(value: unknown): value is BotDifficulty {
  return typeof value === "string" && (BOT_DIFFICULTIES as readonly string[]).includes(value);
}

/** How each Regular plays when the server plays them: the word for it in
 * the add-a-player menu (i18n `bots.styles`), and the personality behind it
 * (src/server/ai/personalities.ts). */
export const BOT_STYLE_IDS = [
  "showman", "patient", "unpredictable", "conservative", "aggressive", "analytical", "fearless", "bluffer",
] as const;
export type BotStyleId = (typeof BOT_STYLE_IDS)[number];

export const BOT_STYLE: Record<RegularId, BotStyleId> = {
  ace: "showman",
  shark: "patient",
  jinx: "unpredictable",
  ghost: "conservative",
  riot: "aggressive",
  monarch: "analytical",
  zip: "fearless",
  gremlin: "bluffer",
};
