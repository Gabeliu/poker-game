"use client";

import type { CSSProperties } from "react";
import { SafeImg } from "@/components/poker/SafeImg";
import { opponentsAt, type Stage } from "@/lib/backRoom";
import { characterById, type CharacterId } from "@/lib/characters";
import type { Dict } from "@/lib/i18n";

/** The last game's own colours: everyone's at once is nobody's. */
const HOUSE = { color: "#ffc46b", deep: "#4a2c0a" };
const coloursOf = (id: Stage["id"]) => (id === "house" ? null : characterById(id)) ?? HOUSE;

export function stageColours(id: Stage["id"]): CSSProperties {
  const { color, deep } = coloursOf(id);
  return { "--c": color, "--d": deep } as CSSProperties;
}

/** The table's coral, in the colour of whoever's in the room. */
export function roomTint(id: Stage["id"]): CSSProperties {
  return { "--punch": coloursOf(id).color } as CSSProperties;
}

/** What a game's opponent is called: a Regular's name, or everyone. */
export function stageName(id: Stage["id"], t: Dict): string {
  return id === "house" ? t.backRoom.everyone : (characterById(id)?.name ?? "");
}

export function stageRole(id: Stage["id"], t: Dict): string {
  return id === "house" ? t.backRoom.everyoneRole : (t.picker.chars[id]?.role ?? characterById(id)?.role ?? "");
}

type Look = "portrait" | "win" | "head" | "head-win" | "head-lose";

/** Whoever's across the table, standing up; for the last game, all of them,
 * crowding in. */
export function StageFigure({ id, mine, look = "portrait" }: { id: Stage["id"]; mine: CharacterId | null; look?: Look }) {
  if (id !== "house") return <span className="br-figure"><SafeImg src={`/characters/${id}/${look}.svg`} /></span>;
  const head: Look = look === "win" ? "head-win" : look === "portrait" ? "head" : look;
  return (
    <span className="br-figure br-crowd">
      {opponentsAt({ id } as Stage, mine).map((c) => <SafeImg key={c} src={`/characters/${c}/${head}.svg`} />)}
    </span>
  );
}
