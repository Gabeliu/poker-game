import type { HouseId } from "@/lib/characters";

export type SoundEventName =
  | "card-deal"
  | "card-flip"
  | "fold"
  | "check"
  | "call"
  | "bet"
  | "raise"
  | "all-in"
  | "pot-collect"
  | "pot-win"
  | "your-turn"
  | "timer-low"
  | "player-join"
  | "player-leave"
  | "buyin-request"
  | "buyin-approved"
  | "buyin-rejected"
  | "chat-message"
  | "ui-click"
  | "hand-start"
  | "flop"
  | "turn"
  | "river"
  | "showdown"
  | "winner"
  | "allin-showdown"
  | "runit-lock"
  | "runit-ask"
  | "river-sweat"
  | "runout-flop"
  | "river-peel"
  | "runit-once"
  | "runit-twice"
  | "run-two"
  // The club (lib/club.ts): a call locked in, Rep earned, a dare done, and
  // things landing on avatars.
  | "club-call"
  | "tell"
  | "club-rep"
  | "club-dare"
  | "throw-splat"
  | "throw-soft"
  | "throw-ice"
  | "hatch-knock"
  | "hatch-open"
  // Something leaving a player's hand, on its way across the table.
  | "throw-whoosh"
  // G-Money (lib/vip.ts): the till, and their entrance.
  | "vip-cash"
  | "vip-fanfare"
  // Cindy (lib/vip.ts): her entrance, and blossoms falling.
  | "fairy-descend"
  | "fairy-petals"
  // An AI player's Regular saying something (lib/banter.ts): a few notes in
  // each one's register, never words.
  | `mutter-${HouseId}`
  // And from under the Back Room's floor.
  | "mutter-kraken";

export type SoundBus = "game" | "notify";

export interface PlayOptions {
  /** Stereo pan from -1 (left) to 1 (right); omitted/0 = centered. */
  pan?: number;
  /** Extra gain multiplier applied on top of the bus/master volume, for sounds that should sit quieter or louder than their siblings. */
  gain?: number;
  /** Delay in seconds before this instance starts, for sequencing multiple plays against one animation. */
  delaySeconds?: number;
}

export interface AudioSettings {
  enabled: boolean;
  masterVolume: number;
  gameVolume: number;
  notifyVolume: number;
  /** The house band's music (home, character select, table). */
  musicEnabled: boolean;
  musicVolume: number;
  /** Character stingers: the instrument each Regular plays under a move. */
  characterVolume: number;
  /** iPhone/iPad only: keep playing when the ring/silent switch is set to
   * silent. Web Audio is otherwise treated like a ringtone there and muted
   * outright, which reads as "sound is broken". The trade-off is that it
   * takes over from music playing in another app, hence the setting. */
  playWhenSilenced: boolean;
}
