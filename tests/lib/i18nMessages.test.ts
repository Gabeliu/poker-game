import { ACADEMY_TEXT } from "@/lib/i18n/academy";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { translateHand, translateMessage } from "@/lib/i18n/messages";
import { en } from "@/lib/i18n/en";
import { zh } from "@/lib/i18n/zh";
import { DARES } from "@/lib/club";
import { evaluateBestHand } from "@/server/engine/evaluator";
import type { Card } from "@/lib/types";

/**
 * The server speaks English and each client translates what it receives
 * (src/lib/i18n/messages.ts). These read the server's source for every
 * sentence it can send a player and check each has a Chinese version, so a
 * new message can't reach a Chinese-speaking player in English.
 */

const ROOT = join(__dirname, "..", "..");
const SOURCES = [join(ROOT, "src", "server"), join(ROOT, "src", "lib", "blinds.ts")];

/** Words the server uses that never reach a player as a sentence of their own. */
const NOT_MESSAGES = new Set([
  // Names and labels the client shows its own way.
  "Poker Night", "The Back Room", "Player", "A player", "Someone", "That Regular",
  "Called it", "On a roll", "Dare done", "Fire out",
  // The verb in "X left the table." / "X disconnected." (whole lines are checked below).
  "left the table",
  // An action label (lib/tableMotion.ts) the AI players read from the table, never sent.
  "All in",
  // Hand descriptions: translateHand, tested below.
  "Jack", "Queen", "King", "Ace", "Royal Flush", "Won uncontested — all other players folded",
]);
const NOT_MESSAGE_FILES = [
  // Hand descriptions, internal invariants and the log's storage plumbing.
  "src/server/engine/evaluator.ts", "src/server/engine/deck.ts", "src/server/services/playLog.ts", "src/server/upstash.ts",
  // Names of browsers and devices.
  "src/server/connection.ts",
];

function files(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

/** A plausible value for each kind of hole in a template. */
function sample(expr: string): string {
  if (/repTitle/.test(expr)) return "Card sharp";
  if (/dare\.title/.test(expr)) return DARES[0].title.toLowerCase();
  if (/blindErrors/.test(expr)) return "Must be a whole number.";
  if (/action\.action/.test(expr)) return "fold";
  if (/characterById/.test(expr)) return "Ace";
  if (/err\b/.test(expr)) return "timeout";
  if (/\bverb\b/.test(expr)) return "left the table";
  if (/SECONDS/.test(expr)) return "30";
  if (/FIRE/.test(expr)) return "3";
  if (/\brep\b/.test(expr)) return "12";
  // An AI player goes by its Regular's name.
  if (/\bbot\.displayName/.test(expr)) return "Jinx";
  if (/displayName|removedName|name\b/i.test(expr)) return "Gabriel";
  return "1,500";
}

/** Every sentence-like string the server's source can produce, holes filled. */
function serverSentences(): { text: string; where: string }[] {
  const out: { text: string; where: string }[] = [];
  for (const file of SOURCES.flatMap(files).filter((f) => f.endsWith(".ts"))) {
    const rel = relative(ROOT, file).replace(/\\/g, "/");
    if (NOT_MESSAGE_FILES.includes(rel)) continue;
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      let text: string | null = null;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
      else if (ts.isTemplateExpression(node)) {
        text = node.head.text + node.templateSpans.map((s) => sample(s.expression.getText()) + s.literal.text).join("");
      }
      const inImport = !!node.parent && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent) || ts.isExternalModuleReference(node.parent));
      // A sentence: starts with a capital (or a name) and has a space in it.
      if (text && !inImport && /^[A-Z0-9"]/.test(text) && / /.test(text) && !NOT_MESSAGES.has(text) && !/^Bearer |^Upstash /.test(text)) {
        out.push({ text, where: `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}` });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

const HAN = /\p{Script=Han}/u;

describe("server messages in Chinese", () => {
  const sentences = serverSentences();

  it("finds the server's messages", () => {
    // A guard on the scan itself: if this drops, the scan broke, not the translations.
    expect(sentences.length).toBeGreaterThan(80);
  });

  it.each(sentences.map((s) => [s.where, s.text]))("%s: %s", (_where, text) => {
    const zhText = translateMessage(text, "zh");
    expect(zhText, `no Chinese for: ${text}`).not.toBe(text);
    expect(zhText).toMatch(HAN);
  });

  it("translates the lines built from parts", () => {
    for (const verb of ["disconnected", "left the table"]) {
      expect(translateMessage(`Gabriel ${verb}.`, "zh")).toMatch(/^Gabriel .*\p{Script=Han}/u);
    }
    expect(translateMessage("Gabriel made Club royalty (★30)", "zh")).toBe(`Gabriel 晋升为「${zh.club.titles.royalty}」（★30）`);
    for (const dare of DARES) {
      const line = translateMessage(`Gabriel cleared the mission: ${dare.title.toLowerCase()} (+${dare.rep}★)`, "zh");
      expect(line).toBe(`Gabriel 完成了任务：${zh.club.dares[dare.id].title}（+${dare.rep}★）`);
    }
    expect(translateMessage("Small blind: Must be at most 1,000,000.", "zh")).toBe("小盲：不能超过 1,000,000。");
  });

  it("keeps names as they are, even ones that look like a message", () => {
    expect(translateMessage("Room not found. joined the table", "zh")).toBe("Room not found. 加入了牌桌");
  });

  it("leaves English alone, and shows anything it doesn't know as sent", () => {
    expect(translateMessage("Room not found.", "en")).toBe("Room not found.");
    expect(translateMessage("gg everyone", "zh")).toBe("gg everyone");
  });
});

describe("hand names in Chinese", () => {
  const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
  const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;
  const deck: Card[] = SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit }) as Card));
  // A fixed shuffle, so a failure can be reproduced.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const deal = (n: number) => [...deck].sort(() => rnd() - 0.5).slice(0, n);
  const made = (cards: string) =>
    cards.split(" ").map((c) => ({ rank: c.slice(0, -1), suit: { h: "hearts", d: "diamonds", c: "clubs", s: "spades" }[c.slice(-1)] }) as Card);

  it("names every kind of hand without English left in it", () => {
    const seen = new Set<string>();
    const hands = [
      ...Array.from({ length: 3000 }, () => deal(7)),
      made("Ah Kh Qh Jh 10h 2c 3d"), made("9s 8s 7s 6s 5s Ac Ad"), made("Kc Kd Kh Ks 2c 3d 4h"),
      made("Qc Qd Qh 7s 7c 2d 3h"), made("6c 6d 6h 6s 2c 3d 9h"), made("Ah 2d 3c 4s 5h 9c Jd"),
    ];
    for (const cards of hands) {
      const { description } = evaluateBestHand(cards);
      const zhText = translateHand(description, "zh");
      seen.add(description.split(/[ ,]/)[0]);
      expect(zhText, description).toMatch(HAN);
      expect(zhText, description).not.toMatch(/[A-Za-z]{2,}/);
    }
    expect(seen.size).toBeGreaterThanOrEqual(9);
  });

  it("reads the winner's description the way the hand names read elsewhere", () => {
    expect(translateHand("Full House, Kings full of 7s", "zh")).toBe(zh.hands.fullHouse(13, 7));
    expect(translateHand("Two Pair, Aces and 10s", "zh")).toBe(zh.hands.twoPair(14, 10));
    expect(translateHand("Won uncontested — all other players folded", "zh")).toBe(zh.hands.uncontested);
    expect(translateHand("Pair of 6s", "en")).toBe("Pair of 6s");
  });
});

/** The Academy's words are mostly functions: with something in every gap. */
const callAll = (v: unknown): unknown =>
  typeof v === "function" ? callAll(v(...Array.from({ length: v.length }, () => 7)))
    : Array.isArray(v) ? v.map(callAll)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, callAll(x)])) : v;

describe("the dictionaries", () => {
  /** Every leaf path of an object, functions counted as leaves. */
  const paths = (o: unknown, at = ""): string[] =>
    o && typeof o === "object" && !Array.isArray(o)
      ? Object.entries(o).flatMap(([k, v]) => paths(v, at ? `${at}.${k}` : k))
      : [at];

  it("have the same entries in both languages", () => {
    expect(paths(zh).sort()).toEqual(paths(en).sort());
    expect(paths(ACADEMY_TEXT.zh).sort()).toEqual(paths(ACADEMY_TEXT.en).sort());
  });

  it("announce G-Money and Cindy the way they were asked to", () => {
    expect(zh.vip.gmoney.hail).toBe("恭迎G总！");
    expect(en.vip.gmoney.hail).toBe("All hail G-Money!");
    // Drawn, not typed: BrushTitle in Fairy.tsx is these four characters.
    expect(zh.vip.cindy.hail).toBe("仙女下凡");
  });

  it("have no English left in the Chinese, outside names and card faces", () => {
    // Names of people, the game, instruments' makers and the licence stay as they are.
    // "Language · 语言" stays bilingual so either reader can find the switch.
    const allowed = /Language|Noirante|Poker|G-Money|Cindy|CC-BY|CC0|www\.\w+|Scott Buckley|Karoryfer|Versilian|Swagbass|Virtuosity|Emilyguitar|Samples|Studios|Community|Sample|Library|Drums|Jinx|Ghost|Monarch|Gremlin|Ace|Shark|Riot|Zip|Tycoon|Kraken|FOX|OWNER_KEY|GET|Upstash|ipinfo\.io|VPN|EN|Rep|VIP|AKs|T9o|GTO|BB/g;
    const strings: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(zh);
    walk(callAll(ACADEMY_TEXT.zh));
    const english = strings.filter((s) => /[A-Za-z]{3,}/.test(s.replace(allowed, "")));
    expect(english).toEqual([]);
  });
});
