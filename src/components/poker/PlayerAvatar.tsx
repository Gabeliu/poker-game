"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { SafeImg } from "./SafeImg";
import { cn } from "@/lib/utils";
import { characterById, type CharacterId } from "@/lib/characters";

const GRADIENTS = [
  "from-[oklch(0.6_0.16_25)] to-[oklch(0.45_0.14_10)]",
  "from-[oklch(0.62_0.15_260)] to-[oklch(0.4_0.14_290)]",
  "from-[oklch(0.7_0.16_150)] to-[oklch(0.48_0.13_170)]",
  "from-[oklch(0.75_0.17_85)] to-[oklch(0.55_0.15_60)]",
  "from-[oklch(0.65_0.18_330)] to-[oklch(0.45_0.15_300)]",
  "from-[oklch(0.68_0.14_200)] to-[oklch(0.42_0.12_220)]",
];

function avatarSeed(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash;
}

function initialsFor(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const SIZE_CLASSES = {
  xs: "h-7 w-7 text-[10px]",
  sm: "h-8 w-8 text-[11px]",
  md: "h-11 w-11 text-sm",
  lg: "h-14 w-14 text-base",
  // For the fixed 8-seat ring: sized for the "table is full" worst case
  // (positions don't move or grow as seats empty out), scaling only with
  // viewport width, not with how many seats happen to be occupied.
  table: "h-8 w-8 text-[11px] sm:h-10 sm:w-10 sm:text-xs md:h-11 md:w-11 md:text-sm",
} as const;

/** How long a character takes to come in to their seat (app/abilities.css). */
const ARRIVE_MS = 900;

/** True for a moment after someone first shows up as this character. */
function useArriving(character: string | null): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!character) return;
    const timer = setTimeout(() => setSettled(character), ARRIVE_MS);
    return () => clearTimeout(timer);
  }, [character]);
  return character !== null && settled !== character;
}

interface PlayerAvatarProps {
  name: string;
  size?: keyof typeof SIZE_CLASSES;
  dimmed?: boolean;
  illustrated?: boolean;
  className?: string;
  /** The Regular this player plays as: their head replaces the generic
   * creature. Only for characters with finished art. */
  character?: CharacterId | null;
  /** Taken from the hand's public result only — never from anything private. */
  expression?: "neutral" | "win" | "lose";
  /** At a seat: they make an entrance as they sit down, each in their own way. */
  arrives?: boolean;
}

export function PlayerAvatar({ name, size = "md", dimmed, illustrated, className, character, expression = "neutral", arrives }: PlayerAvatarProps) {
  const seed = avatarSeed(name);
  const regular = characterById(character);
  const arriving = useArriving(arrives && regular?.ready ? regular.id : null);
  if (regular?.ready) {
    const file = expression === "neutral" ? "head" : `head-${expression}`;
    return (
      <div
        className={cn(SIZE_CLASSES[size], "seat-character", dimmed && "opacity-50 grayscale", className)}
        data-character={regular.id}
        data-expression={expression}
        data-arriving={arriving || undefined}
        style={{ "--c": regular.color, "--d": regular.deep } as CSSProperties}
        aria-hidden
      >
        <SafeImg key={file} src={`/characters/${regular.id}/${file}.svg`} />
      </div>
    );
  }
  if (illustrated) {
    const colors = ["#ff9079", "#9cbeff", "#81e3c1", "#ffbf76", "#f0a3d6", "#b7abff"];
    const ears = [
      "M8 23 6 3 23 11Q26 10 29 11L46 3 44 23",
      "M8 22C-2 4 18 -3 22 12L30 12C34 -3 54 4 44 22",
      "M10 23Q4 -11 22 16H30Q48 -11 42 23",
      "M7 24Q5 8 23 9L33 3 32 11 43 9 42 24",
    ];
    return (
      <div className={cn(SIZE_CLASSES[size], "seat-creature", dimmed && "opacity-50 grayscale", className)}
        style={{ color: colors[seed % colors.length] }} aria-hidden>
        <svg viewBox="0 0 52 52" fill="currentColor">
          <path d={ears[(seed >> 4) & 3]} stroke="currentColor" strokeWidth="4" strokeLinejoin="round"/>
          <path d="M4 31C4 7 48 7 48 31Q48 48 26 48Q4 48 4 31"/>
          <path d="M5 33Q12 42 26 42T47 33Q45 48 26 48T5 33" fill="#101e2c" opacity=".16"/>
          <g fill="none" stroke="#10222a" strokeLinecap="round" strokeWidth="4">
            <path className="eyes" style={{ animationDelay: -(seed % 7) + "s" }} d="M17 25v5m18 -5v5"/>
            <path className="happy" d="m13 29 4 -4 4 4m10 0 4 -4 4 4"/>
            <path d="M23 34q3 3 6 0" strokeWidth="2.5"/>
          </g>
          <path d="M10 32h5m22 0h5" stroke="#ff5a60" strokeWidth="3" opacity=".65"/>
        </svg>
      </div>
    );
  }
  return (
    <div
      className={cn(
        SIZE_CLASSES[size],
        "relative flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white/90 shadow-[0_2px_10px_rgba(0,0,0,0.5)] ring-1 ring-white/10",
        GRADIENTS[seed % GRADIENTS.length],
        dimmed && "opacity-40 grayscale",
        className
      )}
    >
      {initialsFor(name)}
    </div>
  );
}
