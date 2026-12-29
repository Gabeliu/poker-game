"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { PlayerAvatar } from "./PlayerAvatar";
import type { ChatMessage, PublicPlayer } from "@/lib/types";
import { enterPressed } from "@/lib/enterKey";
import { useCloseDrawer } from "./AppShell";
import { BlossomArt } from "./club/ClubArt";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { translateMessage, translateTalk } from "@/lib/i18n/messages";

interface ChatPanelProps {
  messages: ChatMessage[];
  meId: string | null;
  onSend: (text: string) => void;
  /** Everyone here: whose face goes with a line, and who's G-Money or Cindy
   * (passcode checked), whose lines have their look. */
  players?: readonly PublicPlayer[];
}

export function ChatPanel({ messages, meId, onSend, players }: ChatPanelProps) {
  const t = useT();
  const { lang } = useLang();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  // On a phone the chat covers the table. Said in one tap, it's out of the
  // way again, and the line is over your picture for everyone to see.
  const closeDrawer = useCloseDrawer();
  const sayQuick = (line: string) => {
    onSend(line);
    closeDrawer?.();
  };

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText("");
  };

  return (
    <div className="chat-panel flex h-full min-w-0 w-full flex-col">
      <h3 className="px-1 pb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">{t.chat.title}</h3>
      <div ref={listRef} className="flex flex-1 flex-col gap-2 overflow-y-auto px-1 pb-2">
        {messages.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{t.chat.empty}</p>}
        {messages.map((m) => {
          const from = m.playerId ? players?.find((p) => p.id === m.playerId) : undefined;
          const vip = from?.vip;
          return m.type === "system" ? (
            <p key={m.id} className="chat-system">
              {translateMessage(m.text, lang)}
            </p>
          ) : (
            <div key={m.id} className="chat-line flex items-start gap-2" data-vip={vip} data-mine={m.playerId === meId || undefined}>
              <PlayerAvatar name={m.playerName ?? "?"} size="sm" illustrated character={from?.character} />
              <div className="chat-bubble min-w-0" title={new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}>
                <p className="chat-from text-[11px] font-medium text-[var(--text-secondary)]">
                  {m.playerId === meId ? t.common.you : m.playerName}
                  {vip && <span className="vip-tag">{vip === "cindy" ? <BlossomArt /> : "G$"}</span>}
                </p>
                <p className="chat-text break-words text-xs text-[var(--text-primary)]">{translateTalk(m.text, lang)}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="quick-talk" role="group" aria-label={t.chat.quickLabel}>
        {t.chat.quick.map((line, i) => (
          <button key={i} type="button" data-testid={`quick-${i}`} onClick={() => sayQuick(line)}>{line}</button>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          aria-label={t.chat.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => enterPressed(e) && submit()}
          placeholder={t.chat.placeholder}
          maxLength={500}
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-lime)]/40"
        />
        <button
          aria-label={t.chat.send}
          onClick={submit}
          disabled={!text.trim()}
          className="chat-send flex h-9 w-9 shrink-0 items-center justify-center text-[var(--accent-lime-foreground)] transition-opacity disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
