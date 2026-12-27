import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { blueprintFrom } from "./blueprint";
import { bookFrom } from "./book";
import { headsFrom } from "./heads";

/**
 * The strategies worked out ahead of time, read from disk when they're first
 * asked for. The solver itself never touches a file, so it can also run in a
 * browser (the Academy); on the server, importing this is what tells it
 * where they are.
 */

const file = (name: string) => path.join(process.cwd(), "src/server/ai/solver", name);
/** Heads up, whole hands (scripts/train-blueprint.ts). */
export const BLUEPRINT_FILE = file("blueprint.bin");
/** Before the flop with three to eight in (scripts/train-preflop.ts). */
export const BOOK_FILE = file("book.bin");
/** Heads up before the flop: what each move is worth (scripts/train-heads.ts). */
export const HEADS_FILE = file("heads.bin");

const unpacked = (name: string) => () => (existsSync(name) ? new Uint8Array(brotliDecompressSync(readFileSync(name))) : null);

blueprintFrom(unpacked(BLUEPRINT_FILE));
bookFrom(unpacked(BOOK_FILE));
headsFrom(unpacked(HEADS_FILE));
