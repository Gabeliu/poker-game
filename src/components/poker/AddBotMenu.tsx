"use client";

import { useState } from "react";
import { Bot, Shuffle } from "lucide-react";
import { REGULARS, type CharacterId, type RegularId } from "@/lib/characters";
import { BOT_DIFFICULTIES, BOT_STYLE, isBotDifficulty, type BotDifficulty } from "@/lib/bots";
import type { ClientRoomView } from "@/lib/types";
import { useT } from "@/lib/i18n/LanguageProvider";
import { PlayerAvatar } from "./PlayerAvatar";

const DIFFICULTY_KEY = "felt-bot-difficulty";

function savedDifficulty(): BotDifficulty {
  try {
    const saved = localStorage.getItem(DIFFICULTY_KEY);
    return isBotDifficulty(saved) ? saved : "medium";
  } catch {
    return "medium";
  }
}

/** The Regulars nobody at this table has yet: one per player, bots included. */
export function freeRegulars(room: ClientRoomView): RegularId[] {
  const taken = new Set(room.players.flatMap((p) => [p.character, p.pendingCharacter]).filter(Boolean));
  return REGULARS.filter((c) => c.ready && !taken.has(c.id)).map((c) => c.id);
}

/**
 * The host's menu for seating an AI player: how hard it plays, and which
 * Regular it plays as — each plays their own way, so the style is shown
 * with them. Shown inside a popover (an open seat's menu, or the lobby's).
 */
export function AddBotMenu({ room, onPick }: { room: ClientRoomView; onPick: (difficulty: BotDifficulty, character: CharacterId | null) => void }) {
  const t = useT();
  const [difficulty, setDifficulty] = useState<BotDifficulty>(savedDifficulty);
  const free = freeRegulars(room);
  const choose = (level: BotDifficulty) => {
    setDifficulty(level);
    try {
      localStorage.setItem(DIFFICULTY_KEY, level);
    } catch {
      // Not remembered this time; nothing else depends on it.
    }
  };

  return (
    <div className="bot-menu" data-testid="bot-menu">
      <p className="throw-menu-title"><Bot aria-hidden />{t.bots.title}</p>
      <div className="bot-levels" role="radiogroup" aria-label={t.bots.difficulty}>
        {BOT_DIFFICULTIES.map((level) => (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={difficulty === level}
            data-selected={difficulty === level || undefined}
            data-testid={`bot-level-${level}`}
            onClick={() => choose(level)}
          >
            {t.bots.levels[level]}
          </button>
        ))}
      </div>
      {free.length === 0 ? (
        <p className="throw-menu-hint">{t.bots.allTaken}</p>
      ) : (
        <>
          <p className="bot-menu-label">{t.bots.pickRegular}</p>
          <div className="bot-regulars">
            <button type="button" title={t.bots.anyRegularLine} data-testid="bot-pick-any" onClick={() => onPick(difficulty, null)}>
              <span className="bot-any" aria-hidden><Shuffle /></span>
              <b>{t.bots.anyRegular}</b>
              <small>{t.bots.anyRegularLine}</small>
            </button>
            {free.map((id) => {
              const regular = REGULARS.find((c) => c.id === id)!;
              const style = BOT_STYLE[id];
              return (
                <button
                  key={id}
                  type="button"
                  title={t.bots.styleLines[style]}
                  data-testid={`bot-pick-${id}`}
                  onClick={() => onPick(difficulty, id)}
                >
                  <PlayerAvatar name={regular.name} size="sm" character={id} illustrated />
                  <b>{regular.name}</b>
                  <small>{t.bots.styles[style]}</small>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
