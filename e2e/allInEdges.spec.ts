import { devices, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { approveLatestRequest, cardCoverReport, createRoom, goAllIn, joinRoom, requestBuyIn, watchCardCover } from "./helpers";

/**
 * All-ins past the plain heads-up one. Three players all in for different
 * amounts: side pots, and no face-off or run-it choice (that is for two).
 * A side pot, then a fold that leaves two: they get the face-off and the
 * choice, and a disagreement runs it once. Through all of it the table's
 * effects never cover a card and let every click through.
 */

const iphone = devices["iPhone 13"];
const SCREENS: { name: string; options: BrowserContextOptions }[] = [
  { name: "laptop", options: { viewport: { width: 1366, height: 650 } } },
  { name: "phone", options: { viewport: iphone.viewport, userAgent: iphone.userAgent, deviceScaleFactor: iphone.deviceScaleFactor, isMobile: true, hasTouch: true } },
];
const NAMES = ["Host", "Second", "Third"] as const;

/** Three seated players with these stacks, the first hand dealt. */
async function threeHanded(browser: Browser, stacks: [number, number, number], options: BrowserContextOptions = {}) {
  const pages: Page[] = [];
  for (let i = 0; i < 3; i++) {
    const page = await (await browser.newContext(options)).newPage();
    await watchCardCover(page);
    pages.push(page);
  }
  const roomId = await createRoom(pages[0], NAMES[0]);
  await requestBuyIn(pages[0], stacks[0]);
  await approveLatestRequest(pages[0], NAMES[0]);
  for (let i = 1; i < 3; i++) {
    await joinRoom(pages[i], roomId, NAMES[i]);
    await requestBuyIn(pages[i], stacks[i]);
    await approveLatestRequest(pages[0], NAMES[i]);
    await expect(pages[i].getByTestId("your-stack")).toContainText(stacks[i].toLocaleString("en-US"), { timeout: 10_000 });
  }
  await pages[0].getByTestId("start-hand-button").click();
  await expect(pages[0].getByTestId("start-hand-button")).toHaveCount(0);
  return pages;
}

/** Their go, counting a raise panel they have open (it has no Fold). */
const myTurn = async (page: Page) =>
  (await page.getByTestId("action-fold").isVisible().catch(() => false)) ||
  (await page.getByTestId("betcontrols-confirm").isVisible().catch(() => false));

/** Whoever's turn it is, or null once nobody's comes up. */
async function whoseTurn(pages: Page[], timeout = 10_000): Promise<Page | null> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const page of pages) if (await myTurn(page)) return page;
    await pages[0].waitForTimeout(50);
  }
  return null;
}

/** Acts, then waits for the turn to have really moved on. */
async function act(page: Page, move: (page: Page) => Promise<void>) {
  await move(page);
  await expect.poll(() => myTurn(page), { timeout: 10_000 }).toBe(false);
}

const callOrCheck = async (page: Page) => {
  const call = page.getByTestId("action-call");
  await ((await call.isVisible()) ? call : page.getByTestId("action-check")).click();
};
const minBet = async (page: Page) => {
  await page.getByTestId("action-raise").click();
  await page.getByTestId("betcontrols-confirm").click();
};
const fold = (page: Page) => page.getByTestId("action-fold").click();
/** All in if that is still open to them; a check if everyone else already is. */
const shove = async (page: Page) => {
  for (const id of ["action-raise", "action-call", "action-allin"]) {
    if (await page.getByTestId(id).isVisible()) return goAllIn(page);
  }
  await page.getByTestId("action-check").click();
};

const boardSize = (page: Page) => page.locator('[aria-label="Community cards"] [role="img"]').count();

/** Plays one street: `move` picks each action, until the board grows past
 * `cards` or the betting is over. */
async function street(pages: Page[], cards: number, move: (page: Page, n: number) => (page: Page) => Promise<void>) {
  for (let n = 0; n < 12; n++) {
    const page = await whoseTurn(pages, 4_000);
    if (!page || (await boardSize(pages[0])) > cards) return;
    await act(page, move(page, n));
  }
}

async function sounds(page: Page): Promise<string[]> {
  return page.evaluate(() => (window.__feltAudioLog ?? []).map((e) => e.event as string));
}

async function expectClean(pages: Page[]) {
  for (const page of pages) {
    const report = await cardCoverReport(page);
    expect([...new Set(report.covers)]).toEqual([]);
    expect(report.stamps.filter((s) => !s.endsWith("|none"))).toEqual([]);
    expect(report.potStampsAtOnce).toBeLessThanOrEqual(1);
  }
}

for (const screen of SCREENS) {
  test(`three all in for different amounts: side pots, and no face-off or choice (${screen.name})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const pages = await threeHanded(browser, [300, 600, 1000], screen.options);
    // Everyone shoves or calls it off.
    for (let n = 0; n < 6; n++) {
      const page = await whoseTurn(pages, 4_000);
      if (!page) break;
      await act(page, shove);
    }
    // 300 from each, 300 more from the two bigger stacks; the last 400 is
    // nobody's to win and goes straight back.
    await expect(pages[0].getByText("Side 1 600")).toBeAttached({ timeout: 10_000 });
    for (const page of pages) {
      await expect(page.getByTestId("hand-result-summary")).toBeVisible({ timeout: 30_000 });
    }
    await pages[0].waitForTimeout(2_500);

    for (const page of pages) {
      await expect(page.locator('[data-testid^="runit-decision"]')).toHaveCount(0);
      const report = await cardCoverReport(page);
      expect(report.stamps.filter((s) => /^(faceoff|runit)\|/.test(s))).toEqual([]);
      expect(report.fits.some((f) => f.startsWith("showdown"))).toBe(true);
      const log = await sounds(page);
      expect(log).not.toContain("allin-showdown");
      expect(log.filter((e) => e.startsWith("runit"))).toEqual([]);
    }
    await expectClean(pages);
  });
}

test("a side pot, then a fold: the two left get the face-off and the choice, and a split decision runs it once", async ({ browser }) => {
  test.setTimeout(150_000);
  const pages = await threeHanded(browser, [200, 1000, 1000]);
  const [short] = pages;
  const big = pages.slice(1);

  // Preflop: the short stack shoves, the others just call.
  await street(pages, 0, (page) => (page === short ? shove : callOrCheck));
  await expect.poll(() => boardSize(pages[0]), { timeout: 10_000 }).toBe(3);
  // Flop: one big stack bets, the other calls — a side pot between them.
  await street(big, 3, (_page, n) => (n === 0 ? minBet : callOrCheck));
  await expect.poll(() => boardSize(pages[0]), { timeout: 10_000 }).toBe(4);
  // Turn: one bets, the other gives up — two players are left, one all in.
  const folded: { page?: Page } = {};
  await street(big, 4, (page, n) => {
    if (n === 0) return minBet;
    folded.page = page;
    return fold;
  });
  const folder = folded.page;
  if (!folder) throw new Error("nobody folded");
  const bettor = big.find((page) => page !== folder)!;

  for (const page of pages) {
    await expect.poll(async () => (await cardCoverReport(page)).stamps, { timeout: 10_000 })
      .toContainEqual(expect.stringMatching(/^faceoff\|/));
  }
  // Only the two left choose; the one who folded watches.
  await expect(folder.getByTestId("runit-decision-pending")).toBeVisible();
  await short.getByTestId("runit-twice").click();
  await expect(short.getByTestId("runit-decision-waiting")).toBeVisible();
  // The one still choosing, and the one watching, both see who asked.
  await expect(bettor.getByTestId("runit-asked")).toBeVisible();
  await expect(folder.getByTestId("runit-asked")).toBeVisible();
  await bettor.getByTestId("runit-once").click();

  for (const page of pages) {
    await expect.poll(async () => (await cardCoverReport(page)).stamps, { timeout: 10_000 })
      .toContainEqual(expect.stringMatching(/^runit\|Run it once/));
  }
  for (const page of pages) {
    await expect(page.getByTestId("hand-result-summary")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-boards="2"]')).toHaveCount(0);
  }
  // The flop's bet and call are a pot of their own, which only the bettor can win.
  await expect(pages[0].getByText(/Side 1/)).toBeAttached();
  await pages[0].waitForTimeout(2_500);

  for (const page of pages) {
    const report = await cardCoverReport(page);
    expect(report.stamps.filter((s) => s.startsWith("faceoff|"))).toHaveLength(1);
    expect(report.stamps.filter((s) => s.startsWith("runit|"))).toEqual([expect.stringMatching(/Run it once/)]);
    const log = await sounds(page);
    expect(log.filter((e) => e === "allin-showdown")).toHaveLength(1);
    expect(log.filter((e) => e === "runit-once")).toHaveLength(1);
    expect(log).not.toContain("runit-twice");
  }
  // The player who asked for twice heard their pick lock in; nobody else did.
  expect(await sounds(short)).toContain("runit-lock");
  expect(await sounds(folder!)).not.toContain("runit-lock");
  await expectClean(pages);
});
