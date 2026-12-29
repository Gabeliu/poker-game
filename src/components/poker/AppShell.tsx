"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, History, MessageSquare, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/LanguageProvider";
import { DocumentFlag } from "./DocumentFlag";

/** Puts the drawer a panel is in away; nothing where it's a fixed side. */
const CloseDrawer = createContext<(() => void) | null>(null);
export const useCloseDrawer = () => useContext(CloseDrawer);

interface AppShellProps {
  left: ReactNode;
  right: ReactNode;
  children: ReactNode;
  /** The right side starts folded away (it's still a press off). */
  quietRight?: boolean;
  /** The newest thing said by anyone else: while the chat is shut, its key
   * has a dot on it until this has been looked at. */
  newest?: string | null;
}

/** LEFT SIDEBAR | MAIN | RIGHT SIDEBAR, collapsible on desktop, drawers on mobile. */
export function AppShell({ left, right, children, quietRight = false, newest = null }: AppShellProps) {
  const t = useT();
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(quietRight);
  const [mobileDrawer, setMobileDrawer] = useState<"left" | "right" | null>(null);
  const [seen, setSeen] = useState(newest);
  if (mobileDrawer === "right" && seen !== newest) setSeen(newest);
  const unread = newest !== null && newest !== seen;

  // Escape closes an open drawer, as it does every other panel here.
  useEffect(() => {
    if (!mobileDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileDrawer(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileDrawer]);

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* Desktop left sidebar */}
      <aside
        className={cn(
          "room-sidebar hidden shrink-0 flex-col border-r border-white/8 py-3 transition-[width] duration-200 md:flex",
          leftCollapsed ? "w-12 items-center" : "w-56 px-4"
        )}
      >
        <button
          onClick={() => setLeftCollapsed((v) => !v)}
          className="mb-2 flex h-6 w-6 shrink-0 items-center justify-center self-end rounded-md text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]"
          title={leftCollapsed ? t.shell.expand : t.shell.collapse}
          aria-label={leftCollapsed ? t.shell.expandLeft : t.shell.collapseLeft}
          aria-expanded={!leftCollapsed}
        >
          {leftCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
        {leftCollapsed ? (
          <History className="h-4 w-4 text-[var(--text-secondary)]" />
        ) : (
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto">{left}</div>
        )}
      </aside>

      {/* Main content */}
      <div className="room-main flex min-w-0 flex-1 flex-col">{children}</div>

      {/* Desktop right sidebar */}
      <aside
        className={cn(
          "room-sidebar hidden shrink-0 flex-col border-l border-white/8 py-3 transition-[width] duration-200 md:flex",
          rightCollapsed ? "w-12 items-center" : "w-60 px-4"
        )}
      >
        <button
          onClick={() => setRightCollapsed((v) => !v)}
          className="mb-2 flex h-6 w-6 shrink-0 items-center justify-center self-start rounded-md text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]"
          title={rightCollapsed ? t.shell.expand : t.shell.collapse}
          aria-label={rightCollapsed ? t.shell.expandChat : t.shell.collapseChat}
          aria-expanded={!rightCollapsed}
        >
          {rightCollapsed ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        {rightCollapsed ? (
          <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" />
        ) : (
          <div className="flex min-h-0 flex-1">{right}</div>
        )}
      </aside>

      {/* Mobile drawer triggers */}
      <div className="absolute left-2 top-2 z-30 flex gap-1.5 md:hidden" data-keep-clear>
        <button
          aria-label={t.shell.openLeft}
          onClick={() => setMobileDrawer("left")}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/50 text-[var(--text-secondary)] backdrop-blur"
        >
          <History className="h-4 w-4" />
        </button>
      </div>
      <div className="drawer-trigger-right absolute right-2 top-2 z-30 flex gap-1.5 md:hidden" data-keep-clear>
        <button
          aria-label={unread ? `${t.shell.openChat} (${t.chat.unread})` : t.shell.openChat}
          onClick={() => setMobileDrawer("right")}
          className="relative flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/50 text-[var(--text-secondary)] backdrop-blur"
        >
          <MessageSquare className="h-4 w-4" />
          {unread && <span className="unread-dot" data-testid="chat-unread" aria-hidden />}
        </button>
      </div>

      {/* Mobile drawer overlay */}
      {mobileDrawer && (
        <div className="absolute inset-0 z-40 flex md:hidden">
          {mobileDrawer === "right" && <DocumentFlag name="chatting" />}
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileDrawer(null)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={mobileDrawer === "left" ? t.shell.leftPanel : t.shell.chatPanel}
            data-side={mobileDrawer}
            className={cn(
              "room-drawer relative flex h-full w-[84%] max-w-[340px] flex-col p-3 animate-in duration-200",
              mobileDrawer === "left" ? "slide-in-from-left" : "ml-auto slide-in-from-right"
            )}
          >
            {/* On the first heading's own line: a row to itself took 50px. */}
            <button
              aria-label={t.shell.closeSidebar}
              onClick={() => setMobileDrawer(null)}
              className="drawer-close absolute right-1.5 top-1.5 z-10 flex h-10 w-10 items-center justify-center"
            >
              <X className="h-4 w-4" />
            </button>
            <CloseDrawer.Provider value={() => setMobileDrawer(null)}>
              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
                {mobileDrawer === "left" ? left : right}
              </div>
            </CloseDrawer.Provider>
          </div>
        </div>
      )}
    </div>
  );
}
