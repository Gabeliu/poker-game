"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { useAudioSettings } from "@/hooks/useAudioSettings";
import { audioManager } from "@/audio/AudioManager";
import { AUDIO_CREDITS } from "@/audio/music";
import { ABILITY_MODES, storeAbilityMode, storeFourColourDeck, storeShowMadeHand, storeShowThrows, usePrefersReducedMotion, usePresentationPrefs } from "@/lib/presentationPrefs";
import { cn } from "@/lib/utils";

function VolumeRow({ label, testId, value, onChange, disabled }: {
  label: string; testId: string; value: number; onChange: (v: number) => void; disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-[var(--text-secondary)]">{label}</span>
      <Slider
        data-testid={testId}
        aria-label={label}
        className="w-28"
        value={[Math.round(value * 100)]}
        onValueChange={([v]) => onChange(v / 100)}
        min={0}
        max={100}
        step={1}
        disabled={disabled}
      />
    </div>
  );
}

function useNowPlaying() {
  return useSyncExternalStore(
    (fn) => audioManager.subscribe(fn),
    () => audioManager.nowPlaying(),
    () => null
  );
}

/** The header's sound and animation control — a mute icon that reflects
 * state at a glance, with a popover for volumes and how much of the
 * characters' performances to show. Personal to this browser, available to
 * every player. Nothing here changes the game for anyone else. */
export function SoundControl() {
  const s = useAudioSettings();
  const prefs = usePresentationPrefs();
  const reducedMotion = usePrefersReducedMotion();
  const nowPlaying = useNowPlaying();
  // Only iPhone/iPad expose this choice; read after mount, since the server
  // render has no browser to ask.
  const [canOverrideSilentSwitch, setCanOverrideSilentSwitch] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCanOverrideSilentSwitch(audioManager.canOverrideSilentSwitch()), 0);
    return () => clearTimeout(id);
  }, []);
  // Suit colours are plain CSS, keyed off the page root.
  useEffect(() => {
    document.documentElement.dataset.deck = prefs.fourColourDeck ? "four" : "two";
  }, [prefs.fourColourDeck]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-testid="sound-control-trigger"
          className="text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]"
          title={s.enabled ? "Sound and animation" : "Sound muted"}
          aria-label="Sound and animation settings"
        >
          {s.enabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="max-h-[var(--radix-popover-content-available-height)] w-72 overflow-y-auto border-white/10 bg-black/85 p-3 backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <Label htmlFor="sound-master-toggle" className="text-sm font-medium text-[var(--text-primary)]">
            Sound
          </Label>
          <Switch id="sound-master-toggle" data-testid="sound-master-toggle" checked={s.enabled} onCheckedChange={s.setEnabled} />
        </div>

        <div className="mt-3 flex flex-col gap-1.5">
          <span className="text-xs text-[var(--text-secondary)]">Master volume</span>
          <Slider
            data-testid="sound-volume-slider"
            aria-label="Master volume"
            value={[Math.round(s.masterVolume * 100)]}
            onValueChange={([v]) => s.setMasterVolume(v / 100)}
            min={0}
            max={100}
            step={1}
            disabled={!s.enabled}
          />
        </div>

        <div className="mt-3 flex flex-col gap-2 border-t border-white/8 pt-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="sound-music-toggle" className="text-xs text-[var(--text-secondary)]">Music</Label>
            <Switch id="sound-music-toggle" data-testid="sound-music-toggle" checked={s.musicEnabled} onCheckedChange={s.setMusicEnabled} disabled={!s.enabled} />
          </div>
          <VolumeRow label="Music volume" testId="sound-music-slider" value={s.musicVolume} onChange={s.setMusicVolume} disabled={!s.enabled || !s.musicEnabled} />
          <VolumeRow label="Sound effects" testId="sound-game-slider" value={s.gameVolume} onChange={s.setGameVolume} disabled={!s.enabled} />
          <VolumeRow label="Character moves" testId="sound-character-slider" value={s.characterVolume} onChange={s.setCharacterVolume} disabled={!s.enabled} />
          <VolumeRow label="Notifications" testId="sound-notify-slider" value={s.notifyVolume} onChange={s.setNotifyVolume} disabled={!s.enabled} />
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="sound-voice-toggle" className="text-xs text-[var(--text-secondary)]">&ldquo;All in!&rdquo; voice</Label>
            <Switch id="sound-voice-toggle" data-testid="sound-voice-toggle" checked={s.allInVoice} onCheckedChange={s.setAllInVoice} disabled={!s.enabled} />
          </div>
          {nowPlaying && s.enabled && s.musicEnabled && (
            <p className="text-[10px] leading-snug text-[var(--text-secondary)]" data-testid="now-playing">
              Now playing: &ldquo;{nowPlaying.title}&rdquo; by {nowPlaying.artist} – released under CC-BY 4.0
            </p>
          )}
        </div>

        <fieldset className="mt-3 border-t border-white/8 pt-3">
          <legend className="text-xs text-[var(--text-secondary)]">Character animations</legend>
          <div className="mt-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Character animations">
            {ABILITY_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={prefs.abilityMode === m.id}
                data-testid={`ability-mode-${m.id}`}
                title={m.hint}
                onClick={() => storeAbilityMode(m.id)}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-left text-xs font-semibold transition-colors",
                  prefs.abilityMode === m.id
                    ? "border-[var(--accent-lime)] bg-[var(--accent-lime)]/12 text-[var(--accent-lime)]"
                    : "border-white/10 text-[var(--text-secondary)] hover:border-white/25 hover:text-[var(--text-primary)]"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-[var(--text-secondary)]">
            {reducedMotion
              ? "Your device asks for reduced motion, so character animations are off."
              : `${ABILITY_MODES.find((m) => m.id === prefs.abilityMode)?.hint}.`}
            {" "}Looks only: never affects play.
          </p>
        </fieldset>

        <div className="mt-3 flex flex-col gap-2 border-t border-white/8 pt-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="four-colour-toggle" className="flex flex-col items-start gap-0.5 text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-primary)]">Four-colour deck</span>
              <span className="font-normal">Green clubs, blue diamonds</span>
            </Label>
            <Switch id="four-colour-toggle" data-testid="four-colour-toggle" checked={prefs.fourColourDeck} onCheckedChange={storeFourColourDeck} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="made-hand-toggle" className="flex flex-col items-start gap-0.5 text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-primary)]">Show my hand</span>
              <span className="font-normal">Names your best hand by your stack</span>
            </Label>
            <Switch id="made-hand-toggle" data-testid="made-hand-toggle" checked={prefs.showMadeHand} onCheckedChange={storeShowMadeHand} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="throws-toggle" className="flex flex-col items-start gap-0.5 text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-primary)]">Things thrown at players</span>
              <span className="font-normal">Tomatoes, roses and the rest, on their pictures</span>
            </Label>
            <Switch id="throws-toggle" data-testid="throws-toggle" checked={prefs.showThrows} onCheckedChange={storeShowThrows} />
          </div>
        </div>

        {canOverrideSilentSwitch && (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/8 pt-3">
            <Label htmlFor="sound-silent-toggle" className="flex flex-col items-start gap-0.5 text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-primary)]">Play in silent mode</span>
              <span className="font-normal">Keeps sound on when your phone&rsquo;s ringer is switched off</span>
            </Label>
            <Switch
              id="sound-silent-toggle"
              data-testid="sound-silent-toggle"
              checked={s.playWhenSilenced}
              onCheckedChange={s.setPlayWhenSilenced}
              disabled={!s.enabled}
            />
          </div>
        )}

        <details className="mt-3 border-t border-white/8 pt-3 text-[10px] leading-snug text-[var(--text-secondary)]" data-testid="audio-credits">
          <summary className="cursor-pointer text-xs">Music &amp; sound credits</summary>
          <ul className="mt-1.5 flex flex-col gap-1">
            {AUDIO_CREDITS.map((c) => (
              <li key={c.text}>
                {c.href ? <a href={c.href} target="_blank" rel="noreferrer" className="underline decoration-white/25 hover:text-[var(--text-primary)]">{c.text}</a> : c.text}
              </li>
            ))}
          </ul>
        </details>
      </PopoverContent>
    </Popover>
  );
}
