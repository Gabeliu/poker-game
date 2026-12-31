import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/**
 * Tycoon, the premium character made for G-Money (src/lib/entitlements.ts):
 * on show to everyone, played by one. The server's side of it, including
 * forged requests, is in tests/server/premium.test.ts.
 */

const { CINDY_KEY = "", OWNER_KEY = "" } = process.env;

/** As far as the picker, from the title page. */
async function toPicker(page: Page, name: string, pass?: string): Promise<void> {
  await page.goto("/");
  await page.getByTestId("create-table-trigger").click();
  await page.getByRole("dialog").locator("input").first().fill(name);
  if (pass) await page.getByTestId("vip-pass").fill(pass);
  await page.getByTestId("create-table-submit").click();
  await expect(page.getByTestId("character-picker")).toBeVisible({ timeout: 15_000 });
}

test.describe("Tycoon, for everyone else", () => {
  for (const [where, options] of [
    ["a laptop", { viewport: { width: 1366, height: 768 } }],
    ["a phone", { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true }],
  ] as const) {
    test(`can be looked at but not picked, on ${where}`, async ({ browser }) => {
      const context = await browser.newContext(options);
      // Saved as their pick, as if that would do it.
      await context.addInitScript(() => localStorage.setItem("felt:character", "tycoon"));
      const page = await context.newPage();
      await toPicker(page, "Bea");
      const picker = page.getByTestId("character-picker");
      const confirm = page.getByTestId("character-picker-confirm");
      await expect(picker).not.toHaveAttribute("data-char", "tycoon");
      await expect(confirm).toBeEnabled();

      const tile = page.getByTestId("roster-tycoon");
      await expect(page.locator('[data-testid^="roster-"]')).toHaveCount(10);
      await expect(tile).toHaveAttribute("data-locked", "true");
      await expect(tile).toContainText("Premium");
      await expect(page.locator("[data-testid^=roster-][data-locked]")).toHaveCount(2); // and the Kraken, still to be won
      await tile.click();
      await expect(picker).toHaveAttribute("data-char", "tycoon");
      await expect(page.getByTestId("character-edition")).toHaveText("Limited edition · one of one");
      await expect(confirm).toBeDisabled();
      await expect(confirm).toBeInViewport({ ratio: 1 });

      // Every move can be previewed, the entrance included.
      for (const kind of ["skill", "ultimate", "win"]) {
        await page.getByTestId(`preview-${kind}`).click();
        await expect(page.locator(".pick-monitor [data-testid=ability]")).toBeVisible();
      }
      await page.getByTestId("preview-entrance").click();
      const entrance = page.getByTestId("entrance-preview");
      await expect(entrance.getByTestId("vip-entrance")).toHaveAttribute("data-entrance", "tycoon");
      await page.keyboard.press("Escape");
      await expect(entrance).toHaveCount(0);
      await expect(picker).toBeVisible();
      await page.getByTestId("preview-entrance").click();
      await expect(entrance).toBeVisible();
      await expect(entrance).toHaveCount(0, { timeout: 7_000 }); // or by itself

      // A Regular still works as ever.
      await page.getByTestId("roster-ace").click();
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await page.waitForURL(/\/table\/[A-Z0-9]+/);
      // And at the table it's locked too.
      await page.getByTestId("regular-trigger").first().click();
      await page.getByTestId("roster-tycoon").click();
      await expect(confirm).toBeDisabled();
    });
  }
});

test.describe("Tycoon, for G-Money", () => {
  test.skip(!CINDY_KEY || !OWNER_KEY, "needs a server with CINDY_KEY and OWNER_KEY set");

  const seat = (page: Page, name: string) => page.getByTestId("player-seat").filter({ hasText: name });

  async function atTable(browser: Browser, options: object = {}) {
    const host = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const room = await createRoom(host, "Host");
    const page = await (await browser.newContext(options)).newPage();
    await page.goto(`/table/${room}`);
    await page.locator("#name").fill("G-Money");
    await page.getByTestId("vip-pass").fill(OWNER_KEY);
    await page.getByTestId("table-join-submit").click();
    await expect(page.getByTestId("character-picker")).toBeVisible();
    await expect(page.locator("[data-testid^=roster-][data-locked]")).toHaveCount(0);
    await page.getByTestId("roster-tycoon").click();
    await page.getByTestId("character-picker-confirm").click();
    return { host, page, room };
  }

  test("unlocked with the passcode, walks in through the doors, and plays their moves at the table", async ({ browser }) => {
    test.setTimeout(100_000);
    const { host, page } = await atTable(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    // The host sees the entrance, with the line G-Money asked for.
    const entrance = host.getByTestId("vip-entrance");
    await expect(entrance).toHaveAttribute("data-entrance", "tycoon", { timeout: 10_000 });
    await expect(entrance).toContainText("All hail G-Money!");
    await expect(entrance).toHaveCount(0, { timeout: 8_000 });

    await page.locator('[data-testid="empty-seat"][data-seat-action="sit"]').first().click();
    await expect(host.locator('[data-testid="player-seat"][data-character="tycoon"]')).toHaveCount(1);
    for (const [who, name] of [[host, "Host"], [page, "G-Money"]] as const) {
      await requestBuyIn(who, 2000);
      await approveLatestRequest(host, name);
    }
    await host.getByTestId("start-hand-button").click();

    // All in, whoever's turn it is first: Tycoon's cut-in on the host's screen.
    const cutIn = host.locator('[data-testid="ability"][data-char="tycoon"]');
    await expect(async () => {
      if (await host.getByTestId("action-call").isVisible().catch(() => false)) await host.getByTestId("action-call").click({ timeout: 1000 });
      expect(await page.getByTestId("action-raise").isVisible()).toBe(true);
    }).toPass({ timeout: 20_000 });
    await page.getByTestId("action-raise").click();
    await page.getByTestId("betcontrols-allin-preset").click();
    await page.getByTestId("betcontrols-confirm").click();
    await expect(cutIn).toBeVisible({ timeout: 5_000 });
    await expect(seat(host, "G-Money")).toBeVisible();
    // It takes nothing over: the host can answer once it's their turn.
    await expect(host.getByTestId("action-fold")).toBeVisible({ timeout: 8_000 });
    await host.getByTestId("action-fold").click();
    // And the pot's theirs, with the win to go with it (the all-in may still
    // be on its way out).
    await expect(host.locator('[data-testid="ability"][data-char="tycoon"][data-kind="win"]')).toBeVisible({ timeout: 8_000 });
  });

  test("every game in the Back Room is open to G-Money, and to nobody else, on a phone", async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })).newPage();
    const locked = page.locator('[data-testid^="stage-"][data-state="locked"]');
    const pass = page.getByTestId("vip-pass");
    const play = page.getByTestId("back-room-play");
    await page.goto("/back-room");
    await expect(locked).toHaveCount(9);
    const name = page.getByTestId("back-room-name");
    await name.fill("Bea");
    await page.getByTestId("stage-shark").tap();
    await expect(play).toBeDisabled();

    // The name alone opens nothing, and a wrong passcode says so.
    await name.fill("g-money");
    await expect(play).toHaveText("Open every door");
    await play.tap();
    await expect(page.getByTestId("vip-pass-error")).toHaveText("That name is G-Money's. Enter the passcode, or pick another name.");
    await pass.fill("not it");
    await pass.blur();
    await expect(page.getByTestId("vip-pass-error")).toHaveText("That's not the G-Money passcode.");
    await expect(locked).toHaveCount(9);

    await pass.fill(OWNER_KEY);
    await play.tap();
    await expect(locked).toHaveCount(0);
    await expect(page.getByTestId("back-room-progress")).toHaveText("0/10"); // open isn't beaten
    await expect(play).toHaveText("Play Shark");

    // Remembered; and it goes with the name.
    await name.fill("Bea");
    await expect(locked).toHaveCount(9);
    await name.fill("G-Money");
    await expect(locked).toHaveCount(0);
    await page.getByTestId("stage-shark").tap();
    await play.tap();
    if (await page.getByTestId("character-picker").waitFor({ timeout: 2500 }).then(() => true, () => false)) await page.getByTestId("character-picker-confirm").tap();
    await expect(page.getByTestId("versus")).toContainText("Shark", { timeout: 20_000 });
    await page.goto("/back-room");
    await expect(locked).toHaveCount(0);
  });

  test("a reload keeps it; another name doesn't have it", async ({ browser }) => {
    const { host, page, room } = await atTable(browser);
    await expect(host.getByTestId("vip-entrance")).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByTestId("buyin-trigger")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("regular-trigger").first().click();
    await expect(page.getByTestId("roster-tycoon")).not.toHaveAttribute("data-locked");
    await expect(page.getByTestId("character-picker-confirm")).toHaveAttribute("aria-pressed", "true");

    const guest = await (await browser.newContext()).newPage();
    await joinRoom(guest, room, "Money");
    await guest.getByTestId("regular-trigger").first().click();
    await expect(guest.getByTestId("roster-tycoon")).toHaveAttribute("data-locked", "true");
  });

  test("changing character half way through still clears the entrance, and changing back doesn't start it again", async ({ browser }) => {
    const { host, page } = await atTable(browser);
    const entrance = host.getByTestId("vip-entrance");
    await expect(entrance).toBeVisible({ timeout: 10_000 });
    for (const id of ["riot", "tycoon"]) { // (the host has Ace)
      if (id === "tycoon") await expect(entrance).toHaveCount(0, { timeout: 7_000 });
      await page.getByTestId("regular-trigger").first().click();
      await page.getByTestId(`roster-${id}`).click();
      await page.getByTestId("character-picker-confirm").click();
      await expect(page.getByTestId("character-picker")).toHaveCount(0);
    }
    await host.waitForTimeout(1500);
    await expect(entrance).toHaveCount(0);
  });

  test("plays someone else in the owner's own game: Tycoon can't sit across from Tycoon", async ({ browser }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext();
    const won = ["zip", "gremlin", "riot", "ace", "jinx", "ghost", "shark", "monarch", "house"];
    await context.addInitScript((saved) => {
      localStorage.setItem("felt:back-room", saved);
      localStorage.setItem("felt:character", "tycoon");
    }, JSON.stringify({ best: Object.fromEntries(won.map((id) => [id, 12])), losses: {} }));
    const page = await context.newPage();
    await page.goto("/back-room");
    await page.getByTestId("stage-tycoon").click();
    await page.getByTestId("back-room-name").fill("G-Money");
    await page.getByTestId("vip-pass").fill(OWNER_KEY);
    await page.getByTestId("back-room-play").click();
    await expect(page.getByTestId("character-picker")).toBeVisible({ timeout: 15_000 });
    const confirm = page.getByTestId("character-picker-confirm");
    await page.getByTestId("roster-tycoon").click();
    await expect(confirm).toBeDisabled();
    await page.getByTestId("roster-shark").click();
    await confirm.click();
    await expect(page.getByTestId("versus")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("versus-deal").click();
    await expect(page.locator('[data-testid="player-seat"][data-character="tycoon"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.self-seat .seat-character[data-character="shark"]')).toBeVisible();
  });

  test("in Chinese, too", async ({ browser, baseURL }) => {
    const context = await browser.newContext();
    await context.addCookies([{ name: "felt-lang", value: "zh", url: baseURL! }]);
    const page = await context.newPage();
    await toPicker(page, "G-Money", OWNER_KEY);
    await page.getByTestId("roster-tycoon").click();
    await expect(page.getByTestId("character-edition")).toHaveText("限量典藏 · 全球仅此一位");
    await page.getByTestId("character-picker-confirm").click();
    await expect(page.getByTestId("vip-entrance")).toContainText("恭迎G总！", { timeout: 15_000 });
  });
});
