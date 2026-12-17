"use client";

import { useEffect, useState } from "react";
import { audioManager } from "@/audio/AudioManager";
import type { AudioSettings } from "@/audio/types";
import type { MusicMood } from "@/audio/music";

/** Live-reads the shared AudioManager's settings and re-renders on change —
 * used by the sound control popover and anywhere else that shows mute/volume state. */
export function useAudioSettings(): AudioSettings & {
  setEnabled: (enabled: boolean) => void;
  setMasterVolume: (v: number) => void;
  setGameVolume: (v: number) => void;
  setNotifyVolume: (v: number) => void;
  setMusicEnabled: (on: boolean) => void;
  setMusicVolume: (v: number) => void;
  setCharacterVolume: (v: number) => void;
  setPlayWhenSilenced: (on: boolean) => void;
  setAllInVoice: (on: boolean) => void;
} {
  const [settings, setSettings] = useState<AudioSettings>(() => audioManager.getSettings());

  useEffect(() => {
    return audioManager.subscribe(() => setSettings(audioManager.getSettings()));
  }, []);

  return {
    ...settings,
    setEnabled: (enabled) => audioManager.setEnabled(enabled),
    setMasterVolume: (v) => audioManager.setMasterVolume(v),
    setGameVolume: (v) => audioManager.setGameVolume(v),
    setNotifyVolume: (v) => audioManager.setNotifyVolume(v),
    setMusicEnabled: (on) => audioManager.setMusicEnabled(on),
    setMusicVolume: (v) => audioManager.setMusicVolume(v),
    setCharacterVolume: (v) => audioManager.setCharacterVolume(v),
    setPlayWhenSilenced: (on) => audioManager.setPlayWhenSilenced(on),
    setAllInVoice: (on) => audioManager.setAllInVoice(on),
  };
}

/** Puts the band on the right music for this screen. The last screen to
 * mount wins; moving between screens crossfades, never restarts. */
export function useMusicMood(mood: MusicMood | null, layer: "page" | "overlay" = "page"): void {
  useEffect(() => {
    audioManager.attachUnlockListeners();
    audioManager.setMood(mood, layer);
    return () => audioManager.setMood(null, layer);
  }, [mood, layer]);
}
