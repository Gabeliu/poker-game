# The club: the game around the game

Poker is mostly waiting. You fold, and then you watch other people play for
a few minutes. The club gives that time a game of its own, run by the
Regulars, without touching the poker. Chips, cards, turns, timers, pots and
the hand engine never read any of it.

## What's in it

| Piece | Who | What happens |
|---|---|---|
| **Call it!** (Jinx runs the book) | Anyone not playing the hand: folded, sitting out, or just arrived | Call the next street **red or black** (the flop goes by its majority colour), and **who takes the pot**. Calls lock in and the table can see them. Right: +1★ for a colour, +2★ for the pot. Three right in a row: +2★ more. Pot calls close once a runout turns the cards face up. A call on a street that never comes is void, not wrong. |
| **The dare** | Everyone dealt in | Each hand, one Regular pins a dare to the wall, e.g. Riot's "Win a pot with 7-2" (+5★) or Zip's "Take a pot before the flop". A winner who did it gets the Rep, and the chat says so. |
| **Show your cards** | The winner of an uncontested pot | Turns their cards over for the table, as online rooms allow. A dare about hole cards only counts once the cards are shown. Nobody's cards are ever revealed for them. |
| **Rabbit hunt** | Anyone, once a hand | After a hand that ended before the river: the cards that would have come, dealt as ghosts into the empty board slots. They're peeked off the hand's own deck (burns included) without being taken. The next deal shuffles a new deck. |
| **Throws** | Anyone, at any seated player but themselves | Tap a picture for a tomato, rose, ice, fish or drink. It leaves the thrower's picture and lands on the target's, and a Regular pulls a face: a scowl for a tomato, fish or ice, a grin for a rose or a drink. Limited to one every 1.2 s and eight every 30 s per player. Each player can switch throws off in Sound & display settings. |
| **Rep ★** | Everyone | Earned only from calls and dares, kept for the night (it goes when the room does). Shown in the corner of each picture, with titles (New face, Regular, Card sharp, Rail legend, Club royalty) in "Tonight's Rep" in the side panel. A new title is announced in chat. |

## Where things go on screen

The table's rule still holds: nothing covers cards, the pot, stacks, bets,
names, timers or controls, and nothing takes a click meant for the game.

- **The dare ticket** is measured into place (`useWallSpot` in
  `ClubPanels.tsx`). It tries the wall's corners and the top, first at full
  size, then compact, then as just the Regular's face and prize. It takes
  the first spot that keeps 6px clear of every seat, card, bet, the board,
  the pot and anything marked `data-keep-clear`, and hides if none does. It
  measures again on every room update and resize.
- **Throws, Rep pops and the Rep badge** stay inside the picture's own
  square (`.avatar-fx`, clipped). Each one ends by itself.
- **Call it!** lives in the dock where "Waiting for…" was, so it is never
  over the table.

## Code

- `src/lib/club.ts`: shared types and rules (dares, items, titles, what
  hole cards fit a dare).
- `src/server/services/clubService.ts`: the server side. `settleClub`
  runs before every broadcast (`broadcastRoomState`) and catches the club up
  with whatever the hand just did. It is idempotent.
- Events: `club:call`, `club:throw`, `club:show`, `club:rabbit`
  (`src/lib/events.ts`, handled in `handlers.ts`).
- `src/components/poker/club/`: `ClubPanels.tsx` (Call it!, the dare
  ticket, Show, Rabbit hunt, Tonight's Rep), `AvatarFx.tsx` (throws, Rep,
  the throw menu, sounds), `ClubArt.tsx` (the items).
- `src/app/table-fun.css`: all of the club's styles.
- Sounds (`club-*`, `throw-*`) are synthesized like the rest
  (`src/audio/sounds.ts`). There are no files to license.
- Tests: `tests/services/club.test.ts`, `e2e/club.spec.ts`.
