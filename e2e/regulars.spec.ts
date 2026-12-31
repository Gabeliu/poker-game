import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, goAllIn, joinRoom, playHandToCompletion, requestBuyIn, sitDown } from "./helpers";
import { CHARACTERS, type CharacterId } from "../src/lib/characters";

/**
 * The Regulars in real multiplayer: abilities are cosmetic, never block or
 * delay play, never cover the game, and never replay. The one thing they may
 * cover is the room's name plate, under the strip every win plays on.
 *
 * Every page records each ability as it mounts (window.__ab): its kind and
 * variant, where it sat, anything it overlapped that must stay readable,
 * and how many were on screen at once. Checks read that log afterwards, so
 * they don't depend on catching a half-second animation mid-flight.
 */

const KEEP_CLEAR = [
  ".player-seat .seat-panel", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".self-seat .self-cards",
  ".self-seat .self-identity", ".self-bet", ".community-board", ".pot-display", "[data-keep-clear]", ".action-area", ".room-header > div:last-child",
];

interface AbilityRecord {
  kind: string; variant: string; character: string;
  rect: { x: number; y: number; w: number; h: number };
  /** Anything that must stay readable which sat under the panel, on any frame. */
  overlaps: string[];
  /** When (ms after it appeared) and what it first covered, for diagnosis. */
  firstOverlap?: { at: number; sel: string; rect: number[]; panel: number[] };
  inViewport: boolean; concurrent: number; brokenImages: number;
}

function recorder(keep: string[]) {
  const w = window as unknown as { __ab: AbilityRecord[]; __abMax: number };
  w.__ab = [];
  w.__abMax = 0;
  const seen = new WeakSet<Element>();
  const box = (r: DOMRect) => [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  // Every frame of its life (until it starts leaving), check what's under it.
  // An overlap counts once it has lasted two frames running, i.e. it was
  // actually painted: the show hides itself in the frame it's covered.
  const watch = (el: HTMLElement, rec: AbilityRecord, born: number, prev: string[] = []) => {
    if (!el.isConnected || el.dataset.leaving !== undefined || getComputedStyle(el).visibility === "hidden") return;
    // Only the part the ability layer doesn't clip is on screen.
    const p = el.getBoundingClientRect();
    const c = el.closest('[data-testid="ability-layer"]')?.getBoundingClientRect() ?? p;
    const r = DOMRect.fromRect({ x: Math.max(p.left, c.left), y: Math.max(p.top, c.top),
      width: Math.max(0, Math.min(p.right, c.right) - Math.max(p.left, c.left)),
      height: Math.max(0, Math.min(p.bottom, c.bottom) - Math.max(p.top, c.top)) });
    const now: string[] = [];
    for (const sel of keep) {
      for (const k of document.querySelectorAll(sel)) {
        const o = k.getBoundingClientRect();
        if (!o.width || !o.height) continue;
        const ix = Math.min(r.right, o.right) - Math.max(r.left, o.left);
        const iy = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
        if (ix > 1 && iy > 1) {
          now.push(sel);
          if (!prev.includes(sel)) continue;
          if (!rec.overlaps.includes(sel)) rec.overlaps.push(sel);
          rec.firstOverlap ??= { at: Math.round(performance.now() - born), sel, rect: box(o), panel: box(r) };
        }
      }
    }
    requestAnimationFrame(() => watch(el, rec, born, now));
  };
  const begin = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const rec: AbilityRecord = {
      kind: el.dataset.kind ?? "", variant: el.dataset.variant ?? "", character: el.dataset.char ?? "",
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      overlaps: [],
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      concurrent: document.querySelectorAll('[data-testid="ability"]').length,
      brokenImages: 0,
    };
    w.__ab.push(rec);
    watch(el, rec, performance.now());
    // A failed image is removed by its error handler; anything still broken
    // a moment later would be on screen.
    setTimeout(() => {
      rec.brokenImages = [...el.querySelectorAll("img")].filter((i) => i.complete && i.naturalWidth === 0).length;
    }, 300);
  };
  new MutationObserver(() => {
    const all = document.querySelectorAll<HTMLElement>('[data-testid="ability"]');
    w.__abMax = Math.max(w.__abMax, all.length);
    for (const el of all) {
      if (seen.has(el)) continue;
      seen.add(el);
      requestAnimationFrame(() => begin(el));
    }
  }).observe(document, { childList: true, subtree: true });
}

interface PlayerOptions {
  name: string;
  character?: CharacterId | null;
  mode?: "full" | "lite" | "ultimates" | "off";
  viewport?: { width: number; height: number };
  mobile?: boolean;
  reducedMotion?: boolean;
  blockArt?: boolean;
}

async function openPlayer(browser: Browser, o: PlayerOptions): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: o.viewport ?? { width: 1366, height: 768 },
    isMobile: o.mobile, hasTouch: o.mobile,
    reducedMotion: o.reducedMotion ? "reduce" : "no-preference",
  });
  const page = await ctx.newPage();
  await page.addInitScript(({ character, mode }) => {
    if (character) localStorage.setItem("felt:character", character);
    if (mode) localStorage.setItem("felt:ability-mode", mode);
  }, { character: o.character ?? null, mode: o.mode ?? null });
  await page.addInitScript(recorder, KEEP_CLEAR);
  if (o.blockArt) {
    await page.route("**/characters/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("**/audio/**", (r) => r.fulfill({ status: 404, body: "" }));
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  (page as Page & { errors: string[] }).errors = errors;
  return page;
}

/** Everyone seated with 5,000 and the first hand dealt. */
async function table(browser: Browser, players: PlayerOptions[]) {
  const pages: Page[] = [];
  for (const p of players) pages.push(await openPlayer(browser, p));
  const [host, ...guests] = pages;
  const roomId = await createRoom(host, players[0].name);
  await requestBuyIn(host, 5000);
  await approveLatestRequest(host, players[0].name);
  for (let i = 0; i < guests.length; i++) {
    await joinRoom(guests[i], roomId, players[i + 1].name);
    await requestBuyIn(guests[i], 5000);
    await approveLatestRequest(host, players[i + 1].name);
    await expect(guests[i].getByTestId("your-stack")).toContainText("5,000", { timeout: 10_000 });
  }
  await host.getByTestId("start-hand-button").click();
  await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
  return pages;
}

async function whoseTurn(pages: Page[], timeout = 10_000): Promise<Page> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const p of pages) {
      if (await p.getByTestId("action-fold").isVisible().catch(() => false)) return p;
    }
    await pages[0].waitForTimeout(50);
  }
  throw new Error("Nobody's turn came up");
}

async function minRaise(page: Page) {
  await page.getByTestId("action-raise").click();
  await page.getByTestId("betcontrols-confirm").click();
}

/** The current show (one leaving may still be fading out beside it). */
const showing = (page: Page) => page.locator('[data-testid="ability"]:not([data-leaving])');
const log = (page: Page) => page.evaluate(() => (window as unknown as { __ab: AbilityRecord[] }).__ab);
const maxConcurrent = (page: Page) => page.evaluate(() => (window as unknown as { __abMax: number }).__abMax);

async function expectClean(pages: Page[]) {
  for (const p of pages) {
    for (const rec of await log(p)) {
      expect(rec.overlaps, `ability over the game on ${p.viewportSize()?.width}px: ${JSON.stringify(rec)}`).toEqual([]);
      expect(rec.inViewport, JSON.stringify(rec)).toBe(true);
      expect(rec.brokenImages).toBe(0);
    }
    expect(await maxConcurrent(p)).toBeLessThanOrEqual(2);
    expect((p as Page & { errors: string[] }).errors).toEqual([]);
  }
}

test.describe("the Regulars at a real table", () => {
  test("nobody sits down without a Regular; the pick persists and others see it", async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await openPlayer(browser, { name: "Host" });
    await host.goto("/");
    await expect(host.getByTestId("regular-trigger")).toHaveCount(0);
    await host.getByTestId("create-table-trigger").click();
    await host.getByLabel("Your display name").fill("Host");
    await host.getByTestId("create-table-submit").click();
    // The picker stands between a fresh player and the table.
    const picker = host.getByTestId("character-picker");
    await expect(picker).toBeVisible();
    expect(host.url()).not.toMatch(/\/table\//);
    // Backing out returns to the form, as it was; asking again reopens the picker.
    await host.getByTestId("character-picker-close").click();
    await expect(picker).toHaveCount(0);
    await expect(host.getByLabel("Your display name")).toHaveValue("Host");
    await host.getByTestId("create-table-submit").click();
    await expect(picker).toBeVisible();
    await host.getByTestId("roster-shark").click();
    await host.getByTestId("preview-skill").click();
    await host.getByTestId("character-picker-confirm").click();
    await host.waitForURL(/\/table\/[A-Z0-9]+/);
    expect(await host.evaluate(() => localStorage.getItem("felt:character"))).toBe("shark");
    const roomId = host.url().split("/table/")[1];

    // Someone who has played before is asked too, opened on their last pick,
    // and is free to change it.
    const guest = await openPlayer(browser, { name: "Guest", character: "ace" });
    await guest.goto("/table/" + roomId);
    await guest.getByLabel("Your display name").fill("Guest");
    await guest.getByTestId("table-join-submit").click();
    await expect(guest.getByTestId("character-picker")).toHaveAttribute("data-char", "ace");
    await expect(guest.getByTestId("character-picker-confirm")).toHaveText("Play as Ace");
    await guest.getByTestId("roster-riot").click();
    await guest.getByTestId("character-picker-confirm").click();
    await expect(guest.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });
    await sitDown(guest);
    expect(await guest.evaluate(() => localStorage.getItem("felt:character"))).toBe("riot");
    // Seated, a guest can invite people in from the open seats as well as the host.
    await guest.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await guest.locator('[data-testid="empty-seat"][data-seat-action="menu"]').first().click();
    await guest.getByTestId("seat-invite").click();
    await expect(guest.getByTestId("seat-menu")).toHaveCount(0);
    await expect.poll(() => guest.evaluate(() => navigator.clipboard.readText())).toContain("/table/" + roomId);
    await expect(guest.locator('[data-testid="player-seat"][data-character="shark"]')).toBeVisible();
    await expect(host.locator('[data-testid="player-seat"][data-character="riot"]')).toBeVisible();

    // An invite link asks too.
    const fresh = await openPlayer(browser, { name: "Fresh" });
    await fresh.goto("/table/" + roomId);
    await fresh.getByLabel("Your display name").fill("Fresh");
    await fresh.getByTestId("table-join-submit").click();
    await expect(fresh.getByTestId("character-picker")).toBeVisible();
    // One Regular per player: the two already at the table are there to
    // look at, not to pick, and the picker opens on a free one.
    await expect(fresh.getByTestId("roster-shark")).toHaveAttribute("data-taken", "true");
    await expect(fresh.getByTestId("roster-riot")).toHaveAttribute("data-taken", "true");
    await expect(fresh.getByTestId("character-picker")).toHaveAttribute("data-char", "ace");
    await fresh.getByTestId("roster-shark").click();
    await expect(fresh.getByTestId("character-picker-confirm")).toBeDisabled();
    await expect(fresh.getByTestId("character-picker-confirm")).toHaveText("Shark is taken");
    await fresh.getByTestId("roster-ace").click();
    await fresh.getByTestId("character-picker-confirm").click();
    await expect(fresh.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });
    await sitDown(fresh);
    await expect(host.locator('[data-testid="player-seat"][data-character="ace"]')).toHaveCount(1);
  });

  test("raise → re-raise → all in → call: every click lands during the shows, nothing is covered", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, [{ name: "Host", character: "ace" }, { name: "Guest", character: "shark" }]);

    const first = await whoseTurn(pages);
    const second = pages.find((p) => p !== first)!;
    await minRaise(first);
    // The other player acts the moment it's their turn — while the raise is
    // still playing on their screen.
    await expect(showing(second)).toBeVisible();
    await expect(second.getByTestId("action-raise")).toBeEnabled();
    expect(await second.getByTestId("ability-layer").evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    await minRaise(second);
    await expect(showing(first)).toBeVisible();
    await goAllIn(first);
    await expect(second.locator('[data-testid="ability"][data-kind="ultimate"]')).toBeVisible();
    await goAllIn(second);
    await playHandToCompletion(pages);

    for (const p of pages) {
      const kinds = (await log(p)).map((r) => r.kind);
      expect(kinds).toContain("skill");
      expect(kinds).toContain("ultimate");
    }
    await expectClean(pages);
  });

  test("Off, Ultimates Only and reduced motion are each respected, per player", async ({ browser }) => {
    test.setTimeout(150_000);
    const pages = await table(browser, [
      { name: "Host", character: "ace" },
      { name: "Offy", character: "shark", mode: "off" },
      { name: "Ulti", character: "ace", mode: "ultimates" },
      { name: "Calm", character: "shark", reducedMotion: true },
    ]);
    const raiser = await whoseTurn(pages);
    await minRaise(raiser);
    const shover = await whoseTurn(pages.filter((p) => p !== raiser));
    await goAllIn(shover);
    await pages[0].waitForTimeout(1500);

    const byName = async (i: number) => (await log(pages[i])).map((r) => r.kind);
    expect(await byName(1)).toEqual([]);
    expect(await byName(3)).toEqual([]);
    const ulti = await byName(2);
    expect(ulti).not.toContain("skill");
    if (shover !== pages[2]) expect(ulti).toContain("ultimate");
    // The saved choice is untouched by anything that happened.
    expect(await pages[2].evaluate(() => localStorage.getItem("felt:ability-mode"))).toBe("ultimates");
    await playHandToCompletion(pages);
    await expectClean(pages);
  });

  test("a refresh mid-show never replays it, and play carries on", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, [{ name: "Host", character: "ace" }, { name: "Guest", character: "shark" }]);
    const first = await whoseTurn(pages);
    const second = pages.find((p) => p !== first)!;
    await goAllIn(first);
    await expect(second.locator('[data-testid="ability"][data-kind="ultimate"]')).toBeVisible();
    await second.reload();
    await expect(second.getByTestId("action-call")).toBeVisible({ timeout: 15_000 });
    await second.waitForTimeout(1500);
    expect(await log(second)).toEqual([]);
    await goAllIn(second);
    await playHandToCompletion(pages);
    await expectClean(pages);
  });

  test("a new pick mid-hand stays private and applies at the next deal", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, [{ name: "Host", character: "ace" }, { name: "Guest", character: "shark" }]);
    const [host, guest] = pages;
    // Pick while it isn't the guest's turn (the picker closes for your turn).
    if ((await whoseTurn(pages)) === guest) await guest.getByTestId("action-call").click();
    await expect(guest.getByTestId("action-fold")).toBeHidden();
    await guest.getByTestId("regular-trigger").click();
    // The host's Regular is theirs: on show, with their name on it, not on offer.
    await guest.getByTestId("roster-ace").click();
    await expect(guest.getByTestId("roster-ace")).toHaveAttribute("data-taken", "true");
    await expect(guest.getByTestId("character-picker-confirm")).toHaveText("Host plays Ace");
    await expect(guest.getByTestId("character-picker-confirm")).toBeDisabled();
    await guest.getByTestId("roster-riot").click();
    await guest.getByTestId("character-picker-confirm").click();
    await expect(guest.getByTestId("character-picker")).toHaveCount(0);

    await expect(host.locator('[data-testid="player-seat"][data-character="shark"]')).toBeVisible();
    await host.waitForTimeout(500);
    await expect(host.locator('[data-testid="player-seat"][data-character="riot"]')).toHaveCount(0);

    await playHandToCompletion(pages);
    await host.getByTestId("start-hand-button").click();
    await expect(host.locator('[data-testid="player-seat"][data-character="riot"]')).toBeVisible();
  });

  test("missing art and sound never get in the way of a hand", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, [
      { name: "Host", character: "ace", blockArt: true },
      { name: "Guest", character: "shark", blockArt: true },
    ]);
    const first = await whoseTurn(pages);
    await minRaise(first);
    const second = pages.find((p) => p !== first)!;
    await expect(second.getByTestId("action-call")).toBeEnabled();
    await goAllIn(second);
    await playHandToCompletion(pages);
    await expectClean(pages);
  });

  test("phones, portrait and landscape: compact shows beside the action, never over it", async ({ browser }) => {
    test.setTimeout(150_000);
    const pages = await table(browser, [
      { name: "Host", character: "ace" },
      { name: "Port", character: "shark", viewport: { width: 390, height: 844 }, mobile: true },
      { name: "Land", character: "ace", viewport: { width: 844, height: 390 }, mobile: true },
      { name: "Narrow", character: "shark", viewport: { width: 1024, height: 700 } },
    ]);
    for (let i = 0; i < 3; i++) {
      const p = await whoseTurn(pages);
      if (i < 2) await minRaise(p); else await goAllIn(p);
      await p.waitForTimeout(150);
    }
    await playHandToCompletion(pages);
    for (const p of pages) expect((await log(p)).length).toBeGreaterThan(0);
    await expectClean(pages);
  });

  test("the pot's winner celebrates once, on every screen, clear of the cards; a chop gets nothing", async ({ browser }) => {
    test.setTimeout(150_000);
    const pages = await table(browser, [
      { name: "Host", character: "ace" },
      { name: "Guest", character: "shark" },
      { name: "Phone", character: "monarch", viewport: { width: 390, height: 844 }, mobile: true },
    ]);
    const [host, guest, phone] = pages;
    // The phone folds; the other two get it all in, and it goes to the cards.
    for (let shoves = 0, folded = false; shoves < 2 || !folded;) {
      const p = await whoseTurn(pages);
      if (p === phone) {
        await p.getByTestId("action-fold").click();
        folded = true;
      } else {
        await goAllIn(p);
        shoves++;
      }
      await expect(p.getByTestId("action-fold")).toBeHidden();
    }
    await playHandToCompletion(pages);
    const chips = async (p: Page) => Number(await p.getByTestId("your-stack").getAttribute("data-your-chips"));
    // Both were all in (0 behind) until the pot is paid, on each screen.
    await expect.poll(async () => (await chips(host)) + (await chips(guest)), { timeout: 45_000 }).toBeGreaterThan(9000);
    const chop = (await chips(host)) > 0 && (await chips(guest)) > 0;
    const winner = chop ? null : (await chips(host)) > 0 ? "ace" : "shark";
    const wins = (p: Page) => log(p).then((all) => all.filter((r) => r.kind === "win").map((r) => r.character));
    if (winner) for (const p of pages) await expect.poll(() => wins(p), { timeout: 5000 }).toEqual([winner]);
    else await host.waitForTimeout(1500);

    // Dealing the next hand never waits for it: it plays on over the deal, in
    // the same place, and is over on its own time.
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
    for (const p of pages) await expect(p.locator('[data-testid="ability"][data-kind="win"]')).toHaveCount(0, { timeout: 6000 });
    // Once, and only for a pot somebody actually won.
    for (const p of pages) expect(await wins(p)).toEqual(winner ? [winner] : []);
    await expectClean(pages);
  });

  test("eight players raising back to back: one show at a time, no backlog, every action lands", async ({ browser }) => {
    test.setTimeout(300_000);
    const names = ["Host", "Bea", "Cy", "Dot", "Eli", "Fay", "Gus", "Hal"];
    const pages = await table(browser, names.map((name, i) => ({ name, character: i % 2 ? "shark" as const : "ace" as const })));
    const started = Date.now();
    for (let i = 0; i < 8; i++) {
      const p = await whoseTurn(pages);
      if (i < 6) await minRaise(p); else await goAllIn(p);
      await expect(p.getByTestId("action-fold")).toBeHidden();
    }
    // Eight actions in quick succession: the table kept up with the clicks.
    expect(Date.now() - started).toBeLessThan(60_000);
    await pages[0].waitForTimeout(1500);
    const seen = await log(pages[0]);
    expect(seen.length).toBeGreaterThanOrEqual(6);
    // Rapid play drew stamps or lite panels, not a queue of full shows.
    expect(seen.slice(2).some((r) => r.variant !== "full")).toBe(true);
    await playHandToCompletion(pages, 120);
    await expectClean(pages);
  });
});

/** Per animation frame, for each performance: how long it was on screen,
 * and for how much of that its move name was fully readable (the title and
 * every letter opaque and at full size). */
function timer() {
  type Timing = { character: string; kind: string; variant: string; shown: number; readable: number };
  const w = window as unknown as { __timings: Timing[] };
  w.__timings = [];
  let current: { el: Element; t: Timing } | null = null;
  let last = 0;
  const opaque = (el: Element) => parseFloat(getComputedStyle(el).opacity) >= 0.99;
  const fullSize = (el: Element) => {
    const t = getComputedStyle(el).transform;
    if (!t || t === "none") return true;
    const m = new DOMMatrixReadOnly(t);
    return Math.hypot(m.a, m.b) >= 0.95 && Math.hypot(m.c, m.d) >= 0.95;
  };
  const readable = (el: Element) => {
    const title = el.querySelector(".ab-title");
    const letters = [...el.querySelectorAll(".letters-ace i, .letters-kraken i, .letters-shark .half, .letters .word, .letters-plain")];
    return !!title && opaque(title) && letters.length > 0 && letters.every((n) => opaque(n) && fullSize(n));
  };
  const tick = (now: number) => {
    const dt = last ? now - last : 0;
    last = now;
    const el = document.querySelector('[data-testid="ability"]:not([data-leaving])');
    if (el && current?.el !== el) {
      current = {
        el,
        t: { character: el.getAttribute("data-char") ?? "", kind: el.getAttribute("data-kind") ?? "", variant: el.getAttribute("data-variant") ?? "", shown: 0, readable: 0 },
      };
      w.__timings.push(current.t);
    } else if (el && current) {
      current.t.shown += dt;
      if (readable(el)) current.t.readable += dt;
    } else current = null;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

test.describe("every Regular, on the same clock", () => {
  test("raises, all-ins and wins are on screen, and their names readable, for the same time whoever plays them", async ({ page }) => {
    const ready = CHARACTERS.filter((c) => c.ready).map((c) => c.id);
    // Two warm takes of a raise, an all-in and a win for each Regular: the
    // budget grows with the cast.
    test.setTimeout(20_000 + ready.length * 27_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(timer);
    const results: Record<string, { shown: number; readable: number }> = {};
    for (const sequence of ["raise", "allin", "win-showdown"] as const) {
      for (const character of ready) {
        const config = { players: 4, actor: 1, sequence, character, run: Date.now(), mode: "full", variant: "full", timeScale: 1, reducedMotion: false, audio: false };
        // Warm the art and fonts first, so the measured run is a warm one,
        // like every performance after a Regular's first at a real table.
        for (const take of [0, 1]) {
          await page.goto("/motion/frame#" + encodeURIComponent(JSON.stringify({ ...config, run: config.run + take })));
          await expect(page.getByTestId("ability")).toBeVisible({ timeout: 10_000 });
          await expect(page.getByTestId("ability")).toHaveCount(0, { timeout: 10_000 });
        }
        const timings = await page.evaluate(() => (window as unknown as { __timings: { kind: string; character: string; shown: number; readable: number }[] }).__timings);
        const t = timings.at(-1)!;
        expect(t.character).toBe(character);
        results[`${character}-${sequence}`] = { shown: Math.round(t.shown), readable: Math.round(t.readable) };
      }
    }
    console.log(JSON.stringify(results));
    for (const sequence of ["raise", "allin", "win-showdown"]) {
      const all = ready.map((c) => ({ c, ...results[`${c}-${sequence}`] }));
      const middle = (of: "shown" | "readable") => all.map((x) => x[of]).sort((a, b) => a - b)[all.length >> 1];
      const usual = { shown: middle("shown"), readable: middle("readable") };
      expect(usual.readable, `${sequence}: name readable for most of the move`).toBeGreaterThan(usual.shown * (sequence === "raise" ? 0.45 : 0.25));
      // Everyone within about three frames of the usual (not of any one of
      // them: a dropped frame of theirs would count against all the others).
      for (const b of all) {
        expect(Math.abs(usual.shown - b.shown), `${sequence}: ${b.c} on screen as long as the others`).toBeLessThanOrEqual(50);
        expect(Math.abs(usual.readable - b.readable), `${sequence}: ${b.c}'s name readable as long as the others'`).toBeLessThanOrEqual(50);
      }
    }
  });
});
