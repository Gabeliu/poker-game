# Noirante: how it looks and reads

A poker night drawn as a comic. The characters carry the personality; the
interface around them stays flat, quiet and quick to read. The cards, the pot,
the stacks and whose turn it is always win.

## Colour

| Name | Value | For |
|---|---|---|
| Ink | `#0c1113` | Pages, panels, text on paper and lime |
| Paper | `#fff5de` | Text, name plates, neutral keys |
| Lime | `#c4f450` | The one main action, whose turn it is, winning |
| Coral | `#ff493b` | Folding, refusing, urgency |
| Gold | `#f5bf3f` | G-Money, the Academy and the strategist, nothing else |
| Tile | `#1f282b` (`--tile`) | Secondary keys, without an outline |
| Muted text | `#b8b3a2` | Never fainter than this on ink |
| A loss | `#ff978d` | Negative numbers |

Each character has a colour of their own, used as the offset under a plate, a
backdrop or a line. It isn't used for text on ink without lightening it.

Fills are flat. Gradients belong to the art, not to buttons or panels. The two
exceptions are G-Money's gold name and Cindy's silk.

## Type

- `--font-poster`: Archivo, black, with a black Chinese face behind it. Titles,
  keys, names of things. Italic on flat elements; upright on anything already
  slanted, so it never leans twice.
  Cut to one weight and one width (semi-condensed): Safari's canvas ignores an
  adjustable width, and names are fitted by measuring them there.
- `--font-name`: what players type as their own name.
- Geist: everything that's read as a sentence, and every number in a table.
- Geist Mono: room codes only.

The Chinese face holds only the characters the game uses. After changing any
Chinese text run `python scripts/build-fonts.py <folder with the originals>`;
`tests/lib/fonts.test.ts` fails when a character is missing.

Nothing smaller than 11px in a panel, or 10px for Chinese anywhere. Text boxes
are 16px or more on touch screens, or an iPhone zooms in.

## Shape and layout

- Slanted plates (`--skew: -9deg`), square corners, hard offset shadows. No
  soft glows, no rounded cards.
- One box at a time: what's inside a panel is divided by a thin line
  (`1px solid #fff5de24`), not put in another box.
- No small caps line over a heading, no coloured bar down one side, no numbers
  that count nothing ("01 / 08").
- One lime key per view.
- Whole names, always. Numbers of seven figures or more are shortened (5M).

While a hand is being played the room around the table goes darker, so the
cards, the pot and whose turn it is stand out (`data-hand` on the stage).
- The table holds still. It fills what the controls leave it, so the controls
  keep one height for the whole hand: your turn, waiting and out of it. Only the
  raise tray and the results may take more.

## The characters

Pen and ink. Lines swell on the shadow side and thin towards the light (which
comes from the top left), end in points, and never run at one even width.
Shade is hatching cut with the pen, not an even screen of dots; a sparkle is two or three
flicks, never the stock four-pointed star. No two stand alike: each has a
pose, a silhouette and something to hold of its own.

Drawings stop at the bottom of their box, so they're always stood on an edge
(of the window, a banner, a table). Nothing else is cut off: an arm that
leaves the box looks like a mistake.

Edit the plain drawings in `art/`, then run `node scripts/ink-characters.mjs`
(a name or two after it does only those; `title` is the Ace on the title page).
It writes `public/characters` and `hero/aceTitleInk.ts`; those are never
edited by hand.

## Motion

150 to 250 ms, and only to say what changed. The bounce belongs to characters,
stamps and chips; panels don't bounce. Play never waits for an effect, effects
never cover cards, bets, names, timers or keys, and all of it respects reduced
motion.

## Sizes to check

390x664, 375x553, 320x568, 430x800 upright; 844x390, 844x340
(browser bars showing), 667x331 and 640x312 sideways;
820x1180; 1280x620, 1440x900, 1920x1080. In both languages, with eight seats
taken, with somebody all in, and after a hand.

## Words

Short, spoken, in character. English and Chinese are written separately; the
Chinese glossary (带入, 补码, 发两次 and so on) is at the top of
`src/lib/i18n/zh.tsx`.
