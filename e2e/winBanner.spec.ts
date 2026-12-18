import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";
import { ABILITY_MS } from "../src/lib/abilityDirector";

/** Every animation each screen shows: whose, what, where, and for how long. */
interface Shown { player: string; kind: string; place: string; x: number; y: number; right: number; ms: number }
function recorder() {
  const w = window as unknown as { __shown: Shown[] };
  w.__shown = [];
  const open = new Map<Element, { rec: Shown; at: number }>();
  const tick = () => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="ability"]')) {
      const r = el.getBoundingClientRect();
      if (!open.has(el)) {
        const rec = { player: el.dataset.player!, kind: el.dataset.kind!, place: el.dataset.place!, x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), ms: 0 };
        open.set(el, { rec, at: performance.now() });
        w.__shown.push(rec);
      }
      const o = open.get(el)!;
      o.rec.ms = Math.round(performance.now() - o.at);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const shown = (p: Page) => p.evaluate(() => (window as unknown as { __shown: Shown[] }).__shown);

const SCREENS = [
  { name: "Host", character: "ace", viewport: { width: 390, height: 664 }, mobile: true },
  { name: "Small", character: "shark", viewport: { width: 375, height: 667 }, mobile: true },
  { name: "Side", character: "riot", viewport: { width: 844, height: 390 }, mobile: true },
  { name: "Desk", character: "zip", viewport: { width: 1366, height: 768 }, mobile: false },
];

async function open(browser: Browser, s: (typeof SCREENS)[number]): Promise<Page> {
  const ctx = await browser.newContext({ viewport: s.viewport, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  await page.addInitScript((c) => localStorage.setItem("felt:character", c), s.character);
  await page.addInitScript(recorder);
  return page;
}

test("every win plays in full in one place on each screen, and everyone's raises show on every phone", async ({ browser }) => {
  test.setTimeout(180_000);
  const pages: Page[] = [];
  for (const s of SCREENS) pages.push(await open(browser, s));
  const [host, ...guests] = pages;
  const roomId = await createRoom(host, "Host");
  await requestBuyIn(host, 5000);
  await approveLatestRequest(host, "Host");
  for (const [i, guest] of guests.entries()) {
    await joinRoom(guest, roomId, SCREENS[i + 1].name);
    await requestBuyIn(guest, 5000);
    await approveLatestRequest(host, SCREENS[i + 1].name);
    await expect(guest.getByTestId("your-stack")).toContainText("5,000", { timeout: 10_000 });
  }

  // Four hands, each taken by whoever is first to act: a raise, then three folds.
  const winners = new Set<number>();
  for (let hand = 0; hand < 4; hand++) {
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
    for (let act = 0; act < 4; act++) {
      let turn = -1;
      await expect.poll(async () => {
        for (const [i, p] of pages.entries()) if (await p.getByTestId("action-fold").isVisible()) turn = i;
        return turn;
      }, { timeout: 15_000 }).toBeGreaterThanOrEqual(0);
      const p = pages[turn];
      if (act === 0) {
        winners.add(turn);
        await p.getByTestId("action-raise").click();
        await p.getByTestId("betcontrols-confirm").click();
      } else await p.getByTestId("action-fold").click();
      await expect(p.getByTestId("action-fold")).toBeHidden();
    }
    for (const p of pages) await expect.poll(async () => (await shown(p)).filter((s) => s.kind === "win").length, { timeout: 5000 }).toBe(hand + 1);
    for (const p of pages) await expect(p.getByTestId("ability")).toHaveCount(0, { timeout: 7000 });
  }
  expect(winners.size).toBe(4);

  for (const [i, p] of pages.entries()) {
    const all = await shown(p), wins = all.filter((s) => s.kind === "win"), raises = all.filter((s) => s.kind === "skill");
    const where = JSON.stringify(wins);
    expect(new Set(wins.map((s) => s.player)).size, "a win each").toBe(4);
    expect(new Set(raises.map((s) => s.player)).size, "everyone's raise shown").toBe(4);
    for (const s of wins) {
      expect(s.place).toBe("banner");
      expect(s.ms, where).toBeGreaterThan(ABILITY_MS.win.full - 150);
      expect(Math.abs((s.x + s.right) / 2 - (wins[0].x + wins[0].right) / 2), where).toBeLessThanOrEqual(2);
      expect(Math.abs(s.y - wins[0].y), where).toBeLessThanOrEqual(8);
    }
    if (SCREENS[i].mobile) for (const s of raises) expect(s.place).toBe("banner");
  }
});
