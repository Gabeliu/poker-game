# Audio licences

Every third-party sound in the game is listed here with its source, its licence and the credit it needs. If a file isn't listed here, it shouldn't be in the repo.

The game still works without any of these files. A missing or broken file is skipped and that part of the game stays silent.

## Music: `public/audio/music/` (not in Git)

**Status: approved by the owner after a listening review (2026-12-15). Origami was dropped.**

**These files are never committed.** `public/audio/music/` is in `.gitignore`. `scripts/fetch-music.mjs` downloads each track from the composer's own site before `npm run dev` and `npm run build`, so Render and Docker builds fetch them too. If a download fails, the build carries on and the game plays without that track.

| File | Track | Artist | Licence | Source |
|---|---|---|---|---|
| `solecism.mp3` | Solecism | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/wp-content/uploads/2020/11/sb_solecism.mp3 |
| `sunday-smooth.mp3` | Sunday Smooth | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/wp-content/uploads/sb_sundaysmooth.mp3 |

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

`ace-*.mp3`, `shark-*.mp3`, `riot-*.mp3`, `zip-*.mp3`, `jinx-*.mp3`, `ghost-*.mp3`, `monarch-*.mp3`, `gremlin-*.mp3` and `confirm.mp3` are **original** short phrases written for this game. Most are played on recordings of real instruments:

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

The notes were sequenced and mixed offline in Chrome's `OfflineAudioContext`, with a light compressor and a small generated room reverb, then encoded to 128 kbps MP3. Each skill, all-in and win phrase runs as long as its move is on screen (1.7, 2.8 and 2.6 seconds): the opening hits land with the move, a quieter groove or held note carries the hold, and a closing hit lands as the panel leaves.

They don't quote or imitate any existing melody or drum part. The pitched phrases are short minor-pentatonic figures in E; Riot's are short tom fills into a crash; Jinx's are stumbling D minor seventh and ninth stabs; Ghost's are slow E major ninth chords under a falling celesta line; Monarch's are plain G minor chords after a knight-shaped pizzicato figure; Gremlin's are F seventh (sharp nine) stabs. The win phrases use the same instruments and keys: a walking bass line that slides down for Ace's bow and walks back up into E; a sax note for each chip on Shark's stack, rising through the scale; a straight party beat for Riot; a galloping ninth-chord vamp for Zip; a rising stab on each of Jinx's jokers; three filtered-noise hushes for Ghost; rising ticks and a G minor chord turning to G major for Monarch; and marker squeaks, stitch-pop chips and a bit-crushed cackle for Gremlin.

| Instrument | Library | Licence | Source |
|---|---|---|---|
| Electric bass | Swagbass, Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/karoryfer.swagbass |
| Drums (kick, snare, toms, hats, crash) | Virtuosity Drums, Versilian Studios & Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/virtuosity_drums |
| Tenor saxophone | Versilian Community Sample Library (VCSL) | CC0 1.0 | https://github.com/sgossner/VCSL |
| Electric guitar | Emilyguitar, Karoryfer Samples | CC0 1.0 | https://github.com/sfzinstruments/karoryfer.emilyguitar |

CC0 needs no credit, but the game credits these libraries in Sound settings anyway.

The MP3 encoder used offline, lamejs (LGPL-3.0), isn't shipped with the game.

## "All in!" voice: `public/audio/voice/all-in.mp3`

**Status: generated with the owner's approval (2026-12-17).** It plays when anyone goes all in, and can be switched off in Sound settings ("All in!" voice).

- **Source (replaced 2026-12-17; the owner found the earlier pitch-reshaped take unusable).** Generated locally in two steps. No recording of any real person was used at any point.
  1. **The voice.** A new voice was made by averaging three of Kokoro-82M's built-in synthetic voice embeddings (`af_bella` 45%, `af_heart` 35%, `af_nicole` 20%). An 8-second reference line was spoken in that blended voice through `kokoro-js` (ONNX export `onnx-community/Kokoro-82M-v1.0-ONNX`).
  2. **The delivery.** Chatterbox (Resemble AI) spoke "All in!" in that reference voice with its emotion "exaggeration" set to 1.6 (CFG weight 0.5, temperature 0.8, seed 4). It was one of 120 takes. Takes were kept only if both Whisper base.en and small.en heard exactly "All in" with no extra sounds. The final pick was the most excited of those by pitch, checked for glitches by spectrogram.
- **Licences.**
  - Kokoro-82M: Apache-2.0 (https://huggingface.co/hexgrad/Kokoro-82M). Its model card says it was trained on permissive or non-copyrighted audio. `kokoro-js`: Apache-2.0.
  - Chatterbox code and weights: MIT (https://github.com/resemble-ai/chatterbox, https://huggingface.co/ResembleAI/chatterbox). Chatterbox adds Resemble's imperceptible "Perth" watermark to everything it generates, marking the clip as AI-made.
  - Whisper (MIT) was used only to check the takes.
  - None of these ship with the game; only the rendered clip does.
- **Credit.** None is required for the output. The game credits Chatterbox and Kokoro in Sound settings → Music & sound credits anyway.
- **Changes made.** A deliberately light chain: everything before the voice is gated out (a click), then a 100 Hz low-cut, +1.5 dB at 3 kHz, gentle 3:1 compression and a small synthetic room. It was normalised to -1 dBFS and encoded at 160 kbps. There is no pitch shifting, speed change, doubling or saturation.
- This aims for an announcer-style energy only. No existing recording, voice or jingle was copied.

## Other game sounds

The game's other sound effects are synthesised in code by `src/audio/` at runtime. No sample files are involved.
