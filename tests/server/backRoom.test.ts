import { afterEach, describe, expect, it, vi } from "vitest";
import { BLIND_LEVELS, NO_PROGRESS, STAGES, TELLS, WILD_BLINDS, gamesWon, knowsTell, openStage, opponentsAt, parseProgress, withResult } from "@/lib/backRoom";
import { REGULAR_IDS } from "@/lib/characters";
import type { Card, RoomState } from "@/lib/types";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction, continueRunout } from "@/server/engine/handEngine";
import { slips } from "@/server/ai/tells";
import { tidyBots } from "@/server/ai/botService";
import { assertOpenTable, assertRegularFree, createBackRoom, syncBackRoom } from "@/server/services/backRoom";
import { buildClientView, joinRoom } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";
import { guessInTheDark } from "@/server/socket/botDriver";

const at = (id: string) => STAGES.findIndex((s) => s.id === id);
const chips = (room: RoomState) => room.players.reduce((sum, p) => sum + p.chips, 0);
const card = (text: string): Card => ({
  rank: text.slice(0, -1) as Card["rank"],
  suit: ({ c: "clubs", d: "diamonds", h: "hearts", s: "spades" } as const)[text.slice(-1) as "c" | "d" | "h" | "s"],
});
/** Seat 0 is dealt first: its two cards, the other's two, then the board. */
const deck = (text: string) => {
  const first = text.split(" ").map(card);
  const rest = new Deck().drawMany(52).filter((c) => !first.some((f) => f.rank === c.rank && f.suit === c.suit));
  return Deck.fromOrderedDraws([...first, ...rest]);
};

const rooms: string[] = [];
function game(id: string, character: string = "ace") {
  const made = createBackRoom("Pat", at(id), character);
  rooms.push(made.room.id);
  const { room } = made;
  const me = room.players[0];
  const them = room.players[1];
  return { ...made, room, me, them };
}
/** A hand where the button (whoever's first to act) folds. */
function foldOne(room: RoomState) {
  startHand(room, new Deck());
  syncBackRoom(room);
  submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "fold" });
  syncBackRoom(room, () => 0);
}

afterEach(() => {
  for (const id of rooms.splice(0)) roomStore.delete(id);
});

describe("the Back Room", () => {
  it("has a game for every Regular, then everyone at once", () => {
    expect(STAGES.map((s) => s.id).sort()).toEqual([...REGULAR_IDS, "house"].sort());
    expect(STAGES.at(-1)!.id).toBe("house");
    expect(new Set(STAGES.map((s) => s.rule)).size).toBe(STAGES.length);
  });

  it("seats the person and the one Regular, with the game's stacks", () => {
    const { room, me, them } = game("gremlin");
    const stage = STAGES[at("gremlin")];
    expect(room.players).toHaveLength(2);
    expect(me).toMatchObject({ seat: 0, chips: stage.yours, hasBoughtIn: true, character: "ace", isHost: true });
    expect(them).toMatchObject({ seat: 4, chips: stage.theirs, character: "gremlin", bot: { difficulty: stage.difficulty } });
    expect(room.run).toEqual({ stage: at("gremlin"), status: "ready", level: 0, handsLeft: stage.every, hands: 0 });
    expect(room.chatMessages).toEqual([]);
    // The ledger agrees with the stacks.
    for (const p of room.players) expect(room.ledger.filter((e) => e.playerId === p.id).map((e) => e.amount)).toEqual([p.chips]);
  });

  it("brings all the others for the last game, never the player's own Regular", () => {
    const { room } = game("house", "shark");
    expect(room.players).toHaveLength(8);
    expect(new Set(room.players.map((p) => p.seat)).size).toBe(8);
    expect(room.players.filter((p) => p.character === "shark")).toHaveLength(1);
    // Playing as none of them (a premium character): one more than there are
    // chairs for, so the last sits it out.
    for (const none of [null, "tycoon"] as const) expect(opponentsAt(STAGES[at("house")], none)).toEqual(REGULAR_IDS.slice(0, 7));
  });

  it("won't let the player be the Regular they're up against", () => {
    const { room, me, them } = game("riot", "riot");
    expect(me.character).toBeNull();
    expect(them.character).toBe("riot");
    expect(() => assertRegularFree(room, me.id, "riot")).toThrow(/playing against/);
    expect(() => assertRegularFree(room, me.id, "ghost")).not.toThrow();
  });

  it("is for one person: nobody joins, nothing a host does applies", () => {
    const { room, playerToken } = game("zip");
    expect(() => joinRoom(room.id, "Sam")).toThrow(/one person at a time/);
    expect(() => assertOpenTable(room)).toThrow();
    // Its own player can always come back.
    expect(joinRoom(room.id, "Pat", playerToken).reconnected).toBe(true);
  });

  it("refuses a game that doesn't exist", () => {
    for (const bad of [-1, 9, 1.5, "0", null, undefined]) expect(() => createBackRoom("Pat", bad, "ace")).toThrow();
  });

  it("puts the blinds up after the set number of hands, once each", () => {
    const { room } = game("riot");
    const { every } = STAGES[at("riot")];
    for (let i = 1; i < every; i++) {
      foldOne(room);
      expect(room.run).toMatchObject({ status: "playing", hands: i, handsLeft: every - i, level: 0 });
    }
    foldOne(room);
    expect(room.run).toMatchObject({ level: 1, handsLeft: every });
    expect([room.settings.smallBlind, room.settings.bigBlind]).toEqual([...BLIND_LEVELS[1]]);
    expect(room.chatMessages.at(-1)!.text).toBe("Blinds are up: 50 / 100");
    // Broadcast again and again, the same hand only counts once.
    for (let i = 0; i < 5; i++) syncBackRoom(room);
    expect(room.run).toMatchObject({ level: 1, handsLeft: every, hands: every });
  });

  it("draws Jinx's blinds afresh every hand, always a multiple of the level's", () => {
    const { room } = game("jinx");
    startHand(room, new Deck());
    syncBackRoom(room);
    const seen = new Set<number>();
    for (let i = 0; i < WILD_BLINDS.length; i++) {
      if (room.status !== "in-hand") startHand(room, new Deck());
      submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "fold" });
      syncBackRoom(room, () => (i + 0.5) / WILD_BLINDS.length);
      const [, big] = BLIND_LEVELS[room.run!.level];
      seen.add(room.settings.bigBlind / big);
      expect(room.settings.bigBlind).toBe(room.settings.smallBlind * 2);
    }
    expect([...seen].sort()).toEqual([...new Set(WILD_BLINDS)].sort());
  });

  it.each([["won", "zip", "As Ah 7c 2d"], ["lost", "gremlin", "7c 2d As Ah"]] as const)("is %s with every chip, and whoever's out stays to hear it", (outcome, stage, dealt) => {
    const { room } = game(stage);
    const total = chips(room);
    startHand(room, deck(`${dealt} Ad Kc 9s 4h 3c`));
    syncBackRoom(room);
    submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "all-in" });
    submitAction(room, deck("Ad Kc 9s 4h 3c"), room.hand.activePlayerId!, { action: "all-in" });
    syncBackRoom(room);
    expect(chips(room)).toBe(total);
    const status = room.run!.status;
    expect(status).toBe(outcome);
    tidyBots(room, Date.now() + 60_000);
    expect(room.players).toHaveLength(2);
    // Over is over.
    syncBackRoom(room);
    expect(room.run!.status).toBe(status);
    expect(() => startHand(room, new Deck())).toThrow();
  });

  it("runs every all-in twice for Ace, without asking", () => {
    const { room } = game("ace", "zip");
    const d = new Deck();
    startHand(room, d, { paced: true });
    submitAction(room, d, room.hand.activePlayerId!, { action: "all-in" }, { paced: true });
    submitAction(room, d, room.hand.activePlayerId!, { action: "all-in" }, { paced: true });
    if (room.hand.activePlayerId) submitAction(room, d, room.hand.activePlayerId, { action: "call" }, { paced: true });
    expect(room.hand.runItDecision).toBeTruthy();
    syncBackRoom(room);
    expect(room.hand.runItDecision).toBeNull();
    expect(room.hand.runout?.runs).toBe(2);
    const total = 2 * STAGES[at("ace")].yours;
    for (let i = 0; i < 30 && room.status === "in-hand"; i++) continueRunout(room, d);
    expect(chips(room)).toBe(total);
  });
});

describe("Ghost's lights out", () => {
  it("shows each player one card until the flop, and both after it", () => {
    const { room, me, them } = game("ghost");
    const d = new Deck();
    startHand(room, d);
    for (const p of [me, them]) {
      const view = buildClientView(room, p.id);
      expect(view.you.holeCards).toEqual([p.holeCards[0]]);
      expect(view.players.find((x) => x.id === p.id)!.holeCards).toEqual([p.holeCards[0]]);
      // Nowhere in what's sent is the second card.
      const hidden = JSON.stringify(p.holeCards[1]);
      expect(JSON.stringify({ ...view, hand: { ...view.hand, communityCards: [] } })).not.toContain(hidden);
    }
    submitAction(room, d, room.hand.activePlayerId!, { action: "call" });
    submitAction(room, d, room.hand.activePlayerId!, { action: "check" });
    expect(room.hand.phase).toBe("flop");
    expect(buildClientView(room, me.id).you.holeCards).toEqual(me.holeCards);
  });

  it("turns both over for an all-in, and at the end of the hand", () => {
    const { room, me } = game("ghost");
    const d = new Deck();
    startHand(room, d, { paced: true });
    submitAction(room, d, room.hand.activePlayerId!, { action: "fold" }, { paced: true });
    expect(buildClientView(room, me.id).you.holeCards).toHaveLength(2);
    startHand(room, d, { paced: true });
    submitAction(room, d, room.hand.activePlayerId!, { action: "all-in" }, { paced: true });
    submitAction(room, d, room.hand.activePlayerId!, { action: "call" }, { paced: true });
    expect(room.hand.runout).toBeTruthy();
    expect(buildClientView(room, me.id).you.holeCards).toHaveLength(2);
  });

  it("leaves the AI player as much in the dark: its guess is never its own card", () => {
    const { room, them } = game("ghost");
    startHand(room, new Deck());
    const view = buildClientView(room, them.id);
    const guesses = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const { holeCards } = guessInTheDark(view, Math.random).you;
      expect(holeCards[0]).toEqual(them.holeCards[0]);
      expect(holeCards).toHaveLength(2);
      expect(holeCards[1]).not.toEqual(holeCards[0]);
      guesses.add(JSON.stringify(holeCards[1]));
    }
    // It has no idea: its guess could be any of the other 51.
    expect(guesses.size).toBeGreaterThan(45);
  });

  it("happens nowhere else", () => {
    const { room, me } = game("shark");
    startHand(room, new Deck());
    expect(buildClientView(room, me.id).you.holeCards).toHaveLength(2);
  });
});

describe("tells", () => {
  const rate = (who: (typeof REGULAR_IDS)[number], action: "bet" | "check" | "fold", holding: "strong" | "fair" | "weak") => {
    let n = 0;
    for (let i = 0; i < 1000; i++) if (slips(who, action, holding, () => (i + 0.5) / 1000)) n++;
    return n / 1000;
  };
  it("mean what they mean most of the time, and never everything", () => {
    for (const who of REGULAR_IDS) {
      const means = TELLS[who] === "bluffing" ? "weak" : "strong";
      const not = means === "weak" ? "strong" : "weak";
      expect(rate(who, "bet", means)).toBeGreaterThan(0.6);
      expect(rate(who, "bet", means)).toBeLessThan(0.95);
      expect(rate(who, "bet", not)).toBeLessThan(0.12);
      expect(rate(who, "bet", not)).toBeGreaterThan(0);
      expect(rate(who, "fold", means)).toBe(0);
    }
  });
  it("say nothing about a liar's check", () => {
    expect(rate("gremlin", "check", "weak")).toBe(0);
    expect(rate("shark", "check", "strong")).toBeGreaterThan(0.3);
  });
});

describe("progress", () => {
  it("opens one game after another, and keeps the best", () => {
    let p = NO_PROGRESS;
    expect(openStage(p)).toBe(0);
    p = withResult(p, "zip", true, 14);
    expect(openStage(p)).toBe(1);
    p = withResult(p, "zip", true, 9);
    p = withResult(p, "zip", true, 30);
    expect(p.best.zip).toBe(9);
    for (const s of STAGES) p = withResult(p, s.id, true, 10);
    expect(gamesWon(p)).toBe(STAGES.length);
    expect(openStage(p)).toBe(STAGES.length - 1);
  });

  it("gives the tell away on a win, or after two losses", () => {
    expect(knowsTell(NO_PROGRESS, "riot")).toBe(false);
    const once = withResult(NO_PROGRESS, "riot", false, 5);
    expect(knowsTell(once, "riot")).toBe(false);
    expect(knowsTell(withResult(once, "riot", false, 5), "riot")).toBe(true);
    expect(knowsTell(withResult(NO_PROGRESS, "riot", true, 5), "riot")).toBe(true);
  });

  it("reads back what it saved, and shrugs off anything else", () => {
    const p = withResult(withResult(NO_PROGRESS, "zip", true, 12), "gremlin", false, 3);
    expect(parseProgress(JSON.stringify(p))).toEqual(p);
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const bad of [null, "", "nope", "[]", "3", '{"best":{"zip":"x","nobody":4},"losses":7}']) expect(parseProgress(bad)).toEqual(NO_PROGRESS);
  });
});
