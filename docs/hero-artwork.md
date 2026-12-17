# Felt Poker title screen

The title screen is a single poster with three arrangements. Wide displays put the menu beside Ace. Portrait displays put Ace above the menu, and short landscape displays have their own sizing.

Ace, the crow Regular, hosts the screen. He is drawn live as SVG, not as an image:

- His eye and head follow the pointer, and he blinks.
- He answers a poke with a line in a speech balloon. Five quick pokes set off his spade storm.
- He holds the ace of spades in a pinch: his fingers are behind the card and his thumb is in front. A "Click me!" sticker on the card reads "Tap me!" on touch screens.
- Pressing the card starts Find the Ace, a three-card shell game. Each win makes the next round faster. The best streak is kept in the browser.

| Asset | Use |
| --- | --- |
| `src/components/poker/hero/aceTitleArt.ts` | Generated SVG layers for Ace and the card faces. Do not hand-edit; regenerate from the Regulars art generator. |
| `public/hero/wordmark.svg` | Original two-line lettering shared by the menu, join screen and desktop table header |
| `public/hero/disc.svg` | Single tilted chip with edge inserts, used at two depths |
| `public/hero/ink.svg` | A small, repeating print texture |
| `public/hero/card-back.svg` | The card back used by the loading screen's shuffle |
| `public/characters/ace/head.svg`, `head-win.svg` | Ace's bust on the loading screen, with his grin as each shuffle lands |
| `public/characters/ace/skill.svg` | Ace flicking his card in the swipe into a room |

## Registration and motion

Ace's art box is 800 × 760. He is drawn facing right and mirrored by the page. The held card's centre, angle and scale come from `ACE_HELD`. The invisible button over the card and the storm's origin are both placed from it, so they follow when the grip changes.

`HeroStage.tsx` uses spring motion values for cursor travel and Web Animations for the chip tosses. `AceHost.tsx` runs Ace and the mini-game. The wordmark and controls remain fixed while aiming. The title screen uses the same sound settings as the game. A swipe on the persistent layout accompanies client navigation to the room. It never holds up a socket request or captures a pointer.

Title-screen `@keyframes` names start with `title-`. The stylesheet can stay loaded after moving to a table, and a shared name would replace a table animation.

## Checks

Run `npx playwright test e2e/titleAce.spec.ts e2e/opening.spec.ts e2e/polish.spec.ts` with the game server available. Inspect 320 × 568, 390 × 844, 844 × 390, 768 × 1024, 1024 × 768 and a desktop viewport. Poke Ace, play a few rounds of Find the Ace, tap both chips, reopen each dialog with the keyboard, paste a full invite URL and return to the menu after leaving a table. Repeat with reduced motion enabled.
