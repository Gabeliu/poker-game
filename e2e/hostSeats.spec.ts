import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/**
 * The host rearranging the table from a player's name: moving AI players and
 * people to other seats, seeing people off, and what everyone's bought in
 * for. What the server allows, and that the button, blinds and turns are
 * left alone, is in tests/services/seatService.test.ts.
 */

const SIZES = [
  ["a laptop", { viewport: { width: 1366, height: 768 } }],
  ["a phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const;

const at = (page: Page, name: string) => page.locator(`[data-testid="player-seat"][data-player-name="${name}"]`);
/** Where someone's drawn: seats go round from the viewer's own. */
const spot = (page: Page, name: string) => at(page, name).evaluate((el) => (el as HTMLElement).style.left + (el as HTMLElement).style.top);
const places = (page: Page) => page.locator('[data-seat-action="place"]');

async function table(browser: Browser, options: object): Promise<{ host: Page; guest: Page }> {
  const host = await (await browser.newContext(options)).newPage(), guest = await (await browser.newContext(options)).newPage();
  const room = await createRoom(host, "Hattie");
  await requestBuyIn(host, 2000);
  await approveLatestRequest(host, "Hattie");
  await joinRoom(guest, room, "Bob");
  await requestBuyIn(guest, 1500);
  await approveLatestRequest(host, "Bob");
  await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", "1500", { timeout: 10_000 });
  return { host, guest };
}

async function addBot(host: Page, regular: string): Promise<void> {
  await host.getByTestId("lobby-add-bot").click();
  await host.getByTestId("bot-level-easy").click();
  await host.getByTestId(`bot-pick-${regular}`).click();
}

/** Opens the host's menu for someone. */
async function menuFor(host: Page, name: string) {
  await at(host, name).getByTestId("seat-name-menu").click();
  const menu = host.locator('[data-testid="player-menu"][data-state="open"]');
  await expect(menu).toContainText(name);
  return menu;
}

/** Ends the hand by folding whoever's turn it is. */
async function foldOut(pages: Page[]): Promise<void> {
  await expect(async () => {
    for (const p of pages) {
      const fold = p.getByTestId("action-fold");
      if (await fold.isVisible().catch(() => false)) await fold.dispatchEvent("click").catch(() => {});
    }
    expect(await pages[0].getByTestId("hand-result-summary").isVisible()).toBe(true);
  }).toPass({ timeout: 40_000, intervals: [200] });
}

test("a menu opened just as another one closes stays open", async ({ page }) => {
  await createRoom(page, "Hattie");
  await page.getByTestId("host-requests-trigger").click();
  await expect(page.locator("[data-slot=popover-content]")).toBeVisible();
  // At the very moment the first one's gone, when focus was about to go back
  // to its button (and used to take the new menu with it).
  await page.evaluate(() => {
    const first = document.querySelector("[data-slot=popover-content]")!;
    const gone = new MutationObserver(() => {
      if (first.isConnected) return;
      gone.disconnect();
      document.querySelector<HTMLElement>("[data-testid=lobby-add-bot]")!.click();
    });
    gone.observe(document, { subtree: true, childList: true });
  });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("bot-menu")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("bot-menu")).toBeVisible();
  // On its own, a closed menu does give focus back to its button.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("bot-menu")).toHaveCount(0);
  await expect(page.getByTestId("lobby-add-bot")).toBeFocused();
});

for (const [where, options] of SIZES) {
  test(`the host asks a person to change seats, and they say yes or no, on ${where}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guest } = await table(browser, options);
    // Only the host has the menu.
    await expect(guest.getByTestId("seat-name-menu")).toHaveCount(0);
    const before = await spot(host, "Bob");

    const ask = async () => {
      await (await menuFor(host, "Bob")).getByTestId("player-menu-move").click();
      await expect(host.getByTestId("placing-bar")).toContainText("Where should Bob sit?");
      await expect(host.getByTestId("placing-bar")).toContainText("They’ll be asked before anything happens.");
      await expect(places(host)).toHaveCount(6);
      await places(host).nth(1).click();
      await expect(places(host)).toHaveCount(0);
      await expect(guest.getByTestId("seat-ask")).toContainText("Hattie would like you to take the glowing seat.");
      await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveAttribute("data-fate", "asked");
      expect(await spot(host, "Bob")).toBe(before);
    };

    // Choosing a seat can be called off without anyone hearing about it.
    await (await menuFor(host, "Bob")).getByTestId("player-menu-move").click();
    await host.getByTestId("placing-cancel").click();
    await expect(places(host)).toHaveCount(0);
    await expect(guest.getByTestId("seat-ask")).toHaveCount(0);

    await ask();
    for (const id of ["seat-ask-no", "seat-ask-yes"]) await expect(guest.getByTestId(id)).toBeInViewport({ ratio: 1 });
    await guest.getByTestId("seat-ask-no").click();
    await expect(guest.getByTestId("seat-ask")).toHaveCount(0);
    await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveCount(0);
    expect(await spot(host, "Bob")).toBe(before);

    await ask();
    await guest.getByTestId("seat-ask-yes").click();
    await expect.poll(() => spot(host, "Bob")).not.toBe(before);
    await expect(guest.getByTestId("seat-ask")).toHaveCount(0);
    await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveCount(0);
  });

  test(`an AI player is moved at once, or after the hand it's in, on ${where}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { host, guest } = await table(browser, options);
    await addBot(host, "ghost");
    // It makes an entrance as it sits down, then settles.
    const face = guest.locator('[data-testid="player-seat"] .seat-character[data-character="ghost"]');
    await expect(face).toBeVisible();
    await expect(face).not.toHaveAttribute("data-arriving", /./);

    const first = await spot(host, "Ghost");
    await (await menuFor(host, "Ghost")).getByTestId("player-menu-move").click();
    await expect(host.getByTestId("placing-bar")).not.toContainText("asked");
    await places(host).first().click();
    await expect.poll(() => spot(host, "Ghost")).not.toBe(first);

    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
    const second = await spot(host, "Ghost");
    const move = async () => {
      await (await menuFor(host, "Ghost")).getByTestId("player-menu-move").click();
      await places(host).first().click();
      await expect(at(guest, "Ghost").getByTestId("seat-fate")).toHaveAttribute("data-fate", "moving");
      expect(await spot(host, "Ghost")).toBe(second);
      // The seat's spoken for meanwhile.
      await expect(guest.locator('[data-testid="empty-seat"][data-kept="other"]')).toHaveCount(1);
    };
    // Thought better of, then after all.
    await move();
    await (await menuFor(host, "Ghost")).getByTestId("player-menu-cancel-move").click();
    await expect(at(guest, "Ghost").getByTestId("seat-fate")).toHaveCount(0);
    await move();
    await foldOut([host, guest]);
    await expect.poll(() => spot(host, "Ghost"), { timeout: 15_000 }).not.toBe(second);
    await expect(at(guest, "Ghost").getByTestId("seat-fate")).toHaveCount(0);
  });

  test(`removing someone in a hand says so to everyone, can be taken back, and happens when it ends, on ${where}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { host, guest } = await table(browser, options);
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);

    const remove = async () => {
      await (await menuFor(host, "Bob")).getByTestId("player-menu-remove").click();
      const yes = host.getByTestId("confirm-remove-player");
      await expect(yes).toBeInViewport({ ratio: 1 });
      return yes;
    };
    // Changing your mind at the question changes nothing.
    await remove();
    await host.keyboard.press("Escape");
    await expect(host.getByTestId("confirm-remove-player")).toHaveCount(0);
    await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveCount(0);

    await (await remove()).click();
    await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveAttribute("data-fate", "leaving");
    await expect(guest.getByTestId("leaving-notice")).toContainText("The host is removing you after this hand.");
    await (await menuFor(host, "Bob")).getByTestId("player-menu-keep").click();
    await expect(guest.getByTestId("leaving-notice")).toHaveCount(0);
    await expect(at(host, "Bob").getByTestId("seat-fate")).toHaveCount(0);

    await (await remove()).click();
    await expect(guest.getByTestId("leaving-notice")).toBeVisible();
    // Still in the hand until it's over.
    await expect(at(host, "Bob")).toHaveCount(1);
    await foldOut([host, guest]);
    await expect(host.getByTestId("seat-gone")).toContainText("Bob left", { timeout: 15_000 });
    await expect(at(host, "Bob")).toHaveCount(0);
    await expect(guest.getByTestId("removed-note")).toContainText("You’re off the table");
    await expect(guest.getByTestId("table-join-submit")).toBeVisible();
    await expect(host.getByTestId("seat-gone")).toHaveCount(0, { timeout: 6_000 });
  });

  test(`everyone can see who bought in for what, and when, on ${where}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guest } = await table(browser, options);
    const row = (name: string) => host.locator(`[data-testid="buyins-row"][data-player-name="${name}"]`);
    await requestBuyIn(guest, 500);
    await approveLatestRequest(host, "Bob");
    await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", "2000", { timeout: 10_000 });

    await host.getByTestId("ledger-trigger").click();
    await expect(row("Hattie")).toHaveAttribute("data-total", "2000");
    await expect(row("Bob")).toHaveAttribute("data-total", "2000");
    await expect(row("Bob")).toContainText("2 buy-ins");
    await expect(host.getByTestId("buyins-total")).toHaveAttribute("data-total", "4000");
    const fits = await host.getByTestId("buyins-table").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth && el.scrollWidth <= el.clientWidth + 1;
    });
    expect(fits).toBe(true);
    await host.keyboard.press("Escape");
    await expect(await menuFor(host, "Bob")).toContainText("2,000");
    await host.keyboard.press("Escape");

    // The same for a guest: the totals, then every buy-in with its time.
    await guest.getByTestId("ledger-trigger").click();
    await expect(guest.locator('[data-testid="buyins-row"]')).toHaveCount(2);
    await guest.getByTestId("buyins-tab-history").click();
    const entries = guest.getByTestId("buyins-entry");
    await expect(entries).toHaveCount(3);
    await expect(entries.first()).toHaveAttribute("data-player-name", "Bob");
    await expect(entries.first()).toHaveAttribute("data-amount", "500");
    await expect(entries.first()).toContainText("2,000 in total");
    await expect(entries.first().locator("time")).toHaveText(/^\d\d:\d\d$/);
    await guest.getByTestId("buyins-tab-mine").click();
    await expect(guest.getByTestId("own-chips")).toContainText("2,000");
    await guest.keyboard.press("Escape");

    // Someone who's gone stays on the sheet.
    await (await menuFor(host, "Bob")).getByTestId("player-menu-remove").click();
    await host.getByTestId("confirm-remove-player").click();
    await expect(at(host, "Bob")).toHaveCount(0);
    await host.getByTestId("ledger-trigger").click();
    await expect(row("Bob")).toHaveAttribute("data-total", "2000");
    await expect(row("Bob")).toContainText(/left/i);
  });
}
