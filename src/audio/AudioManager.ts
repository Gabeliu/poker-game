import { SOUND_LIBRARY } from "./sounds";
import type { AudioSettings, PlayOptions, SoundEventName } from "./types";
import { BOSS_SCENES, CONFIRM_STINGER, MUSIC_LIBRARY, STINGER_CLOSE_S, STINGERS, type BossScene, type MusicMood, type MusicTrack } from "./music";
import { ABILITY_MS, type AbilityKind, type AbilityVariant } from "@/lib/abilityDirector";
import type { CharacterId } from "@/lib/characters";

const STORAGE_KEY = "felt-audio-settings-v1";

const DEFAULT_SETTINGS: AudioSettings = {
  enabled: true,
  masterVolume: 0.6,
  gameVolume: 1,
  notifyVolume: 1,
  musicEnabled: true,
  musicVolume: 0.45,
  characterVolume: 0.85,
  playWhenSilenced: true,
};


/** Crossfade between music tracks (and between moods). */
const CROSSFADE_S = 2.2;
/** A stinger that isn't decoded within this long of its move is skipped
 * rather than played late. */
const STINGER_LATE_MS = 160;
/** An entrance is long, and it's often the first thing a room plays: loaded
 * late, it joins in at the point it should have reached. */
const ENTRANCE_LATE_MS = 1800;
/** How loud someone sitting down is, beside the same phrase on the select
 * screen: it's news, not a move. */
const ARRIVAL_LEVEL = 0.6;
/** How far the music dips under an ultimate's (or a full win's) stinger,
 * and for how long: the length of the move, less the exit it comes back up
 * under. */
const DUCK_LEVEL = 0.38;
const duckHold = (kind: "ultimate" | "win") => ABILITY_MS[kind].full / 1000 - 0.45;
/** A shortened move gets a shortened phrase, not half of one: the opening
 * plays, and where the move is about to leave it goes straight to its
 * closing hit (STINGER_CLOSE_S into the file), which rings out as always.
 * `at` is on the phrase's own beat. An all-in without its close-up also
 * skips the phrase's build under the eyes, to land where the show does. */
const STINGER_SHORT_S = {
  skill: { lite: { from: 0, at: 0.88 }, stamp: { from: 0, at: 0.99 } },
  ultimate: { lite: { from: 0.39, at: 1.4 }, stamp: { from: 0.39, at: 1.18 } },
  win: { lite: { from: 0, at: 2.24 }, stamp: { from: 0, at: 1.15 } },
} as const;
/** How a stinger's played: from where in the file, and when (from now) its
 * closing hit comes. `jump`: straight there, leaving out what's between. */
interface StingerShape { from: number; closeAt: number; jump: boolean; closeIn: number }
/** A move that leaves this close to its closing hit doesn't take the hit
 * with it (sound can start a moment after the picture). */
const CLOSING_GRACE_S = 0.35;

/** A sound asked for while the context was still waking up is only worth
 * playing if it starts within this long — anything later would land as a
 * burst of stale effects the moment the context finally unlocks. */
const LATE_START_LIMIT_MS = 250;

/** The events that count as a user gesture for starting audio. `touchend`
 * and `click` are the ones iOS Safari honours; `pointerdown`/`touchstart`
 * (what this used to listen for) are not gestures there at all, so the
 * context never actually started on an iPhone. */
const UNLOCK_EVENTS = ["touchend", "pointerup", "click", "keydown"] as const;

type AudioSessionType = "auto" | "playback" | "ambient";

/** Ignore a repeat of the *same* event within this many ms — a cheap safety
 * net against accidental double-fires; the real dedup work happens in
 * useGameAudio by diffing authoritative room state. */
const MIN_REPEAT_GAP_MS = 35;

declare global {
  interface Window {
    __feltAudioLog?: { event: SoundEventName; at: number }[];
    /** The audio context's live state ("none" before one exists) — for tests. */
    __feltAudioState?: () => string;
    /** Suspends the context the way a phone does when the page is
     * backgrounded or a call comes in — for tests. */
    __feltAudioInterrupt?: () => Promise<void>;
  }
  interface Navigator {
    /** Audio Session API (Safari 16.4+): lets a page say how its audio should be treated. */
    audioSession?: { type: AudioSessionType };
  }
}

function loadSettings(): AudioSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      masterVolume: clamp01(parsed.masterVolume, DEFAULT_SETTINGS.masterVolume),
      gameVolume: clamp01(parsed.gameVolume, DEFAULT_SETTINGS.gameVolume),
      notifyVolume: clamp01(parsed.notifyVolume, DEFAULT_SETTINGS.notifyVolume),
      musicEnabled: typeof parsed.musicEnabled === "boolean" ? parsed.musicEnabled : DEFAULT_SETTINGS.musicEnabled,
      musicVolume: clamp01(parsed.musicVolume, DEFAULT_SETTINGS.musicVolume),
      characterVolume: clamp01(parsed.characterVolume, DEFAULT_SETTINGS.characterVolume),
      playWhenSilenced:
        typeof parsed.playWhenSilenced === "boolean" ? parsed.playWhenSilenced : DEFAULT_SETTINGS.playWhenSilenced,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function clamp01(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
}

function saveSettings(settings: AudioSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private browsing, disabled cookies) — sound settings just won't persist.
  }
}

/**
 * Centralized audio engine. Nothing in the app should touch AudioContext or
 * new Audio() directly — components call `audioManager.play("card-deal")`
 * and never know how a sound is actually produced.
 */
class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private gameGain: GainNode | null = null;
  private notifyGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  /** Between the music and its volume: dips under an ultimate. */
  private duckGain: GainNode | null = null;
  private characterGain: GainNode | null = null;
  private music: MusicPlayer | null = null;
  private mood: MusicMood | null = null;
  private stingerBuffers = new Map<string, Promise<AudioBuffer | null>>();
  private currentStinger: { sources: AudioBufferSourceNode[]; gain: GainNode; ticket: number; closesAt: number } | null = null;
  /** The newest stinger asked for; one still loading when a newer one (or
   * its move's early end) comes along never starts. */
  private stingerTicket = 0;
  /** When the last win stinger started (performance.now()), so the table's
   * own winner chime can step aside for it. */
  private winStingerAt = -Infinity;
  private settings: AudioSettings = DEFAULT_SETTINGS;
  private listeners = new Set<() => void>();
  private lastPlayedAt = new Map<SoundEventName, number>();
  private unlockAttached = false;

  constructor() {
    this.settings = loadSettings();
  }

  getSettings(): AudioSettings {
    return this.settings;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  private persist(): void {
    saveSettings(this.settings);
    this.applyGains();
    this.applyAudioSession();
    this.notify();
  }

  setEnabled(enabled: boolean): void {
    this.settings = { ...this.settings, enabled };
    this.persist();
    // Turning sound on is itself a tap — start the context right here
    // instead of waiting for the next one.
    if (enabled) this.unlock();
    this.syncMusic();
  }

  setPlayWhenSilenced(playWhenSilenced: boolean): void {
    this.settings = { ...this.settings, playWhenSilenced };
    this.persist();
  }

  /** Whether this browser lets a page opt out of the ring/silent switch
   * (the Audio Session API — in practice, iPhone and iPad). */
  canOverrideSilentSwitch(): boolean {
    return typeof navigator !== "undefined" && Boolean(navigator.audioSession);
  }

  /** On iOS, Web Audio defaults to the "ambient" category, which the
   * ring/silent switch mutes completely. "playback" is what video and music
   * use, and is audible regardless. Left on "auto" whenever sound is off or
   * the player would rather their phone's switch be respected. */
  private applyAudioSession(): void {
    try {
      const session = typeof navigator !== "undefined" ? navigator.audioSession : undefined;
      if (!session) return;
      const wanted: AudioSessionType = this.settings.enabled && this.settings.playWhenSilenced ? "playback" : "auto";
      if (session.type !== wanted) session.type = wanted;
    } catch {
      // Not supported, or not allowed right now — sound just follows the phone's own rules.
    }
  }

  setMasterVolume(volume: number): void {
    this.settings = { ...this.settings, masterVolume: Math.max(0, Math.min(1, volume)) };
    this.persist();
  }

  setGameVolume(volume: number): void {
    this.settings = { ...this.settings, gameVolume: Math.max(0, Math.min(1, volume)) };
    this.persist();
  }

  setNotifyVolume(volume: number): void {
    this.settings = { ...this.settings, notifyVolume: Math.max(0, Math.min(1, volume)) };
    this.persist();
  }

  setMusicEnabled(musicEnabled: boolean): void {
    this.settings = { ...this.settings, musicEnabled };
    this.persist();
    this.syncMusic();
  }

  setMusicVolume(volume: number): void {
    this.settings = { ...this.settings, musicVolume: Math.max(0, Math.min(1, volume)) };
    this.persist();
    this.syncMusic();
  }

  setCharacterVolume(volume: number): void {
    this.settings = { ...this.settings, characterVolume: Math.max(0, Math.min(1, volume)) };
    this.persist();
  }

  // ---------------- Music ----------------

  /** What the band should be playing for where the player is now. Changing
   * mood crossfades; the same mood again changes nothing, so music carries
   * on through hands, navigation and re-renders. Null fades it out. */
  setMood(mood: MusicMood | null, layer: "page" | "overlay" = "page"): void {
    this.moods[layer] = mood;
    const next = this.moods.overlay ?? this.moods.page;
    if (next === this.mood) return;
    this.mood = next;
    if (this.moodTimer) clearTimeout(this.moodTimer);
    this.moodTimer = null;
    if (!next) {
      // Navigating unmounts one screen a moment before the next mounts:
      // wait a beat, so the band plays straight through a page change.
      this.moodTimer = setTimeout(() => {
        this.moodTimer = null;
        this.syncMusic();
      }, 400);
      return;
    }
    this.syncMusic();
  }
  private moodTimer: ReturnType<typeof setTimeout> | null = null;
  /** The page's own mood, and one an overlay (the character picker) puts on
   * top while it's open; closing the overlay returns to the page's. */
  private moods: { page: MusicMood | null; overlay: MusicMood | null } = { page: null, overlay: null };

  /** The track playing now, for the credits line. */
  nowPlaying(): MusicTrack | null {
    return this.music?.current ?? null;
  }

  private wantsMusic(): boolean {
    const s = this.settings;
    return Boolean(this.mood) && s.enabled && s.musicEnabled && s.musicVolume > 0;
  }

  /** Starts, switches or stops the music to match settings and mood. Only
   * ever starts once the context is running (after a tap), so the page
   * never tries to autoplay. */
  private syncMusic(): void {
    try {
      if (!this.wantsMusic()) {
        this.music?.stop();
        return;
      }
      const ctx = this.ctx;
      if (!ctx || ctx.state !== "running" || !this.duckGain) return;
      this.music ??= new MusicPlayer(ctx, this.duckGain, () => this.notify());
      this.music.play(this.mood!);
    } catch {
      // Music is decoration; it must never break anything.
    }
  }

  // ---------------- Character stingers ----------------

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    let pending = this.stingerBuffers.get(url);
    if (!pending) {
      const ctx = this.ensureContext();
      pending = !ctx
        ? Promise.resolve(null)
        : fetch(url)
            .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
            .then((data) => ctx.decodeAudioData(data))
            .catch(() => null);
      this.stingerBuffers.set(url, pending);
    }
    return pending;
  }

  /** Fetches and decodes these characters' stingers ahead of time (they're
   * small), so the first move isn't silent. */
  preloadCharacters(ids: readonly CharacterId[]): void {
    for (const id of ids) this.wantedStingers.add(id);
    // Decoding needs a context, and one is only made once a tap has
    // started audio; whatever was asked for before then loads at that point.
    if (this.ctx) this.loadWantedStingers();
  }
  private wantedStingers = new Set<CharacterId>();
  private loadWantedStingers(): void {
    if (this.wantedStingers.size) void this.loadBuffer(CONFIRM_STINGER);
    for (const id of this.wantedStingers) {
      for (const url of Object.values(STINGERS[id])) void this.loadBuffer(url);
    }
  }

  /** The table's "winner" chime as a pot is paid, unless the winner's own
   * win stinger has just started: the two are in different keys and would
   * clash. A short wait lets the win show (which starts on the same
   * broadcast) get there first; the chime still sounds at the same moment. */
  playWinnerChime(delaySeconds: number): void {
    const wait = 0.06;
    setTimeout(() => {
      if (performance.now() - this.winStingerAt < 600) return;
      this.play("winner", { delaySeconds: Math.max(0, delaySeconds - wait) });
    }, wait * 1000);
  }

  /** A character's instrument under one of their moves. The phrase lasts as
   * long as the move is on screen: its closing hit lands as the move leaves,
   * and the instruments ring out by themselves after it. One at a time: a
   * new one fades the last out instead of piling on. An ultimate also dips
   * the music; nothing ever stops or restarts it. Returns a ticket for
   * stopStinger. */
  playStinger(id: CharacterId, kind: AbilityKind | "select", variant: AbilityVariant = "full"): number {
    const url = STINGERS[id][kind];
    const ticket = ++this.stingerTicket;
    if (kind === "win") this.winStingerAt = performance.now();
    let shape: StingerShape | null = null;
    if (kind !== "select") {
      const closeIn = STINGER_CLOSE_S[kind];
      shape = variant === "full"
        ? { from: 0, closeAt: closeIn, jump: false, closeIn }
        : { from: STINGER_SHORT_S[kind][variant].from, closeAt: STINGER_SHORT_S[kind][variant].at, jump: true, closeIn };
    }
    const duck = (kind === "ultimate" || kind === "win") && variant === "full" ? duckHold(kind) : null;
    this.playOneShot(url, duck, shape, ticket);
    return ticket;
  }

  /** Someone sits down: a few notes from their own instrument, quietly, or
   * the ordinary chime if they've no character yet, or a move or an
   * entrance is already being heard (the table never talks over itself). */
  playArrival(id: CharacterId | null): void {
    if (!id || this.currentStinger) {
      this.play("player-join");
      return;
    }
    this.playOneShot(STINGERS[id].select, null, null, ++this.stingerTicket, ENTRANCE_LATE_MS, ARRIVAL_LEVEL);
  }

  /** A premium character's entrance, with the music held down under it.
   * Returns a ticket for stopStinger. */
  playEntrance(id: CharacterId): number {
    const url = STINGERS[id].entrance;
    if (!url) return 0;
    const ticket = ++this.stingerTicket;
    const closeAt = STINGER_CLOSE_S.entrance;
    this.playOneShot(url, 3.9, { from: 0, closeAt, jump: false, closeIn: closeAt }, ticket, ENTRANCE_LATE_MS);
    return ticket;
  }

  /** One of the last Back Room game's scenes, with the music held down under
   * it. Returns a ticket for stopStinger. */
  playBossScene(scene: BossScene): number {
    const { src, duck } = BOSS_SCENES[scene];
    const ticket = ++this.stingerTicket;
    this.playOneShot(src, duck, null, ticket, ENTRANCE_LATE_MS);
    return ticket;
  }

  /** Has them ready before they're needed. */
  preloadBossScenes(): void {
    for (const { src } of Object.values(BOSS_SCENES)) void this.loadBuffer(src);
  }

  /** Its move has left. On time, the closing hit has landed (or is about
   * to) and is left to ring; early (covered by something that must stay
   * readable, or the hand moved on), the stinger goes with it. */
  stopStinger(ticket: number): void {
    if (!ticket) return;
    if (this.stingerTicket === ticket) this.stingerTicket++;
    const playing = this.currentStinger;
    if (!playing || playing.ticket !== ticket || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now >= playing.closesAt - CLOSING_GRACE_S) return;
    this.letGo(playing, now, 0.09);
    if (this.duckGain) {
      this.duckGain.gain.cancelScheduledValues(now);
      this.duckGain.gain.setTargetAtTime(1, now, 0.2);
    }
  }

  /** The select screen's "locked in" accent. */
  playConfirm(): void {
    this.playOneShot(CONFIRM_STINGER, null, null, 0);
  }

  /** Fades a stinger away over a few of `tau` seconds. */
  private letGo(entry: NonNullable<AudioManager["currentStinger"]>, now: number, tau: number): void {
    entry.gain.gain.cancelScheduledValues(now);
    entry.gain.gain.setTargetAtTime(0, now, tau);
    for (const s of entry.sources) s.stop(now + tau * 6);
  }

  private playOneShot(url: string, duck: number | null, shape: StingerShape | null, ticket: number, lateMs = STINGER_LATE_MS, level = 1): void {
    try {
      const s = this.settings;
      if (!s.enabled || s.characterVolume <= 0) return;
      const ctx = this.ensureContext();
      if (!ctx || !this.characterGain || ctx.state !== "running") return;
      const askedAt = performance.now();
      void this.loadBuffer(url).then((buffer) => {
        const late = performance.now() - askedAt;
        if (!buffer || !this.characterGain || late > lateMs) return;
        if (ticket && ticket !== this.stingerTicket) return;
        const now = ctx.currentTime;
        // One already on its last notes makes way gently; one in the middle
        // of its phrase, at once.
        if (this.currentStinger) {
          this.letGo(this.currentStinger, now, now >= this.currentStinger.closesAt ? 0.08 : 0.03);
        }
        const gain = ctx.createGain();
        gain.gain.value = level;
        gain.connect(this.characterGain);
        const from = (at: number, offset: number, fadeIn: number) => {
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          const own = ctx.createGain();
          if (fadeIn) {
            own.gain.setValueAtTime(0, at);
            own.gain.linearRampToValueAtTime(1, at + fadeIn);
          }
          source.connect(own).connect(gain);
          source.start(at, offset);
          return { source, own };
        };
        const body = from(now, late > STINGER_LATE_MS ? late / 1000 : shape?.from ?? 0, shape?.from ? 0.006 : 0);
        const sources = [body.source];
        if (shape?.jump && shape.closeIn < buffer.duration) {
          const at = now + shape.closeAt;
          body.own.gain.setValueAtTime(1, at - 0.03);
          body.own.gain.linearRampToValueAtTime(0, at + 0.02);
          body.source.stop(at + 0.03);
          sources.push(from(at, shape.closeIn, 0.004).source);
        }
        const entry = { sources, gain, ticket, closesAt: shape ? now + shape.closeAt : Infinity };
        this.currentStinger = entry;
        sources[sources.length - 1].onended = () => {
          if (this.currentStinger === entry) this.currentStinger = null;
        };
        if (duck !== null && this.duckGain) {
          const d = this.duckGain.gain;
          d.cancelScheduledValues(now);
          d.setTargetAtTime(DUCK_LEVEL, now, 0.03);
          d.setTargetAtTime(1, now + duck, 0.25);
        }
      });
    } catch {
      // Never let a stinger break a move.
    }
  }

  /** Starts listening for user gestures to start (and, after an
   * interruption, restart) the AudioContext, per browser autoplay policy.
   * Safe to call repeatedly.
   *
   * The listeners stay attached for the life of the page rather than firing
   * once: a phone suspends or interrupts the context every time the page is
   * backgrounded, the screen locks, or a call comes in, and the only thing
   * that can bring it back is another gesture. */
  attachUnlockListeners(): void {
    if (this.unlockAttached || typeof window === "undefined") return;
    this.unlockAttached = true;
    window.__feltAudioState = () => this.ctx?.state ?? "none";
    window.__feltAudioInterrupt = async () => {
      await this.ctx?.suspend();
    };
    const onGesture = () => this.unlock();
    for (const type of UNLOCK_EVENTS) {
      // Capture phase, so a control that stops propagation still counts.
      window.addEventListener(type, onGesture, { capture: true, passive: true });
    }
    // Coming back to the tab: some browsers will resume without a gesture,
    // and for the ones that won't, the next tap above does it.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.ctx && this.ctx.state !== "running") {
        void this.ctx.resume().catch(() => {});
      }
    });
  }

  /** Gets the context running from inside a user gesture. Cheap enough to
   * run on every tap: it does nothing once the context is already running. */
  private unlock(): void {
    try {
      if (!this.settings.enabled) return;
      this.applyAudioSession();
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === "running") {
        if (this.wantsMusic() && !this.music?.isPlaying()) this.syncMusic();
        return;
      }
      void ctx.resume().then(() => this.syncMusic()).catch(() => {});
      // iOS only counts the context as user-started once a source has
      // actually been started inside the gesture — a silent single-sample
      // buffer is the standard way to do that.
      const source = ctx.createBufferSource();
      source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Unlocking must never break the tap that triggered it.
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      const game = ctx.createGain();
      const notify = ctx.createGain();
      const music = ctx.createGain();
      const duck = ctx.createGain();
      const character = ctx.createGain();
      game.connect(master);
      notify.connect(master);
      duck.connect(music).connect(master);
      character.connect(master);
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      this.gameGain = game;
      this.notifyGain = notify;
      this.musicGain = music;
      this.duckGain = duck;
      this.characterGain = character;
      this.applyGains();
      queueMicrotask(() => this.loadWantedStingers());
      return ctx;
    } catch {
      return null;
    }
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.gameGain || !this.notifyGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.enabled ? this.settings.masterVolume : 0;
    this.masterGain.gain.setTargetAtTime(master, now, 0.03);
    this.gameGain.gain.setTargetAtTime(this.settings.gameVolume, now, 0.03);
    this.notifyGain.gain.setTargetAtTime(this.settings.notifyVolume, now, 0.03);
    // Music volume is perceptual: squared, so the low half of the slider is usable.
    const music = this.settings.musicEnabled ? this.settings.musicVolume ** 2 : 0;
    this.musicGain?.gain.setTargetAtTime(music, now, 0.08);
    this.characterGain?.gain.setTargetAtTime(this.settings.characterVolume, now, 0.03);
  }

  /** Plays a semantic sound event. Never throws — a failure here should
   * never be able to break gameplay. */
  play(event: SoundEventName, opts: PlayOptions = {}): void {
    try {
      if (!this.settings.enabled) return;
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      const last = this.lastPlayedAt.get(event);
      if (last !== undefined && nowMs - last < MIN_REPEAT_GAP_MS) return;
      this.lastPlayedAt.set(event, nowMs);

      const def = SOUND_LIBRARY[event];
      if (!def) return;

      const ctx = this.ensureContext();
      if (!ctx || !this.gameGain || !this.notifyGain) return;
      this.logPlay(event, nowMs);

      const dest = def.bus === "game" ? this.gameGain : this.notifyGain;
      const start = () => {
        const variation = Math.floor(Math.random() * def.variations);
        const startTime = ctx.currentTime + Math.max(0, opts.delaySeconds ?? 0);
        if (opts.gain !== undefined && opts.gain !== 1) {
          const trim = ctx.createGain();
          trim.gain.value = opts.gain;
          trim.connect(dest);
          def.recipe(ctx, trim, variation, opts.pan, startTime);
        } else {
          def.recipe(ctx, dest, variation, opts.pan, startTime);
        }
      };

      if (ctx.state === "running") {
        start();
        return;
      }
      // Suspended (never unlocked yet) or interrupted (the phone took audio
      // away). Scheduling onto a stopped clock would queue every sound up
      // and fire them all together on the next tap, so ask for a resume and
      // only play if it comes through promptly.
      void ctx
        .resume()
        .then(() => {
          const waitedMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - nowMs;
          if (ctx.state === "running" && waitedMs <= LATE_START_LIMIT_MS) start();
        })
        .catch(() => {});
    } catch {
      // Synthesis failures must never break gameplay.
    }
  }

  private logPlay(event: SoundEventName, at: number): void {
    if (typeof window === "undefined") return;
    const log = (window.__feltAudioLog ??= []);
    log.push({ event, at });
    if (log.length > 200) log.splice(0, log.length - 200);
  }
}

/**
 * Two <audio> elements routed through Web Audio, crossfading between them.
 * Elements (not decoded buffers) because a three-minute track decoded into
 * memory is tens of megabytes — too much for a phone — while an element
 * streams it. Routing through Web Audio is what makes the volume work on
 * iPhone (which ignores element.volume) and lets ultimates duck it.
 *
 * Tracks rotate within a mood and hand over to each other before they end,
 * so the music runs continuously and never restarts with a new hand.
 */
class MusicPlayer {
  private decks: { el: HTMLAudioElement; gain: GainNode; track: MusicTrack | null }[] = [];
  private active = 0;
  private mood: MusicMood | null = null;
  private nextIndex = new Map<MusicMood, number>();
  private failures = 0;
  current: MusicTrack | null = null;

  constructor(private ctx: AudioContext, out: AudioNode, private onChange: () => void) {
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = "none";
      const gain = ctx.createGain();
      gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(gain).connect(out);
      const deck = { el, gain, track: null as MusicTrack | null };
      // Hand over to the next track a little before this one ends.
      el.addEventListener("timeupdate", () => {
        if (this.decks[this.active] !== deck || !el.duration || !this.mood) return;
        if (el.duration - el.currentTime < CROSSFADE_S + 0.3) this.advance();
      });
      el.addEventListener("error", () => {
        if (this.decks[this.active] !== deck) return;
        // A missing or broken file: try the next one, but give up after a
        // full lap rather than spin.
        if (++this.failures <= MUSIC_LIBRARY.length) this.advance();
        else this.stop();
      });
      this.decks.push(deck);
    }
  }

  isPlaying(): boolean {
    const deck = this.decks[this.active];
    return Boolean(deck.track) && !deck.el.paused;
  }

  play(mood: MusicMood): void {
    if (mood === this.mood && this.isPlaying()) return;
    // Still a fitting track for the new mood? Keep it rather than cut away.
    if (this.isPlaying() && this.current?.moods.includes(mood)) {
      this.mood = mood;
      return;
    }
    this.mood = mood;
    this.advance();
  }

  private advance(): void {
    if (!this.mood) return;
    const list = MUSIC_LIBRARY.filter((t) => t.moods.includes(this.mood!));
    if (!list.length) return this.stop();
    const index = (this.nextIndex.get(this.mood) ?? 0) % list.length;
    this.nextIndex.set(this.mood, index + 1);
    // Don't play the same track twice in a row when there's a choice.
    const track = list.length > 1 && list[index].id === this.current?.id ? list[(index + 1) % list.length] : list[index];
    this.crossfadeTo(track);
  }

  private crossfadeTo(track: MusicTrack): void {
    const now = this.ctx.currentTime;
    const old = this.decks[this.active];
    this.active = 1 - this.active;
    const deck = this.decks[this.active];
    deck.track = track;
    this.current = track;
    deck.el.src = track.src;
    deck.el.currentTime = 0;
    deck.gain.gain.cancelScheduledValues(now);
    deck.gain.gain.setValueAtTime(0, now);
    deck.gain.gain.linearRampToValueAtTime(track.gain, now + CROSSFADE_S);
    void deck.el.play().then(() => { this.failures = 0; }).catch(() => {});
    if (old.track) {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + CROSSFADE_S);
      const el = old.el;
      setTimeout(() => { if (this.decks[this.active].el !== el) el.pause(); }, CROSSFADE_S * 1000 + 100);
    }
    this.onChange();
  }

  stop(): void {
    const now = this.ctx.currentTime;
    this.mood = null;
    for (const deck of this.decks) {
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setTargetAtTime(0, now, 0.3);
      const el = deck.el;
      setTimeout(() => { if (!this.mood) el.pause(); }, 1500);
    }
    this.current = null;
    this.onChange();
  }
}

export const audioManager = new AudioManager();
