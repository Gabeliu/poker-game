import { devices, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { approveLatestRequest, cardCoverReport, createRoom, goAllIn, joinRoom, playHandToCompletion, requestBuyIn, watchCardCover } from "./helpers";

/**
 * The stamps that land on the pot — the heads-up all-in face-off, run it
 * once / twice, each hand's name — and the face-off's burst never cover a
 * card, on a short laptop window or a phone, and never get in the way of
 * the decision they announce. Nor does any lettering at a seat (a callout,
 * a payout) cover a card that is face up.
 */

const iphone = devices["iPhone 13"];
const SCREENS: { name: string; options: BrowserContextOptions }[] = [
  { name: "laptop 1366×650", options: { viewport: { width: 1366, height: 650 } } },
  { name: "phone", options: { viewport: iphone.viewport, userAgent: iphone.userAgent, deviceScaleFactor: iphone.deviceScaleFactor, isMobile: true, hasTouch: true } },
];

async function headsUp(browser: Browser, options: BrowserContextOptions) {
  const pages: Page[] = [];
  for (let i = 0; i < 2; i++) {
    const page = await (await browser.newContext(options)).newPage();
    await watchCardCover(page);
    pages.push(page);
  }
  const [host, guest] = pages;
  const roomId = await createRoom(host, "Host");
  await requestBuyIn(host, 1000);
  await approveLatestRequest(host, "Host");
  await joinRoom(guest, roomId, "Guest");
  await requestBuyIn(guest, 1000);
  await approveLatestRequest(host, "Guest");
  await expect(guest.getByTestId("your-stack")).toContainText("1,000", { timeout: 10_000 });
  await host.getByTestId("start-hand-button").click();
  await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
  return { host, guest };
}

/** Whoever is first to act shoves; the other calls it off. */
async function shoveAndCall(host: Page, guest: Page) {
  let first: Page | null = null;
  await expect.poll(async () => {
    for (const page of [host, guest]) if (await page.getByTestId("action-raise").isVisible()) first = page;
    return first !== null;
  }, { timeout: 10_000 }).toBe(true);
  if (!first) throw new Error("nobody to act");
  await goAllIn(first);
  const other = first === host ? guest : host;
  await expect(other.getByTestId("action-call")).toBeVisible({ timeout: 10_000 });
  await goAllIn(other);
}

for (const screen of SCREENS) {
  test(`table effects never cover a card or block the decision (${screen.name})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { host, guest } = await headsUp(browser, screen.options);
    await shoveAndCall(host, guest);

    // The stamps are brief: each page's watcher notes them as they appear.
    const stamps = (page: Page) => cardCoverReport(page).then((report) => report.stamps);
    for (const page of [host, guest]) {
      await expect.poll(() => stamps(page), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^faceoff\|/));
    }
    // Decided while the face-off is still playing: the buttons take the click.
    await host.getByTestId("runit-twice").click({ timeout: 2_000 });
    await guest.getByTestId("runit-twice").click({ timeout: 2_000 });
    for (const page of [host, guest]) {
      await expect.poll(() => stamps(page), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^runit\|.*twice/i));
    }

    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    await expect(guest.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    // Let the last hand's-name stamp play out.
    await host.waitForTimeout(2_500);

    // A hand checked and called down: the last action and the reveal land
    // together, then the payout plays over the winner's shown cards.
    for (const [page, name] of [[host, "Host"], [guest, "Guest"]] as const) {
      if ((await page.getByTestId("your-stack").textContent())?.replace(/\D/g, "") !== "0") continue;
      await requestBuyIn(page, 1000);
      await approveLatestRequest(host, name);
    }
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("hand-result-summary")).toHaveCount(0);
    await playHandToCompletion([host, guest]);
    await host.waitForTimeout(2_500);

    for (const page of [host, guest]) {
      const report = await cardCoverReport(page);
      expect(report.fits.some((f) => f.startsWith("faceoff"))).toBe(true);
      expect(report.fits.some((f) => f.startsWith("runit"))).toBe(true);
      expect(report.fits.some((f) => f.startsWith("showdown"))).toBe(true);
      // Every stamp lets clicks through to whatever is beneath it.
      expect(report.stamps.filter((s) => !s.endsWith("|none"))).toEqual([]);
      expect(report.stampFrames, "stamps were checked while on screen").toBeGreaterThan(20);
      expect(report.underFrames, "the face-off's burst was checked").toBeGreaterThan(5);
      expect([...new Set(report.covers)]).toEqual([]);
    }
  });
}
