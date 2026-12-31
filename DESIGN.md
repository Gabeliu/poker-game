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
