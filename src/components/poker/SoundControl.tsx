"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ChevronRight, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { useAudioSettings } from "@/hooks/useAudioSettings";
import { audioManager } from "@/audio/AudioManager";
import { MUSIC_LIBRARY } from "@/audio/music";
import { useT } from "@/lib/i18n/LanguageProvider";
import { HandGuide } from "./HandGuide";
import { LanguageToggle } from "./LanguageToggle";
import { ABILITY_MODES, storeAbilityMode, storeFourColourDeck, storeShowMadeHand, storeShowThrows, usePrefersReducedMotion, usePresentationPrefs } from "@/lib/presentationPrefs";

function VolumeRow({ label, testId, value, onChange, disabled }: {
  label: string; testId: string; value: number; onChange: (v: number) => void; disabled?: boolean;
}) {
  return (
    <div className="prefs-row">
      <span>{label}</span>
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

function ToggleRow({ id, label, hint, checked, onChange, disabled }: {
  id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <div className="prefs-row">
      <Label htmlFor={id} className="flex flex-col items-start gap-0.5">
        <span>{label}</span>
        <small>{hint}</small>
      </Label>
      <Switch id={id} data-testid={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

/** The header's sound and animation control — a mute icon that reflects
 * state at a glance, with a popover for volumes and how much of the
 * characters' performances to show. Personal to this browser, available to
 * every player. Nothing here changes the game for anyone else. */
export function SoundControl() {
  const t = useT();
  const credits: { text: string; href?: string }[] = [
    ...MUSIC_LIBRARY.flatMap((m) => (m.artist ? [{ text: t.sound.creditMusic(m.title, m.artist), href: "https://www.scottbuckley.com.au" }] : [])),
    { text: t.sound.creditStingers },
  ];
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
          title={s.enabled ? t.sound.title : t.sound.muted}
          aria-label={t.sound.settings}
        >
          {s.enabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="prefs max-h-[var(--radix-popover-content-available-height)] w-[min(19rem,calc(100vw-1rem))] overflow-y-auto p-3">
        <div className="prefs-row">
          <span>{t.language.label}</span>
          <LanguageToggle variant="menu" />
        </div>

        <section>
          <div className="prefs-row">
            <Label htmlFor="sound-master-toggle" className="prefs-title">{t.sound.sound}</Label>
            <Switch id="sound-master-toggle" data-testid="sound-master-toggle" checked={s.enabled} onCheckedChange={s.setEnabled} />
          </div>
          <VolumeRow label={t.sound.master} testId="sound-volume-slider" value={s.masterVolume} onChange={s.setMasterVolume} disabled={!s.enabled} />
          <VolumeRow label={t.sound.effects} testId="sound-game-slider" value={s.gameVolume} onChange={s.setGameVolume} disabled={!s.enabled} />
          <VolumeRow label={t.sound.characterMoves} testId="sound-character-slider" value={s.characterVolume} onChange={s.setCharacterVolume} disabled={!s.enabled} />
          <VolumeRow label={t.sound.notifications} testId="sound-notify-slider" value={s.notifyVolume} onChange={s.setNotifyVolume} disabled={!s.enabled} />
          {canOverrideSilentSwitch && (
            <ToggleRow id="sound-silent-toggle" label={t.sound.silent} hint={t.sound.silentHint} checked={s.playWhenSilenced} onChange={s.setPlayWhenSilenced} disabled={!s.enabled} />
          )}
        </section>

        <section>
          <div className="prefs-row">
            <Label htmlFor="sound-music-toggle" className="prefs-title">{t.sound.music}</Label>
            <Switch id="sound-music-toggle" data-testid="sound-music-toggle" checked={s.musicEnabled} onCheckedChange={s.setMusicEnabled} disabled={!s.enabled} />
          </div>
          <VolumeRow label={t.sound.musicVolume} testId="sound-music-slider" value={s.musicVolume} onChange={s.setMusicVolume} disabled={!s.enabled || !s.musicEnabled} />
          {nowPlaying && s.enabled && s.musicEnabled && (
            <p className="prefs-note" data-testid="now-playing">
              {nowPlaying.artist ? t.sound.nowPlaying(nowPlaying.title, nowPlaying.artist) : t.sound.nowPlayingOurs(nowPlaying.title)}
            </p>
          )}
        </section>

        <section>
          <span className="prefs-title">{t.sound.animations}</span>
          <div className="prefs-modes" role="radiogroup" aria-label={t.sound.animations}>
            {ABILITY_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={prefs.abilityMode === m.id}
                data-testid={`ability-mode-${m.id}`}
                title={t.sound.modes[m.id].hint}
                onClick={() => storeAbilityMode(m.id)}
              >
                {t.sound.modes[m.id].label}
              </button>
            ))}
          </div>
          <p className="prefs-note">{t.sound.modeNote(reducedMotion ? null : t.sound.modes[prefs.abilityMode].hint)}</p>
        </section>

        <section>
          <span className="prefs-title">{t.sound.table}</span>
          <ToggleRow id="four-colour-toggle" label={t.sound.fourColour} hint={t.sound.fourColourHint} checked={prefs.fourColourDeck} onChange={storeFourColourDeck} />
          <ToggleRow id="made-hand-toggle" label={t.sound.showHand} hint={t.sound.showHandHint} checked={prefs.showMadeHand} onChange={storeShowMadeHand} />
          <ToggleRow id="throws-toggle" label={t.sound.throws} hint={t.sound.throwsHint} checked={prefs.showThrows} onChange={storeShowThrows} />
          <HandGuide>
            <button type="button" className="prefs-more" data-testid="hand-guide-trigger">{t.ranks.title} <ChevronRight aria-hidden /></button>
          </HandGuide>
        </section>

        <details className="prefs-note" data-testid="audio-credits">
          <summary className="cursor-pointer">{t.sound.credits}</summary>
          <ul className="mt-1.5 flex flex-col gap-1">
            {credits.map((c) => (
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
