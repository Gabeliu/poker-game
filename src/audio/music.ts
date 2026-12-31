import type { AbilityKind } from "@/lib/abilityDirector";
import type { CharacterId } from "@/lib/characters";

/** Where the player is, which decides what the band plays. */
export type MusicMood = "home" | "select" | "table"
  /** The Back Room's last game, and its second half (lib/backRoom.ts). */
  | "boss" | "boss-final";

export interface MusicTrack {
  id: string;
  src: string;
  title: string;
  /** Left out for the game's own music, which owes nobody a credit. */
  artist?: string;
  moods: MusicMood[];
  /** Per-track level trim, so tracks mastered at different loudness sit together. */
  gain: number;
}

/**
 * Third-party music, every entry listed in AUDIO_LICENSES.md with its
 * licence and credit. The files are not kept in the repository:
 * scripts/fetch-music.mjs downloads them from the composer's site into
 * public/audio/music before dev and build. A file that's missing or fails
 * to load is skipped; with none, the game is simply silent.
 *
 * The owner's two pieces are the game's own (written and synthesised for it)
 * and do live in the repository, in public/audio/boss.
 *
 * Each place has its own song, so walking in to a table is heard: the
 * title screen plays the brighter, bouncier one, and the table the darker,
 * slower groove. The character picker (opened from either) keeps whichever
 * is playing. Approved by the owner after a listen — see AUDIO_LICENSES.md.
 */
export const MUSIC_LIBRARY: MusicTrack[] = [
  { id: "sunday-smooth", src: "/audio/music/sunday-smooth.mp3", title: "Sunday Smooth", artist: "Scott Buckley", moods: ["home", "select"], gain: 0.9 },
  { id: "solecism", src: "/audio/music/solecism.mp3", title: "Solecism", artist: "Scott Buckley", moods: ["table", "select"], gain: 0.85 },
  { id: "the-owners-table", src: "/audio/boss/the-owners-table.mp3", title: "The Owner’s Table", moods: ["boss"], gain: 0.95 },
  { id: "the-second-case", src: "/audio/boss/the-second-case.mp3", title: "The Second Case", moods: ["boss-final"], gain: 0.95 },
];

/** Each Regular's instrument, played under their moves (and when picked on
 * the select screen). Rendered from CC0 recordings of real instruments —
 * see AUDIO_LICENSES.md. */
export const STINGERS: Record<CharacterId, Record<AbilityKind | "select", string> & {
  /** Premium characters only: under their entrance (club/premiumEntrances.ts). */
  entrance?: string;
}> = {
  ace: {
    skill: "/audio/stingers/ace-skill.mp3",
    ultimate: "/audio/stingers/ace-ultimate.mp3",
    win: "/audio/stingers/ace-win.mp3",
    select: "/audio/stingers/ace-select.mp3",
  },
  shark: {
    skill: "/audio/stingers/shark-skill.mp3",
    ultimate: "/audio/stingers/shark-ultimate.mp3",
    win: "/audio/stingers/shark-win.mp3",
    select: "/audio/stingers/shark-select.mp3",
  },
  riot: {
    skill: "/audio/stingers/riot-skill.mp3",
    ultimate: "/audio/stingers/riot-ultimate.mp3",
    win: "/audio/stingers/riot-win.mp3",
    select: "/audio/stingers/riot-select.mp3",
  },
  zip: {
    skill: "/audio/stingers/zip-skill.mp3",
    ultimate: "/audio/stingers/zip-ultimate.mp3",
    win: "/audio/stingers/zip-win.mp3",
    select: "/audio/stingers/zip-select.mp3",
  },
  jinx: {
    skill: "/audio/stingers/jinx-skill.mp3",
    ultimate: "/audio/stingers/jinx-ultimate.mp3",
    win: "/audio/stingers/jinx-win.mp3",
    select: "/audio/stingers/jinx-select.mp3",
  },
  ghost: {
    skill: "/audio/stingers/ghost-skill.mp3",
    ultimate: "/audio/stingers/ghost-ultimate.mp3",
    win: "/audio/stingers/ghost-win.mp3",
    select: "/audio/stingers/ghost-select.mp3",
  },
  monarch: {
    skill: "/audio/stingers/monarch-skill.mp3",
    ultimate: "/audio/stingers/monarch-ultimate.mp3",
    win: "/audio/stingers/monarch-win.mp3",
    select: "/audio/stingers/monarch-select.mp3",
  },
  gremlin: {
    skill: "/audio/stingers/gremlin-skill.mp3",
    ultimate: "/audio/stingers/gremlin-ultimate.mp3",
    win: "/audio/stingers/gremlin-win.mp3",
    select: "/audio/stingers/gremlin-select.mp3",
  },
  kraken: {
    skill: "/audio/stingers/kraken-skill.mp3",
    ultimate: "/audio/stingers/kraken-ultimate.mp3",
    win: "/audio/stingers/kraken-win.mp3",
    select: "/audio/stingers/kraken-select.mp3",
  },
  tycoon: {
    skill: "/audio/stingers/tycoon-skill.mp3",
    ultimate: "/audio/stingers/tycoon-ultimate.mp3",
    win: "/audio/stingers/tycoon-win.mp3",
    select: "/audio/stingers/tycoon-select.mp3",
    entrance: "/audio/stingers/tycoon-entrance.mp3",
  },
};

/** Where each phrase's closing hit is in its file (s), the same for every
 * character. Everything after it is the hit dying away. */
export const STINGER_CLOSE_S = { skill: 1.63, ultimate: 2.69, win: 3.45, entrance: 3.66 } as const;

/** The last game's own scenes (components/poker/backroom/Boss.tsx), each as
 * long as what's on screen: the second case opening, the deed handed over,
 * and the doors shut on you. `duck`: how long the music stays down (s). */
export const BOSS_SCENES = {
  "second-case": { src: "/audio/boss/second-case.mp3", duck: 2.8 },
  deed: { src: "/audio/boss/deed.mp3", duck: 5.4 },
  "doors-shut": { src: "/audio/boss/doors-shut.mp3", duck: 2.6 },
} as const;
export type BossScene = keyof typeof BOSS_SCENES;

export const CONFIRM_STINGER = "/audio/stingers/confirm.mp3";

/** Shown in Sound settings, in the wording each licence asks for. */
export const AUDIO_CREDITS: { text: string; href?: string }[] = [
  ...MUSIC_LIBRARY.filter((t) => t.artist).map((t) => ({
    text: `“${t.title}” by ${t.artist} – released under CC-BY 4.0. www.scottbuckley.com.au`,
    href: "https://www.scottbuckley.com.au",
  })),
  { text: "Character stingers: original phrases played on CC0 recordings — Swagbass (Karoryfer Samples), Virtuosity Drums (Versilian Studios & Karoryfer Samples), tenor saxophone from the Versilian Community Sample Library, Emilyguitar (Karoryfer Samples). Jinx's, Ghost's, Monarch's, Gremlin's, Tycoon's and the Kraken's instruments, and all of the last Back Room game's music, are synthesised for the game." },
];
