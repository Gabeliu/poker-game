import { test, expect, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/** Things for the table around the poker: what beats what, settling up at
 * the end of the night, and the paper about it. */

/** Two people with chips at a table: whoever has it open, and Ana. */
async function table(host: Page, guest: Page): Promise<string> {
  const room = await createRoom(host, "Ben");
  await requestBuyIn(host, 2_000);
  await approveLatestRequest(host, "Ben").catch(() => {}); // (the host's own may go straight through)
  await joinRoom(guest, room, "Ana");
  await requestBuyIn(guest, 2_000);
  await approveLatestRequest(host, "Ana");
  await expect(host.getByTestId("start-hand-button").first()).toBeEnabled({ timeout: 10_000 });
  return room;
}

/** One hand that the guest gives up as soon as it's their turn. */
async function winOne(host: Page, guest: Page): Promise<void> {
  await host.getByTestId("start-hand-button").first().click();
  await expect(async () => {
    if (await host.getByTestId("hand-result-summary").isVisible()) return;
    for (const [page, id] of [[guest, "action-fold"], [host, "action-call"], [host, "action-check"]] as const) {
      const key = page.getByTestId(id);
      if (await key.isVisible()) await key.click({ timeout: 6_000 }); // (two Safari pages drawn without a graphics card are slow)
    }
    expect(await host.getByTestId("hand-result-summary").isVisible()).toBe(true);
  }).toPass({ timeout: 60_000, intervals: [200] });
}

test("what beats what is in the guide, in the settings, and behind your own hand", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByTestId("guide-trigger").click();
  await expect(page.getByTestId("hand-ranks").getByRole("listitem")).toHaveCount(10);
  await expect(page.getByTestId("hand-ranks").getByRole("listitem").first()).toContainText("Royal flush");

  const guest = await (await browser.newContext()).newPage();
  await table(page, guest);
  await page.getByTestId("sound-control-trigger").click();
  await page.getByTestId("hand-guide-trigger").click();
  await expect(page.getByTestId("hand-guide")).toBeVisible();
  await expect(page.getByTestId("hand-guide").locator("[aria-current]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("hand-guide")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Two cards: a pair or nothing yet, and that's the row that's marked.
  await page.getByTestId("start-hand-button").first().click();
  const mine = page.getByTestId("made-hand");
  await expect(mine).toBeVisible({ timeout: 15_000 });
  const pair = /^Pocket/.test((await mine.textContent()) ?? "");
  await mine.click();
  await expect(page.getByTestId("hand-guide").locator("[aria-current]")).toHaveAttribute("data-rank", pair ? "pair" : "high");
  await expect(page.getByTestId("hand-guide").locator("[aria-current]")).toBeInViewport();
});

test("settling up says who gives what to whom, and tonight's paper prints it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: browser.browserType().name() !== "firefox", hasTouch: true })).newPage();
  const room = await table(page, guest);

  // Nobody's up yet: nothing to settle and nothing to print.
  await expect(page.getByTestId("night-paper-trigger").filter({ visible: true })).toBeDisabled();
  await page.getByTestId("ledger-trigger").click();
  await expect(page.getByTestId("buyins-total")).toBeVisible();
  await expect(page.getByTestId("settle-up")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await winOne(page, guest);

  // Both of them see the same sheet.
  for (const who of [page, guest]) {
    await who.getByTestId("ledger-trigger").click();
    const row = who.getByTestId("settle-row");
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute("data-from", "Ana");
    await expect(row).toHaveAttribute("data-to", "Ben");
    expect(Number(await row.getAttribute("data-amount"))).toBeGreaterThan(0);
    await expect(who.getByTestId("settle-copy")).toBeVisible();
    if (who === guest) await who.keyboard.press("Escape");
  }
  // (Reading a clipboard back is Chromium's to allow.)
  if (browser.browserType().name() === "chromium") {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByTestId("settle-copy").click();
    await expect(page.getByText("Copied. Paste it into your chat.")).toBeVisible();
    const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
    expect(text).toContain("Noirante · Buy-ins\nBen: Bought in 2,000 · +");
    expect(text).toMatch(/If everyone stopped now\nAna gives Ben \d+ chips$/);
  }
  await page.keyboard.press("Escape");

  await page.getByTestId("night-paper-trigger").filter({ visible: true }).click();
  const front = page.getByTestId("night-paper-page");
  await expect(front).toBeVisible({ timeout: 15_000 });
  await expect(front).toHaveAttribute("alt", /Ben.*Up \d+ after 1 hand\./);
  expect(await front.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1080, 1350]);
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByTestId("night-paper-save").click()]);
  expect(saved.suggestedFilename()).toBe(`noirante-${room}.png`);
  await expect(page.getByTestId("night-paper-save")).toBeInViewport({ ratio: 1 });
  for (const size of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 640, height: 312 }]) {
    await page.setViewportSize(size);
    await expect(page.getByTestId("night-paper-save")).toBeInViewport({ ratio: 1 });
    await expect(front).toBeInViewport({ ratio: 1 });
  }
});

test("a key pointed at by its bottom edge lifts and stays lifted", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const guest = await (await browser.newContext()).newPage();
  await table(page, guest);
  const start = page.getByTestId("start-hand-button").first();
  await page.mouse.move(5, 5);
  const box = (await start.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 1.5);
  // It used to slip off the pointer as it rose, drop back onto it, and shake.
  const lost = await start.evaluate(async (key) => {
    let left = 0, on = key.matches(":hover");
    for (const end = performance.now() + 1_200; performance.now() < end; ) {
      await new Promise((frame) => requestAnimationFrame(frame));
      const now = key.matches(":hover");
      if (on && !now) left++;
      on = now;
    }
    return { left, on };
  });
  expect(lost).toEqual({ left: 0, on: true });
});
