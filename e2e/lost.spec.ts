import { SERVER, test, expect } from "./fixtures";
import { createRoom } from "./helpers";

/** Addresses with nothing behind them say so in the game's own voice, and a
 * table that has closed never asks anyone for a name first. */
test("a table that has closed says so before asking for a name", async ({ page }) => {
  await page.goto(`${SERVER}/table/ZZZZZZ`);
  const gone = page.getByTestId("table-gone");
  await expect(gone.getByRole("heading", { name: "This table has closed" })).toBeVisible();
  await expect(page.locator("#name")).toHaveCount(0);

  // …in Chinese too, from the switch on the page itself.
  await page.getByTestId("lang-zh").click();
  await expect(gone.getByRole("heading", { name: "这桌已经散了" })).toBeVisible();
  await gone.getByRole("link", { name: "返回首页" }).click();
  await expect(page.getByTestId("create-table-trigger")).toBeVisible();
});

test("having been told a table is gone doesn't get in the way of the next one", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const roomId = await createRoom(host, "Gabriel");
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`${SERVER}/table/ZZZZZZ`);
  await guest.getByTestId("table-gone").getByRole("link").click();
  await guest.getByTestId("join-table-trigger").click();
  await guest.locator("#invite-code").fill(roomId);
  await guest.getByTestId("landing-join-submit").click();
  await expect(guest.locator("#name")).toBeVisible();
  await expect(guest.getByTestId("table-gone")).toHaveCount(0);
});

test("an address the game doesn't have", async ({ page }) => {
  const answer = await page.goto(`${SERVER}/nothing-here`);
  expect(answer?.status()).toBe(404);
  await expect(page.getByTestId("not-found").getByRole("heading")).toHaveText("Nothing on this one");
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page.getByTestId("create-table-trigger")).toBeVisible();
});
