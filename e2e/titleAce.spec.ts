import { test, expect, type Page } from "./fixtures";
import { confirmRegularIfAsked } from "./helpers";

// Ace breathes and his card idles, so clicks on him skip Playwright's
// "stable" wait; the hit areas are plain buttons over the art.
const poke = (page: Page) => page.getByRole("button", { name: "Poke Ace" }).click({ force: true });
const startTrick = (page: Page) => page.getByRole("button", { name: "Play Find the Ace" }).click({ force: true });

async function playRound(page: Page, slot: "Left" | "Middle" | "Right") {
  const game = page.getByTestId("find-the-ace");
  await expect(game).toHaveAttribute("data-phase", "pick", { timeout: 20_000 });
  // Face down while you choose: nothing in the page gives the ace away.
  await expect(game.locator("[data-face]")).toHaveCount(0);
  const before = Number(await page.getByTestId("ftc-streak").innerText());
  await game.getByRole("button", { name: new RegExp(`^${slot} card`) }).click();
  await expect(game).toHaveAttribute("data-phase", "done");
  // Every card turns over, left to right on screen as labelled, with one ace.
  const cards = game.getByRole("button", { name: /card: / });
  await expect(cards).toHaveCount(3);
  const boxes = await Promise.all(["Left", "Middle", "Right"].map((s) => game.getByRole("button", { name: new RegExp(`^${s} card: `) }).boundingBox()));
  expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
  expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);
  await expect(game.locator('[data-face="as"]')).toHaveCount(1);
  const won = (await game.getByRole("button", { name: new RegExp(`^${slot} card: `) }).getAttribute("data-face")) === "as";
  await expect(page.getByTestId("ftc-streak")).toHaveText(String(won ? before + 1 : 0));
  await expect(game.getByRole("button", { name: won ? "Faster!" : "Again" })).toBeVisible();
  return won;
}

test.describe("Ace on the title screen", () => {
  test("Ace answers a poke, and five quick pokes set off his spade storm", async ({ page }) => {
    await page.goto("/");
    const line = page.getByTestId("ace-line");
    await poke(page);
    await expect(line).not.toBeEmpty();
    for (let i = 0; i < 3; i++) await poke(page);
    await expect(line).toHaveText("One more poke and it's showtime.");
    await poke(page);
    await expect(line).toHaveText("Fine. Showtime!");
    await expect(page.locator(".ace-storm i")).toHaveCount(16);
    // The menu is never in his way.
    await expect(page.getByTestId("create-table-trigger")).toBeInViewport({ ratio: 1 });
    await page.getByTestId("create-table-trigger").click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("Find the Ace: a fair shuffle, the result matches the card you pick, and Done hands the ace back", async ({ page }) => {
    await page.goto("/");
    // A "Click me!" sticker sits on the top of his card (with a mouse).
    const sign = page.locator(".ace-sign-click");
    await expect(sign).toBeVisible();
    await expect(page.locator(".ace-sign-tap")).toBeHidden();
    // Both at one moment: he's still coming in when the page opens.
    const card = await page.getByRole("button", { name: "Play Find the Ace" }).elementHandle();
    await expect.poll(() => sign.evaluate((el, over) => {
      const s = el.getBoundingClientRect(), c = over!.getBoundingClientRect(), x = s.x + s.width / 2;
      return x > c.x && x < c.right && s.y + s.height / 2 < c.y + c.height * 0.25;
    }, card)).toBe(true);
    await startTrick(page);
    const game = page.getByTestId("find-the-ace");
    await expect(game).toBeVisible();
    // He shows the three first: the ace and two red decoys.
    await expect(game.locator('[data-face="as"]')).toHaveCount(1);
    await expect(game.locator('[data-face="kh"], [data-face="qh"]')).toHaveCount(2);
    const won = await playRound(page, "Middle");
    await expect(page.getByTestId("ace-line")).not.toBeEmpty();
    // Another round, then put the cards away.
    await game.getByRole("button", { name: won ? "Faster!" : "Again" }).click();
    await playRound(page, "Left");
    await game.getByRole("button", { name: "Done" }).click();
    await expect(game).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play Find the Ace" })).toBeAttached();
  });

  test("with reduced motion the swaps are shown as steps, nothing animates, and Escape puts the cards away", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await startTrick(page);
    const game = page.getByTestId("find-the-ace");
    await expect(game.locator(".ftc-card.is-swapping")).toHaveCount(2, { timeout: 5000 });
    expect(await page.getByTestId("hero-stage").evaluate((el) =>
      el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
    await playRound(page, "Right");
    await page.keyboard.press("Escape");
    await expect(game).toHaveCount(0);
  });

  test("on a phone the felt stays clear of the menu, and Ace's eye stays in view", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto("/");
    // On a touch screen the sticker says tap, not click.
    await expect(page.locator(".ace-sign-tap")).toBeVisible();
    await expect(page.locator(".ace-sign-click")).toBeHidden();
    await startTrick(page);
    const game = page.getByTestId("find-the-ace");
    await expect(game).toHaveAttribute("data-phase", "pick", { timeout: 20_000 });
    const felt = (await game.boundingBox())!;
    const menu = (await page.getByTestId("create-table-trigger").boundingBox())!;
    expect(felt.y + felt.height).toBeLessThan(menu.y);
    expect(felt.x).toBeGreaterThanOrEqual(0);
    expect(felt.x + felt.width).toBeLessThanOrEqual(390);
    const art = (await page.locator(".ace-art").boundingBox())!;
    const eye = { x: art.x + art.width * 0.617, y: art.y + art.height * 0.368 };
    const coveredEye = eye.x > felt.x && eye.x < felt.x + felt.width && eye.y > felt.y && eye.y < felt.y + felt.height;
    expect(coveredEye).toBe(false);
    await game.getByRole("button", { name: /^Left card/ }).tap();
    await expect(game).toHaveAttribute("data-phase", "done");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await ctx.close();
  });

  test("opening a table: the loading screen is Ace shuffling three cards", async ({ page }) => {
    await page.goto("/");
    // The loading screen can be up for only a moment, so note it as it mounts.
    await page.evaluate(() => {
      const w = window as unknown as { loader?: string[] };
      new MutationObserver(() => {
        const deal = document.querySelector(".loading-deal");
        if (deal && !w.loader) {
          w.loader = [String(deal.querySelectorAll(".loading-cards i").length), ...[...deal.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "")];
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByTestId("create-table-trigger").click();
    await page.getByLabel("Your display name").fill("Shuffle Check");
    await page.getByTestId("create-table-submit").click();
    await confirmRegularIfAsked(page);
    await page.waitForURL(/\/table\//);
    expect(await page.evaluate(() => (window as unknown as { loader?: string[] }).loader))
      .toEqual(["3", "/characters/ace/head.svg", "/characters/ace/head-win.svg"]);
  });
});
