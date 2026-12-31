"use client";

import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { HandRank } from "@/lib/madeHand";
import type { Card, Rank, Suit } from "@/lib/types";
import { PlayingCard } from "./PlayingCard";

/** Every kind of hand, best first, with one to look at. The first `made`
 * cards are the hand; the rest only fill it up to five. */
const HANDS: { id: HandRank; made: number; cards: [Rank, Suit][] }[] = [
  { id: "royal", made: 5, cards: [["A", "spades"], ["K", "spades"], ["Q", "spades"], ["J", "spades"], ["10", "spades"]] },
  { id: "straightFlush", made: 5, cards: [["9", "hearts"], ["8", "hearts"], ["7", "hearts"], ["6", "hearts"], ["5", "hearts"]] },
  { id: "quads", made: 4, cards: [["Q", "spades"], ["Q", "hearts"], ["Q", "clubs"], ["Q", "diamonds"], ["4", "clubs"]] },
  { id: "fullHouse", made: 5, cards: [["K", "spades"], ["K", "hearts"], ["K", "clubs"], ["7", "diamonds"], ["7", "spades"]] },
  { id: "flush", made: 5, cards: [["A", "diamonds"], ["J", "diamonds"], ["8", "diamonds"], ["5", "diamonds"], ["2", "diamonds"]] },
  { id: "straight", made: 5, cards: [["10", "clubs"], ["9", "hearts"], ["8", "spades"], ["7", "diamonds"], ["6", "clubs"]] },
  { id: "trips", made: 3, cards: [["8", "spades"], ["8", "hearts"], ["8", "clubs"], ["K", "diamonds"], ["3", "spades"]] },
  { id: "twoPair", made: 4, cards: [["A", "hearts"], ["A", "clubs"], ["6", "spades"], ["6", "diamonds"], ["Q", "clubs"]] },
  { id: "pair", made: 2, cards: [["J", "spades"], ["J", "diamonds"], ["9", "clubs"], ["5", "hearts"], ["2", "spades"]] },
  { id: "high", made: 1, cards: [["A", "clubs"], ["Q", "diamonds"], ["9", "spades"], ["6", "hearts"], ["3", "clubs"]] },
];

/** The one they've got, scrolled to: on a phone the list is taller than the screen. */
const intoView = (row: HTMLElement | null) => row?.scrollIntoView({ block: "nearest" });

/** The list itself. `now`: what this player has, marked on it. */
export function HandRanks({ now = null }: { now?: HandRank | null }) {
  const words = useT().ranks;
  return (
    <>
    <ol className="hand-ranks" data-testid="hand-ranks">
      {HANDS.map(({ id, made, cards }) => (
        <li key={id} ref={now === id ? intoView : undefined} aria-current={now === id || undefined} data-rank={id}>
          <span>
            <strong>{words.names[id]}{now === id && <em>{words.yours}</em>}</strong>
            <small>{words.lines[id]}</small>
          </span>
          <span className="hand-ranks-cards" aria-hidden>
            {cards.map(([rank, suit], i) => {
              const card: Card = { rank, suit };
              return <PlayingCard key={rank + suit} card={card} size="xs" instant className={i < made ? undefined : "is-kicker"} />;
            })}
          </span>
        </li>
      ))}
    </ol>
    <p className="hand-ranks-foot">{words.foot}</p>
    </>
  );
}

/** What beats what, from anything that opens it. */
export function HandGuide({ now, children }: { now?: HandRank | null; children: ReactNode }) {
  const words = useT().ranks;
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="hand-guide sm:max-w-md" data-testid="hand-guide">
        <DialogTitle>{words.title}</DialogTitle>
        <DialogDescription>{words.intro}</DialogDescription>
        <HandRanks now={now} />
      </DialogContent>
    </Dialog>
  );
}
