import { describe, expect, it } from "vitest";
import { buyInSizes } from "@/components/poker/BuyInDialog";
import { OPEN_SEAT_TIP } from "@/components/poker/LobbyDock";
import { en } from "@/lib/i18n/en";
import { zh } from "@/lib/i18n/zh";
import { isInChatToo, translateTalk } from "@/lib/i18n/messages";

describe("the piles to buy", () => {
  it("are 50, 100 and 200 big blinds", () => {
    expect(buyInSizes({ bigBlind: 50, minBuyIn: null, maxBuyIn: null })).toEqual([2500, 5000, 10000]);
  });
  it("stay inside the room's limits, and never offer the same one twice", () => {
    expect(buyInSizes({ bigBlind: 20, minBuyIn: 1500, maxBuyIn: 3000 })).toEqual([1500, 2000, 3000]);
    expect(buyInSizes({ bigBlind: 20, minBuyIn: 5000, maxBuyIn: 5000 })).toEqual([5000]);
    expect(buyInSizes({ bigBlind: 20, minBuyIn: null, maxBuyIn: 800 })).toEqual([800]);
  });
});

describe("one-tap table talk", () => {
  it("has the same lines in every language", () => {
    expect(zh.chat.quick).toHaveLength(en.chat.quick.length);
    expect(new Set(en.chat.quick).size).toBe(en.chat.quick.length);
    expect(new Set(zh.chat.quick).size).toBe(zh.chat.quick.length);
    expect(zh.lobbyTips).toHaveLength(en.lobbyTips.length);
    // (The one left out once every seat is taken.)
    expect(en.lobbyTips[OPEN_SEAT_TIP]).toContain("open seat");
    expect(zh.lobbyTips[OPEN_SEAT_TIP]).toContain("空位");
  });
  it("reads in the reader's language, whoever said it", () => {
    en.chat.quick.forEach((line, i) => {
      expect(translateTalk(line, "zh")).toBe(zh.chat.quick[i]);
      expect(translateTalk(zh.chat.quick[i], "en")).toBe(line);
      expect(translateTalk(line, "en")).toBe(line);
    });
  });
  it("leaves what people type alone", () => {
    expect(translateTalk("nice hand, really", "zh")).toBe("nice hand, really");
  });
});

describe("notices while the chat is open", () => {
  it("are left out only when the chat has them already", () => {
    expect(isInChatToo("Bea joined the table.")).toBe(true);
    expect(isInChatToo("The host removed Bea")).toBe(true);
    for (const only of ["Bea reconnected.", "Bea left the table.", "Bea lost connection.", "Bea would rather stay put.", "Buy-in approved — 400 chips added to your stack."]) expect(isInChatToo(only), only).toBe(false);
  });
});
