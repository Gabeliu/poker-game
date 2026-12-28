import { io } from "socket.io-client";
import { expect, test, SERVER, type Browser, type Page } from "./fixtures";
import { createRoom, joinRoom } from "./helpers";

/**
 * GTO Academy: on show to everyone, open to one, and what a hand with the
 * coach is like from the first card to the record. What the coach says is
 * checked in tests/ai/coach*.test.ts, and who may do what (forged requests
 * included) in tests/server/academy.test.ts.
 *
 * Run against a server started with both keys, and the same keys set here.
 */

const { CINDY_KEY = "", OWNER_KEY = "" } = process.env;
test.skip(!CINDY_KEY || !OWNER_KEY, "needs a server with CINDY_KEY and OWNER_KEY set");

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const LAPTOP = { viewport: { width: 1440, height: 900 } } as const;
/** A river one against one, straight away: every key and the surest answers. */
const SETUP = { opponents: [{ character: "tycoon", difficulty: "hard" }], stack: 100, bigBlind: 50, practice: "river", trap: null, feedback: "every", lively: true };

type Options = Parameters<Browser["newContext"]>[0];
async function visitor(browser: Browser, options: Options, lang = "en"): Promise<Page> {
  const context = await browser.newContext({ ...options, reducedMotion: "reduce" });
  await context.addCookies([{ name: "felt-lang", value: lang, url: SERVER }]);
  return context.newPage();
}

/** Asks the server for a table outright, as the page would. */
const ask = (payload: object) => new Promise<{ ok: boolean; error?: string; roomId?: string; playerToken?: string }>((done) => {
  const socket = io(SERVER, { path: "/socket.io", forceNew: true });
  socket.emit("room:create", { settings: {}, ...payload }, (res: Awaited<ReturnType<typeof ask>>) => { socket.close(); done(res); });
});

/** At a table at the Academy, as G-Money. */
async function seated(browser: Browser, options: Options, setup: object = {}, lang = "en"): Promise<Page> {
  const res = await ask({ displayName: "G-Money", vipPass: OWNER_KEY, character: "shark", academy: { ...SETUP, ...setup } });
  expect(res.error).toBeUndefined();
  const page = await visitor(browser, options, lang);
  await page.addInitScript(([id, token, pass, lang]) => {
    localStorage.setItem(`poker:token:${id}`, token);
    localStorage.setItem("poker:displayName", "G-Money");
    localStorage.setItem("felt:vip-pass", pass);
    localStorage.setItem("felt:character", "shark");
    localStorage.setItem("felt:lang", lang);
  }, [res.roomId!, res.playerToken!, OWNER_KEY, lang]);
  await page.goto(`/table/${res.roomId}`);
  await expect(page.getByTestId("coach-strip")).toBeVisible({ timeout: 40_000 });
  return page;
}

const card = (page: Page) => page.getByTestId("coach-card");
/** Whichever of these there is a key for. */
async function act(page: Page, ...ids: string[]): Promise<void> {
  for (const id of ids) if (await page.getByTestId(id).isVisible()) return page.getByTestId(id).click();
  throw new Error(`no key for any of ${ids}`);
}
/** Until the hand's over, whatever it takes. */
async function toTheEnd(page: Page): Promise<void> {
  await expect(async () => {
    if (await page.getByTestId("coach-strip").isVisible()) await act(page, "action-check", "action-call", "action-fold");
    else if (["verdict", "ready"].includes((await card(page).getAttribute("data-stage"))!)) await page.getByTestId("coach-main").click();
    await expect(card(page)).toHaveAttribute("data-stage", "over", { timeout: 1500 });
  }).toPass({ timeout: 60_000 });
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("for everyone else", () => {
  for (const [where, options] of [["a laptop", LAPTOP], ["a phone", PHONE]] as const) {
    test(`it can be seen and not entered, on ${where}`, async ({ browser }) => {
      const page = await visitor(browser, options);
      await page.goto("/");
      const door = page.getByTestId("academy-trigger");
      await expect(door).toBeInViewport({ ratio: 1 });
      await expect(door).toHaveAccessibleName(/locked/i);
      await door.click();
      await page.waitForURL("**/academy");
      await expect(page.getByTestId("academy")).toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("academy-start")).toHaveCount(0);
      expect(await fits(page)).toBeLessThanOrEqual(0);

      // Anyone else's name gets nowhere, and his takes his passcode.
      const unlock = page.getByTestId("academy-unlock");
      await page.getByTestId("academy-name").fill("Bea");
      await expect(unlock).toBeDisabled();
      await page.getByTestId("academy-name").fill("g-money");
      await unlock.click();
      await expect(page.getByTestId("vip-pass-error")).toBeVisible();
      await page.getByTestId("vip-pass").fill("not it");
      await unlock.click();
      await expect(page.getByTestId("vip-pass-error")).toBeVisible();
      await expect(page.getByTestId("academy")).toHaveAttribute("data-locked", "true");
    });
  }

  test("asking the server outright doesn't work either, and nor does the coach's data", async ({ request }) => {
    for (const who of [{ displayName: "Bea" }, { displayName: "G-Money" }, { displayName: "G-Money", vipPass: "not it" }, { displayName: "Cindy", vipPass: CINDY_KEY }]) {
      expect((await ask({ ...who, character: "shark", academy: SETUP })).ok, JSON.stringify(Object.keys(who))).toBe(false);
    }
    for (const what of ["blueprint", "book", "heads"]) expect((await request.get(`${SERVER}/academy/data/${what}?pass=guess`)).status()).toBeGreaterThanOrEqual(400);
  });

  test("an ordinary table has nothing of it", async ({ browser }) => {
    const host = await visitor(browser, LAPTOP), other = await visitor(browser, LAPTOP), data: string[] = [];
    host.on("request", (r) => { if (/academy|coach/i.test(r.url())) data.push(r.url()); });
    const room = await createRoom(host, "Ann");
    await joinRoom(other, room, "Bea");
    await expect(host.locator("[data-testid^=coach-], [data-testid^=academy-]")).toHaveCount(0);
    expect(data.filter((u) => !u.includes("_rsc"))).toEqual([]);
  });
});

test.describe("for G-Money", () => {
  test("from the title page: the passcode, a table set up, a hand, the record", async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await visitor(browser, LAPTOP), errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => { if (!localStorage.getItem("felt:character")) localStorage.setItem("felt:character", "shark"); });
    await page.goto("/academy");
    await page.getByTestId("academy-name").fill("G-Money");
    await page.getByTestId("vip-pass").fill(OWNER_KEY);
    await page.getByTestId("academy-unlock").click();
    await expect(page.getByTestId("academy-start")).toBeVisible();

    // Two opponents of his choosing, Tycoon one of them.
    const seat = (id: string) => page.getByTestId(`academy-seat-${id}`);
    for (const id of ["ace", "zip", "jinx", "ghost", "riot", "gremlin", "monarch"]) if ((await seat(id).getAttribute("aria-pressed")) === "true") await seat(id).click();
    if ((await seat("tycoon").getAttribute("aria-pressed")) !== "true") await seat("tycoon").click();
    await seat("zip").click();
    // (Nobody plays themselves.)
    await expect(seat("shark")).toBeDisabled();
    await page.getByTestId("academy-practice-hands").click();
    await page.getByTestId("academy-stack-40").click();
    await page.getByTestId("academy-when-every").click();
    await page.getByTestId("academy-start").click();
    await page.waitForURL(/\/table\/[A-Z0-9]+/);

    await expect(page.getByTestId("coach-strip")).toBeVisible({ timeout: 40_000 });
    await expect(page.locator("aside").getByTestId("academy-panel")).toBeVisible();
    await expect(page.getByTestId("player-seat")).toHaveCount(2);
    // The game stops for the verdict, and says why.
    await act(page, "action-call", "action-check", "action-fold");
    await expect(page.getByTestId("coach-grade")).toBeVisible({ timeout: 20_000 });
    await toTheEnd(page);
    await page.getByTestId("coach-why").click();
    const panel = page.locator("aside").getByTestId("academy-panel");
    for (const tab of ["moves", "odds", "hands", "why"]) {
      await panel.getByTestId(`academy-tab-${tab}`).click();
      await expect(panel).not.toContainText(/NaN|undefined|Infinity/);
    }

    // The way out goes by the session, and it's in the record.
    await page.getByTestId("academy-menu").click();
    await page.getByTestId("academy-session").click();
    await expect(page.getByTestId("session-report")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Leave table" }).first().click();
    await page.getByTestId("academy-leave").click();
    await page.waitForURL("**/academy");
    await page.getByTestId("academy-tab-record").click();
    await expect(page.getByTestId("academy-record")).toContainText("Accuracy");
    await expect(page.getByTestId("academy-record")).not.toContainText(/NaN|undefined/);
    expect(errors).toEqual([]);
  });

  test("a table left standing can be gone back to, and the way there covers nothing", async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await visitor(browser, PHONE);
    await page.addInitScript((pass) => {
      for (const [k, v] of [["poker:displayName", "G-Money"], ["felt:vip-pass", pass], ["felt:character", "shark"]]) localStorage.setItem(k, v);
    }, OWNER_KEY);
    await page.goto("/academy");
    await page.getByTestId("academy-start").click();
    await expect(page.getByTestId("coach-strip")).toBeVisible({ timeout: 40_000 });
    const table = page.url();
    await page.goto("/academy");
    await expect(page.getByTestId("academy-waiting")).toBeVisible();
    for (const tab of ["record", "how", "practise"]) {
      await page.getByTestId(`academy-tab-${tab}`).click({ timeout: 5000 });
      await expect(page.getByTestId(`academy-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
    }
    await page.getByTestId("academy-waiting").getByRole("button").click();
    await page.waitForURL(table);
    await expect(page.getByTestId("coach-strip")).toBeVisible({ timeout: 20_000 });
  });

  test("a hint, a pause, another go, and not a word till the hand's over", async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await seated(browser, LAPTOP);
    await page.getByTestId("coach-hint").click();
    await expect(page.locator(".coach-strip-says [data-best]")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("coach-pause").click();
    await expect(card(page)).toHaveAttribute("data-stage", "paused");
    await expect(page.getByTestId("action-fold")).toHaveCount(0);
    await page.getByTestId("coach-main").click();
    await expect(page.getByTestId("coach-strip")).toBeVisible();

    const cards = () => page.locator(".held-cards [aria-label]").evaluateAll((all) => all.map((c) => c.getAttribute("aria-label")).join());
    const held = await cards();
    await act(page, "action-check", "action-call");
    await expect(card(page)).toHaveAttribute("data-grade", /.+/, { timeout: 20_000 });
    await page.getByTestId("coach-retry").click();
    await expect(page.getByTestId("coach-strip")).toBeVisible();
    expect(await cards()).toBe(held);
    await toTheEnd(page);

    // "After the hand": nothing till it's over, then all of it.
    await page.getByTestId("academy-menu").click();
    await page.getByTestId("academy-feedback-after").click();
    await page.keyboard.press("Escape");
    await page.getByTestId("coach-main").click();
    await expect(page.getByTestId("coach-strip")).toBeVisible({ timeout: 20_000 });
    const seen: (string | null)[] = [];
    while ((await page.getByTestId("coach-strip").isVisible()) || (await card(page).getAttribute("data-stage")) !== "over") {
      if (await page.getByTestId("coach-strip").isVisible()) await act(page, "action-check", "action-call");
      const stage = await card(page).getAttribute("data-stage", { timeout: 3000 }).catch(() => null);
      if (stage && stage !== "over") seen.push(await card(page).getAttribute("data-grade").catch(() => null));
      await page.waitForTimeout(150);
    }
    expect(seen.filter(Boolean)).toEqual([]);
    await expect(card(page)).toHaveAttribute("data-grade", /.+/, { timeout: 20_000 });
  });

  for (const [size, viewport] of Object.entries({ "a small phone": { width: 320, height: 568 }, "a phone": { width: 390, height: 664 }, "a phone on its side": { width: 844, height: 390 }, "a tablet": { width: 820, height: 1180 } })) {
    test(`everything's in reach on ${size}, in both languages`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const lang of ["en", "zh"]) {
        const page = await seated(browser, { ...PHONE, viewport }, {}, lang);
        const inReach = async (...ids: string[]) => {
          for (const id of ids) {
            await expect(page.getByTestId(id).first(), `${id} (${lang})`).toBeInViewport({ ratio: 0.99 });
            if (id !== "coach-grade") expect((await page.getByTestId(id).first().boundingBox())!.height, `${id} (${lang})`).toBeGreaterThanOrEqual(34);
          }
          expect(await fits(page)).toBeLessThanOrEqual(0);
        };
        await inReach("coach-hint", "coach-pause", "academy-menu");
        await act(page, "action-check", "action-call");
        await expect(card(page)).toHaveAttribute("data-grade", /.+/, { timeout: 25_000 });
        await inReach("coach-why", "coach-retry", "coach-main", "coach-grade");
        await page.getByTestId("coach-why").click();
        const panel = page.locator("[data-testid=academy-sheet], aside [data-testid=academy-panel]").filter({ visible: true }).first();
        for (const tab of ["moves", "odds", "hands", "why"]) {
          await panel.getByTestId(`academy-tab-${tab}`).click();
          await expect(panel).not.toContainText(/NaN|undefined|Infinity/);
          expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), `${tab} (${lang})`).toBeLessThanOrEqual(1);
        }
        await page.context().close();
      }
    });
  }
});
