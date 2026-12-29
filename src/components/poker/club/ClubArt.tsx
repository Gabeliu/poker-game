import type { ThrowItem } from "@/lib/club";

/** The club's props, drawn like the rest of the room: flat colour, heavy
 * ink, one highlight. All on a 48×48 box. */

const INK = "#0b1012";

function Tomato() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M24 13C11 13 5 21 5 29c0 9 8 15 19 15s19-6 19-15c0-8-6-16-19-16Z" fill="#ff493b" stroke={INK} strokeWidth="3" />
      <path d="M11 30c0 6 5 10 12 10" fill="none" stroke="#b81f17" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 21c2-3 5-4 8-4" fill="none" stroke="#ffd2c7" strokeWidth="3" strokeLinecap="round" />
      <path d="M24 15 18 9l6 2 2-7 3 7 7-2-6 6 5 3-7 0-2 5-2-5-7 1Z" fill="#62d26f" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

function Splat() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path
        d="M24 6c3 0 3 7 6 7s5-6 8-3-3 7 0 9 9-1 9 3-7 3-7 6 5 8 2 10-6-4-9-2-1 9-6 9-3-7-6-7-6 6-9 3 4-7 1-9-9 0-9-4 7-3 6-6-6-6-3-9 7 2 9-1-1-9 4-9Z"
        fill="#ff493b" stroke={INK} strokeWidth="2.5" strokeLinejoin="round"
      />
      <path d="M18 20c2-2 5-2 7-1" fill="none" stroke="#ffd2c7" strokeWidth="2.5" strokeLinecap="round" />
      <g fill="#fff1a8" stroke={INK} strokeWidth="1.2">
        <ellipse cx="22" cy="27" rx="2" ry="1.4" />
        <ellipse cx="28" cy="23" rx="2" ry="1.4" />
        <ellipse cx="27" cy="31" rx="2" ry="1.4" />
      </g>
    </svg>
  );
}

function Rose() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M25 24c-1 8-4 15-9 21" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M25 24c-1 8-4 15-9 21" fill="none" stroke="#3fb35a" strokeWidth="3" strokeLinecap="round" />
      <path d="M21 36c-6-1-9 1-11-3 5-2 9-1 11 3Z" fill="#62d26f" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M24 4c-9 0-14 6-13 13 1 6 6 9 13 9s13-3 13-10c0-7-5-12-13-12Z" fill="#e8264f" stroke={INK} strokeWidth="3" />
      <path d="M17 14c1-4 5-6 8-5 4 1 5 5 3 8-2 2-5 2-6 0-1-1 0-3 2-3" fill="none" stroke="#8c0f2c" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M14 18c1 3 4 5 8 5" fill="none" stroke="#ff8aa2" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function Ice() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M8 16 25 8l16 8v18L25 43 8 34Z" fill="#bdf3ff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M8 16l17 8 16-8M25 24v19" fill="none" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M25 24 41 16v18L25 43Z" fill="#7fd6ec" />
      <path d="M25 24 41 16v18L25 43" fill="none" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M13 21v8M18 23v4" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function Fish() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M36 24 46 14v20Z" fill="#ff8a2a" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M4 24c5-9 14-13 22-12 6 1 10 6 12 12-2 6-6 11-12 12-8 1-17-3-22-12Z" fill="#7fe3ef" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M17 15c3 4 3 14 0 18" fill="none" stroke="#2fa6b8" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="11" cy="22" r="3" fill="#fff" stroke={INK} strokeWidth="2" />
      <circle cx="11" cy="22" r="1.2" fill={INK} />
      <path d="M5 27c2 1 4 1 5 0" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <path d="M24 17c3 0 6 2 7 4" fill="none" stroke="#e8fdff" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function Drink() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M10 10h28l-3 32H13Z" fill="#e8f6f2" fillOpacity=".55" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M12 22h24l-2 18H14Z" fill="#ffb347" />
      <rect x="16" y="17" width="9" height="9" rx="2" transform="rotate(-12 20 21)" fill="#e9fbff" stroke={INK} strokeWidth="2" />
      <path d="M12 22h24" stroke={INK} strokeWidth="2.5" />
      <path d="M10 10h28l-3 32H13Z" fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M31 14l-1 10" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** G-Money's: a fat roll of bills with a gold band. */
function Cash() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M6 18 30 8l12 18-24 12Z" fill="#4fae5c" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M6 24 30 14l12 18-24 12Z" fill="#6fcf6a" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M12 26l16-7M18 36l16-7" stroke="#2f7d3a" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="24" cy="29" rx="5" ry="4" transform="rotate(-24 24 29)" fill="#c8f5c1" stroke={INK} strokeWidth="2" />
      <path d="M24.6 26.4c-1.6-.6-3 .1-2.8 1.2.2 1.2 2.6.9 2.8 2.1.2 1.1-1.4 1.7-3 1M23.4 25.2l.9 6.6" fill="none" stroke="#2f7d3a" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M20 21 26 33" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <path d="M20 21 26 33" stroke="#ffd23f" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Five notched petals round a heart, centred on 0,0 and about 38 across. */
function Flower({ petal, heart }: { petal: string; heart: string }) {
  return (
    <>
      {[0, 72, 144, 216, 288].map((a) => (
        <path key={a} transform={`rotate(${a})`} d="M0 0C-10-4-12-15-5-18.5C-3-19.4-1-18 0-16C1-18 3-19.4 5-18.5C12-15 10-4 0 0Z" fill={petal} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      ))}
      <circle r="4.6" fill={heart} stroke={INK} strokeWidth="2" />
    </>
  );
}

/** Cindy's: a sprig of peach blossom. */
function Petals() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path d="M5 44C14 41 19 34 22 27C25 20 33 13 43 9" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <path d="M5 44C14 41 19 34 22 27C25 20 33 13 43 9" fill="none" stroke="#8a5a44" strokeWidth="3" strokeLinecap="round" />
      <path d="M17 36C10 37 6 33 5 27C12 26 17 29 17 36Z" fill="#8fe0a8" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="43" cy="8" r="3.6" fill="#ff7fb8" stroke={INK} strokeWidth="2.2" />
      <g transform="translate(18 17) scale(.72) rotate(-14)"><Flower petal="#ffe3ee" heart="#ffbf5e" /></g>
      <g transform="translate(32 28) scale(.84) rotate(12)"><Flower petal="#ff9ecb" heart="#ffe27a" /></g>
    </svg>
  );
}

const ITEMS: Record<ThrowItem, () => React.JSX.Element> = { tomato: Tomato, rose: Rose, ice: Ice, fish: Fish, drink: Drink, cash: Cash, petals: Petals };

export function ThrowItemArt({ item }: { item: ThrowItem }) {
  const Art = ITEMS[item];
  return <Art />;
}

export function SplatArt() {
  return <Splat />;
}

/** One loose bill, for a shower of them. */
export function BillArt() {
  return (
    <svg viewBox="0 0 36 20" aria-hidden>
      <rect x="1.5" y="1.5" width="33" height="17" rx="2" fill="#6fcf6a" stroke={INK} strokeWidth="2" />
      <ellipse cx="18" cy="10" rx="4.5" ry="5" fill="#c8f5c1" stroke={INK} strokeWidth="1.5" />
      <path d="M19.2 7.6c-1.4-.6-2.8 0-2.6 1 .2 1.1 2.4.8 2.6 1.9.2 1-1.3 1.5-2.8.9M18 6.5v7" fill="none" stroke="#2f7d3a" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M5 5v10M31 5v10" stroke="#2f7d3a" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** A gold coin, edge-on or face-on. */
export function CoinArt() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden>
      <circle cx="10" cy="10" r="8.5" fill="#ffd23f" stroke={INK} strokeWidth="2" />
      <circle cx="10" cy="10" r="5.2" fill="none" stroke="#c98a12" strokeWidth="1.6" />
      <path d="M7.4 6.8c1.6-1 3.8-.6 3.6.6" fill="none" stroke="#fff6c4" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** One peach blossom, face on. */
export function BlossomArt({ petal = "#ffb7d5" }: { petal?: string }) {
  return (
    <svg viewBox="-21 -21 42 42" aria-hidden>
      <Flower petal={petal} heart="#ffe27a" />
    </svg>
  );
}

/** The flame on whoever keeps winning. */
export function FlameArt() {
  return (
    <svg viewBox="0 0 24 28" aria-hidden>
      <path d="M12 1.5c1 5 8.5 8 8.5 15.5a8.5 9.5 0 0 1-17 0c0-4 2-6 3-8.5 1 1 1.5 2.3 1.7 3.5C10.5 9.5 12 6 12 1.5Z" fill="var(--flame, #ff7a1a)" stroke="#0c1113" strokeWidth="2" strokeLinejoin="round" />
      <path className="flame-core" d="M12.3 11c.6 3 4 4.6 4 8.2a4.3 4.8 0 0 1-8.6 0c0-2 1-3 1.6-4.2.6.6.9 1.1 1.1 1.8.9-1.2 1.9-3.2 1.9-5.8Z" fill="var(--flame-core, #ffd23f)" />
    </svg>
  );
}
