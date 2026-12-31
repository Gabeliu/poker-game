/** The characters: eight Regulars, who are everyone's, the premium ones, each
 * unlocked for the players who have it, and the earned ones, for anyone who
 * wins them (lib/entitlements.ts).
 * Presentation only: a character never changes rules, odds, timers or
 * anything the server decides. Only the finished ones (`ready`) can be
 * picked; the rest are listed, shown as "in the studio".
 *
 * The Regulars are the house's own people as well: the server plays them as
 * AI players and in the Back Room, so everything about how they play and
 * talk goes by RegularId. A premium character is a person, or the boss at
 * the end of the Back Room (HouseId). An earned one is only ever a person. */
export const REGULAR_IDS = ["ace", "shark", "jinx", "ghost", "riot", "monarch", "zip", "gremlin"] as const;
export type RegularId = (typeof REGULAR_IDS)[number];
export const PREMIUM_IDS = ["tycoon"] as const;
export type PremiumId = (typeof PREMIUM_IDS)[number];
/** Won by playing: the Kraken, for beating everyone in the Back Room. */
export const EARNED_IDS = ["kraken"] as const;
export type EarnedId = (typeof EARNED_IDS)[number];
export type CharacterId = RegularId | PremiumId | EarnedId;
/** Everyone the server can play: the Regulars, anywhere, and Tycoon, in the
 * Back Room's last game only. */
export type HouseId = RegularId | "tycoon";

export interface Character {
  id: CharacterId;
  name: string;
  species: string;
  role: string;
  /** Signature colour, a deep partner for backgrounds, and ink-safe text colour on it. */
  color: string;
  deep: string;
  /** What their picture stands on, where their own colour would swallow them
   * (a gold mane on gold). Everyone else stands on `color` and `deep`. */
  ground?: { color: string; deep: string };
  /** Pictures with writing in them. In a seat on the right they face the
   * other way (mirrored), so each has a second copy with its writing already
   * turned round: "skill" and "skill-right". */
  written?: readonly string[];
  instrument: string;
  blurb: string;
  /** Timing is not per character: every move runs on the same clock
   * (ABILITY_BEAT_MS and ABILITY_MS in abilityDirector). */
  skill: { name: string; line: string };
  ultimate: { name: string; line: string };
  /** Taking a pot: the celebration that plays for the hand's winner. */
  win: { name: string; line: string };
  ready: boolean;
  /** Not one of the Regulars: has to be won (lib/entitlements.ts). */
  earned?: EarnedId;
  /** Not one of the Regulars: has to be unlocked (lib/entitlements.ts). */
  premium?: {
    id: PremiumId;
    /** How it comes into a room, the first time its player sits down. */
    entrance: { name: string; line: string };
    /** How many there will ever be. */
    copies: number;
  };
}

export const CHARACTERS: Character[] = [
  {
    id: "ace", name: "Ace", species: "Crow", role: "The showman", color: "#c4f450", deep: "#2e3a12",
    instrument: "Electric bass",
    blurb: "Charismatic, theatrical and never in a hurry. Plays every hand like the last act of a magic show, and usually knows where the ace is.",
    skill: { name: "Cut card", line: "Flicks an ace off the table and through the banner." },
    ultimate: { name: "Spade storm", line: "A snap of the glove and the room fills with spades." },
    win: { name: "Take a bow", line: "A royal flush springs off the glove, the spotlight finds him, and he takes it." },
    ready: true,
  },
  {
    id: "shark", name: "Shark", species: "Hammerhead", role: "The patient one", color: "#7fe3ef", deep: "#0f3a44",
    instrument: "Tenor saxophone",
    blurb: "Patient, composed and unsettling. Says almost nothing, remembers everything, and raises exactly when you've started to relax.",
    skill: { name: "Fin cut", line: "One cold slash, one look, and the banner splits." },
    ultimate: { name: "Cold water", line: "The table floods, and something wide-headed passes under it." },
    win: { name: "Patience pays", line: "The stack climbs one chip at a time, and one more walks over the knuckles." },
    ready: true,
  },
  {
    id: "jinx", name: "Jinx", species: "Chameleon", role: "The wild card", color: "#a27bff", deep: "#2a1950",
    instrument: "Synthesiser",
    blurb: "Clever, chaotic and impossible to read, sometimes even for Jinx.",
    skill: { name: "Shuffle up", line: "The cards go everywhere, the name comes out in the wrong order, and a joker winks it straight." },
    ultimate: { name: "Three-card trick", line: "Three cards, one joker, keep your eye on it. The tongue gets there first." },
    win: { name: "Called it", line: "Every card turns over, and every one is the joker." },
    ready: true,
  },
  {
    id: "ghost", name: "Ghost", species: "Ghost moth", role: "The quiet one", color: "#c5b6ff", deep: "#2b2640",
    instrument: "Electric piano",
    blurb: "Silent, unhurried and impossible to rattle.",
    skill: { name: "Dust veil", line: "A wing's shadow passes over, and the dust settles into the name." },
    ultimate: { name: "Lamplight", line: "The lamp flickers, the room goes grey, and the wings open in the light." },
    win: { name: "Not a sound", line: "A finger to the lips, and the moths come to the lamp." },
    ready: true,
  },
  {
    id: "riot", name: "Riot", species: "Porcupine", role: "The loudest seat", color: "#ff493b", deep: "#4a120d",
    instrument: "Drums",
    blurb: "Aggressive, loud and generous: first to raise, first to buy the round.",
    skill: { name: "Tag", line: "A can comes out, a zigzag goes up, and the paint's still running." },
    ultimate: { name: "Tear it down", line: "A poster slaps over the banner, and a taped fist comes through it." },
    win: { name: "Round's on me", line: "Sticks up, cymbals crash, and the confetti cannon goes off." },
    ready: true,
  },
  {
    id: "monarch", name: "Monarch", species: "Stag", role: "The mastermind", color: "#c0395c", deep: "#3d0f1d",
    instrument: "Upright piano",
    blurb: "Elegant, precise and quietly insufferable.",
    skill: { name: "Gambit", line: "A square, a diagonal, a circle: the lines snap into a board, and the knight makes its move." },
    ultimate: { name: "Checkmate", line: "The band turns to a chessboard, the king goes over in three frames, and the glasses catch the light." },
    win: { name: "As planned", line: "The other king, held up like a receipt. Every square ticked off." },
    ready: true,
  },
  {
    id: "zip", name: "Zip", species: "Greyhound", role: "The underdog", color: "#ff8a2a", deep: "#4a2108",
    instrument: "Electric guitar",
    blurb: "Fast, keen and fearless: the literal underdog.",
    skill: { name: "Dash", line: "Squash, streak, and gone: the banner snaps back after." },
    ultimate: { name: "Photo finish", line: "Three runners, one tape that says ALL IN, and the camera catches who broke it." },
    win: { name: "Victory lap", line: "The flag drops, the medal swings, and one more lap round the banner." },
    ready: true,
  },
  {
    id: "gremlin", name: "Gremlin", species: "Gremlin", role: "The pest", color: "#ff7fb8", deep: "#4a1530",
    instrument: "Percussion",
    blurb: "Cheeky, smug and unpredictable. Lives in the card shoe.",
    skill: { name: "Scratch", line: "Three claws through the banner, a face through the hole, and doodles on everything." },
    ultimate: { name: "Pop the seams", line: "The stitches go, the felt bulges twice, and out it comes cackling, with thread everywhere." },
    win: { name: "Mine now", line: "Sat on the pot, a crown scribbled on, and another mark on the tally." },
    ready: true,
  },
  {
    id: "kraken", name: "Kraken", species: "Octopus", role: "The one underneath", color: "#5b8cff", deep: "#101f4a",
    instrument: "Pipe organ",
    blurb: "Lives under the Back Room. Eight arms, one good eye, and never short of a hand.",
    skill: { name: "Ink cloud", line: "One crack of an arm, the banner goes black, and the name comes up out of it." },
    ultimate: { name: "All hands on deck", line: "Every arm comes over the side at once, and every one of them pushes." },
    win: { name: "Clean sweep", line: "One long arm round the whole pot, and it all goes under." },
    ready: true,
    earned: "kraken",
  },
  {
    id: "tycoon", name: "Tycoon", species: "Dragon", role: "The house", color: "#f6c445", deep: "#171006", ground: { color: "#9c2318", deep: "#3a070b" }, written: ["skill"],
    instrument: "Guzheng and war drums",
    blurb: "Went broke nine times and had every crack filled with gold. Then bought the building. Calm, generous, and never once asked what anything costs.",
    skill: { name: "Seal the deal", line: "The gold seal comes down, the banner cracks, and gold runs into every crack." },
    ultimate: { name: "Go for broke", line: "One roar and the banner shatters. A dragon of solid gold winds through the pieces." },
    win: { name: "Good as gold", line: "The pieces fly home, joined with gold, and worth more than before they broke." },
    ready: true,
    premium: {
      id: "tycoon", copies: 1,
      entrance: { name: "The house is in", line: "The lights drop, a seam of gold splits the dark, and the owner walks in." },
    },
  },
];

/** The Regulars alone: who the server can play, and who anyone can. */
/** Everyone who can sit across from a person: the Regulars and the owner. */
export const HOUSE = CHARACTERS.filter((c): c is Character & { id: HouseId } => !c.earned);
export const REGULARS = CHARACTERS.filter((c): c is Character & { id: RegularId } => !c.premium && !c.earned);

export function isRegular(id: unknown): id is RegularId {
  return REGULAR_IDS.some((r) => r === id);
}

/** Who an AI player is: a Regular, or the Back Room's boss. */
export function whoPlays(bot: { character?: CharacterId | null }): HouseId {
  return bot.character === "tycoon" ? "tycoon" : regularOf(bot);
}

/** Which Regular an AI player is, for what only they have (tells). */
export function regularOf(bot: { character?: CharacterId | null }): RegularId {
  return isRegular(bot.character) ? bot.character : "ace";
}

export function characterById(id: string | undefined | null): Character | undefined {
  return CHARACTERS.find(c => c.id === id);
}

/** Whether this is a character that can be on a table at all: on the roster
 * and finished. Who may play it is canPlay's business (lib/entitlements.ts). */
export function isPlayableCharacter(id: unknown): id is CharacterId {
  return typeof id === "string" && CHARACTERS.some(c => c.id === id && c.ready);
}
