import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARRIVE_SCRIPT, COMES_ALONG, MOVED_PROGRESS_KEY, leaveScript, movedPage } from "@/lib/moving";

/** Just enough of a browser for the two scripts, at one address. */
function browser(url: string, saved: Record<string, string> = {}, cookie = "") {
  const at = new URL(url);
  const kept = new Map(Object.entries(saved));
  const seen = { went: "", reloaded: false, shown: url };
  const location = {
    pathname: at.pathname, search: at.search, hash: at.hash,
    replace: (to: string) => void (seen.went = to),
    reload: () => void (seen.reloaded = true),
  };
  const document = { cookie };
  const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const history = { state: null, replaceState: (_: unknown, __: string, to: string) => void (seen.shown = to) };
  const run = (script: string) => new Function("location", "document", "localStorage", "history", script)(location, document, localStorage, history);
  return { run, kept, seen, document };
}

const NEW = "https://new.example";

describe("moving to a new address", () => {
  it("takes what a player has done along, to the page they were going to", () => {
    const old = browser("https://old.example/table/ABCD?from=wechat", {
      "felt:back-room": '{"best":{"ace":12},"losses":{}}',
      "poker:displayName": "小明 & <Co>",
      "felt:character": "ghost",
      "felt:vip-pass": "secret",
      "felt:owner-key": "secret",
      "poker:token:ABCD": "secret",
    }, "a=b; felt-lang=zh");
    old.run(leaveScript(NEW));
    expect(old.seen.went.startsWith(`${NEW}/table/ABCD?from=wechat#moved=`)).toBe(true);
    expect(decodeURIComponent(old.seen.went)).not.toContain("secret");

    const arrived = browser(old.seen.went);
    arrived.run(ARRIVE_SCRIPT);
    expect(arrived.seen.shown).toBe("/table/ABCD?from=wechat");
    expect(Object.fromEntries(arrived.kept)).toEqual({
      [MOVED_PROGRESS_KEY]: '{"best":{"ace":12},"losses":{}}',
      "poker:displayName": "小明 & <Co>",
      "felt:character": "ghost",
    });
    expect(arrived.document.cookie).toContain("felt-lang=zh");
    expect(arrived.seen.reloaded).toBe(true);
  });

  it("leaves what's at the new address alone, and ignores anything it doesn't know", () => {
    const box = { "poker:displayName": "Old", "felt:vip-pass": "x", "felt:character": 7, "felt:show-throws": "0".repeat(5000), lang: "zh" };
    const here = browser(`${NEW}/#moved=${encodeURIComponent(JSON.stringify(box))}`, { "poker:displayName": "New" }, "felt-lang=en");
    here.run(ARRIVE_SCRIPT);
    expect(Object.fromEntries(here.kept)).toEqual({ "poker:displayName": "New" });
    expect(here.seen.reloaded).toBe(false);
    for (const hash of ["", "#rules", "#moved=", "#moved=%", "#moved=null", "#moved=[1"]) {
      const odd = browser(`${NEW}/${hash}`);
      expect(() => odd.run(ARRIVE_SCRIPT)).not.toThrow();
      expect(odd.kept.size).toBe(0);
    }
  });

  it("goes with nothing to take, or with storage blocked", () => {
    const fresh = browser("https://old.example/back-room#x");
    fresh.run(leaveScript(NEW));
    expect(fresh.seen.went).toBe(`${NEW}/back-room#x`);
    const blocked = browser("https://old.example/");
    blocked.kept.get = () => { throw new Error("blocked"); };
    blocked.run(leaveScript(NEW));
    expect(blocked.seen.went).toBe(`${NEW}/`);
  });

  it("can't be made to write markup into the page", () => {
    const page = movedPage(NEW, '/"><script>alert(1)</script>');
    expect(page).not.toContain("<script>alert");
    expect(page.match(/<script>/g)).toHaveLength(1);
  });

  it("knows every key by the name it's saved under", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) && f.name !== "moving.ts" ? [path.join(dir, f.name)] : []));
    const source = files("src").map((f) => readFileSync(f, "utf8")).join("\n");
    for (const [key] of COMES_ALONG) expect(source, key).toContain(`"${key}"`);
  });
});
