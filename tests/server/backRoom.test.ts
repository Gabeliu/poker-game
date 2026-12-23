import { afterEach, describe, expect, it, vi } from "vitest";
import { BLIND_LEVELS, BOSS, NO_PROGRESS, SECOND_CASE, STAGES, TELLS, WILD_BLINDS, bossMusic, gamesWon, hasTell, knowsTell, mergeProgress, openStage, opponentsAt, parseProgress, withResult } from "@/lib/backRoom";
import { REGULAR_IDS } from "@/lib/characters";
import type { Card, RoomState } from "@/lib/types";
import { Deck } from "@/server/engine/deck";
import { startHand, submitAction, continueRunout } from "@/server/engine/handEngine";
import { slips } from "@/server/ai/tells";
import { CASE_OPENS_MS, nextBotDeparture, tidyBots } from "@/server/ai/botService";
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
/** Seat 0 is dealt first: its two cards, the other's two, then the board
 * with the card burned before each street (6d, 6h and 6s below). */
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
  it("has a game for every Regular, then everyone at once, then the owner", () => {
    expect(STAGES.map((s) => s.id).sort()).toEqual([...REGULAR_IDS, "house", "tycoon"].sort());
    expect(STAGES.slice(-2).map((s) => s.id)).toEqual(["house", "tycoon"]);
    expect(BOSS).toBe(STAGES.at(-1));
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
    for (const bad of [-1, STAGES.length, 1.5, "0", null, undefined]) expect(() => createBackRoom("Pat", bad, "ace")).toThrow();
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
    startHand(room, deck(`${dealt} 6d Kc 9s 4h 6h 3c 6s Jd`));
    syncBackRoom(room);
    submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "all-in" });
    submitAction(room, deck("6d Kc 9s 4h 6h 3c 6s Jd"), room.hand.activePlayerId!, { action: "all-in" });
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

describe("the owner's game", () => {
  /** Seat 0 (the player) is dealt `mine`, the owner `theirs`; all the chips go in. */
  function allIn(room: RoomState, mine: string, theirs: string) {
    const first = room.players[0].seat === 0 ? `${mine} ${theirs}` : `${theirs} ${mine}`;
    // Whoever's dealt first moves on with the button: try both ways round.
    for (const cards of [first, `${theirs} ${mine}`]) {
      const probe = structuredClone(room);
      startHand(probe, deck(`${cards} 6d Kd Qc 9s 6h 4h 6s 3c`));
      const me = probe.players[0].holeCards.map((c) => c.rank).join("");
      if (me !== mine.split(" ").map((c) => c.slice(0, -1)).join("")) continue;
      startHand(room, deck(`${cards} 6d Kd Qc 9s 6h 4h 6s 3c`));
      syncBackRoom(room);
      while (room.status === "in-hand") submitAction(room, deck("6d Kd Qc 9s 6h 4h 6s 3c"), room.hand.activePlayerId!, { action: "all-in" });
      syncBackRoom(room);
      return;
    }
    throw new Error("nobody was dealt those cards");
  }
  const boss = () => game("tycoon");

  it("seats Tycoon with a second case, as nobody else is", () => {
    const { room, me, them } = boss();
    expect(them).toMatchObject({ character: "tycoon", displayName: "Tycoon", chips: BOSS.theirs, bot: { boss: true } });
    expect(me.chips).toBe(BOSS.yours);
    expect(room.run).toMatchObject({ stage: STAGES.length - 1, status: "ready", cases: 1 });
    // Not someone playing as them, and not someone who may (G-Money).
    expect(() => assertRegularFree(room, me.id, "tycoon")).toThrow(/playing against/);
    const asTycoon = createBackRoom("Pat", STAGES.length - 1, "tycoon");
    rooms.push(asTycoon.room.id);
    expect(asTycoon.room.players[0].character).toBeNull();
    // No other game has one.
    for (const { id } of STAGES.slice(0, -1)) {
      const other = game(id);
      expect(other.room.run!.cases).toBeUndefined();
      expect(other.room.players.some((p) => p.character === "tycoon")).toBe(false);
    }
  });

  it("isn't won with the first stack: the second case comes out, once, after the winner's show", () => {
    const { room, me, them } = boss();
    allIn(room, "As Ah", "7c 2d");
    expect(them.chips).toBe(0);
    expect(room.run!.status).toBe("playing");
    const now = Date.now();
    tidyBots(room, now);
    expect(them.chips).toBe(0);
    expect(nextBotDeparture(room)! - now).toBeGreaterThan(4_000);
    tidyBots(room, now + CASE_OPENS_MS + 1);
    // As much as the player has now: level again.
    expect(them.chips).toBe(SECOND_CASE);
    expect(them.chips).toBe(me.chips);
    expect(room.run!.cases).toBe(0);
    expect(room.chatMessages.at(-1)!.text).toBe("Tycoon opens the second case: 16,000 more");
    expect(room.run!.peak).toBe(BOSS.yours + BOSS.theirs);
    // Broadcast again, nothing more comes out of it.
    tidyBots(room, now + 60_000);
    expect(chips(room)).toBe(BOSS.yours + BOSS.theirs + SECOND_CASE);
    // And that one's the last.
    allIn(room, "As Ah", "7c 2d");
    expect(them.chips).toBe(0);
    expect(room.run!.status).toBe("won");
    tidyBots(room, now + 120_000);
    expect(them.chips).toBe(0);
    expect(me.chips).toBe(BOSS.yours + BOSS.theirs + SECOND_CASE);
    // The ledger agrees.
    expect(room.ledger.filter((e) => e.playerId === them.id && /buy-in/.test(e.type)).map((e) => e.amount)).toEqual([BOSS.theirs, SECOND_CASE]);
  });

  it("is lost like any other", () => {
    const { room } = boss();
    allIn(room, "7c 2d", "As Ah");
    expect(room.run).toMatchObject({ status: "lost", cases: 1, peak: BOSS.yours });
  });

  it("has its own music, and nothing else does", () => {
    const run = { stage: STAGES.length - 1, status: "playing" as const, level: 0, handsLeft: 1, hands: 0 };
    expect(bossMusic({ ...run, cases: 1 })).toBe("boss");
    expect(bossMusic({ ...run, cases: 0 })).toBe("boss-final");
    expect(bossMusic({ ...run, cases: 0, status: "won" })).toBe("home");
    expect(bossMusic({ ...run, stage: 0 })).toBeNull();
    expect(bossMusic(undefined)).toBeNull();
  });

  it("gives its seal only to someone who won it alone, and never takes it back", () => {
    const helped = withResult(NO_PROGRESS, "tycoon", true, 40, true);
    expect(helped.best.tycoon).toBe(40);
    expect(helped.seal).toBeUndefined();
    const alone = withResult(helped, "tycoon", true, 55);
    expect(alone).toMatchObject({ seal: true, best: { tycoon: 40 } });
    expect(withResult(alone, "tycoon", true, 30, true).seal).toBe(true);
    // Nor for beating anyone else.
    expect(withResult(NO_PROGRESS, "house", true, 5).seal).toBeUndefined();
    // It goes with the coat check ticket, and only alongside a win.
    expect(mergeProgress(NO_PROGRESS, alone).seal).toBe(true);
    expect(parseProgress(JSON.stringify(alone))).toEqual(alone);
    expect(parseProgress('{"best":{"zip":3},"losses":{},"seal":true}').seal).toBeUndefined();
  });

  it("has no tell to learn", () => {
    expect(hasTell("tycoon")).toBe(false);
    expect(hasTell("house")).toBe(false);
    expect(REGULAR_IDS.every(hasTell)).toBe(true);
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
