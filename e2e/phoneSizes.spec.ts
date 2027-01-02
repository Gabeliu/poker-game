import { test, expect, devices, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/**
 * The same hand on phones of every shape: what Safari leaves of the screen
 * between its bars, from the smallest iPhone still in use to a big one, held
 * upright and on its side. Whatever you have to press is on the screen
 * without scrolling, big enough for a thumb, and the table above it is still
 * a table you can read.
 */
const SIZES = [
  { name: "iPhone", width: 390, height: 664 },
  { name: "small Android", width: 360, height: 640 },
  { name: "iPhone SE", width: 375, height: 553 },
  { name: "first iPhone SE", width: 320, height: 568 },
  { name: "big phone", width: 430, height: 800 },
  { name: "iPhone sideways", width: 844, height: 390 },
  { name: "iPhone SE sideways", width: 667, height: 331 },
];
type Size = (typeof SIZES)[number];

async function phonePage(browser: Browser): Promise<Page> {
  const iphone = devices["iPhone 13"];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, userAgent: iphone.userAgent, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  return ctx.newPage();
}

async function resize(page: Page, size: Size): Promise<void> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.waitForTimeout(250); // the table measures itself again
}

/** What's wrong with these keys at this size: off the screen, under
 * something else, or too small to hit. Empty when nothing is. */
async function keyProblems(page: Page, selectors: string[], minHeight: number): Promise<string[]> {
  return page.evaluate(
    ([sels, min]) => {
      const out: string[] = [];
      for (const sel of sels as string[]) {
        const el = document.querySelector(sel);
        if (!el) { out.push(`${sel}: missing`); continue; }
        const r = el.getBoundingClientRect();
        const at = `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${sel}: off the screen (${at})`);
        if (r.height < (min as number)) out.push(`${sel}: too small (${at})`);
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top || !(el.contains(top) || top.contains(el))) out.push(`${sel}: covered by ${top?.className} (${at})`);
      }
      return out;
    },
    [selectors, minHeight] as const,
  );
}

/** How much of the room it has the table takes, along whichever side is the
 * tighter fit, and how tall it is on the screen. */
async function tableSize(page: Page): Promise<{ fill: number; height: number }> {
  return page.evaluate(() => {
    const table = document.querySelector(".poker-table")!.getBoundingClientRect();
    const stage = document.querySelector(".table-stage")!.getBoundingClientRect();
    return { fill: Math.max(table.width / stage.width, table.height / stage.height), height: table.height };
  });
}

async function whoseTurn(pages: Page[]): Promise<Page> {
  for (let i = 0; i < 80; i++) {
    for (const p of pages) if (await p.getByTestId("action-raise").isVisible().catch(() => false)) return p;
    await pages[0].waitForTimeout(150);
  }
  throw new Error("Nobody was given the turn");
}

// Safari rounds an animation's last frame away at some delays (177ms before
// a 390ms turn, say), and the back of the card stayed up with it.
test("however long a card waits to turn over, it doesn't stay face down", async ({ page }) => {
  await page.goto("/");
  const stuck = await page.evaluate(async () => {
    const cards = Array.from({ length: 500 }, (_, ms) => {
      const card = document.createElement("div");
      card.className = "card-flipper";
      card.style.cssText = `animation-delay:${ms}ms;--flip-delay:${ms}ms;`;
      card.innerHTML = '<div class="card-face-front"></div><div class="card-face-back-side"></div>';
      return card;
    });
    document.body.append(...cards);
    await new Promise((done) => setTimeout(done, 1500));
    return cards.flatMap((card, ms) => (getComputedStyle(card.lastElementChild!).visibility === "hidden" ? [] : [ms]));
  });
  expect(stuck).toEqual([]);
});

test("a hand can be played on a phone of any size, either way up", async ({ browser }) => {
  test.setTimeout(120_000);
  const host = await phonePage(browser);
  const guest = await phonePage(browser);
  const roomId = await createRoom(host, "Maximiliana");
  await requestBuyIn(host, 1000);
  await approveLatestRequest(host, "Maximiliana");
  await joinRoom(guest, roomId, "Bartholomew");
  await requestBuyIn(guest, 1000);
  await approveLatestRequest(host, "Bartholomew");
  await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", "1000", { timeout: 10_000 });
  await host.getByTestId("start-hand-button").click();

  const first = await whoseTurn([host, guest]);
  const second = first === host ? guest : host;

  // Your turn: fold, call and raise.
  for (const size of SIZES) {
    await resize(first, size);
    expect.soft(await keyProblems(first, ['[data-testid="action-fold"]', '[data-testid="action-call"]', '[data-testid="action-raise"]'], 38), size.name).toEqual([]);
    const table = await tableSize(first);
    expect.soft(table.fill, `${size.name}: the table fills its room`).toBeGreaterThan(0.68);
    expect.soft(table.height, `${size.name}: the table is tall enough to read`).toBeGreaterThan(200);
    // It's the same size for whoever is waiting: nobody's seat moves because
    // the turn came round.
    await resize(second, size);
    expect.soft(Math.abs((await tableSize(second)).height - table.height), `${size.name}: the table keeps its size`).toBeLessThanOrEqual(1);
  }

  // Raising: the whole panel, with the table still there above (or beside) it.
  await first.getByTestId("action-raise").click();
  for (const size of SIZES) {
    await resize(first, size);
    const keys = ["minus", "plus", "allin-preset"].map((k) => `[data-testid="betcontrols-${k}"]`);
    expect.soft(await keyProblems(first, keys, 28), `${size.name}, raising`).toEqual([]);
    expect.soft(await keyProblems(first, ['[data-testid="betcontrols-confirm"]', '.bet-keys > button:first-child', '.bet-controls input[type="text"]'], 32), `${size.name}, raising`).toEqual([]);
    expect.soft((await tableSize(first)).height, `${size.name}: the table while raising`).toBeGreaterThan(150);
    // An iPhone zooms the whole page into any smaller type you tap.
    expect.soft(await first.locator('.bet-controls input[type="text"]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  }
  await first.getByTestId("betcontrols-allin-preset").click();
  await first.getByTestId("betcontrols-confirm").click();
  await expect(second.getByTestId("action-call")).toBeVisible({ timeout: 10_000 });
  await second.getByTestId("action-call").click();

  // All in: once, or twice?
  await expect(first.getByTestId("runit-once")).toBeVisible({ timeout: 10_000 });
  for (const size of SIZES) {
    await resize(first, size);
    expect.soft(await keyProblems(first, ['[data-testid="runit-once"]', '[data-testid="runit-twice"]'], 38), `${size.name}, run it twice?`).toEqual([]);
  }
  await first.getByTestId("runit-twice").click();
  await second.getByTestId("runit-twice").click();

  // Afterwards: who won what, and the key for the next hand (or more chips).
  await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 60_000 });
  const next = (await host.getByTestId("start-hand-button").isVisible()) ? '[data-testid="start-hand-button"]' : '.bust-callout [data-testid="buyin-trigger"]';
  for (const size of SIZES) {
    await resize(host, size);
    expect.soft(await keyProblems(host, ['[data-testid="hand-result-summary"]', next], 34), `${size.name}, after the hand`).toEqual([]);
  }
});

test("choosing a character on a phone held sideways: the words are off the colour, and the key stays put", async ({ browser }) => {
  const page = await phonePage(browser);
  await page.goto("/");
  await page.getByTestId("create-table-trigger").click();
  await page.getByLabel("Your display name").fill("Maximiliana");
  await page.getByTestId("create-table-submit").click();
  await expect(page.getByTestId("character-picker-confirm")).toBeVisible();
  for (const size of SIZES.filter((s) => s.width > s.height)) {
    await resize(page, size);
    await page.getByTestId("roster-ghost").click();
    await page.waitForTimeout(700); // the colour slides in
    const slab = (await page.locator(".pick-slab").boundingBox())!;
    const info = (await page.locator(".pick-info").boundingBox())!;
    expect(slab.x + slab.width, `${size.name}: colour behind the words`).toBeLessThanOrEqual(info.x + 4);
    expect(await keyProblems(page, ['[data-testid="character-picker-confirm"]'], 38), size.name).toEqual([]);
    // Scrolled to the end, the preview is whole and the key is under it.
    await page.locator(".pick-info").evaluate((e) => e.scrollTo(0, 9999));
    const monitor = (await page.locator(".pick-monitor").boundingBox())!;
    const key = (await page.getByTestId("character-picker-confirm").boundingBox())!;
    expect(monitor.height).toBeGreaterThan(200);
    expect(monitor.y + monitor.height, `${size.name}: the key covers the preview`).toBeLessThanOrEqual(key.y + 4);
    expect(await keyProblems(page, ['[data-testid="character-picker-confirm"]'], 38), `${size.name}, scrolled`).toEqual([]);
    await page.locator(".pick-info").evaluate((e) => e.scrollTo(0, 0));
  }
  await page.getByTestId("character-picker-confirm").click();
  await page.waitForURL(/\/table\//);
});
