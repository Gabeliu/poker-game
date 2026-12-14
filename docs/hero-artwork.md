# Felt Poker title screen

The title screen is a single poster with three arrangements. Wide displays put the menu beside the illustration. Portrait displays put a torn strip in front of the wrist and keep the buttons below the card. Short landscape displays have their own menu sizing.

| Asset in `public/hero/` | Use |
| --- | --- |
| `wordmark.svg` | Original two-line lettering shared by the menu, join screen and desktop table header |
| `hand-ace.webp` | Original transparent square illustration, also used in the swipe into the lobby |
| `disc.svg` | Single tilted chip with edge inserts, used at two depths |
| `ink.svg` | A small, repeating print texture |

## Registration and motion

The card and glove share one square coordinate system. Keep the entire transparent margin of the original image. The masks in `src/app/landing-hero.css` trace its outline. If the illustration moves within the canvas, adjust both clips, the pivot and the invisible button over the ace together. Check the finger at both extremes of cursor travel.

`HeroStage.tsx` uses spring motion values for cursor travel and Web Animations for replayable flicks and tosses. The wordmark and controls remain fixed while aiming. The title screen uses the same sound settings as the game. A swipe on the persistent layout accompanies client navigation to the room. It never holds up a socket request or captures a pointer.

## Checks

Run `npx playwright test e2e/opening.spec.ts e2e/polish.spec.ts` with the game server available. Inspect 320 × 568, 390 × 844, 844 × 390, 768 × 1024 and a desktop viewport. Try tapping the card and both chips, reopening each dialog with the keyboard, pasting a full invite URL and returning to the menu after leaving a table. Repeat with reduced motion enabled.
