import { io } from "socket.io-client";
import { test, expect, SERVER, type Browser, type Page } from "./fixtures";
import { en } from "../src/lib/i18n/en";
import { zh } from "../src/lib/i18n/zh";
import type { ClientRoomView } from "../src/lib/types";
import { readings } from "./readings";

/**
 * What opens round the table: the side panels, the settings, chips to buy,
 * the host's requests, the chat. All of it readable, on a phone, in either
 * language, with the characters' own faces in it.
 */
type Ask = <T = object>(event: string, payload: object) => Promise<T>;

function person(): { ask: Ask; view: () => ClientRoomView | null; close: () => void } {
  const socket = io(SERVER, { path: "/socket.io", forceNew: true });
  let view: ClientRoomView | null = null;
  socket.on("room:state", (v: ClientRoomView) => { view = v; });
  return {
    ask: <T,>(event: string, payload: object) => new Promise<T>((ok, no) => {
      socket.emit(event, payload, (res: { ok: boolean; error?: string }) => (res.ok ? ok(res as T) : no(new Error(`${event}: ${res.error}`))));
    }),
    view: () => view,
    close: () => socket.close(),
  };
}

/** The host's phone, at a table with AI players who are ready to play. */
async function hostPhone(browser: Browser, { bots = 3, lang = "en", settings = {} }: { bots?: number; lang?: "en" | "zh"; settings?: object } = {}): Promise<{ page: Page; roomId: string }> {
  const host = person();
  const { roomId, playerId, playerToken } = await host.ask<{ roomId: string; playerId: string; playerToken: string }>("room:create", {
    displayName: "Gabriella", settings: { roomName: "Friday Night", turnTimeLimitSeconds: 60, ...settings }, character: "ace",
  });
  await host.ask("buyin:request", { roomId, amount: 2000, type: "initial" });
  await expect.poll(() => host.view()?.buyInRequests.length).toBeTruthy();
  await host.ask("buyin:resolve", { roomId, requestId: host.view()!.buyInRequests[0].id, approve: true });
  await expect.poll(() => host.view()?.players.find((p) => p.id === playerId)?.seat ?? null).not.toBeNull();
  for (let i = 0; i < bots; i++) await host.ask("host:addBot", { roomId, difficulty: "medium", character: null });
  host.close();
  const page = await phone(browser, lang);
  await page.addInitScript(([id, token]) => localStorage.setItem(`poker:token:${id}`, token), [roomId, playerToken]);
  await page.goto(`/table/${roomId}`);
  await expect(page.getByTestId("lobby-tip")).toBeVisible({ timeout: 30_000 });
  return { page, roomId };
}

async function phone(browser: Browser, lang: "en" | "zh"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: browser.browserType().name() !== "firefox", hasTouch: true });
  await context.addCookies([{ name: "felt-lang", value: lang, url: SERVER }]);
  await context.addInitScript((l) => {
    localStorage.setItem("poker:displayName", "Gabriella");
    localStorage.setItem("felt:character", "ace");
    localStorage.setItem("felt:lang", l);
  }, lang);
  return context.newPage();
}

const chatKey = (page: Page) => page.locator(".drawer-trigger-right button");
const historyKey = (page: Page) => page.getByRole("button", { name: /Open players and history|打开玩家和牌局记录|打开牌局记录/ });

/** Everything in it that says something: strong enough, large enough, all of
 * it there, and the panel itself on the screen. */
async function legible(page: Page, panel: string, what: string): Promise<void> {
  await expect(page.locator(panel).last(), `${what}: open`).toBeVisible();
  await page.waitForTimeout(450);
  const { off, cut } = await page.evaluate((sel) => {
    const top = [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility()).at(-1)!;
    const box = top.getBoundingClientRect(), cut: string[] = [];
    document.querySelectorAll("[data-say]").forEach((e) => e.removeAttribute("data-say"));
    for (const el of top.querySelectorAll<HTMLElement>("*")) {
      const says = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!says || el.closest(".sr-only, :disabled, [data-disabled], svg")) continue;
      // Only what's in view: the rest is a scroll away.
      const r = el.getBoundingClientRect();
      if (r.bottom > Math.min(innerHeight, box.bottom) || r.top < Math.max(0, box.top)) continue;
      el.setAttribute("data-say", "");
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX === "hidden") cut.push(el.textContent!.trim());
    }
    return { off: box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1, cut };
  }, panel);
  expect.soft(off, `${what}: on the screen`).toBe(false);
  expect.soft(cut, `${what}: cut off`).toEqual([]);
  const read = await readings(page, ["[data-say]"]);
  expect.soft(read.length, `${what}: something to read`).toBeGreaterThan(1);
  expect.soft(read.filter((r) => r.ratio !== null && r.ratio < 4.5).map((r) => `"${r.text}" ${r.ratio!.toFixed(1)}:1`), `${what}: too faint`).toEqual([]);
  expect.soft(read.filter((r) => r.size < 10).map((r) => `"${r.text}" ${r.size.toFixed(1)}px`), `${what}: too small`).toEqual([]);
}

for (const { lang, sizes } of [
  { lang: "en" as const, sizes: [[390, 664], [844, 390]] },
  { lang: "zh" as const, sizes: [[320, 568], [667, 331]] },
]) {
  test(`every panel round the table can be read on a phone (${lang})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { page } = await hostPhone(browser, { lang });
    const t = lang === "zh" ? zh : en;
    for (const [width, height] of sizes) {
      const at = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      const shut = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(250); };
      await legible(page, ".action-dock", `lobby dock ${at}`);

      await page.getByTestId("host-settings-trigger").click();
      await legible(page, "[role=dialog]", `room settings ${at}`);
      await page.getByRole("tab", { name: t.host.tabPlayers }).click();
      await legible(page, "[role=dialog]", `room settings, players ${at}`);
      await shut();

      for (const [trigger, what] of [["sound-control-trigger", "sound"], ["ledger-trigger", "buy-ins"], ["host-requests-trigger", "requests"], ["buyin-trigger", "chips to buy"]]) {
        await page.getByTestId(trigger).click();
        await legible(page, "[role=dialog]", `${what} ${at}`);
        await shut();
      }
      await historyKey(page).click();
      await legible(page, ".room-drawer", `players ${at}`);
      await shut();
      await chatKey(page).click();
      await legible(page, ".room-drawer", `chat ${at}`);
      await shut();
    }
  });
}

test("the player list has everyone's own face, and a crown on whoever's ahead", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, roomId } = await hostPhone(browser, { bots: 2 });
  await historyKey(page).click();
  const rows = page.locator(".room-drawer").getByTestId("player-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.locator(".seat-character")).toHaveCount(3);
  await expect(page.locator(".room-drawer .club-board-row .seat-character")).toHaveCount(1);
  // AI players sit down with a hundred big blinds, and you have 40.
  const chips = await rows.evaluateAll((all) => all.map((r) => ({ leads: r.hasAttribute("data-leader"), share: Number(getComputedStyle(r).getPropertyValue("--share")), me: r.hasAttribute("data-me") })));
  expect(chips.filter((c) => c.leads), "level at the top: nobody's ahead").toHaveLength(0);
  expect(chips.find((c) => c.me)!.share).toBeLessThan(1);
  await page.keyboard.press("Escape");

  // Someone sits down with more than anybody.
  const guest = person();
  await guest.ask("room:join", { roomId, displayName: "Maximiliano", character: "zip" }).catch(() => guest.ask("room:join", { roomId, displayName: "Maximiliano", character: "riot" }));
  await guest.ask("buyin:request", { roomId, amount: 20000, type: "initial" });
  const card = page.locator("[data-buyin-request]");
  await expect(card).toContainText("20,000");
  await expect(card.locator(".seat-character"), "their face is on the request").toBeVisible();
  // A notice coming in at the same time doesn't come down on top of it.
  const notice = page.locator("[data-sonner-toast]").first();
  await expect(notice).toBeVisible();
  await page.waitForTimeout(500);
  const [a, b] = [(await card.boundingBox())!, (await notice.boundingBox())!];
  expect(Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0, "notice over the request").toBe(false);
  await card.getByRole("button", { name: "Approve" }).click();
  await historyKey(page).click();
  const ahead = page.locator(".room-drawer [data-testid=player-row][data-leader]");
  await expect(ahead).toHaveCount(1);
  await expect(ahead).toContainText("Maximiliano");
  await expect(ahead.getByRole("img", { name: en.players.chipLeader })).toBeVisible();
  guest.close();
});

test("one tap says it, over your picture, and everyone reads it in their own language", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: host, roomId } = await hostPhone(browser, { bots: 1 });
  const guest = await phone(browser, "zh");
  await guest.goto(`/table/${roomId}`);
  await guest.locator("#name").fill("Bea");
  await guest.getByTestId("table-join-submit").click();
  await guest.getByTestId("character-picker").waitFor();
  await guest.getByTestId("roster-gremlin").or(guest.getByTestId("roster-monarch")).first().click();
  await guest.getByTestId("character-picker-confirm").click();
  const seat = guest.locator('[data-testid="empty-seat"][data-seat-action="sit"]').first();
  await seat.click({ timeout: 20_000 });

  await expect(guest.getByTestId("chat-unread")).toHaveCount(0);
  await chatKey(host).click();
  await host.locator(".room-drawer").getByTestId("quick-0").click();
  await expect(host.locator(".room-drawer"), "said, and out of the way").toHaveCount(0);
  await expect(host.locator(".chat-pop").getByText(en.chat.quick[0])).toBeVisible();
  await expect(guest.locator(".chat-pop").getByText(zh.chat.quick[0])).toBeVisible();

  // The other phone's chat key says there's something new, until it's read.
  await expect(guest.getByTestId("chat-unread")).toBeVisible();
  await chatKey(guest).click();
  await expect(guest.locator(".room-drawer .chat-bubble")).toContainText(zh.chat.quick[0]);
  await expect(guest.locator(".room-drawer .chat-line .seat-character")).toHaveCount(1);
  await guest.keyboard.press("Escape");
  await expect(guest.getByTestId("chat-unread")).toHaveCount(0);
  // What you say yourself isn't news to you.
  await expect(host.getByTestId("chat-unread")).toHaveCount(0);
});

test("Enter while a Chinese keyboard is putting a word together doesn't send the line", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await hostPhone(browser, { bots: 1 });
  await chatKey(page).click();
  const drawer = page.locator(".room-drawer");
  const box = drawer.getByLabel(en.chat.input);
  await box.fill("ni hao");
  // Chrome's way of saying it, then Safari's.
  for (const init of [{ isComposing: true, keyCode: 229 }, { isComposing: false, keyCode: 229 }]) {
    await box.evaluate((el, i) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...i })), init);
  }
  await expect(box).toHaveValue("ni hao");
  await expect(drawer.locator(".chat-line")).toHaveCount(0);
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await expect(drawer.locator(".chat-line")).toHaveCount(1);
});

test("with every seat taken, nobody's plate is over what the table is waiting for", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page: host, roomId } = await hostPhone(browser, { bots: 6 });
  for (const lang of ["en", "zh"] as const) {
    const guest = lang === "en" ? await phone(browser, "en") : await phone(browser, "zh");
    // The eighth seat is the first one's; the second only looks on.
    const them = person();
    const { playerToken } = await them.ask<{ playerToken: string }>("room:join", { roomId, displayName: lang === "en" ? "Bea" : "Wei", character: null });
    them.close();
    await guest.addInitScript(([id, token]) => localStorage.setItem(`poker:token:${id}`, token), [roomId, playerToken]);
    await guest.goto(`/table/${roomId}`);
    const hint = guest.locator(".lobby-hint");
    await expect(hint).toBeVisible({ timeout: 20_000 });
    for (const [width, height] of [[390, 664], [375, 553], [320, 568]]) {
      await guest.setViewportSize({ width, height });
      await guest.waitForTimeout(500);
      const over = await hint.evaluate((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        const lines = [...words.getClientRects()];
        return [...document.querySelectorAll(".seat-panel, .self-seat, .table-lobby button")]
          .filter((other) => { const o = other.getBoundingClientRect(); return lines.some((l) => Math.min(l.right, o.right) - Math.max(l.left, o.left) > 1 && Math.min(l.bottom, o.bottom) - Math.max(l.top, o.top) > 1); })
          .map((other) => other.textContent);
      });
      expect.soft(over, `${lang} ${width}x${height}: over "${await hint.textContent()}"`).toEqual([]);
    }
    await guest.context().close();
  }
  await host.context().close();
});

test("at a full table the key to start can be read, and an all-in tag stays off the name under it", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const lang of ["en", "zh"] as const) {
    const { page } = await hostPhone(browser, { bots: 7, lang });
    await expect(page.locator(".player-seat .seat-info")).toHaveCount(7);
    await page.waitForTimeout(1500); // everyone sits down
    for (const [width, height] of [[430, 800], [390, 664], [360, 640], [375, 553], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      const wrong = await page.evaluate((word) => {
        const out: string[] = [];
        const meets = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        const words = document.createRange();
        words.selectNodeContents(document.querySelector("[data-testid=start-hand-button]")!);
        for (const el of document.querySelectorAll(".player-seat :is(.seat-avatar, .seat-panel), .self-seat")) {
          if (meets(words.getBoundingClientRect(), el.getBoundingClientRect())) out.push(`${el.className.slice(0, 20)} over the key to start`);
        }
        // Everybody all in, as the table would draw it.
        for (const info of document.querySelectorAll(".player-seat .seat-info")) {
          const tag = info.lastElementChild!, was = { name: tag.className, html: tag.innerHTML };
          tag.className = "seat-allin";
          tag.textContent = word;
          const t = tag.getBoundingClientRect(), name = info.querySelector(".seat-name")!.getBoundingClientRect();
          if (Math.min(t.bottom, name.bottom) - Math.max(t.top, name.top) > 1.5) out.push(`the tag's over ${info.querySelector(".seat-name")!.textContent}`);
          tag.className = was.name;
          tag.innerHTML = was.html;
        }
        return out;
      }, lang === "en" ? en.table.allIn : zh.table.allIn);
      expect.soft(wrong, `${lang} ${width}x${height}`).toEqual([]);
    }
    await page.context().close();
  }
});

test("chips to buy come in piles, inside the room's own limits, without the keyboard jumping up", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await hostPhone(browser, { bots: 1, settings: { smallBlind: 10, bigBlind: 20, minBuyIn: 1500, maxBuyIn: 3000 } });
  await page.getByTestId("buyin-trigger").click();
  const piles = page.getByTestId("buyin-pile");
  await expect(piles).toHaveText([/1,500/, /2,000/, /3,000/]);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT");
  await piles.nth(2).click();
  await expect(piles.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel(en.buyIn.amount)).toHaveValue("3000");
  await page.getByTestId("buyin-submit").click();
  await expect(page.locator("[data-buyin-request]")).toContainText("3,000");
});

test("before the first hand your Regular passes on tips, and friends are one tap away", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, roomId } = await hostPhone(browser, { bots: 1 });
  // The table keeps its size whichever tip is up.
  const tip = page.locator("[data-testid=lobby-tip] [data-on]"), dock = page.getByTestId("lobby-tip");
  const heights = new Set<number>(), said = new Set<string>();
  for (let i = 0; i < en.lobbyTips.length; i++) {
    heights.add(Math.round((await dock.boundingBox())!.height));
    said.add((await tip.textContent())!);
    await dock.click();
  }
  expect([...said].sort()).toEqual([...en.lobbyTips].sort());
  expect(heights.size).toBe(1);

  await page.evaluate(() => {
    const w = window as unknown as { shared: unknown[] };
    w.shared = [];
    Object.defineProperty(navigator, "share", { configurable: true, value: async (data: unknown) => { w.shared.push(data); } });
  });
  await page.getByTestId("lobby-invite").click();
  const shared = await page.evaluate(() => (window as unknown as { shared: { url: string; text: string }[] }).shared);
  expect(shared).toHaveLength(1);
  expect(shared[0].url).toMatch(new RegExp(`/table/${roomId}$`));
  expect(shared[0].text).toContain("Friday Night");
});
