import { movedPage } from "../src/lib/moving";
import { SERVER, expect, test } from "./fixtures";

/** The game's old address, as a server with MOVED_TO set answers there. */
const OLD = "http://old.example";

test("coming from the old address: the same page, with progress, name, Regular and language brought along", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  let moved = false;
  await page.route(`${OLD}/**`, (route) => {
    const { pathname, search } = new URL(route.request().url());
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: moved ? movedPage(SERVER, pathname + search) : "<p>The old game</p>" });
  });
  await page.goto(`${OLD}/`);
  await page.evaluate(() => {
    localStorage.setItem("felt:back-room", JSON.stringify({ best: { ace: 9, ghost: 14 }, losses: { jinx: 1 } }));
    localStorage.setItem("poker:displayName", "Mover");
    localStorage.setItem("felt:character", "gambit");
    localStorage.setItem("felt:vip-pass", "not this");
    document.cookie = "felt-lang=zh; path=/";
  });
  // Some progress made at the new address already, which stays.
  await page.goto(`${SERVER}/`);
  await page.evaluate(() => localStorage.setItem("felt:back-room", JSON.stringify({ best: { ace: 5 }, losses: {} })));

  moved = true;
  await page.goto(`${OLD}/back-room`);
  await expect(page).toHaveURL(`${SERVER}/back-room`);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  const kept = () => page.evaluate(() => ({ ...localStorage }) as Record<string, string>);
  await expect.poll(async () => JSON.parse((await kept())["felt:back-room"])).toEqual({ best: { ace: 5, ghost: 14 }, losses: { jinx: 1 } });
  const all = await kept();
  expect(all["poker:displayName"]).toBe("Mover");
  expect(all["felt:character"]).toBe("gambit");
  expect(all).not.toHaveProperty("felt:vip-pass");
  expect(all).not.toHaveProperty("felt:back-room-moved");

  // An old invite link still finds its way.
  await page.goto(`${OLD}/table/NOSUCH`);
  await expect(page).toHaveURL(new RegExp(`^${SERVER}/(table/NOSUCH)?`));
  await context.close();
});
