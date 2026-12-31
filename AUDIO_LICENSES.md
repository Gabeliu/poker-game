# Audio licences

Every third-party sound in the game is listed here with its source, its licence and the credit it needs. If a file isn't listed here, it shouldn't be in the repo.

The game still works without any of these files. A missing or broken file is skipped and that part of the game stays silent.

## Music: `public/audio/music/` (not in Git)

**Status: approved by the owner after a listening review (2026-12-15). Origami was dropped.**

**These files are never committed.** `public/audio/music/` is in `.gitignore`. `scripts/fetch-music.mjs` downloads each track from the composer's own site before `npm run dev` and `npm run build`, so Render and Docker builds fetch them too. If a download fails, the build carries on and the game plays without that track.

| File | Track | Artist | Plays on | Licence | Source |
|---|---|---|---|---|---|
| `solecism.mp3` | Solecism | Scott Buckley | The table | CC BY 4.0 | https://www.scottbuckley.com.au/library/wp-content/uploads/2020/11/sb_solecism.mp3 |
| `sunday-smooth.mp3` | Sunday Smooth | Scott Buckley | The title screen | CC BY 4.0 | https://www.scottbuckley.com.au/wp-content/uploads/sb_sundaysmooth.mp3 |

Each place has its own song, so players can tell the title screen from the table (2026-12-18). Sunday Smooth is the brighter, quicker one (about 80 bpm). Solecism is darker and slower (about 63 bpm). The character picker can play either.

- **Licence.** The library says its MP3 downloads are "made available under the Creative Commons 'Attribution 4.0 International' (CC BY 4.0) License (unless stated otherwise)" (https://www.scottbuckley.com.au/library/using-this-music/).
- **Games are covered.** On the licensing table, "Software, games, apps" and "Online Multimedia (… Website Background Music …)" are both ticked for free use under CC BY with credit (https://www.scottbuckley.com.au/library/licensing/, read 2026-12-15).
- **Required credit.** The wording is "[Track Title] by Scott Buckley – released under CC-BY 4.0. www.scottbuckley.com.au". The game shows it in two places:
  - **Sound settings → Music & sound credits** lists every track.
  - **Now playing** names the current track, also in Sound settings.
- **Changes made.** None. The files are served exactly as downloaded.
- **Restrictions.**
  - The music can't be resold on its own.
  - It can't be sent to music distribution services, streaming platforms or online stores.
  - It can't be submitted to audio fingerprinting services such as YouTube Content ID.
- **Content ID.**
  - Scott Buckley runs a "Smart Content ID" system. It checks YouTube video descriptions for a credit and claims videos that have none.
  - Anyone posting gameplay with this music should put the credit line above in the video description.
  - Claims come from "We Are Era Music BV". A claim from Sentric Music Publishing is, in Scott Buckley's own words, a false claim.
- **Why the files aren't in Git.** The site doesn't say whether raw MP3s in a public repository count as "redistribution". To be safe, the repository holds only the download links.

### Alternatives found but not used

These were found but not used. Automated downloads from ccMixter are blocked, so each would need a manual download and a listen first. All are CC BY 3.0 and would need a credit.

| Track | Artist | Page |
|---|---|---|
| Winter Fusion (Instrumental) | tobias_weber | https://ccmixter.org/files/tobias_weber/57029 |
| Toronto Is My Beat | Whitewolf225 | https://ccmixter.org/files/Whitewolf225/60181 |
| Trillium Line | admiralbob77 | https://ccmixter.org/files/admiralbob77/60919 |
| Admiral funk | sparky | https://ccmixter.org/files/sparky/64447 |

Ovani Sound's paid packs are an optional upgrade, pending the owner's approval. Ovani files must **never** be committed to this public repo.

## Character stingers: `public/audio/stingers/`

`ace-*.mp3`, `shark-*.mp3`, `riot-*.mp3`, `zip-*.mp3`, `jinx-*.mp3`, `ghost-*.mp3`, `monarch-*.mp3`, `gremlin-*.mp3`, `tycoon-*.mp3`, `kraken-*.mp3` and `confirm.mp3` are **original** short phrases written for this game. Most are played on recordings of real instruments:

- Ace on electric bass;
- Shark on tenor saxophone;
- Riot on drums alone (the toms are the one recorded floor tom, retuned);
- Zip on electric guitar: muted chicken-scratch strokes (the library's own muted-string recordings) and ninth chords built from single notes, strummed upward, through a light soft-clip "amp" in the renderer;
- drums underneath.

Jinx's, Ghost's, Monarch's and Gremlin's are synthesised from scratch in the same renderer (Web Audio oscillators and filtered noise; no samples, no presets):

- Jinx: a clavinet-like pulse through a swept band-pass "wah", a two-voice FM electric piano detuned apart, paper-tick card riffles and a pitch-swept tongue "thwip", over the same CC0 kick, cross-stick and hats;
- Ghost: a celesta-like struck sine, a bowed-vibraphone swell with tremolo, filtered-noise breath and a soft FM electric piano, with no drums at all;
- Monarch: a felt-damped upright piano (a few slightly stretched partials under a closing low-pass, with a soft hammer thump), plucked-saw pizzicato strings, a wooden chess-piece knock and a chess clock's tick and plunger, with one kick under the checkmate;
- Gremlin: the same FM electric piano through a stair-step waveshaper ("bit-crushed"), swept-noise claw scratches, pitched stitch pops and a wobbling marker squeak, over the CC0 kick, snare (and its ghost notes) and crash.

Tycoon's (the premium character's four phrases and the longer entrance) are synthesised from scratch too, sample by sample in plain JavaScript, with no samples and no presets: a guzheng as a plucked-string model (Karplus-Strong, with a body and left-hand bends), war drums and a wooden rim, a gong of detuned partials, detuned-saw horns, small gold bells, a formant "roar", and filtered-noise cracks, splinters and doors.

The Kraken's four phrases are synthesised from scratch as well, sample by sample in Python, with no samples and no presets: a pipe organ (ranks of slightly detuned sine partials with a breath of filtered noise as each pipe speaks), a low thud, filtered-noise splashes and pitch-swept bubbles, in a generated stone-room reverb.

The notes were sequenced and mixed offline in Chrome's `OfflineAudioContext`, with a light compressor and a small generated room reverb, then encoded to 128 kbps MP3. Each skill, all-in and win phrase is written to its move (1.8, 2.9 and 4.0 seconds on screen): the opening hits land with the move, a quieter groove or held note carries the hold, and a closing hit lands just before the panel leaves (for a win, half a second before). The last notes then ring out for a second or two; nothing is cut off.

They don't quote or imitate any existing melody or drum part. The pitched phrases are short minor-pentatonic figures in E; Riot's are short tom fills into a crash; Jinx's are stumbling D minor seventh and ninth stabs; Ghost's are slow E major ninth chords under a falling celesta line; Monarch's are plain G minor chords after a knight-shaped pizzicato figure; Gremlin's are F seventh (sharp nine) stabs; Tycoon's are D major pentatonic runs and open chords, and the Kraken's are C minor organ chords, a creeping chromatic figure and a lurching jig that turns to C major on its last chord, all written for these moves. The win phrases use the same instruments and keys: a walking bass line that slides down for Ace's bow and walks back up into E; a sax note for each chip on Shark's stack, rising through the scale; a straight party beat for Riot; a galloping ninth-chord vamp for Zip; a rising stab on each of Jinx's jokers; three filtered-noise hushes for Ghost; rising ticks and a G minor chord turning to G major for Monarch; and marker squeaks, stitch-pop chips and a bit-crushed cackle for Gremlin.

| Instrument | Library | Licence | Source |
|---|---|---|---|
| Electric bass | Swagbass, Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/karoryfer.swagbass |
| Drums (kick, snare, toms, hats, crash) | Virtuosity Drums, Versilian Studios & Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/virtuosity_drums |
| Tenor saxophone | Versilian Community Sample Library (VCSL) | CC0 1.0 | https://github.com/sgossner/VCSL |
| Electric guitar | Emilyguitar, Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/karoryfer.emilyguitar |

CC0 needs no credit, but the game credits these libraries in Sound settings anyway.

The MP3 encoder used offline, lamejs (LGPL-3.0), isn't shipped with the game.

## The owner's music and scenes: `public/audio/boss/`

`the-owners-table.mp3` and `the-second-case.mp3` (the two pieces played in Tycoon's own Back Room game), and `second-case.mp3`, `deed.mp3` and `doors-shut.mp3` (its three scenes), are **original** and written for this game, so they can live in this repository. They're made by the same instruments as Tycoon's phrases above: synthesised sample by sample in plain JavaScript, with no samples and no presets.

Both pieces are in B minor pentatonic, the relative minor of Tycoon's phrases, on one eight-bar motif: "The Owner's Table" at 84 beats a minute, and "The Second Case" at 104 with war drums and horns. They don't quote or imitate any existing melody.

## Other game sounds

The game's other sound effects are synthesised in code by `src/audio/` at runtime. No sample files are involved.
