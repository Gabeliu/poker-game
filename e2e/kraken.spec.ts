import { test, expect, type Page } from "./fixtures";

/**
 * The Kraken (src/lib/entitlements.ts, components/poker/backroom/Hatch.tsx):
 * a character nobody starts with, won by beating everyone in the Back Room.
 * The game says so from the title page on, counts down to it, and opens the
 * hatch on the win that does it.
 */

const IDS = ["zip", "gremlin", "riot", "ace", "jinx", "ghost", "shark", "monarch", "house", "tycoon"];

/** As somebody who's won this many games, on every page of this visit. */
async function having(page: Page, won: number): Promise<void> {
  await page.addInitScript((saved) => {
    // (Only where there's nothing yet, so what's won since is kept.)
    if (localStorage.getItem("felt:back-room") === null) localStorage.setItem("felt:back-room", saved);
    if (localStorage.getItem("felt:character") === null) localStorage.setItem("felt:character", "ace");
    if (localStorage.getItem("poker:displayName") === null) localStorage.setItem("poker:displayName", "Bea");
  }, JSON.stringify({ best: Object.fromEntries(IDS.slice(0, won).map((id) => [id, 12])), losses: {} }));
}

/** Makes the game being played end in a win, by telling the page it has:
 * everything after that is the page's own doing. */
async function winOnCue(page: Page): Promise<() => void> {
  let won = false;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (won && typeof message === "string" && message.startsWith('42["room:state"')) {
        const event = JSON.parse(message.slice(2)) as [string, { run?: object }];
        if (event[1].run) event[1].run = { ...event[1].run, status: "won", hands: 9 };
        return ws.send(`42${JSON.stringify(event)}`);
      }
      ws.send(message);
    });
  });
  return () => { won = true; };
}

async function winAgainst(page: Page, id: string): Promise<void> {
  const cue = await winOnCue(page);
  await page.goto("/back-room");
  await page.getByTestId(`stage-${id}`).click();
  await page.getByTestId("back-room-play").click();
  await page.getByTestId("versus-deal").click({ timeout: 25_000 });
  await expect(page.getByTestId("versus")).toHaveCount(0);
  cue();
  // Anything at all sends the next update.
  await page.locator('[data-testid="action-fold"], [data-testid="action-check"], [data-testid="action-call"]').first().click({ timeout: 30_000 });
  await expect(page.getByTestId("outcome")).toHaveAttribute("data-result", "won", { timeout: 40_000 });
}

test("the title page, the Back Room and the picker all say how the Kraken is won", async ({ page }) => {
  await having(page, 4);
  await page.goto("/");
  await expect(page.getByTestId("opening-prize")).toHaveText("Beat the Back Room, play as the Kraken");

  await page.goto("/back-room");
  const hatch = page.getByTestId("back-room-kraken");
  await expect(hatch).toContainText("Beat everyone, play as the Kraken");
  await expect(hatch).toContainText("6 to go");
  await expect(page.getByTestId("back-room-play-kraken")).toHaveCount(0);

  await page.goto("/");
  await page.getByTestId("create-table-trigger").click();
  await page.getByTestId("create-table-submit").click();
  const tile = page.getByTestId("roster-kraken");
  await expect(tile).toHaveAttribute("data-locked", "true");
  await expect(tile).toContainText("4/10");
  await tile.click();
  await expect(page.getByTestId("character-picker")).toHaveAttribute("data-char", "kraken");
  await expect(page.getByTestId("character-picker")).toContainText("Beat all 10 games in the Back Room and it’s yours to play. You’ve won 4.");
  // Its moves can be watched all the same.
  await page.getByTestId("preview-ultimate").click();
  await expect(page.locator('[data-testid="ability"][data-char="kraken"]')).toBeVisible({ timeout: 10_000 });
  // And the key goes where it's won.
  await page.getByTestId("character-picker-confirm").click();
  await page.waitForURL("**/back-room");
});

test("a win says how many are left", async ({ page }) => {
  test.setTimeout(90_000);
  await having(page, 2);
  await winAgainst(page, "riot");
  await expect(page.getByTestId("outcome-kraken")).toHaveText("7 more to beat, and the Kraken is yours to play.");
  await expect(page.getByTestId("outcome-hatch")).toHaveCount(0);
});

test("beating the last of them opens the hatch, and the Kraken can sit down at any table", async ({ page }) => {
  test.setTimeout(120_000);
  await having(page, 9);
  await winAgainst(page, "tycoon");
  await expect(page.getByTestId("outcome-kraken")).toHaveCount(0);
  await page.getByTestId("outcome-hatch").click();
  // It doesn't just hand it over: there's a conversation first.
  const reveal = page.getByTestId("kraken-reveal"), line = page.getByTestId("kraken-line");
  await expect(line).toContainText("Is it over up there?");
  await expect(reveal).not.toContainText("The Kraken is yours");
  await page.getByTestId("kraken-say-up").click();
  await expect(line).toContainText("The captain.");
  await page.getByTestId("kraken-say-hand").click();
  await expect(line).toContainText("Aces and eights.");
  // Asked already, so it isn't there to ask again; the other one is.
  await expect(page.getByTestId("kraken-say-hand")).toHaveCount(0);
  await expect(page.getByTestId("kraken-say-why")).toBeVisible();
  await page.getByTestId("kraken-say-rule").click();
  await expect(reveal.locator(".kr-beaten li")).toHaveCount(10);
  await page.getByTestId("kraken-say-yours").click();
  await expect(reveal).toContainText("The Kraken is yours");
  await page.getByTestId("kraken-reveal-play").click();
  await page.waitForURL("**/back-room");
  await expect(page.getByTestId("back-room-play-kraken")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("back-room-progress")).toHaveText("10/10");

  // Nothing left to say about it on the title page, and it's theirs to pick.
  await page.goto("/");
  await expect(page.getByTestId("create-table-trigger")).toBeVisible();
  await expect(page.getByTestId("opening-prize")).toHaveCount(0);
  await page.getByTestId("create-table-trigger").click();
  await page.getByTestId("create-table-submit").click();
  await expect(page.getByTestId("character-picker")).toHaveAttribute("data-char", "kraken");
  await expect(page.getByTestId("roster-kraken")).not.toHaveAttribute("data-locked");
  await page.getByTestId("character-picker-confirm").click();
  await page.waitForURL(/\/table\/[A-Z0-9]+/);
  // The server agrees: that's who's sitting there.
  await expect(page.locator('[data-testid="regular-trigger"][data-char="kraken"], [data-character="kraken"]').first()).toBeVisible({ timeout: 15_000 });
});

test("once it's theirs the hatch can be opened again, from the keyboard too, and skipped", async ({ page }) => {
  await having(page, 10);
  await page.goto("/back-room");
  const again = page.getByTestId("back-room-hatch-again"), reveal = page.getByTestId("kraken-reveal");
  await again.click();
  // The next thing to say is where the Enter key goes.
  await expect(page.getByTestId("kraken-say-up")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("kraken-say-why")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("kraken-line")).toContainText("I bet the whole room on one hand");
  // Escape goes to the end, and then out.
  await page.keyboard.press("Escape");
  await expect(reveal).toContainText("The Kraken is yours");
  await page.keyboard.press("Escape");
  await expect(reveal).toHaveCount(0);
  await expect(again).toBeFocused();

  await again.click();
  await page.getByTestId("kraken-skip").click();
  await page.getByTestId("kraken-reveal-later").click();
  await expect(reveal).toHaveCount(0);
  // Watching it again changes nothing by itself.
  await expect(page.getByTestId("back-room-play-kraken")).toHaveAttribute("aria-pressed", "false");
});
