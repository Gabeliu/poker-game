// Downloads the house-band music from the composer's own site into
// public/audio/music/. The MP3s are deliberately not kept in this public
// repository (see AUDIO_LICENSES.md); this runs before `dev` and `build`.
// It never fails the build: a track that can't be fetched is skipped, and
// the game simply plays without it.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TRACKS = [
  // "Solecism" by Scott Buckley – released under CC-BY 4.0. www.scottbuckley.com.au
  { file: "solecism.mp3", url: "https://www.scottbuckley.com.au/library/wp-content/uploads/2020/11/sb_solecism.mp3" },
  // "Sunday Smooth" by Scott Buckley – released under CC-BY 4.0. www.scottbuckley.com.au
  { file: "sunday-smooth.mp3", url: "https://www.scottbuckley.com.au/wp-content/uploads/sb_sundaysmooth.mp3" },
];

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "audio", "music");
mkdirSync(dir, { recursive: true });

for (const { file, url } of TRACKS) {
  const dest = join(dir, file);
  if (existsSync(dest) && statSync(dest).size > 0) continue;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length < 10_000) throw new Error("response too small to be the track");
    writeFileSync(dest + ".part", body);
    renameSync(dest + ".part", dest);
    console.log(`music: fetched ${file} (${(body.length / 1048576).toFixed(1)} MB)`);
  } catch (err) {
    console.warn(`music: skipped ${file} — ${err instanceof Error ? err.message : err}. The game will play without it.`);
  }
}
