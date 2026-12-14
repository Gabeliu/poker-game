import type { Card } from "@/lib/types";

// Slightly pinched shapes cut from the same silhouette as the table's spade.
const PIP = {
  clubs: "M28 27C14 9 32 1 40 1C56 1 61 17 52 27C81 18 87 69 49 59L44 55Q44 68 56 76H24Q36 68 36 55L31 59C-7 69 -1 18 28 27Z",
  spades: "M40 1C49 13 76 24 76 44C76 63 55 69 44 55Q45 69 56 77H24Q35 69 36 55C25 69 4 63 4 44C4 24 31 13 40 1Z",
  hearts: "M40 19C21 -12 -7 15 6 39Q12 51 40 76Q68 51 74 39C87 15 59 -12 40 19Z",
  diamonds: "M40 0Q53 22 72 40Q53 58 40 80Q27 58 8 40Q27 22 40 0Z",
};

export function CardArt({ card }: { card: Card }) {
  const court = ["K", "Q", "J"].includes(card.rank);
  return (
    <svg className="card-art" data-court={court} viewBox="0 0 80 80" aria-hidden="true">
      <path fill="currentColor" d={PIP[card.suit]} />
      {court ? (
        <g stroke="#18252b" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
          <path fill="#fff5d8" d="M19 29Q40 18 61 29L59 50Q53 67 40 67Q27 67 21 50Z" />
          <path d="M31 38v5m18 -5v5" strokeWidth="5" />
          {card.rank === "K" ? (
            <path fill="#18252b" d="M40 49C51 45 50 57 62 51Q53 65 40 55Q27 65 18 51C30 57 29 45 40 49Z"/>
          ) : <path d="M35 52q5 5 10 0" fill="none" />}
          {card.rank === "J" ? (
            <path fill="#82dac5" d="M17 31Q10 9 28 14Q50 1 66 17L61 27Z" />
          ) : (
            <path fill={card.rank === "Q" ? "#ffb3b9" : "#cdf371"} d="M19 30 12 6 30 17 40 2 50 17 68 6 61 30Z" />
          )}
          <path stroke="none" fill="currentColor" d="M40 15 44 21 40 26 36 21Z" />
        </g>
      ) : (
        <path fill="#fffbed" opacity=".42" d={card.suit === "diamonds" ? "M21 41 39 15 29 39Z" : card.suit === "hearts" ? "M12 32Q10 11 27 16Q17 20 12 32" : "M12 46Q11 33 26 29Q16 37 12 46"} />
      )}
    </svg>
  );
}
