import { test, expect, type Page } from "./fixtures";

/**
 * The Back Room (src/lib/backRoom.ts): from the title page, one person plays
 * the Regulars one at a time, each with a house rule, then all of them, then
 * the owner; what's been won is kept on the device, and the next game opens.
 */

const IDS = ["zip", "gremlin", "riot", "ace", "jinx", "ghost", "shark", "monarch", "house", "tycoon"];
const wonUpTo = (n: number) => ({ best: Object.fromEntries(IDS.slice(0, n).map((id) => [id, 12])), losses: {} });

async function open(page: Page, opts: { won?: number; regular?: string } = {}): Promise<void> {
  // Only where there's nothing saved yet, so a reload keeps what was won since.
  await page.addInitScript(([progress, regular]) => {
    if (localStorage.getItem("felt:back-room") === null) localStorage.setItem("felt:back-room", progress);
    if (localStorage.getItem("felt:character") === null) localStorage.setItem("felt:character", regular);
  }, [JSON.stringify(wonUpTo(opts.won ?? 0)), opts.regular ?? "ace"]);
  await page.goto("/back-room");
  await expect(page.getByTestId("back-room-progress")).toHaveText(`${opts.won ?? 0}/${IDS.length}`);
}

/** Sits down against someone and has the first hand dealt. */
async function play(page: Page, id: string): Promise<void> {
  await page.getByTestId(`stage-${id}`).click();
  await page.getByTestId("back-room-play").click();
  await expect(page.getByTestId("versus")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("versus-deal").click();
  await expect(page.getByTestId("versus")).toHaveCount(0);
}

const visible = (page: Page, id: string) => page.getByTestId(id).isVisible().catch(() => false);

test.describe("The Back Room", () => {
  test("from the title page to a table with one Regular, and back to it after leaving", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("felt:character", "ace"));
    await page.getByTestId("back-room-trigger").click();
    await page.waitForURL("**/back-room");

    // One game open, the rest behind it.
    await expect(page.getByTestId("stage-zip")).toHaveAttribute("data-state", "open");
    for (const id of IDS.slice(1)) await expect(page.getByTestId(`stage-${id}`)).toHaveAttribute("data-state", "locked");
    await page.getByTestId("stage-shark").click();
    await expect(page.getByTestId("back-room-play")).toBeDisabled();
    await expect(page.getByTestId("back-room-play")).toContainText("Beat Ghost first");

    await page.getByTestId("back-room-name").fill("Pat");
    await page.getByTestId("stage-zip").click();
    await page.getByTestId("back-room-play").click();
    const versus = page.getByTestId("versus");
    await expect(versus).toBeVisible({ timeout: 20_000 });
    await expect(versus).toContainText("Sprint");
    await expect(versus).toContainText("Pat");
    await expect(versus).toContainText("Zip");
    await page.getByTestId("versus-deal").click();
    await expect(versus).toHaveCount(0);

    // Zip across the table, and nothing here for a host to do.
    await expect(page.getByTestId("player-seat")).toHaveCount(1);
    await expect(page.locator('[data-testid="player-seat"][data-character="zip"]')).toBeVisible();
    await expect(page.locator(".room-title")).toContainText("Game 1");
    await expect(page.getByTestId("run-blinds")).toContainText("Up in 6 hands");
    for (const id of ["empty-seat", "room-code", "host-settings-trigger", "host-requests-trigger", "buyin-trigger", "seat-name-menu", "dare-ticket"]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }
    await expect(page.getByTestId("tell-notes").first()).toContainText("Not worked out yet.");

    // Leaving goes to the wall, which offers the way back.
    const table = page.url();
    await page.getByRole("button", { name: "Leave table" }).click();
    await page.waitForURL("**/back-room");
    await page.getByTestId("back-room-waiting").getByRole("button").click();
    await page.waitForURL(table);
    await expect(page.locator('[data-testid="player-seat"][data-character="zip"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("versus")).toHaveCount(0);
  });

  test("nobody else can sit at it", async ({ page, browser }) => {
    await open(page);
    await play(page, "zip");
    const other = await (await browser.newContext()).newPage();
    await other.goto(page.url());
    await other.getByLabel("Your display name").fill("Sam");
    await other.getByTestId("table-join-submit").click();
    const picker = other.getByTestId("character-picker-confirm");
    if (await picker.waitFor({ state: "visible", timeout: 2500 }).then(() => true, () => false)) await picker.click();
    await expect(other.locator("body")).toContainText("That table's in the Back Room: one person at a time.");
    await expect(page.getByTestId("player-seat")).toHaveCount(1);
  });

  test("a finished game says who won, writes it down once, and leads to the next", async ({ page }) => {
    test.setTimeout(420_000);
    await page.addInitScript(() => {
      // Whether the join form was ever on screen on the way.
      const w = window as unknown as { __joinForm?: boolean };
      new MutationObserver(() => { if (document.querySelector('[data-testid="table-join-submit"]')) w.__joinForm = true; }).observe(document, { childList: true, subtree: true });
    });
    await open(page, { won: 1 });
    await play(page, "gremlin");

    // All in, every hand, until somebody has the lot.
    const outcome = page.getByTestId("outcome");
    await expect(async () => {
      if (await outcome.isVisible()) return;
      if (await visible(page, "action-raise")) {
        await page.getByTestId("action-raise").click({ timeout: 1000 });
        await page.getByTestId("betcontrols-allin-preset").click({ timeout: 1500 });
        await page.getByTestId("betcontrols-confirm").click({ timeout: 1500 });
      } else {
        for (const id of ["action-allin", "action-call"]) if (await visible(page, id)) { await page.getByTestId(id).click({ timeout: 1000 }); break; }
      }
      expect(await outcome.isVisible()).toBe(true);
    }).toPass({ timeout: 380_000, intervals: [250] });

    const won = (await outcome.getAttribute("data-result")) === "won";
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("felt:back-room")!) as { best: Record<string, number>; losses: Record<string, number> });
    const after = await saved();
    if (won) expect(after.best.gremlin).toBeGreaterThan(0);
    else expect(after.losses).toEqual({ gremlin: 1 });
    await expect(outcome).toContainText(won ? "Now you know the tell" : "Watch Gremlin just before a bet.");
    // The table behind it can't be reached, and offers nothing more to do.
    await expect(page.locator(".game-page > .game-client")).toHaveAttribute("inert", "");
    await expect(page.getByTestId("start-hand-button")).toHaveCount(0);

    // Opening it again shows the same thing, and doesn't count it twice.
    await page.reload();
    await expect(outcome).toBeVisible({ timeout: 15_000 });
    expect(await saved()).toEqual(after);

    await page.evaluate(() => { (window as unknown as { __joinForm?: boolean }).__joinForm = false; });
    const before = page.url();
    await page.getByTestId(won ? "outcome-next" : "outcome-rematch").click();
    await page.waitForURL((url) => url.href !== before);
    await expect(page.getByTestId("versus")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("versus")).toContainText(won ? "Riot" : "Gremlin");
    expect(await page.evaluate(() => (window as unknown as { __joinForm?: boolean }).__joinForm)).toBe(false);
  });

  test("a ticket from the coat check brings what's been won to another device, and back", async ({ page, browser }) => {
    await open(page, { won: 2 });
    await page.getByTestId("coat-check").click();
    await page.getByTestId("coat-take").click();
    const code = page.getByTestId("coat-code");
    await expect(code).toHaveText(/^[A-Z]{3,6}-\d{4}$/);
    const ticket = (await code.textContent())!;
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("coat-dialog")).toHaveCount(0);

    // A phone that has only ever won the first game, in more hands.
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })).newPage();
    await phone.addInitScript(() => { if (!localStorage.getItem("felt:back-room")) localStorage.setItem("felt:back-room", JSON.stringify({ best: { zip: 30 }, losses: { gremlin: 1 } })); });
    await phone.goto("/back-room");
    await expect(phone.getByTestId("back-room-progress")).toHaveText("1/10");
    await phone.getByTestId("coat-check").tap();
    await phone.getByTestId("coat-input").fill("nope 1234");
    await phone.getByTestId("coat-hand-in").tap();
    await expect(phone.getByTestId("coat-said")).toHaveText("No ticket like that. Check the letters and numbers.");
    await phone.getByTestId("coat-input").fill(ticket.toLowerCase());
    await phone.getByTestId("coat-hand-in").tap();
    await expect(phone.getByTestId("coat-said")).toHaveText("Here you go. 2 of 10 games won.");
    await expect(phone.getByTestId("coat-code")).toHaveText(ticket);
    expect(await phone.evaluate(() => JSON.parse(localStorage.getItem("felt:back-room")!))).toEqual({ best: { zip: 12, gremlin: 12 }, losses: { gremlin: 1 } });
    await phone.getByRole("button", { name: "Close" }).tap();
    await expect(phone.getByTestId("stage-riot")).toHaveAttribute("data-state", "open");

    // Won on the phone since: there on the first device the next time it looks.
    await phone.evaluate(() => localStorage.setItem("felt:back-room", JSON.stringify({ best: { zip: 12, gremlin: 12, riot: 8 }, losses: {} })));
    await phone.reload();
    await expect(phone.getByTestId("back-room-progress")).toHaveText("3/10");
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("back-room-progress")).toHaveText("3/10", { timeout: 1500 });
    }).toPass({ timeout: 12_000 });
  });

  test("a game can be paused after a hand, and carried on", async ({ page }, info) => {
    test.setTimeout(120_000);
    await open(page, { won: 1 });
    await play(page, "gremlin");
    const pause = page.getByRole("button", { name: "Pause after this hand" });
    const resume = page.getByRole("button", { name: "Carry on" });
    const paused = page.getByText("Paused. They'll wait.");
    // Pause while Gremlin's thinking, and get out of the hand cheaply.
    await expect(async () => {
      if (await paused.isVisible()) return;
      if (await visible(page, "action-check")) await page.getByTestId("action-check").click({ timeout: 800 });
      else if (await visible(page, "action-fold")) await page.getByTestId("action-fold").click({ timeout: 800 });
      if (await pause.isVisible()) await pause.click({ timeout: 800 });
      expect(await paused.isVisible()).toBe(true);
    }).toPass({ timeout: 80_000, intervals: [150] });

    // Longer than it ever takes to deal the next one: nothing's dealt, and
    // nothing's offered but going on.
    await page.waitForTimeout(8_500);
    await expect(paused).toBeVisible();
    await expect(page.getByTestId("start-hand-button")).toHaveCount(0);
    await expect(page.getByText("needs at least one person")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("paused.png") });
    await resume.click();
    await expect(page.locator(".held-cards .card-3d")).toHaveCount(2, { timeout: 20_000 });
    await expect(paused).toHaveCount(0);
  });

  test("Ghost's rule: your second card is face down until the flop", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, { won: 5 });
    await play(page, "ghost");
    const mine = page.locator(".held-cards [role=img]");
    await expect(mine).toHaveCount(2);
    await expect(mine.nth(0)).not.toHaveAttribute("aria-label", "Face-down card");
    const faceDown = (await mine.nth(1).getAttribute("aria-label"))!;
    expect(faceDown).toMatch(/face.?down/i);
    // Checked or called to the flop (a fold before it is another hand, dealt the same way).
    await expect(async () => {
      for (const id of ["action-check", "action-call"]) if (await visible(page, id)) { await page.getByTestId(id).click({ timeout: 1000 }); break; }
      expect(await page.locator(".community-board .card-3d").count()).toBeGreaterThanOrEqual(3);
    }).toPass({ timeout: 100_000, intervals: [250] });
    await expect(mine.nth(1)).not.toHaveAttribute("aria-label", faceDown);
  });

  test("you can't play a Regular as themselves: another one's asked for", async ({ page }) => {
    await open(page, { won: 2, regular: "riot" });
    await page.getByTestId("stage-riot").click();
    await page.getByTestId("back-room-play").click();
    await expect(page.getByTestId("character-picker")).toBeVisible();
    await page.getByTestId("roster-riot").click();
    await expect(page.getByTestId("character-picker-confirm")).toBeDisabled();
    await page.getByTestId("roster-shark").click();
    await page.getByTestId("character-picker-confirm").click();
    await expect(page.getByTestId("versus")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("versus-deal").click();
    await expect(page.locator('[data-testid="player-seat"][data-character="riot"]')).toBeVisible();
  });

  test("everyone at once, for the ninth game", async ({ page }) => {
    await open(page, { won: 8, regular: "jinx" });
    await play(page, "house");
    await expect(page.getByTestId("player-seat")).toHaveCount(7);
    await expect(page.locator('[data-testid="player-seat"][data-character="jinx"]')).toHaveCount(0);
    await expect(page.locator(".room-title")).toContainText("Everyone");
  });

  test("the owner's game: shut until everyone's been beaten, then doors, a hall and music of its own", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, { won: 8, regular: "jinx" });
    await page.getByTestId("stage-tycoon").click();
    await expect(page.getByTestId("stage-tycoon")).toHaveAttribute("data-state", "locked");
    await expect(page.getByTestId("back-room-play")).toBeDisabled();

    await page.evaluate((won) => localStorage.setItem("felt:back-room", won), JSON.stringify(wonUpTo(9)));
    await page.reload();
    await expect(page.getByTestId("stage-tycoon")).toHaveAttribute("data-state", "open");
    await page.getByTestId("stage-tycoon").click();
    await page.getByTestId("back-room-play").click();
    const versus = page.getByTestId("versus");
    await expect(versus).toBeVisible({ timeout: 20_000 });
    await expect(versus).toHaveAttribute("data-boss", /./);
    await expect(versus).toContainText("Tycoon");
    // Nothing to wait for: it can be dealt from the first moment.
    await expect(page.getByTestId("versus-deal")).toBeEnabled();
    await page.getByTestId("versus-deal").click();
    await expect(versus).toHaveCount(0, { timeout: 10_000 });

    await expect(page.getByTestId("player-seat")).toHaveCount(1);
    const owner = page.locator('[data-testid="player-seat"][data-character="tycoon"]');
    await expect(owner).toBeVisible();
    await expect(page.locator(".room-title")).toContainText("Game 10");
    // Its hand goes on: the owner answers in good time, on every street it gets to.
    await expect(async () => {
      for (const id of ["action-check", "action-call"]) if (await visible(page, id)) { await page.getByTestId(id).click({ timeout: 1000 }); break; }
      expect(await page.getByTestId("hand-result-summary").isVisible()).toBe(true);
    }).toPass({ timeout: 80_000, intervals: [200] });
  });

  test("beating the owner is on the wall and the title page from then on", async ({ page }) => {
    await page.addInitScript((saved) => localStorage.setItem("felt:back-room", saved), JSON.stringify({ ...wonUpTo(10), seal: true }));
    await page.goto("/back-room");
    await expect(page.getByTestId("back-room-progress")).toHaveText("10/10");
    await expect(page.getByTestId("stage-tycoon")).toHaveAttribute("data-state", "beaten");
    await page.goto("/");
    await expect(page.locator(".opening-seal")).toBeVisible();
  });

  for (const [name, width, height] of [["a phone", 390, 844], ["a small phone", 360, 640], ["the smallest phone", 320, 568], ["a phone on its side", 844, 390], ["a small phone on its side", 667, 331], ["a laptop", 1280, 720], ["a big screen", 1920, 1080]] as const) {
    test(`the wall and the versus screen fit ${name}, in both languages`, async ({ browser, baseURL }) => {
      for (const lang of ["en", "zh"]) {
        const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 1000, hasTouch: width < 1000 });
        await context.addCookies([{ name: "felt-lang", value: lang, url: baseURL! }]);
        const page = await context.newPage();
        await open(page, { won: 9, regular: "riot" });
        // Everything within the window's width; every frame reachable; Play on screen.
        const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        for (const id of ["gremlin", "monarch", "house", "tycoon"]) {
          await page.getByTestId(`stage-${id}`).click();
          expect(await fits()).toBe(true);
          await expect(page.getByTestId("back-room-play")).toBeInViewport({ ratio: 0.95 });
          // Its words fit inside the button.
          expect(await page.getByTestId("back-room-play").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        }
        await page.getByTestId("back-room-play").click();
        await expect(page.getByTestId("versus")).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("versus-deal")).toBeInViewport({ ratio: 0.95 });
        await context.close();
      }
    });
  }
});
