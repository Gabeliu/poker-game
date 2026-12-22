"use client";

import type { Card } from "@/lib/types";
import { PlayingCard } from "./PlayingCard";

/** The deck sits upper right of the table; the viewer's cards are dealt
 * across the felt from there, in table-relative units. */
const DEAL_FROM = { x: "17cqw", y: "-46cqh" };

/** The viewer's own two hole cards — large, overlapping, tilted, closer to the viewer than the table. */
export function HoleCards({ cards, folded, instant, highlightCards, dark }: {
  cards: Card[];
  /** One of them is face down, even to the player holding it (Ghost's house
   * rule, lib/backRoom.ts), and turns over on the flop. */
  dark?: boolean;
  folded?: boolean;
  instant: boolean;
  highlightCards: Card[];
}) {
  if (!cards.length) return null;

  return (
    <div className="held-cards flex items-end justify-center" data-folded={folded}>
      {(dark && cards.length === 1 ? [cards[0], null] : cards).map((card, index) => (
        <PlayingCard
          key={index}
          card={card}
          size="xl"
          rotationDeg={index ? 9 : -9}
          instant={instant}
          dealFrom={DEAL_FROM}
          dealDelayMs={index * 195}
          className={card && highlightCards.some(c => c.rank === card.rank && c.suit === card.suit) ? "card-winning" : undefined}
        />
      ))}
    </div>
  );
}
