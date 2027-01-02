# Noirante — multiplayer Texas Hold'em

### 🃏 [**Play now → noirante.onrender.com**](https://noirante.onrender.com)

Just open the link, create a table, and share it with friends. No install, no account, no setup —
everything below is only for people who want to run or deploy their own copy.

A polished, real-time multiplayer Texas Hold'em poker web app. Create a private room, share a link,
and play with friends using virtual chips. No accounts, no real money — just a shareable room code
and a host who approves buy-ins.

Repo: [github.com/Gabeliu/poker-game](https://github.com/Gabeliu/poker-game)

> The live link runs on Render's free tier: it sleeps after 15 minutes with no table open (about a
> minute to wake on the next visit), and since state is in-memory, a restart closes any rooms in
> progress. See [Deploying](#deploying) for a free host that stays on.

## Features

- Private tables (up to 8 seats) with a shareable link; the host approves buy-ins and can top up
  or rebuy mid-hand (extra chips are queued and applied automatically at the start of the next hand)
- A buy-in sheet everyone at the table can open: totals and who's up or down, every buy-in with its
  time, your own chips hand by hand, and who would pay whom if everyone stopped now, in
  few payments, with a copy to paste into the group chat (it counts chips, never money)
- **What beats what:** tap the name of your hand by your stack, or open it from the settings, for
  every hand in order with yours marked
- **Tonight's paper:** the night so far as a front page (who's winning, the biggest pot, the best
  arm), to save or share as a picture
- No-limit hold'em with correct side pots, split pots, and odd-chip handling
- **Run it once / twice** when exactly two players are all-in: a 10-second decision (any "once",
  or no answer, means once), hole cards stay hidden until it's decided, then Run 1 is dealt and
  resolved completely before Run 2 is dealt at all
- Server-paced, staged all-in reveals (flop → turn → river) so everyone sees the same thing at the
  same time, including anyone who reconnects mid-reveal
- Net profit/loss shown for every player after each hand, with a per-run breakdown when a hand ran
  twice
- Switched browser or device mid-game? A player whose name is "taken" by their own old session can
  ask for the seat back; the host approves, or rejects with a reason the player is shown
- Survives backgrounded mobile tabs: the client resyncs on focus/visibility/reconnect using a
  state version so a stale snapshot can never overwrite a newer one
- Fits the window it's given: on a laptop-height screen, or when the action bar grows for the raise
  panel or a showdown summary, the whole table scales down as one piece instead of the seats
  piling onto each other
- Turn countdowns follow the server's clock, so they stay right after a reload, after a phone has
  been locked, and on a device whose own clock is wrong
- Keyboard shortcuts on your turn (F fold, C check/call, R raise) — bare keys only, so Ctrl+F or
  Ctrl+C never plays your hand for you
- Chat, per-player hand history and sounds
- The host runs the table from a player's name: ask someone to change seats (they can say no), put
  an AI player in any free one, or see somebody off. Anyone who's in a hand finishes it first, with
  a tag on their seat until then, and it can be taken back
- AI players for an empty table, and **the Back Room**: the eight Regulars one at a time, each with
  a house rule and a tell, then all of them at once, then the owner, who has no tell and has
  studied (see [The owner](#architecture)). Beat all ten and **the Kraken** comes up through the
  floor and talks it over with you: a tenth character nobody can get any other way. The title page,
  the Back Room and the character picker all say so, and the last two keep count. Once it's yours,
  "Open the hatch" in the Back Room plays the meeting again

## Stack

- **Next.js 16 (App Router) + TypeScript + Tailwind CSS + shadcn/ui**
- **Socket.IO** over a custom Node HTTP server (`server.ts`) for real-time state sync
- **Zustand** for client-side room state (hydrated entirely from server broadcasts)
- **Vitest** for engine/service unit tests, **Playwright** for multi-browser end-to-end tests
- No database — rooms are ephemeral, in-memory, single-process (see [Architecture](#architecture))

## Running it yourself (optional — most people should just play the live link above)

```bash
npm install
npm run dev      # custom server (Next.js + Socket.IO) at http://localhost:3000
```

Other scripts:

```bash
npm run build       # production build
npm run start        # run the production build
npm test             # unit tests (vitest)
npm run test:e2e      # end-to-end tests (playwright) — starts its own dev server
npm run lint          # eslint
```

**If you expose your local server publicly** (e.g. an ngrok/Cloudflare tunnel to show someone a
build before deploying), run it via `npm run build && npm run start`, not `npm run dev`. Dev mode's
hot-reload machinery expects to be reached at the same origin it was served from; behind a tunnel
domain its WebSocket handshake fails, the client bundle never finishes hydrating, and every button
silently does nothing (no console error beyond a failed HMR socket). The production build has none
of that and is what you want exposed either way.

## Art direction

The gameplay screen follows the title screen's print language ("Underground
Poker Club"): ink, cream paper, acid lime and a coral punch, cut into hard
angles with flat offset shadows instead of glows or gradients. The table is
an eight-sided printed board, seats are slanted name plates, actions get
comic stamps, and the gloved hand from the title screen deals on the loading
screen. All of it lives in `src/app/table-club.css`, loaded after the other
room stylesheets; it restyles but doesn't move anything the layout code
measures, so the table scaling, board fitting and phone layout work as before.

## Previewing table motion

Run `npm run dev` and open [Motion Studio](http://localhost:3000/motion).
Pick a scene to play it on the actual table. Use **Replay** to repeat the same
transition, or change the player, hand strength, and playback speed. **Flick**
is the live style. **Glide** is a comparison with a different flip axis,
flatter chip paths, and sliding labels. The preview respects system reduced
motion, uses sample views without joining a room, and returns 404 in production.

The table derives one-shot effects from successive room views in
`src/lib/tableMotion.ts`. Tune travel and impact timing in
`src/app/table-cues.css` and card and seat motion in `src/app/table-motion.css`.
Run `npx playwright test e2e/motion.spec.ts` against the development server
to check both variants and reduced motion.

## Deploying

The app needs a host that runs **one** persistent Node process with WebSocket support (not a
serverless/edge platform) — it's a stateful custom server, not a set of API routes. Tables live in
that process's memory, so:

- run exactly one instance (a second one would split players at the same table across servers);
- any restart, including a deploy, closes every open table — don't deploy during a game
  (`/healthz?tables` says how many tables have someone at them, and how many people that is).

`npm run build` also packs the server into one file (`scripts/build-server.mjs`), and
`npm run start` runs that. Pictures and sounds are kept by the browser for an hour before it asks
about them again (`next.config.mjs`), so new art can take a refresh to show up.

### Northflank (free, stays on)

[Northflank](https://northflank.com)'s free Sandbox runs services continuously with no sleeping,
which is what a live table needs. (It asks for a payment card before the first service.) The repo's [`Dockerfile`](./Dockerfile) is everything it needs:

1. Sign up at northflank.com and link your GitHub account.
2. Create a project, then **Create new → Service → Combined**.
3. Pick this repository and the `master` branch; under build options choose **Dockerfile**
   (path `/Dockerfile`, build context `/`).
4. Networking: port **3000**, protocol **HTTP**, **publicly exposed**.
5. Health check (optional, under Advanced): HTTP `GET /healthz` on port 3000.
6. Leave it at **1 instance** on the free compute plan and create the service.

It builds and gives you a public `https://….code.run` URL; every push to `master` redeploys.
The image was tested locally at that plan's size (0.2 vCPU / 512 MB): it starts in a few seconds
and uses about 120 MB with tables in play.

To try the image on your own machine: `docker build -t noirante . && docker run -p 3000:3000 noirante`.

### Render

A [`render.yaml`](./render.yaml) blueprint is included for [Render](https://render.com)
(**New + → Blueprint →** connect the repo **→ Apply**). Its free tier sleeps a service after 15
minutes without traffic and takes about a minute to wake, and sleeping wipes memory. To soften
that, while any table is open the server requests its own public URL every few minutes, so a
game survives a break where everyone's phone is locked; once the last table has been idle for six
hours it stops and the service is allowed to sleep. (On another host that sleeps, set
`KEEP_AWAKE_URL` to the site's address for the same behaviour.) The paid tier doesn't sleep.

`KEEP_AWAKE=always` keeps a free service awake with no tables open too. Render gives a workspace
750 free hours a month, which is one service running all the time: with a second one also awake,
the hours run out and every free service in the workspace stops until the next month.

### Moving to a new address

Done on 2026-12-24: from `felt-poker-qxjk.onrender.com` to `noirante.onrender.com`. The old service
only sends people on (`MOVED` in [`server.ts`](./server.ts)), and can be deleted once nobody uses
the old links. How it's done, for another time:

A Render service keeps the address it was made with, so a new name needs a new service:

1. In the [Render dashboard](https://dashboard.render.com): **New → Blueprint**, then **Connect**
   next to this repository. Branch `master`, **Blueprint Path** [`noirante.yaml`](./noirante.yaml).
2. Give it the old service's values (its **Environment** page) for `OWNER_KEY`, `CINDY_KEY`,
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, then **Deploy Blueprint**. The same
   Upstash database means the player log and the coat check carry on where they were.
3. Once it works, set `MOVED_TO` on the old service to the new address (`https://…`). From then on
   it only sends people there, old invite links included.

`noirante.yaml` is on the free plan, kept awake. For the paid one (no sleep, five times the CPU),
change the service's instance type in its settings; the address stays the same.

Browsers keep a player's Back Room progress, name, Regular and settings for one address only. The
old address packs them up and takes them along ([`src/lib/moving.ts`](./src/lib/moving.ts)), all but
passcodes, which are typed once more.

### Anywhere else

Any host that builds a Dockerfile works (Railway, Fly.io, a VPS). Without Docker:
`npm ci && npm run build`, then `npm run start`, with `PORT` set by the platform.

## Architecture

```
src/
  lib/            Shared types and the client<->server socket event contract
  server/
    engine/       Pure poker logic: deck, hand evaluator, betting, side pots,
                   the hand state machine. No I/O, fully unit tested.
    services/     Room/player/buy-in orchestration on top of the engine;
                   owns the in-memory room store.
    socket/       Socket.IO event handlers + broadcast, turn-timer and all-in
                   reveal-timer wiring.
  hooks/          useRoomStore — the client's single source of truth, fed by
                   the "room:state" socket event (never computed locally).
  components/poker/  All table UI: seats, cards, betting controls, host panel.
  app/            Landing page and the /table/[roomId] page.
server.ts         Custom server: wraps Next.js' request handler with a
                   Socket.IO server on the same HTTP listener.
```

**Server-authoritative by design.** The client never decides who wins a hand, what a legal bet
is, or who the host is — it only renders whatever `room:state` the server last broadcast, and
every socket event handler re-validates the action against the room state before applying it.

**Why in-memory, no database.** Rooms are private, ephemeral home-game tables with virtual chips —
there's no requirement for state to survive a server restart or to scale beyond one process. This
keeps the whole thing dependency-free to run locally. The one deliberate seam for scaling out
later is `src/server/services/roomStore.ts`: everything that would need to move to a shared store
(e.g. Redis + the Socket.IO Redis adapter) is isolated there.

**Reconnection.** Each player gets a random token (stored in `localStorage`, with a cookie copy
for browsers that refuse it, per room) on create/join. Refreshing the page re-sends that token; the server reattaches the new socket to the
existing seat instead of creating a duplicate player, and marks them `disconnected` (not removed)
if their socket drops without a reload — a turn timer auto-folds/checks for them if it's their
turn and they don't come back in time.

**Seat claims.** A token only lives in the browser that got it, so the same player arriving from a
different browser is a stranger whose own name is taken. They can open a seat claim by name; the
host answers it (any connected player can, if the claim is for the host's own seat and the host is
offline — otherwise a host who lost their browser could never return). Approval issues a fresh
token, retires the old ones, and signs the previous browser out; the seat itself is untouched.

**Premium characters:** a character with `premium` in `src/lib/characters.ts` is on show to
everyone in the picker and playable only by someone who has unlocked it. The server decides that
(`src/server/entitlements.ts`) as a player opens or joins a table, keeps the answer on their seat,
and refuses the character to anyone else; for a premium one, nothing a client sends counts. To add one: its entry and
art, its moves (`components/poker/abilities`), its entrance (`club/premiumEntrances.ts`) and its
sounds (`src/audio/music.ts`); TypeScript points out whatever is missing. To add a way of getting
one (a purchase, say): another source in `entitlements.ts`. Looks only, never an edge in play.

**The characters' drawings** are edited in `art/` and inked by `node scripts/ink-characters.mjs`,
which writes what the game shows (`public/characters`, and the title page's Ace). See "The
characters" in [DESIGN.md](DESIGN.md).

**Earned characters:** the Kraken is locked in the same way, but the key is beating everyone in the
Back Room (`beatEveryone` in `src/lib/backRoom.ts`; the characters are `EARNED_IDS`). Those wins are
kept on the player's own device and sent along when they sit down, so somebody handy with a browser
could claim them falsely. It's a look and nothing else, so that's as far as it goes. G-Money has it
without the ten games.

G-Money also has every game in the Back Room open from the start (`feature:back-room`, given the
same way). What's been beaten still has to be.

**Moving and removing players:** blinds, the button and the order of play all go by seat, so
nobody who has been dealt in moves or leaves until the hand is over. It's noted on their seat and
carried out before the next deal (`src/server/services/seatService.ts`).

**The owner (Tycoon), the last game in the Back Room,** works its play out instead of following a
personality (`src/server/ai/solver`). Before the flop it uses a strategy trained offline by
self-play (`blueprint.bin`, made by `scripts/train-blueprint.ts`). After it, each street is solved
at the table from both players' likely hands, using discounted counterfactual regret minimisation
in a worker thread, so nothing else waits. It leans slightly on the habits it has seen, never far.
It knows what a person in its chair would: its own cards, the board and the betting
(`tests/ai/fairness.test.ts` checks that changing anyone's hidden cards changes nothing). It isn't
a perfect strategy: there are only a few bet sizes, similar hands are grouped, and time is short.
No solver's code is used; it was written from the published methods
([DCFR](https://arxiv.org/abs/1809.04040),
[public chance sampling](https://webdocs.cs.ualberta.ca/~bowling/papers/12aamas-pcs.pdf),
[depth-limited solving](https://arxiv.org/abs/1805.08195)).

**The strategist** is the same solver advising one player, G-Money (`src/lib/assist.ts`,
`src/server/services/assistant.ts`): a tool for trying the game out. The server only answers a
proven G-Money. With only AI players at the table it's private to that seat. It leaves when a person
sits down, and with people at the table it only comes back under a "Practice" tag they can all see.
It's given that player's own view of the table and nothing else.

**GTO Academy** (`/academy`), for G-Money: hands against AI opponents, with a coach that grades every
decision and says why. Everyone can see it's there; the server only opens a table for someone with
the entitlement (`feature:academy` in `src/lib/entitlements.ts`), and it's always a table for one.

- *Where the numbers come from.* The coach (`src/server/ai/solver/coach.ts`) runs in the player's own
  browser, in a worker, so it costs the server nothing. After the flop with two left, the street is
  solved there and then with the bets that were really made; on the river every hand is counted and
  the answer is checked against a perfect opponent. With three or more left it's solved a street at a
  time, which is rougher (`crowd.ts`). Before the flop it goes by strategies worked out ahead of time
  by the same solver: `blueprint.bin` and `heads.bin` one against one, `book.bin` with three to eight
  in (`scripts/train-heads.ts`, `scripts/train-preflop.ts`).
- *What's exact and what isn't.* Pot odds, the chances of a hand getting better, and (one against one,
  on the turn and river) the share of the pot against a given range are counted out and marked
  "Exact". What the others hold, and what each move is worth, are estimates and marked so. Every
  worth has a margin, and nothing is called a mistake on less than it.
- *Grades* (`gradeOf` in `src/lib/academy.ts`) go by the chips given up against the best move, as a
  share of the pot. How the hand came out is never looked at, and the coach is never told what the
  others held. Doing something different because of how someone's been playing is a separate look
  ("against this player"), never mixed into the balanced answer.
- *Situations* (`src/server/academy/drills.bin`, from `scripts/make-drills.ts`) are hands the coach
  played against itself, kept where a natural-looking move goes wrong. The AI players in them hold
  what they'd really hold there.
- *The record* is kept apart from everything else, by the proven name, in Upstash when it's configured
  (`src/server/academy/record.ts`). Chips won there count for nothing anywhere.

After changing the preflop tree, train the book, then run `scripts/make-charts.ts` (the opening
charts on the Academy's wall) and `scripts/make-drills.ts`.

**Back Room tickets:** progress lives on the device. The coat check keeps a copy under a short code
("FOX-4821") that brings it to another one, in Upstash when it's configured and otherwise in memory
until the server restarts (`src/server/services/backRoomSaves.ts`).

## Testing

`E2E_URL=http://localhost:3101 npx playwright test` runs the browser tests against a server you
already have. `academy.spec`, `passcode.spec`, `premium.spec` and `strategist.spec` need `OWNER_KEY` and `CINDY_KEY` set for both the
server and the tests; the tests for special names without passcodes need a development server
without them.

- `tests/engine/*` — hand evaluator, side-pot math, and the full hand state machine (blinds,
  betting, all-ins, side pots, split pots, dealer rotation, busting, paced runouts, and
  run-it-once/twice including independent per-run evaluation).
- `tests/services/*` — room/buy-in lifecycle (including mid-hand rebuys), reconnection, min/max
  buy-in limits, host removal rules, idle-room reaping, and per-viewer hole-card visibility (a
  player sees their own cards, never an opponent's).
- `tests/lib/*` — the pure helpers behind the post-hand summary and result keys.
- `e2e/*.spec.ts` — real multi-browser-context Playwright flows: the full multiplayer lifecycle,
  net results, mid-hand rebuys, network-drop resync, host-leaving notification, run-it-twice
  (agree / disagree / timeout / sequential reveal), sound behavior, and layout checks at desktop
  and mobile sizes — including a full eight-seat table on a laptop-sized window, where no seat
  may overlap another, the board, or the edge of the table area.

- `tests/ai/*` — the AI players: legal play, what they may know, and the solver checked against
  hands with a known answer.

## Known limitations

- **Every room and invite link dies on restart.** State lives only in the running process's
  memory — no database. Redeploying (every `git push` to a connected host), the free-tier
  spin-down, or just restarting the process locally all wipe every room that existed before it.
  Any link copied before that moment will 404 with "Room not found" afterward; there's nothing
  wrong with the link itself, the room it pointed to is just gone. Create a fresh room (and
  re-share that new link) after any restart or deploy.
- Rooms that have had nobody connected for 6 hours are discarded to free memory.
- No persistent accounts; identity is a per-room browser token, not a login.
