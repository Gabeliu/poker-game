import { assistOn, othersHere, turnKey, waitingOn, type AssistAnswer, type Confidence } from "@/lib/assist";
import { hasFeature } from "@/lib/entitlements";
import type { Player, RoomState } from "@/lib/types";
import { tableNotes } from "@/server/ai/observer";
import type { Advice, Limits } from "@/server/ai/solver/brain";
import { spotFrom, type Spot } from "@/server/ai/solver/spot";
import { forgetThoughts, think, wakeSolver } from "@/server/ai/solver/thinker";
import { postSystemMessage } from "./chatService";
import { RoomServiceError, buildClientView } from "./roomService";
import { roomStore } from "./roomStore";

/**
 * The strategist (lib/assist.ts). Every question it's asked is checked
 * again, here: that it's G-Money asking (the entitlement on their seat, put
 * there once the passcode was checked), that everyone else at the table has
 * agreed to it, and that it's their turn. What it works from is a Spot, made
 * from the view G-Money is sent and what anyone watching has seen, so there
 * is no hidden card for it to know.
 */

/** Long enough for a good answer, short enough to still be of use. */
const FULL: Limits = { ms: 1_500, explain: true };
/** By heart, for something to read meanwhile. */
const GLANCE: Limits = { ms: 0, explain: true, glance: true };
/** After someone says no, they're left alone this long. */
const ASK_AGAIN_MS = 2 * 60_000;
const turnedDown = new Map<string, number>();

function person(room: RoomState, playerId: string): Player {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) throw new RoomServiceError("Player not found in this room.");
  return player;
}

function assertUnlocked(player: Player): void {
  if (player.bot || !hasFeature("assistant", player.unlocks)) throw new RoomServiceError("The strategist is for G-Money only.");
}

/** Turns it on, or asks everyone else whether it may. */
export function startAssist(room: RoomState, playerId: string, now = Date.now()): "on" | "asked" {
  const player = person(room, playerId);
  assertUnlocked(player);
  if (!room.assist) {
    const others = othersHere(room.players, playerId);
    if (others.length && now - (turnedDown.get(room.id) ?? -Infinity) < ASK_AGAIN_MS) {
      throw new RoomServiceError("Someone just said no to that. Give it a couple of minutes.");
    }
    room.assist = { by: playerId, agreed: [] };
    wakeSolver();
    if (others.length) postSystemMessage(room, `${player.displayName} asked to practise with the strategist`);
  } else if (room.assist.by !== playerId) throw new RoomServiceError("Someone else has the strategist at this table.");
  return assistOn(room.players, room.assist) ? "on" : "asked";
}

export function stopAssist(room: RoomState, playerId: string): void {
  if (room.assist?.by !== playerId) return;
  end(room, othersHere(room.players, playerId).length ? `${person(room, playerId).displayName} put the strategist away` : null);
}

function end(room: RoomState, line: string | null): void {
  delete room.assist;
  answers.delete(room.id);
  if (line) postSystemMessage(room, line);
  // (The Back Room's owner thinks with the same mind, under its own name.)
  if (!room.players.some((p) => p.bot?.boss)) forgetThoughts(room.id);
}

/** One of the others says yes or no; a no any time later stops it. */
export function answerAssist(room: RoomState, playerId: string, agree: boolean, now = Date.now()): "on" | "waiting" | "off" {
  const player = person(room, playerId);
  if (!room.assist || room.assist.by === playerId || player.bot) return room.assist ? "waiting" : "off";
  if (!agree) {
    for (const [id, at] of turnedDown) if (now - at >= ASK_AGAIN_MS) turnedDown.delete(id);
    turnedDown.set(room.id, now);
    end(room, `${player.displayName} would rather play without the strategist`);
    return "off";
  }
  if (!room.assist.agreed.includes(playerId)) room.assist.agreed.push(playerId);
  if (!assistOn(room.players, room.assist)) return "waiting";
  postSystemMessage(room, `Practice table: ${person(room, room.assist.by).displayName} has the strategist, and everyone's agreed`);
  return "on";
}

/** Before every broadcast: gone with the player it belongs to, or if it
 * isn't theirs any more. (Someone new at the table simply hasn't agreed yet,
 * which is enough to stop it.) */
export function syncAssist(room: RoomState): void {
  if (!room.assist) return;
  const { by, agreed } = room.assist;
  const owner = room.players.find((p) => p.id === by);
  if (!owner || !hasFeature("assistant", owner.unlocks)) return end(room, null);
  const here = agreed.filter((id) => room.players.some((p) => p.id === id));
  if (here.length !== agreed.length) room.assist.agreed = here;
}

export function forgetAssist(roomId: string): void {
  answers.delete(roomId);
}

/** The answers for the turn being played, so asking twice costs nothing. */
const answers = new Map<string, { turn: string; glance?: Promise<AssistAnswer>; full?: Promise<AssistAnswer> }>();

/** What it would do, for the player whose turn it is. */
export async function advise(room: RoomState, playerId: string, glance: boolean): Promise<AssistAnswer> {
  const spot = check(room, playerId);
  const turn = turnKey(room.hand);
  let kept = answers.get(room.id);
  if (kept?.turn !== turn) answers.set(room.id, (kept = { turn }));
  const which = glance ? "glance" : "full";
  kept[which] ??= think(spot, glance ? GLANCE : FULL).then((advice) => answerFrom(advice, spot, turn));
  // A win with help is still a win, but not one for the owner's seal.
  if (room.run) room.run.helped = true;
  try {
    const answer = await kept[which]!;
    // All of it again: a lot can happen in a second and a half.
    const now = roomStore.get(room.id);
    if (!now || turnKey(now.hand) !== turn) throw new RoomServiceError("That turn is over.");
    check(now, playerId);
    return answer;
  } catch (err) {
    if (answers.get(room.id) === kept) delete kept[which];
    if (err instanceof RoomServiceError) throw err;
    console.error("[strategist]", err);
    throw new RoomServiceError("The strategist lost the thread. It'll be back next turn.");
  }
}

function check(room: RoomState, playerId: string): Spot {
  const player = person(room, playerId);
  assertUnlocked(player);
  if (!room.assist || room.assist.by !== playerId) throw new RoomServiceError("The strategist isn't on.");
  if (waitingOn(room.players, room.assist).length) throw new RoomServiceError("Not everyone at the table has agreed to the strategist.");
  if (room.hand.activePlayerId !== playerId) throw new RoomServiceError("It's not your turn.");
  const spot = spotFrom(buildClientView(room, playerId), tableNotes(room.id), playerId);
  if (!spot) throw new RoomServiceError("The strategist joins in from the next hand.");
  return spot;
}

/** Hands someone's been seen in before there's anything to say about them. */
const ENOUGH_HANDS = 10;

function answerFrom(advice: Advice, spot: Spot, turn: string): AssistAnswer {
  const folded = new Set(spot.log.filter((m) => m.kind === "fold").map((m) => m.player));
  const left = spot.players.filter((p) => !folded.has(p.id));
  const behind = (id: string) => {
    const p = spot.players.find((x) => x.id === id)!;
    return p.chips - p.blind - spot.log.reduce((sum, m) => sum + (m.player === id ? m.put : 0), 0);
  };
  const others = left.filter((p) => p.id !== spot.me);
  return {
    turn,
    moves: advice.moves.map((m) => ({ ...m, ev: m.ev === null ? null : Math.round(m.ev) })).sort((a, b) => b.share - a.share),
    equity: advice.equity,
    need: advice.need,
    pot: spot.pot,
    toCall: spot.toCall,
    last: left.at(-1)!.id === spot.me,
    deep: others.length ? Math.min(behind(spot.me), Math.max(...others.map((p) => behind(p.id)))) / spot.bigBlind : 0,
    versus: advice.versus.map((v) => {
      const r = spot.reads[v.id];
      return { ...v, reads: r && r.hands >= ENOUGH_HANDS ? { hands: r.hands, vpip: r.vpip, foldToBet: r.foldToBet, aggression: r.aggression } : null };
    }),
    confidence: confidenceIn(advice),
    method: advice.method,
    accuracy: advice.accuracy,
  };
}

export function confidenceIn({ method, accuracy, iterations, street }: Pick<Advice, "method" | "accuracy" | "iterations" | "street">): Confidence {
  if (method === "estimated") return "rough";
  if (method === "studied") return street === 0 ? "good" : "fair";
  if (accuracy !== null) return accuracy < 0.01 ? "checked" : accuracy < 0.04 ? "good" : "fair";
  return iterations >= 50 ? "good" : iterations >= 12 ? "fair" : "rough";
}
