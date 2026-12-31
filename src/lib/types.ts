/**
 * Shared domain types used by both the server (authoritative game state)
 * and the client (rendering + optimistic UI only). The client NEVER
 * computes game outcomes itself — it only renders whatever the server
 * broadcasts via socket events.
 */

import type { CharacterId } from "./characters";
import type { ClubState } from "./club";
import type { VipKind } from "./vip";
import type { Entitlement } from "./entitlements";
import type { BotInfo } from "./bots";
import type { RunState } from "./backRoom";
import type { AssistState } from "./assist";
import type { AcademyTable } from "./academy";

// ---------- Primitives ----------

/** Fixed 8-seat table model — every room has exactly these seats, occupied or not. */
export type SeatNumber = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const MAX_SEATS = 8;
export const ALL_SEATS: readonly SeatNumber[] = [0, 1, 2, 3, 4, 5, 6, 7];

export type Suit = "clubs" | "diamonds" | "hearts" | "spades";
export type Rank =
  | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10"
  | "J" | "Q" | "K" | "A";

export interface Card {
  rank: Rank;
  suit: Suit;
}

// ---------- Player ----------

export type PlayerConnectionStatus = "connected" | "disconnected";

/** A player's status within the current hand's betting flow. */
export type PlayerHandStatus =
  | "waiting"     // not dealt in (joined mid-hand, or sitting out)
  | "active"      // still in the hand, can act
  | "folded"
  | "all-in"
  | "sitting-out";

export interface Player {
  id: string;
  displayName: string;
  isHost: boolean;
  connectionStatus: PlayerConnectionStatus;
  /** Approved chip stack, server authoritative. */
  chips: number;
  /** Seat around the table, stable once chosen. Null means the player has
   * joined the room but hasn't sat down yet — they can still chat and
   * request a buy-in, but aren't dealt into hands. */
  seat: SeatNumber | null;
  /** True once the player has at least one approved buy-in and can be dealt in. */
  hasBoughtIn: boolean;
  /** Sitting out voluntarily (won't be dealt into next hand). */
  sittingOut: boolean;
  handStatus: PlayerHandStatus;
  /** Chips committed in the current betting round (street). */
  currentBet: number;
  /** Chips committed across the whole hand (all streets), for side-pot math. */
  totalCommittedThisHand: number;
  hasActedThisStreet: boolean;
  /** Only ever sent to the owning client; other clients get [] or hidden. */
  holeCards: Card[];
  /** Revealed at showdown for all remaining players. */
  holeCardsRevealed: boolean;
  /** This player's own recent hands (their own cards only) — private, like holeCards. */
  handHistory: HandHistoryEntry[];
  /** Host-approved chips that couldn't be applied mid-hand without touching an
   * active stack — credited automatically at the start of the next hand. */
  pendingChipTopUp?: number;
  /** Which of the Regulars this player plays as — purely cosmetic, never
   * read by the hand engine. Null until they pick one. */
  character?: CharacterId | null;
  /** A pick made while this player was dealt into a hand: it takes over at
   * the next deal, so nobody's look changes mid-hand. */
  pendingCharacter?: CharacterId | null;
  /** The seat they'll have once the hand being played is over: the host moved
   * them (an AI player), or asked and they said yes. Kept for them till then. */
  movingTo?: SeatNumber;
  /** The seat the host is asking them to move to, not answered yet. Only
   * they and the host are told. */
  seatAsk?: SeatNumber;
  /** The host is removing them, once the hand they're in is over. (An AI
   * player's is in `bot`.) */
  leaving?: boolean;
  /** G-Money or Cindy, passcode checked (src/server/vipPass.ts): their own
   * look and throw. Never read by the hand engine. */
  vip?: VipKind;
  /** What the server says they've unlocked (src/server/entitlements.ts):
   * the premium characters they may play as. Their own business: only they
   * are told (ClientRoomView.you). */
  unlocks?: Entitlement[];
  /** Present only on a seat the server plays itself (src/server/ai): it
   * acts through the same rules and actions as everyone else. Absent on
   * every person, so a table without AI players is exactly as before. */
  bot?: BotInfo;
}

/** Public-safe player view sent to clients who are not this player. */
export type PublicPlayer = Omit<Player, "holeCards" | "handHistory"> & {
  holeCards: Card[]; // empty unless holeCardsRevealed, or length-known placeholders
  hasHoleCards: boolean;
};

// ---------- Buy-ins & ledger ----------

export type BuyInRequestStatus = "pending" | "approved" | "rejected";
export type BuyInRequestType = "initial" | "topup";

export interface BuyInRequest {
  id: string;
  playerId: string;
  playerDisplayName: string;
  amount: number;
  type: BuyInRequestType;
  status: BuyInRequestStatus;
  createdAt: number;
  resolvedAt?: number;
  /** Created (or resolved) while a hand was already in progress — the chips
   * apply at the start of the next hand rather than immediately. */
  deferredToNextHand?: boolean;
}

export type LedgerEntryType =
  | "initial-buy-in"
  | "additional-buy-in"
  | "hand-win"
  | "hand-loss"
  | "host-adjustment";

export interface LedgerEntry {
  id: string;
  playerId: string;
  type: LedgerEntryType;
  amount: number; // signed delta
  balanceAfter: number;
  createdAt: number;
  note?: string;
}

/** What one player has bought in for and where they stand. */
export interface BuyInSummary {
  playerId: string;
  name: string;
  bot?: boolean;
  /** No longer at the table; `stack` is what they left with. */
  left?: boolean;
  total: number;
  /** Each buy-in, oldest first. */
  buys: { amount: number; at: number }[];
  /** Their chips now, with whatever they have in the hand being played and
   * any that are added at the next deal. */
  stack: number;
}

// ---------- Seat claims ----------

/** Someone without this seat's token (the same player in another browser or
 * on another device, as far as they say) asking to be given it. Waits for a
 * person at the table to approve or reject — see seatClaimService. */
export interface SeatClaim {
  id: string;
  /** The seat being asked for. */
  playerId: string;
  playerDisplayName: string;
  createdAt: number;
}

// ---------- Chat / table activity ----------

export type ChatMessageType = "chat" | "system";

export interface ChatMessage {
  id: string;
  type: ChatMessageType;
  /** Only present for type "chat". */
  playerId?: string;
  playerName?: string;
  text: string;
  createdAt: number;
}

// ---------- Hand history ----------

/** One completed hand from a single player's own point of view — their own
 * hole cards (never anyone else's) plus how their stack changed. Privacy
 * mirrors hole cards: only ever sent to the player it belongs to. */
export interface HandHistoryEntry {
  handNumber: number;
  holeCards: Card[];
  /** Positive = won chips net, negative = lost, 0 = broke even (rare, e.g. no action taken). */
  netChange: number;
  /** True if this player reached showdown/won without folding; false if they folded. */
  wasInHand: boolean;
  createdAt: number;
  /** The board as the hand ended — two when it was run twice. */
  boards?: Card[][];
  /** The street they folded on, when they folded. */
  foldedOn?: HandPhase;
  /** They reached a showdown (their hand was turned over). */
  showdown?: boolean;
  /** Every chip they had went in. */
  allIn?: boolean;
}

// ---------- Room settings ----------

export interface RoomSettings {
  roomName: string;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number | null;
  maxBuyIn: number | null;
  allowAdditionalBuyIns: boolean;
  allowJoinDuringHand: boolean;
  turnTimeLimitSeconds: number;
  /** When exactly two players are all-in with community cards left, let them
   * agree to run the remaining board twice instead of once. */
  runItTwiceEnabled: boolean;
  /** Deal the next hand by itself a few seconds after each one ends, the way
   * online rooms do, instead of waiting for the host's button. */
  autoDeal?: boolean;
  /** AI players who run out of chips buy back in between hands (for 100 big
   * blinds, within the buy-in limits) instead of leaving. Off unless the
   * host turns it on. */
  botRebuy?: boolean;
  /** AI players say things and throw things back. On unless the host turns
   * it off. */
  botTalk?: boolean;
}

// ---------- Hand / betting state machine ----------

export type HandPhase =
  | "waiting"     // lobby, no hand in progress
  | "starting"    // dealer/blinds being assigned
  | "preflop"
  | "flop"
  | "turn"
  | "river"
  | "showdown"
  | "hand-complete";

export interface SidePot {
  id: string;
  amount: number;
  eligiblePlayerIds: string[];
}

export interface PotWinner {
  playerId: string;
  potId: string;
  amount: number;
  handDescription: string;
}

export interface HandResult {
  winners: PotWinner[];
  revealedHands: Record<string, {
    cards: Card[];
    description: string;
    rank: number;
    /** The specific best 5 of the player's 7 cards that make this hand —
     * lets the UI highlight exactly which board/hole cards won. */
    bestFive?: Card[];
  }>;
}

// ---------- Run it once / twice ----------

export type RunItChoice = "once" | "twice";

/** Present only while exactly two all-in players are choosing how many times
 * to run the remaining board. Cleared once resolved (by either an explicit
 * "once", both choosing "twice", or the decision timing out). */
export interface RunItDecision {
  eligiblePlayerIds: string[];
  choices: Record<string, RunItChoice>;
  deadline: number; // epoch ms
}

/** A second run of the remaining community cards, sharing whatever was
 * already dealt on the primary board (HandState.communityCards) up to the
 * point the run-it-twice decision was made. Only ever a second board — the
 * primary board's own communityCards/pots/result fields are unchanged and
 * used exactly as before when this is absent. */
export interface BoardRun {
  communityCards: Card[];
  result: HandResult | null;
}

/** Present only while the server is pacing an all-in reveal one street at a
 * time instead of resolving the hand instantly. */
export interface RunoutState {
  runs: 1 | 2;
  /** Streets still to be dealt (3/2/1/0 depending on how far the hand had
   * gotten when the last bet was called) for whichever run is currently
   * active (see `activeRun`). */
  streetsRemaining: number;
  /** Epoch ms of the next scheduled reveal step — presentation only. */
  nextRevealAt: number | null;
  /** Only meaningful when `runs === 2`: which run is currently being dealt
   * and revealed. Run 2 is dealt into `secondBoard` and evaluated only
   * after run 1 fully resolves and its result has had a beat to show —
   * never in lockstep with run 1 — so its cards/result don't exist on the
   * server, let alone reach a client, before its own reveal begins. */
  activeRun?: 1 | 2;
  /** Everyone still in's share of the pot on the board being dealt, 0–1
   * (ties split), from the cards still to come; on a complete board, its
   * result. Sent with the cards, shown once they're face up (useShownOdds).
   * Presentation only. */
  odds?: Record<string, number> | null;
}

export interface HandState {
  phase: HandPhase;
  handNumber: number;
  dealerSeat: number;
  smallBlindSeat: number | null;
  bigBlindSeat: number | null;
  communityCards: Card[];
  pots: SidePot[];
  currentBetAmount: number;
  minRaiseAmount: number;
  activePlayerId: string | null;
  turnDeadline: number | null; // epoch ms
  lastAggressorId: string | null;
  result: HandResult | null;
  runItDecision?: RunItDecision | null;
  runout?: RunoutState | null;
  secondBoard?: BoardRun | null;
  /** Chips a player bet beyond what anyone could match, handed straight back
   * once action closed — never part of any pot, so never contested, split
   * across runs, or counted as a win. */
  uncalledBet?: { playerId: string; amount: number } | null;
  /** Which street each folder let go on (folds are public), for the
   * players' own hand histories. */
  foldedOn?: Record<string, HandPhase>;
  /** With auto-deal on: when the next hand will be dealt (server time). */
  nextHandAt?: number | null;
}

// ---------- Room ----------

export type RoomStatus = "lobby" | "in-hand";

export interface RoomState {
  id: string;
  createdAt: number;
  hostPlayerId: string;
  settings: RoomSettings;
  status: RoomStatus;
  players: Player[];
  buyInRequests: BuyInRequest[];
  ledger: LedgerEntry[];
  hand: HandState;
  chatMessages: ChatMessage[];
  /** Seat requests waiting for an answer (absent until the first one). */
  seatClaims?: SeatClaim[];
  /** Who's left the table, with what chips: for the host's buy-in sheet.
   * Never sent as it is (see ClientRoomView.buyIns). */
  departed?: { playerId: string; name: string; chips: number; bot?: boolean }[];
  /** A Back Room game (lib/backRoom.ts): one person against the Regulars.
   * Absent at every ordinary table. */
  run?: RunState;
  /** A practice table at the GTO Academy (lib/academy.ts): one person, AI
   * players, and a coach. Absent everywhere else. */
  academy?: AcademyTable;
  /** The game around the game: Rep, calls, dares (lib/club.ts).
   * Absent until the first broadcast; never read by the hand engine. */
  club?: ClubState;
  /** G-Money's strategist, while it's on (lib/assist.ts). Nobody else is
   * sent this unless it's on with other people at the table. */
  assist?: AssistState;
}

/** What's broadcast to a specific client: hole cards hidden for others. */
export interface ClientRoomView extends Omit<RoomState, "players" | "departed"> {
  players: PublicPlayer[];
  /** Everyone's buy-ins, for everyone who's in the room. */
  buyIns?: BuyInSummary[];
  /** The requesting client's own player id, and their own private info. */
  you: {
    playerId: string | null;
    /** Their cards — only the first, until the flop, when Ghost's lights
     * are out (lib/backRoom.ts: the rule "dark"). */
    holeCards: Card[];
    handHistory: HandHistoryEntry[];
    /** Premium characters unlocked for them. */
    unlocks: Entitlement[];
  };
  /** Monotonic per-room broadcast counter — not on RoomState itself (that
   * would touch every server-side literal that builds one); the client uses
   * it to drop a stale view that arrives after a newer one already landed. */
  stateVersion: number;
  /** The server's clock when this view was built (epoch ms). Deadlines in
   * the view are server times; a browser whose own clock is off, or which
   * was asleep for a while, uses this to tell how long is really left. */
  serverNow: number;
}

// ---------- Player actions ----------

export type PokerAction = "check" | "call" | "bet" | "raise" | "fold" | "all-in";

export interface ActionRequest {
  action: PokerAction;
  amount?: number; // for bet/raise: the total amount being raised TO
}
