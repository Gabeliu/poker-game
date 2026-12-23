import { test, expect, type Browser, type Page } from "./fixtures";
import { approveLatestRequest, confirmRegularIfAsked, createRoom, joinRoom, requestBuyIn } from "./helpers";

/**
 * G-Money's strategist (src/lib/assist.ts): nobody else's, on at once with
 * AI players, and with people only once they've all said yes. What the
 * server refuses is in tests/server/assistant.test.ts.
 */

const { CINDY_KEY = "", OWNER_KEY = "" } = process.env;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1366, height: 768 } };

const visible = (page: Page, id: string) => page.getByTestId(id).isVisible().catch(() => false);

/** Checks, calls or folds, if it's this page's turn. */
async function act(page: Page): Promise<void> {
  for (const id of ["action-check", "action-call", "action-fold"]) {
    if (await visible(page, id)) return page.getByTestId(id).click({ timeout: 2_000 }).catch(() => {});
  }
}

test.describe("The strategist, for everyone else", () => {
  test("isn't there", async ({ browser }) => {
    const page = await (await browser.newContext(LAPTOP)).newPage();
    await createRoom(page, "Bea");
    await expect(page.getByTestId("ledger-trigger")).toBeVisible();
    await expect(page.getByTestId("strategist-button")).toHaveCount(0);
    await expect(page.getByTestId("strategist")).toHaveCount(0);
  });
});

test.describe("The strategist, for G-Money", () => {
  test.skip(!CINDY_KEY || !OWNER_KEY, "needs a server with CINDY_KEY and OWNER_KEY set");

  async function gMoney(browser: Browser, options: object): Promise<{ page: Page; room: string }> {
    const page = await (await browser.newContext(options)).newPage();
    await page.goto("/");
    await page.getByTestId("create-table-trigger").click();
    await page.getByLabel("Your display name").fill("G-Money");
    await page.getByTestId("vip-pass").fill(OWNER_KEY);
    await page.getByTestId("create-table-submit").click();
    await confirmRegularIfAsked(page);
    await page.waitForURL(/\/table\/[A-Z0-9]+/);
    await requestBuyIn(page, 2000);
    await approveLatestRequest(page, "G-Money");
    return { page, room: page.url().split("/table/")[1] };
  }

  for (const [where, options] of [["a laptop", LAPTOP], ["a phone", PHONE]] as const) {
    test(`speaks on each turn against AI players, on ${where}`, async ({ browser }) => {
      test.setTimeout(120_000);
      const { page } = await gMoney(browser, options);
      await page.getByTestId("lobby-add-bot").click();
      await page.getByTestId("bot-level-hard").click();
      await page.getByTestId("bot-pick-any").click();
      const button = page.getByTestId("strategist-button"), line = page.getByTestId("strategist");
      await expect(button).toHaveAttribute("aria-pressed", "false");
      await expect(line).toHaveCount(0);
      await button.click();
      // Nobody to ask: it's simply on.
      await expect(line).toHaveAttribute("data-stage", "watching");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("practice-tag")).toHaveCount(0);
      const height = (await line.boundingBox())!.height;
      await page.getByTestId("start-hand-button").click();

      let raised = false;
      for (let turn = 0; turn < 12 && !(raised && turn >= 2); turn++) {
        await expect(async () => {
          if (await visible(page, "start-hand-button")) await page.getByTestId("start-hand-button").click({ timeout: 1_000 });
          await expect(line).toHaveAttribute("data-stage", "told", { timeout: 400 });
        }).toPass({ timeout: 40_000 });
        // A first answer straight away, and the real one before long.
        await expect(line).toHaveAttribute("data-settled", "true", { timeout: 8_000 });
        await expect(page.getByTestId("strategist-move-0")).toContainText(/\d+%/);
        // It never takes more room, or the keys' place.
        expect((await line.boundingBox())!.height).toBe(height);
        await expect(page.getByTestId("action-fold")).toBeInViewport({ ratio: 1 });
        if (turn === 0) {
          if (where === "a phone") {
            await page.getByTestId("strategist-more").click();
            await expect(page.getByTestId("strategist-sheet")).toBeVisible();
          } else await expect(page.getByTestId("strategist-more")).toBeHidden();
          const reasoning = page.getByTestId("reasoning").filter({ visible: true });
          await expect(reasoning).toContainText("Your share");
          await expect(reasoning).toContainText("no hidden cards");
          await expect(reasoning.locator(".range-grid i")).toHaveCount(169);
          if (where === "a phone") {
            await page.keyboard.press("Escape");
            await expect(page.getByTestId("strategist-sheet")).toHaveCount(0);
          }
        }
        const raise = line.locator("button[data-kind=raise]").first();
        if (!raised && (await raise.isVisible())) {
          // Tapping a raise sets the amount. Making it is up to them.
          const amount = (await raise.locator("b").innerText()).replace(/[^\d]/g, "");
          await raise.click();
          await expect(page.getByTestId("betcontrols-confirm")).toContainText(amount.replace(/\B(?=(\d{3})+$)/g, ","));
          await page.keyboard.press("Escape");
          raised = true;
        }
        await act(page);
        await expect(line).not.toHaveAttribute("data-stage", "told", { timeout: 5_000 });
      }
      expect(raised).toBe(true);
      await button.click();
      await expect(line).toHaveCount(0);
    });
  }

  test("with people, says nothing until they've all agreed, and stops when one of them says so", async ({ browser }) => {
    test.setTimeout(120_000);
    const { page, room } = await gMoney(browser, LAPTOP);
    const guest = await (await browser.newContext(PHONE)).newPage();
    await joinRoom(guest, room, "Ben");
    await requestBuyIn(guest, 2000);
    await approveLatestRequest(page, "Ben");
    await expect(guest.getByTestId("strategist-button")).toHaveCount(0);

    await page.getByTestId("strategist-button").click();
    const line = page.getByTestId("strategist"), ask = guest.getByTestId("practice-ask");
    await expect(line).toHaveAttribute("data-stage", "waiting");
    await expect(line).toContainText("Waiting for Ben");
    await expect(ask).toContainText("never from anyone’s hidden cards");
    await page.getByTestId("start-hand-button").click();
    // Whoever's turn it is, it only waits.
    await expect(async () => {
      if (await visible(guest, "action-call")) await act(guest);
      expect(await visible(page, "action-fold")).toBe(true);
    }).toPass({ timeout: 20_000 });
    await expect(line).toHaveAttribute("data-stage", "waiting");
    await expect(page.getByTestId("strategist-move-0")).toHaveCount(0);

    // Yes: on, and everyone can see it is.
    await guest.getByTestId("practice-yes").click();
    await expect(ask).toHaveCount(0);
    for (const p of [page, guest]) await expect(p.getByTestId("practice-tag")).toBeVisible();
    await expect(line).not.toHaveAttribute("data-stage", "waiting");
    // From the next hand: it hasn't followed this one.
    await expect(async () => {
      for (const p of [page, guest]) if (await visible(p, "action-fold")) await act(p);
      if (await visible(page, "start-hand-button")) await page.getByTestId("start-hand-button").click({ timeout: 1_000 });
      await expect(line).toHaveAttribute("data-stage", "told", { timeout: 1_500 });
    }).toPass({ timeout: 60_000 });

    // Any time, from the tag.
    await guest.getByTestId("practice-tag").click();
    await expect(guest.getByTestId("practice-about")).toContainText("everyone here agreed");
    await guest.getByTestId("practice-stop").click();
    await expect(line).toHaveCount(0);
    for (const p of [page, guest]) await expect(p.getByTestId("practice-tag")).toHaveCount(0);
    // And they're left alone for a while.
    await page.getByTestId("strategist-button").click();
    await expect(page.getByText("Someone just said no to that")).toBeVisible();
    await expect(guest.getByTestId("practice-ask")).toHaveCount(0);
  });

  test("against the owner, says first what it costs", async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await (await browser.newContext(LAPTOP)).newPage();
    const won = Object.fromEntries(["zip", "gremlin", "riot", "ace", "jinx", "ghost", "shark", "monarch", "house"].map((id) => [id, 12]));
    await page.addInitScript((p) => {
      localStorage.setItem("felt:back-room", p);
      localStorage.setItem("felt:character", "ace");
    }, JSON.stringify({ best: won, losses: {} }));
    await page.goto("/back-room");
    await page.getByTestId("back-room-name").fill("G-Money");
    await page.getByTestId("vip-pass").fill(OWNER_KEY);
    await page.getByTestId("stage-tycoon").click();
    await page.getByTestId("back-room-play").click();
    await page.getByTestId("versus-deal").click({ timeout: 30_000 });
    await expect(page.getByTestId("versus")).toHaveCount(0);
    await page.getByTestId("strategist-button").click();
    const warning = page.getByTestId("seal-warning");
    await expect(warning).toContainText("won’t earn the gold seal");
    await expect(page.getByTestId("strategist")).toHaveCount(0);
    await page.getByTestId("seal-warning-use").click();
    await expect(warning).toHaveCount(0);
    await expect(page.getByTestId("strategist")).toBeVisible();
  });
});
