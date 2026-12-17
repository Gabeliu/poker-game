/** The Regulars. Presentation only: a character never changes rules, odds,
 * timers or anything the server decides. Only the finished Regulars
 * (`ready`) can be picked; the rest are listed, shown as "in the studio". */
export const CHARACTER_IDS = ["ace", "shark", "jinx", "ghost", "riot", "monarch", "zip", "gremlin"] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

export interface Character {
  id: CharacterId;
  name: string;
  species: string;
  role: string;
  /** Signature colour, a deep partner for backgrounds, and ink-safe text colour on it. */
  color: string;
  deep: string;
  instrument: string;
  blurb: string;
  /** Timing is not per character: every move runs on the same clock
   * (ABILITY_BEAT_MS and ABILITY_MS in abilityDirector). */
  skill: { name: string; line: string };
  ultimate: { name: string; line: string };
  /** Taking a pot: the celebration that plays for the hand's winner. */
  win: { name: string; line: string };
  ready: boolean;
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
];

export function characterById(id: string | undefined | null): Character | undefined {
  return CHARACTERS.find(c => c.id === id);
}

/** Whether a player may pick this id right now: on the roster and finished.
 * The server checks this too, so a stale or hand-edited client can't put an
 * unfinished (art-less) character on the table. */
export function isPlayableCharacter(id: unknown): id is CharacterId {
  return typeof id === "string" && CHARACTERS.some(c => c.id === id && c.ready);
}
