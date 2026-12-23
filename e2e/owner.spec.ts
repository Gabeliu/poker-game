import type { BrowserContextOptions } from "@playwright/test";
import { SERVER, expect, test, type Browser, type Page } from "./fixtures";
import { createRoom, joinRoom } from "./helpers";

/** The owner's "Who's played" page (/owner). With no OWNER_KEY set, a
 * developer's own machine opens it without asking. */

const WECHAT = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.60 NetType/WIFI Language/zh_CN";

/** Made-up addresses, new each time: the server remembers earlier runs, and
 * the page points out every name that has shared one. */
const part = () => 1 + Math.floor(Math.random() * 250);
const newIpv4 = () => `45.${part()}.${part()}.${part()}`;
const newIpv6 = () => `2001:db8:${part()}:${part()}:aaaa:bbbb:cccc:dddd`;

/** A visitor as the live site's proxy describes one. */
async function visitor(browser: Browser, ip: string, country: string, options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext({ ...options, extraHTTPHeaders: { "cf-connecting-ip": ip, "cf-ipcountry": country } });
  return context.newPage();
}

test("the owner sees where players are, on what, who shares a connection and who's at a table now", async ({ browser }) => {
  test.setTimeout(90_000);
  const tag = Date.now().toString(36).slice(-5);
  const [home, away] = [newIpv4(), newIpv6()];
  const [ana, ben, li] = [`Ana ${tag}`, `Ben ${tag}`, `Li ${tag}`];

  const a = await visitor(browser, home, "CA", { timezoneId: "America/Toronto", locale: "en-CA" });
  const room = await createRoom(a, ana);
  const b = await visitor(browser, home, "CA", { timezoneId: "America/Toronto", locale: "en-CA" });
  await joinRoom(b, room, ben);
  const l = await visitor(browser, away, "CN", { timezoneId: "Asia/Shanghai", locale: "zh-CN", userAgent: WECHAT });
  await joinRoom(l, room, li);

  const owner = await browser.newPage();
  const errors: string[] = [];
  owner.on("pageerror", (e) => errors.push(e.message));
  await owner.goto("/owner");
  const row = (name: string) => owner.locator(".owner-table tbody tr").filter({ has: owner.locator(".owner-name", { hasText: name }) });

  await expect(row(ana)).toContainText("Canada · Toronto time");
  await expect(row(ana).getByRole("link", { name: home })).toHaveAttribute("href", `https://ipinfo.io/${home}`);
  await expect(row(ana)).toContainText("At a table now");
  await expect(row(ana)).toContainText(`Same connection as ${ben}`);
  await expect(row(ben)).toContainText(`Same connection as ${ana}`);
  await expect(row(li)).toContainText("China · Shanghai time");
  await expect(row(li)).toContainText("iPhone · WeChat");
  await expect(row(li)).not.toContainText("Same connection");

  // Gone from the table, not from the list.
  await l.context().close();
  await expect(async () => {
    await owner.getByRole("button", { name: "Refresh" }).click();
    await expect(row(li)).not.toContainText("At a table now", { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(row(ana)).toContainText("At a table now");

  // None of it reaches the other players.
  const seen = await b.evaluate(() => document.documentElement.outerHTML);
  expect(seen).not.toContain(home);
  expect(seen).not.toContain(away);
  expect(errors).toEqual([]);
});

test("the owner's page fits a phone in both languages", async ({ browser }) => {
  const a = await visitor(browser, newIpv6(), "CA", { timezoneId: "America/Toronto" });
  await createRoom(a, `Wide ${Date.now().toString(36).slice(-5)}`);
  for (const lang of ["en", "zh"]) {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    await context.addCookies([{ name: "felt-lang", value: lang, url: SERVER }]);
    const page = await context.newPage();
    await page.goto("/owner");
    await expect(page.locator(".owner-table tbody tr").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // (Two of them once anyone's played against AI players.)
    for (const over of await page.locator(".owner-scroll").evaluateAll((all) => all.map((el) => el.scrollWidth - el.clientWidth))) expect(over).toBeLessThanOrEqual(0);
    await context.close();
  }
});
