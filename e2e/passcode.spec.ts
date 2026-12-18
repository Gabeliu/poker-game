import { expect, test } from "./fixtures";
import { createRoom, confirmRegularIfAsked } from "./helpers";

/** The special names' passcodes, checked before anyone picks a Regular. Run
 * against a server started with both keys, and the same keys set here. */
const { CINDY_KEY = "", OWNER_KEY = "" } = process.env;
test.skip(!CINDY_KEY || !OWNER_KEY, "needs a server with CINDY_KEY and OWNER_KEY set");

test("opening a table as Cindy: a missing or wrong passcode is pointed out before the Regulars", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })).newPage();
  const picker = page.getByTestId("character-picker");
  const pass = page.getByTestId("vip-pass");
  const error = page.getByTestId("vip-pass-error");
  await page.goto("/");
  await page.getByTestId("create-table-trigger").tap();
  await page.getByLabel("Your display name").fill("cInDy");
  await expect(error).toHaveCount(0);

  await page.getByTestId("create-table-submit").tap();
  await expect(error).toHaveText("That name is Cindy's. Enter the passcode, or pick another name.");
  await expect(error).toBeInViewport();
  await expect(pass).toBeFocused();
  await expect(picker).toHaveCount(0);

  await pass.fill("not it");
  await expect(error).toHaveCount(0); // gone as soon as they fix it
  await page.getByTestId("create-table-submit").tap();
  await expect(error).toHaveText("That's not Cindy's passcode.");
  await expect(picker).toHaveCount(0);

  // Another name clears it, and asks for nothing.
  await page.getByLabel("Your display name").fill("Cindy Lou");
  await expect(pass).toHaveCount(0);
  await expect(error).toHaveCount(0);
  await page.getByLabel("Your display name").fill("Cindy");

  await pass.fill(CINDY_KEY);
  await page.getByTestId("create-table-submit").tap();
  await expect(picker).toBeVisible();
  await page.getByTestId("character-picker-confirm").tap();
  await page.waitForURL(/\/table\/[A-Z0-9]+/);
});

test("joining as G-Money: the same, in Chinese, with the Enter key", async ({ browser, baseURL }) => {
  const host = await (await browser.newContext()).newPage();
  const room = await createRoom(host, "Host");
  const context = await browser.newContext();
  await context.addCookies([{ name: "felt-lang", value: "zh", url: baseURL! }]);
  const page = await context.newPage();
  const picker = page.getByTestId("character-picker");
  const error = page.getByTestId("vip-pass-error");
  await page.goto(`/table/${room}`);
  await page.locator("#name").fill("g-money");
  await page.locator("#name").press("Enter");
  await expect(error).toHaveText("这个名字是G总专属。输入口令，或者换个名字。");
  await expect(picker).toHaveCount(0);

  await page.getByTestId("vip-pass").fill("not it");
  await page.getByTestId("table-join-submit").click();
  await expect(error).toHaveText("口令不对。G总的位子，可不是谁都能坐的。");
  await expect(picker).toHaveCount(0);

  await page.getByTestId("vip-pass").fill(OWNER_KEY);
  await page.getByTestId("table-join-submit").click();
  await expect(picker).toBeVisible();
  await confirmRegularIfAsked(page);
  await expect(host.getByTestId("vip-entrance")).toBeVisible({ timeout: 10_000 });
});
