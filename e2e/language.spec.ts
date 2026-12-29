import { SERVER, test, expect, type Browser } from "./fixtures";
import { CHARACTERS } from "../src/lib/characters";
import { approveLatestRequest, confirmRegularIfAsked, createRoom, requestBuyIn } from "./helpers";

/**
 * English by default; Chinese for whoever picks it, remembered on their
 * device, and only for them: the players at one table can read different
 * languages at once.
 */

async function player(browser: Browser, chinese = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (chinese) await context.addCookies([{ name: "felt-lang", value: "zh", url: SERVER }]);
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem("felt:character", "ace"));
  return page;
}

test("the title screen is English until you pick Chinese, and remembers it", async ({ browser }) => {
  const page = await player(browser);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("create-table-trigger")).toContainText(/create table/i);
  await expect(page.getByTestId("lang-en")).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("lang-zh").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByTestId("create-table-trigger")).toContainText("创建牌桌");
  await expect(page).toHaveTitle(/和朋友一起打德州/);

  // Remembered: the server renders the next visit in Chinese from the first byte.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByTestId("create-table-trigger")).toContainText("创建牌桌");

  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("create-table-trigger")).toContainText(/create table/i);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("a title that arrives after the switch is still shown in Chinese", async ({ browser }) => {
  const page = await player(browser);
  await page.goto("/");
  // Next.js streams the tab title in after the page, so a quick switch can
  // beat it there. Take it away, switch, then let it arrive.
  const title = await page.title();
  await page.evaluate(() => (document.title = ""));
  await page.getByTestId("lang-zh").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.evaluate((late) => (document.title = late), title);
  await expect(page).toHaveTitle(/和朋友一起打德州/);
});

test("one table, two languages: each player reads the table in their own", async ({ browser }) => {
  test.setTimeout(90_000);
  const host = await player(browser);
  const guest = await player(browser, true);
  const roomId = await createRoom(host, "Hana");
  await requestBuyIn(host, 2000);
  await approveLatestRequest(host, "Hana");

  // The invite page offers the switch too, before joining.
  await guest.goto(`/table/${roomId}`);
  await expect(guest.getByTestId("lang-toggle")).toBeVisible();
  await expect(guest.getByTestId("table-join-submit")).toContainText("加入牌桌");
  await guest.locator("#name").fill("Wei");
  await guest.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(guest);
  await expect(guest.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });

  // The server's news, in each reader's language.
  await expect(host.getByText("Wei joined the table").first()).toBeVisible({ timeout: 10_000 });
  await guest.getByTestId("empty-seat").filter({ visible: true }).first().click();
  await expect(guest.getByText("Wei 入座了").first()).toBeVisible({ timeout: 10_000 });
  await expect(host.getByText("Wei took a seat").first()).toBeVisible();

  // One tap on the table's own key changes this player's screen, and back.
  const key = host.getByTestId("table-lang");
  await expect(key).toHaveText("中");
  await key.click();
  await expect(host.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(host.locator(".room-code-label")).toHaveText("房号");
  await expect(key).toHaveText("EN");
  await key.click();
  await expect(host.locator("html")).toHaveAttribute("lang", "en");
  await expect(guest.locator("html")).toHaveAttribute("lang", "zh-CN");

  // The sound menu has the same switch.
  await host.getByTestId("sound-control-trigger").first().click();
  await host.getByTestId("lang-toggle-menu").getByTestId("lang-zh").click();
  await expect(host.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(host.getByText("Wei 入座了").first()).toBeVisible();
  await host.keyboard.press("Escape");
  await expect(guest.locator("html")).toHaveAttribute("lang", "zh-CN");
});

test("a player can change language in the middle of a hand, on any phone, and stays in it", async ({ browser }) => {
  test.setTimeout(90_000);
  const host = await player(browser);
  await createRoom(host, "Hana");
  await requestBuyIn(host, 2000);
  await approveLatestRequest(host, "Hana");
  await host.getByTestId("lobby-add-bot").click();
  await host.getByTestId("bot-level-easy").click();
  await host.getByTestId("bot-pick-riot").click();
  await host.getByTestId("start-hand-button").first().click();
  const fold = host.getByTestId("action-fold").or(host.getByTestId("action-check")).first();
  await expect(fold).toBeVisible({ timeout: 30_000 });
  const cards = await host.locator(".self-cards [role=img]").count();
  const mission = await host.getByTestId("dare-ticket").getAttribute("data-dare");

  // The key's in the top bar at every size, on one row with the rest.
  for (const size of [{ width: 320, height: 568 }, { width: 390, height: 664 }, { width: 667, height: 331 }, { width: 1280, height: 800 }]) {
    await host.setViewportSize(size);
    await expect(host.getByTestId("table-lang")).toBeInViewport({ ratio: 1 });
    const tops = await host.locator(".room-header > div:last-child button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => r.top + r.height / 2));
    expect(Math.max(...tops) - Math.min(...tops), `${size.width}×${size.height}: one row`).toBeLessThan(6);
  }

  await host.setViewportSize({ width: 390, height: 664 });
  await host.getByTestId("table-lang").click();
  await expect(host.locator(".pot-label")).toContainText("底池");
  await expect(fold).toContainText(/弃牌|过牌/);
  await expect(host.locator(".self-cards [role=img]")).toHaveCount(cards);
  await expect(host.getByTestId("dare-ticket")).toHaveAttribute("data-dare", mission!);
  await expect(host.locator(".dare-text strong")).toHaveText(/[\u4e00-\u9fff]/);

  // Still Chinese after a refresh, still in the hand.
  await host.reload();
  await expect(host.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(host.locator(".pot-label")).toContainText("底池", { timeout: 15_000 });
});

test("G-Money is hailed in each player's language", async ({ browser }) => {
  // On a machine with OWNER_KEY set the name takes the passcode; without
  // one (a developer's own machine) the name is enough.
  test.skip(Boolean(process.env.OWNER_KEY), "needs the G-Money passcode");
  test.setTimeout(90_000);
  const host = await player(browser);
  const guest = await player(browser, true);
  const roomId = await createRoom(host, "Hana");
  await guest.goto(`/table/${roomId}`);
  await guest.locator("#name").fill("Wei");
  await guest.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(guest);
  await expect(guest.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });

  const vip = await player(browser);
  await vip.goto(`/table/${roomId}`);
  await vip.getByLabel("Your display name").fill("G-Money");
  await vip.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(vip);

  await expect(host.getByTestId("vip-entrance")).toContainText(/all hail g-money!/i, { timeout: 10_000 });
  await expect(guest.getByTestId("vip-entrance")).toContainText("恭迎G总！");
});

test("Cindy comes down from the moon, in each player's language, and scatters petals", async ({ browser }) => {
  test.skip(Boolean(process.env.CINDY_KEY), "needs Cindy's passcode");
  test.setTimeout(90_000);
  const host = await player(browser);
  const guest = await player(browser, true);
  const roomId = await createRoom(host, "Hana");
  await requestBuyIn(host, 2000);
  await approveLatestRequest(host, "Hana");
  await guest.goto(`/table/${roomId}`);
  await guest.locator("#name").fill("Wei");
  await guest.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(guest);
  await expect(guest.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });

  const cindy = await player(browser);
  await cindy.goto(`/table/${roomId}`);
  await cindy.getByLabel("Your display name").fill("cindy");
  await expect(cindy.getByLabel("Cindy's passcode")).toBeVisible();
  await cindy.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(cindy);

  const seen = host.getByTestId("vip-entrance");
  await expect(seen).toContainText(/cindy descends/i, { timeout: 10_000 });
  // Riding the cloud: the Regular she plays (Hana has Ace, so it's another).
  await expect(seen.locator('img[src$="/head-win.svg"]')).toHaveCount(1);
  await expect(guest.getByTestId("vip-entrance").getByRole("img", { name: "仙女下凡", includeHidden: true })).toHaveCount(1);
  await expect(guest.getByTestId("vip-entrance")).toContainText("恭迎Cindy仙子");
  await expect(seen).toHaveCount(0, { timeout: 8_000 });

  await cindy.getByTestId("throw-trigger").first().click();
  await expect(cindy.getByTestId("throw-cash")).toHaveCount(0);
  await cindy.getByTestId("throw-petals").click();
  await expect(host.locator('[data-throw="petals"]').first()).toBeAttached();
  await expect(host.locator(".burst-petals").first()).toBeAttached();
});

test("every Regular's moves are described in full, in both languages", async ({ browser }) => {
  test.setTimeout(90_000);
  await Promise.all([false, true].map(async (chinese) => {
    // A laptop with the browser's bars showing: the tightest common window.
    const context = await browser.newContext({ viewport: { width: 1366, height: 650 }, reducedMotion: "reduce" });
    if (chinese) await context.addCookies([{ name: "felt-lang", value: "zh", url: SERVER }]);
    const page = await context.newPage();
    await page.goto("/");
    await page.getByTestId("create-table-trigger").click();
    await page.getByRole("dialog").locator("input").first().fill("Hana");
    await page.getByTestId("create-table-submit").click();
    await expect(page.getByTestId("character-picker")).toBeVisible({ timeout: 15_000 });

    for (const { id, premium } of CHARACTERS) {
      await page.getByTestId(`roster-${id}`).click();
      await expect(page.getByTestId("character-picker")).toHaveAttribute("data-char", id);
      const notes = page.locator(".pick-blurb, .pick-moves p");
      await expect(notes).toHaveCount(premium ? 5 : 4); // an entrance of their own, too
      const cut = await notes.evaluateAll((all) =>
        all.filter((p) => p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1).map((p) => p.textContent)
      );
      expect(cut, `${id}'s cut-off text (${chinese ? "Chinese" : "English"})`).toEqual([]);
      await expect(page.getByTestId("character-picker-confirm")).toBeInViewport({ ratio: 1 });
    }
  }));
});
