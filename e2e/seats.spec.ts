import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/** The seats on a phone: whose they are, changing yours, and what a tap on
 * someone's picture does. */

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };

async function two(browser: Browser, guestName: string, chips = 5000): Promise<[Page, Page]> {
  const host = await (await browser.newContext(PHONE)).newPage(), guest = await (await browser.newContext(PHONE)).newPage();
  const roomId = await createRoom(host, "B-Money");
  await requestBuyIn(host, chips);
  await approveLatestRequest(host, "B-Money");
  await joinRoom(guest, roomId, guestName);
  await requestBuyIn(guest, chips);
  await approveLatestRequest(host, guestName);
  await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", String(chips), { timeout: 10_000 });
  return [host, guest];
}

test("you can change seats between hands, never during one", async ({ browser }) => {
  const [host, guest] = await two(browser, "Bob");
  // Seats go round from your own: where the host sits, seen from Bob's.
  const spot = () => guest.getByTestId("player-seat").evaluate((el) => (el as HTMLElement).style.left + (el as HTMLElement).style.top);
  const before = await spot();
  const open = guest.locator('[data-testid="empty-seat"][data-seat-action="menu"]');
  await open.first().tap();
  await guest.getByTestId("seat-move").tap();
  await expect(guest.getByTestId("seat-menu")).toHaveCount(0);
  await expect.poll(spot).not.toBe(before);
  await expect(guest.getByTestId("player-seat")).toHaveCount(1);
  await expect(open).toHaveCount(6);

  await host.getByTestId("start-hand-button").click();
  await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
  await open.first().tap();
  await expect(guest.getByTestId("seat-move")).toBeDisabled();
  await expect(guest.getByTestId("seat-menu")).toContainText("You can change seats once this hand is over.");
  // The hand ends with the menu open: now it's allowed.
  await expect.poll(async () => {
    for (const p of [host, guest]) {
      const fold = p.getByTestId("action-fold");
      if (await fold.isVisible()) { await fold.dispatchEvent("click"); return true; }
    }
    return false;
  }).toBe(true);
  await expect(guest.getByTestId("seat-move")).toBeEnabled();
  const during = await spot();
  await guest.getByTestId("seat-move").tap();
  await expect.poll(spot).not.toBe(during);
});

test("a tap anywhere on someone's picture opens the throw menu, for the host too", async ({ browser }) => {
  const [host, guest] = await two(browser, "Bob");
  for (const page of [host, guest]) {
    const box = (await page.locator(".player-seat .seat-avatar").boundingBox())!;
    // Its middle and each corner (the bottom left one used to remove them,
    // and the host's crown on the top left took the tap).
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
      await page.touchscreen.tap(box.x + box.width * x, box.y + box.height * y);
      await expect(page.getByTestId("throw-menu")).toBeVisible();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("throw-menu")).toHaveCount(0);
    }
  }
  // Removing a player is in the table's settings.
  await host.getByTestId("host-settings-trigger").click();
  await host.getByRole("tab", { name: "Players" }).click();
  await expect(host.getByRole("button", { name: "Remove" })).toBeVisible();
});

test("names show in full on everyone's screen, and big stacks are short", async ({ browser }) => {
  const long = "Maximilian Featherstone";
  const [host, guest] = await two(browser, long, 5_000_000);
  for (const [page, selector, name] of [[host, ".seat-name", long], [guest, ".seat-name", "B-Money"], [guest, ".self-name", long], [host, ".self-name", "B-Money"]] as const) {
    const el = page.locator(selector);
    await expect(el).toContainText(name);
    const fits = await el.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect(), plate = node.closest(".seat-panel, .self-seat")!.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { cut: style.textOverflow === "ellipsis" || node.scrollWidth > node.clientWidth, inside: text.left >= plate.left - 1 && text.right <= plate.right + 1, size: parseFloat(style.fontSize) };
    });
    expect(fits, name).toMatchObject({ cut: false, inside: true });
    expect(fits.size).toBeGreaterThanOrEqual(7.5);
  }
  await expect(host.locator(".player-seat .chip-stack").first()).toHaveText("5M");
  await expect(host.locator(".player-seat .chip-stack").first()).toHaveAttribute("title", "5,000,000");
  await expect(guest.getByTestId("your-stack")).toContainText("5M");
});

test("tapping a text box never zooms an iPhone in: every one is at least 16px on touch screens", async ({ browser }) => {
  const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("input, textarea, select")]
    .filter((el) => el.offsetParent && !["range", "checkbox", "radio"].includes((el as HTMLInputElement).type) && parseFloat(getComputedStyle(el).fontSize) < 16)
    .map((el) => el.outerHTML.slice(0, 120)));
  const entry = await (await browser.newContext(PHONE)).newPage();
  await entry.goto("/");
  await entry.getByTestId("create-table-trigger").click();
  await expect(entry.getByLabel("Your display name")).toBeVisible();
  expect(await small(entry)).toEqual([]);

  const [host, guest] = await two(browser, "Bob");
  await guest.getByRole("button", { name: /chat/i }).first().tap();
  await expect(guest.getByLabel("Chat message").filter({ visible: true })).toHaveCount(1);
  expect(await small(guest)).toEqual([]);
  await host.getByTestId("buyin-trigger").tap();
  await expect(host.getByLabel("Amount")).toBeVisible();
  expect(await small(host)).toEqual([]);
  await host.keyboard.press("Escape");
  await host.getByTestId("host-settings-trigger").click();
  await expect(host.getByRole("dialog")).toBeVisible();
  expect(await small(host)).toEqual([]);
});
