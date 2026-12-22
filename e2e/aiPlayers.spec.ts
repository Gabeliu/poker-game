import { test, expect, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, goAllIn, joinRoom, requestBuyIn } from "./helpers";

/**
 * AI players at a real table, in the browser: the host seats them (from the
 * lobby, or from an open seat), they play their turns on the server, and
 * hands run start to finish with any mix of people and AI players.
 */

const BUY_IN = 5000; // the default table's 100 big blinds, which AI players bring

async function addBotFromLobby(host: Page, level: "easy" | "medium" | "hard", who = "any"): Promise<void> {
  await host.getByTestId("lobby-add-bot").click();
  await expect(host.getByTestId("bot-menu")).toBeVisible();
  await host.getByTestId(`bot-level-${level}`).click();
  await expect(host.getByTestId(`bot-level-${level}`)).toHaveAttribute("aria-checked", "true");
  await host.getByTestId(`bot-pick-${who}`).click();
  await expect(host.getByTestId("bot-menu")).toHaveCount(0);
}

async function addBotAtSeat(host: Page, level: "easy" | "medium" | "hard", who: string): Promise<void> {
  // A popover that has just been closed (the requests panel, by Escape) can
  // hand focus back as this one opens, which closes it: open it again.
  await expect(async () => {
    if (!(await host.getByTestId("seat-add-bot").isVisible())) {
      await host.locator('[data-testid="empty-seat"][data-seat-action="menu"]').first().click();
    }
    await host.getByTestId("seat-add-bot").click({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await host.getByTestId(`bot-level-${level}`).click();
  await host.getByTestId(`bot-pick-${who}`).click();
  await expect(host.getByTestId("bot-menu")).toHaveCount(0);
}

/** Every chip this page can see: the other seats' stacks and its own. */
async function chipsOnTable(page: Page): Promise<number> {
  const seats = await page.getByTestId("player-seat").evaluateAll((els) =>
    els.reduce((sum, el) => sum + Number(el.getAttribute("data-player-chips") ?? 0), 0));
  const mine = Number((await page.getByTestId("your-stack").getAttribute("data-your-chips")) ?? 0);
  return seats + mine;
}

const myChips = async (page: Page) => Number((await page.getByTestId("your-stack").getAttribute("data-your-chips")) ?? 0);

const visible = (page: Page, id: string) => page.getByTestId(id).isVisible().catch(() => false);

/**
 * Plays this page's turn, if it is one: check, else call, else fold (or all
 * in, with `shove`). The AI players' moves land whenever they like, so the
 * turn is seen arriving first and only then is the choice made: looking for
 * Check, then Call, then Fold could see Fold alone just as the turn arrives.
 */
async function takeTurn(page: Page, shove: boolean): Promise<boolean> {
  if (await visible(page, "runit-once")) {
    await page.getByTestId("runit-once").click();
    return true;
  }
  const turn = page.locator('[data-testid="action-check"], [data-testid="action-call"], [data-testid="action-fold"]');
  if (!(await turn.first().isVisible().catch(() => false))) return false;
  if (shove) {
    await goAllIn(page);
    return true;
  }
  for (const id of ["action-check", "action-call", "action-fold"]) {
    if (await visible(page, id)) {
      await page.getByTestId(id).click();
      return true;
    }
  }
  return false;
}

/**
 * Deals a hand and plays it out: the people check or call (or shove, with
 * `shove`), the AI players take their own turns. Returns once the host's
 * table shows the hand's result. AI players take a second or two each, so
 * a hand at a full table needs a while.
 */
async function playOneHand(pages: Page[], opts: { shove?: boolean } = {}): Promise<void> {
  const host = pages[0];
  await host.getByTestId("start-hand-button").click();
  await expect(host.getByTestId("start-hand-button")).toHaveCount(0, { timeout: 10_000 });
  await expect(host.getByTestId("hand-result-summary")).toHaveCount(0, { timeout: 10_000 });
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    // (Not the deal button: someone out of chips isn't offered one.)
    if (await visible(host, "hand-result-summary")) {
      await Promise.all(pages.map((p) => p.waitForTimeout(300)));
      return;
    }
    let acted = false;
    for (const page of pages) {
      if (await takeTurn(page, Boolean(opts.shove))) {
        acted = true;
        await page.waitForTimeout(150);
      }
    }
    if (!acted) await host.waitForTimeout(250);
  }
  throw new Error("The hand didn't finish");
}

test.describe("AI players", () => {
  test("one person against a full table of seven AI players, over several hands", async ({ browser }) => {
    test.setTimeout(600_000);
    const host = await (await browser.newContext()).newPage();
    await createRoom(host, "Solo");

    // Only the host gets the button; seven AI players fill the table.
    const levels = ["easy", "medium", "hard"] as const;
    for (let i = 0; i < 7; i++) await addBotFromLobby(host, levels[i % 3]);
    await expect(host.getByTestId("seat-bot-tag")).toHaveCount(7);
    await expect(host.getByTestId("lobby-add-bot")).toHaveCount(0); // table's full
    for (const level of levels) {
      await expect(host.locator(`[data-testid="seat-bot-tag"][data-difficulty="${level}"]`)).not.toHaveCount(0);
    }
    // Every Regular is different, and none is the host's.
    const regulars = await host.getByTestId("player-seat").evaluateAll((els) => els.map((el) => el.getAttribute("data-character")));
    expect(new Set(regulars).size).toBe(7);

    // AI players don't deal for each other: a person has to be playing.
    await expect(host.locator("#start-hand-status")).toHaveText("A table with AI players needs at least one person playing to deal.");
    await expect(host.getByTestId("start-hand-button")).toBeDisabled();
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Solo");
    await expect(host.getByTestId("start-hand-button")).toBeEnabled();
    const total = await chipsOnTable(host);
    expect(total).toBe(8 * BUY_IN);

    for (let hand = 1; hand <= 3; hand++) {
      await playOneHand([host]);
      // (Its history only lists hands they put chips in, so that's not counted here.)
      await expect(host.getByTestId("hand-result-summary")).toBeVisible();
      // An AI player who's out of chips leaves; nobody else's chips change hands off the table.
      await host.waitForTimeout(5500);
      expect(await chipsOnTable(host)).toBe(total);
      if ((await myChips(host)) === 0) break;
    }
    // The AI players' stacks moved: they really played.
    const stacks = await host.getByTestId("player-seat").evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-player-chips"))));
    expect(stacks.some((c) => c !== BUY_IN)).toBe(true);
  });

  test("two people and three AI players, then one is taken off between hands", async ({ browser }) => {
    test.setTimeout(480_000);
    const host = await (await browser.newContext()).newPage();
    const guest = await (await browser.newContext()).newPage();
    const roomId = await createRoom(host, "Host");
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Host");
    await joinRoom(guest, roomId, "Guest");
    await requestBuyIn(guest, BUY_IN);
    await approveLatestRequest(host, "Guest");
    await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", String(BUY_IN), { timeout: 10_000 });

    // From open seats, each with a chosen Regular and level.
    await addBotAtSeat(host, "hard", "ghost");
    await addBotAtSeat(host, "easy", "riot");
    await addBotAtSeat(host, "medium", "gremlin");
    // The guest sees them too, but can't add any.
    await expect(guest.getByTestId("seat-bot-tag")).toHaveCount(3);
    await expect(guest.getByTestId("lobby-add-bot")).toHaveCount(0);
    await expect(guest.locator('[data-testid="player-seat"][data-player-name="Riot"] [data-testid="seat-bot-tag"]')).toHaveAttribute("data-difficulty", "easy");
    // A Regular someone already has is gone from the menu: the AI players'
    // and the people's.
    const guestRegular = await host.locator('[data-testid="player-seat"][data-player-name="Guest"]').getAttribute("data-character");
    const hostRegular = await guest.locator('[data-testid="player-seat"][data-player-name="Host"]').getAttribute("data-character");
    expect(guestRegular && hostRegular).toBeTruthy();
    await host.locator('[data-testid="empty-seat"][data-seat-action="menu"]').first().click();
    await host.getByTestId("seat-add-bot").click();
    await expect(host.getByTestId("bot-pick-any")).toBeVisible();
    for (const taken of ["ghost", "riot", "gremlin", guestRegular, hostRegular]) await expect(host.getByTestId(`bot-pick-${taken}`)).toHaveCount(0);
    await host.keyboard.press("Escape");

    const pages = [host, guest];
    const total = 5 * BUY_IN;
    for (let hand = 1; hand <= 2; hand++) {
      await playOneHand(pages);
      await expect(host.getByTestId("hand-result-summary")).toBeVisible();
      await expect(guest.getByTestId("hand-result-summary")).toBeVisible();
      await host.waitForTimeout(5500);
      expect(await chipsOnTable(host)).toBe(total);
      expect(await chipsOnTable(guest)).toBe(total);
      if ((await myChips(host)) === 0 || (await myChips(guest)) === 0) break;
    }

    // The host takes one off: gone for everyone, at once (between hands).
    // (Any that went broke have left already; if they all did, seat another.)
    const botSeats = guest.locator('[data-testid="player-seat"]:has([data-testid="seat-bot-tag"])');
    if ((await botSeats.count()) === 0) {
      await addBotAtSeat(host, "medium", "any");
      await expect(botSeats).toHaveCount(1);
    }
    const before = await botSeats.count();
    const target = (await botSeats.first().getAttribute("data-player-name"))!;
    await host.getByTestId("host-settings-trigger").click();
    await host.getByRole("tab", { name: "Players" }).click();
    await expect(host.getByTestId("remove-bot")).toHaveCount(before);
    const row = host.locator("div", { has: host.getByTestId("remove-bot") }).filter({ hasText: target }).last();
    await row.getByTestId("remove-bot").click();
    await expect(host.getByTestId("remove-bot")).toHaveCount(before - 1);
    await host.keyboard.press("Escape");
    await expect(botSeats).toHaveCount(before - 1);
    await expect(guest.locator(`[data-testid="player-seat"][data-player-name="${target}"]`)).toHaveCount(0);
    await expect(guest.locator("body")).toContainText(`${target} left the table`);

    if ((await myChips(host)) > 0 && (await myChips(guest)) > 0) {
      await playOneHand(pages);
      await expect(host.getByTestId("hand-result-summary")).toBeVisible();
    }
  });

  test("heads-up against one AI player, going all in every hand", async ({ browser }) => {
    test.setTimeout(480_000);
    const host = await (await browser.newContext()).newPage();
    // Every table effect that plays, by kind and whose it is.
    await host.addInitScript(() => {
      const seen = new Set<string>();
      (window as unknown as { __cues: Set<string> }).__cues = seen;
      // Watching the document, not its <html>: the page can replace that as it loads.
      new MutationObserver(() => {
        for (const el of document.querySelectorAll(".table-cue[data-cue]")) {
          const self = el.getAttribute("data-self");
          seen.add(el.getAttribute("data-cue") + (self === "true" ? ":mine" : self === "false" ? ":theirs" : ""));
        }
        if (document.querySelector(".ability-banner")) seen.add("ability-banner");
      }).observe(document, { childList: true, subtree: true });
    });
    await createRoom(host, "Shover");
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Shover");
    await addBotFromLobby(host, "hard", "monarch");
    await expect(host.getByTestId("seat-bot-tag")).toHaveCount(1);

    let botLeft = false;
    for (let hand = 1; hand <= 4; hand++) {
      await playOneHand([host], { shove: true });
      await host.waitForTimeout(5500);
      const mine = await myChips(host);
      const theirs = await host.getByTestId("player-seat").evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-player-chips"))));
      // Nothing made or lost: whatever the AI player doesn't have, the host does.
      expect(mine + theirs.reduce((a, b) => a + b, 0)).toBe(2 * BUY_IN);
      if (theirs.length === 0) {
        // Busted: it leaves the table and says so.
        botLeft = true;
        await expect(host.locator("body")).toContainText("Monarch is out of chips and left the table");
        break;
      }
      if (mine === 0) break;
    }
    if (botLeft) await expect(host.getByTestId("seat-bot-tag")).toHaveCount(0);
    // The AI player's moves play the table's effects, as a person's do, and
    // so do the hands' wins.
    const cues = await host.evaluate(() => [...(window as unknown as { __cues: Set<string> }).__cues]);
    console.log("table effects seen:", cues.join(", "));
    expect(cues).toContain("action:theirs");
    expect(cues.some((c) => c.startsWith("win"))).toBe(true);
  });

  test("the host's switches for AI players, and taking an AI player's Regular for yourself", async ({ browser }) => {
    test.setTimeout(120_000);
    const host = await (await browser.newContext()).newPage();
    await createRoom(host, "Host");
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Host");
    await addBotFromLobby(host, "medium", "shark");
    const bot = host.locator('[data-testid="player-seat"]:has([data-testid="seat-bot-tag"])');
    await expect(bot).toHaveAttribute("data-character", "shark");

    // Rebuys are off and table talk is on, until the host says otherwise.
    const openSettings = () => host.getByTestId("host-settings-trigger").click();
    const rebuy = host.getByTestId("settings-bot-rebuy");
    const talk = host.getByTestId("settings-bot-talk");
    await openSettings();
    await expect(rebuy).toHaveAttribute("data-state", "unchecked");
    await expect(talk).toHaveAttribute("data-state", "checked");
    await rebuy.click();
    await talk.click();
    await host.getByTestId("settings-save").click();
    await expect(host.getByTestId("settings-save")).toHaveCount(0);
    await openSettings();
    await expect(rebuy).toHaveAttribute("data-state", "checked");
    await expect(talk).toHaveAttribute("data-state", "unchecked");
    await host.keyboard.press("Escape");

    // People come first: the AI player finds itself another Regular.
    await host.getByTestId("regular-trigger").click();
    await host.getByTestId("roster-shark").click();
    await host.getByTestId("character-picker-confirm").click();
    await expect(host.getByTestId("character-picker")).toHaveCount(0);
    await expect(bot).toHaveCount(1);
    await expect(bot).not.toHaveAttribute("data-character", "shark");
    const now = (await bot.getAttribute("data-character"))!;
    expect(now).toBeTruthy();
    await expect(bot).toHaveAttribute("data-player-name", new RegExp(now, "i"));
  });

  test("on an upright phone the deck keeps clear of every seat at a full table", async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const host = await context.newPage();
    await createRoom(host, "Host");
    for (let i = 0; i < 7; i++) await addBotFromLobby(host, "easy");
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Host");
    await host.getByTestId("start-hand-button").click();
    await expect(host.locator(".table-deck")).toBeVisible();
    // Cards are dealt and flying for a moment: measured once they've landed.
    await host.waitForTimeout(2500);
    const overlaps = await host.evaluate(() => {
      const deck = document.querySelector(".table-deck")!.getBoundingClientRect();
      const hit = (r: DOMRect) => Math.min(r.right, deck.right) - Math.max(r.left, deck.left) > 1 && Math.min(r.bottom, deck.bottom) - Math.max(r.top, deck.top) > 1;
      return [...document.querySelectorAll(".player-seat .seat-panel, .opponent-cards, .seat-bet, .pot-display, .community-board, .self-cards .card-3d")]
        .filter((el) => hit(el.getBoundingClientRect())).map((el) => el.className);
    });
    expect(overlaps).toEqual([]);
  });

  test("the host removes players from their name: AI players at once or after their hand, people between hands", async ({ browser }) => {
    test.setTimeout(300_000);
    const host = await (await browser.newContext()).newPage();
    const guest = await (await browser.newContext()).newPage();
    const roomId = await createRoom(host, "Host");
    await requestBuyIn(host, BUY_IN);
    await approveLatestRequest(host, "Host");
    await addBotFromLobby(host, "easy", "riot");
    await addBotFromLobby(host, "hard", "ghost");
    await joinRoom(guest, roomId, "Guest");
    await requestBuyIn(guest, BUY_IN);
    await approveLatestRequest(host, "Guest");
    await expect(guest.getByTestId("your-stack")).toHaveAttribute("data-your-chips", String(BUY_IN), { timeout: 10_000 });

    const name = (page: Page, who: string) => page.locator(`[data-testid="player-seat"][data-player-name="${who}"] .seat-name`);
    const menu = host.locator('[data-testid="player-menu"][data-state="open"]');
    // Only the host's names open a menu; the picture still throws things.
    await expect(guest.getByTestId("seat-name-menu")).toHaveCount(0);
    await expect(host.getByTestId("seat-name-menu")).toHaveCount(3);

    // An AI player between hands: gone at once, for everyone.
    await name(host, "Riot").click();
    await expect(menu).toContainText("Riot");
    await menu.getByTestId("player-menu-remove").click();
    await expect(guest.locator('[data-testid="player-seat"][data-player-name="Riot"]')).toHaveCount(0);
    await expect(host.locator('[data-testid="player-seat"][data-player-name="Riot"]')).toHaveCount(0);

    // During a hand: a person can't be removed yet; an AI player finishes the hand first.
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
    await name(host, "Guest").click();
    await expect(menu.getByTestId("player-menu-remove")).toBeDisabled();
    await expect(menu).toContainText("You can remove them once this hand is over.");
    await host.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await name(host, "Ghost").click();
    await menu.getByTestId("player-menu-remove").click();
    await expect(host.locator("body")).toContainText("Ghost will leave after this hand");
    await name(host, "Ghost").click();
    await expect(menu.getByTestId("player-menu-remove")).toBeDisabled();
    await expect(menu).toContainText("Leaving after this hand");
    await host.keyboard.press("Escape");
    // The hand plays out (Ghost still plays it), then Ghost goes.
    for (let i = 0; i < 400 && !(await visible(host, "hand-result-summary")); i++) {
      for (const page of [host, guest]) await takeTurn(page, false);
      await host.waitForTimeout(250);
    }
    await expect(host.getByTestId("hand-result-summary")).toBeVisible();
    await expect(guest.locator('[data-testid="player-seat"][data-player-name="Ghost"]')).toHaveCount(0, { timeout: 15_000 });

    // A person between hands: after an "are you sure?".
    await name(host, "Guest").click();
    await menu.getByTestId("player-menu-remove").click();
    await expect(host.getByTestId("confirm-remove-player")).toBeVisible();
    await host.getByTestId("confirm-remove-player").click();
    await expect(host.locator('[data-testid="player-seat"][data-player-name="Guest"]')).toHaveCount(0);
    await expect(guest.getByTestId("table-join-submit")).toBeVisible({ timeout: 10_000 });
  });
});
