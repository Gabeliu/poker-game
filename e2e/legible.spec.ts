import { io } from "socket.io-client";
import { test, expect, SERVER, type Browser, type Page } from "./fixtures";
import { DARES } from "../src/lib/club";
import { zh } from "../src/lib/i18n/zh";
import type { ClientRoomView } from "../src/lib/types";
import { readings } from "./readings";

/**
 * Can you read it? A player said the table was hard to make out on a phone,
 * so this measures what's drawn: every name, stack, bet and pot against
 * whatever is really behind it, on a full table, for players who are in the
 * hand and players who are out of it. 4.5:1 is the least Xbox's and the
 * web's accessibility guidelines ask of text this size.
 *
 * And the hand's mission is always on the screen, in words, whoever is
 * sitting where.
 */
const PHONES = [
  { name: "iPhone", width: 390, height: 664, stack: 12.5, label: 8.5 },
  { name: "iPhone SE", width: 375, height: 553, stack: 10, label: 8 },
  { name: "first iPhone SE", width: 320, height: 568, stack: 10, label: 8 },
  { name: "big phone", width: 430, height: 800, stack: 12.5, label: 8.5 },
  { name: "iPhone sideways", width: 844, height: 390, stack: 11, label: 8 },
  { name: "iPhone SE sideways", width: 667, height: 331, stack: 9, label: 7 },
  { name: "small Android sideways", width: 640, height: 312, stack: 9, label: 7 },
];
const LEAST = 4.5;

/** Everything that says something on the table. */
const TEXTS = [
  ".seat-name", ".seat-info > :last-child", ".self-name", ".self-identity .chip-stack", ".seat-badge", ".seat-bet", ".self-bet",
  ".pot-label", ".pot-count", ".dare-text strong", ".dare-kicker", ".dare-prize",
];

/** A table with every seat taken, looked at from the host's. */
async function fullTable(browser: Browser): Promise<Page> {
  const socket = io(SERVER, { path: "/socket.io", forceNew: true });
  let view: ClientRoomView | null = null;
  socket.on("room:state", (v: ClientRoomView) => { view = v; });
  const ask = <T,>(event: string, payload: object) => new Promise<T>((ok, no) => {
    socket.emit(event, payload, (res: { ok: boolean; error?: string }) => (res.ok ? ok(res as T) : no(new Error(`${event}: ${res.error}`))));
  });
  const { roomId, playerId, playerToken } = await ask<{ roomId: string; playerId: string; playerToken: string }>("room:create", {
    displayName: "Gabriella", settings: { roomName: "Friday Night", turnTimeLimitSeconds: 180 }, character: "ace",
  });
  await ask("buyin:request", { roomId, amount: 5000, type: "initial" });
  await expect.poll(() => view?.buyInRequests.length).toBeTruthy();
  await ask("buyin:resolve", { roomId, requestId: view!.buyInRequests[0].id, approve: true });
  await expect.poll(() => view?.players.find((p) => p.id === playerId)?.seat ?? null).not.toBeNull();
  for (let i = 0; i < 7; i++) await ask("host:addBot", { roomId, difficulty: "medium", character: null });
  socket.close();

  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: browser.browserType().name() !== "firefox", hasTouch: true });
  await context.addInitScript(([id, token]) => {
    localStorage.setItem(`poker:token:${id}`, token);
    localStorage.setItem("poker:displayName", "Gabriella");
    localStorage.setItem("felt:character", "ace");
  }, [roomId, playerToken]);
  const page = await context.newPage();
  await page.goto(`/table/${roomId}`);
  await page.getByTestId("start-hand-button").first().click({ timeout: 30_000 });
  await myTurn(page);
  return page;
}

async function myTurn(page: Page): Promise<void> {
  await expect(page.getByTestId("action-fold").or(page.getByTestId("action-check")).first()).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(1800); // the stamps of what everyone did
}

test("every name, stack, bet and pot stands out from what's behind it, on phones and a computer", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await fullTable(browser);
  const look = async (when: string) => {
    for (const phone of [...PHONES, { name: "computer", width: 1280, height: 800, stack: 14, label: 11 }]) {
      await page.setViewportSize({ width: phone.width, height: phone.height });
      await page.waitForTimeout(450);
      let read = await readings(page, TEXTS);
      // The others play on: somebody folding is half way between two looks,
      // and an all-in dims the table for a couple of seconds. What's faint
      // has to stay faint.
      for (let again = 0; again < 4 && read.some((r) => r.ratio !== null && r.ratio < LEAST); again++) {
        await page.waitForTimeout(900);
        read = await readings(page, TEXTS);
      }
      expect(read.filter((r) => r.what === ".seat-name" && r.ratio), `${phone.name}, ${when}: names found`).not.toHaveLength(0);
      const faint = read.filter((r) => r.ratio !== null && r.ratio < LEAST).map((r) => `${r.what} "${r.text}" ${r.ratio!.toFixed(1)}:1`);
      expect.soft(faint, `${phone.name}, ${when}: too faint`).toEqual([]);
      // (Once the hand's over the results are listed under the table, which
      // gives up some of its room to them.)
      const room = (await page.getByTestId("hand-result-summary").isVisible()) ? 0.94 : 1;
      // (Where the stack was, somebody who's all in has a tag that says so, or their chances.)
      const least = (r: { what: string; text: string }) => r.what === ".seat-info > :last-child" && /^[\d,.]+M?$/.test(r.text) ? phone.stack * room : [".seat-name", ".seat-info > :last-child"].includes(r.what) ? phone.label : 0;
      const small = read.filter((r) => r.size < least(r) - 0.1).map((r) => `${r.what} "${r.text}" ${r.size.toFixed(1)}px`);
      expect.soft(small, `${phone.name}, ${when}: too small`).toEqual([]);
    }
    await page.setViewportSize({ width: 390, height: 664 });
  };
  await look("in the hand");
  // Out of it, your own plate goes dark like everyone else's who folded.
  if (await page.getByTestId("action-fold").isVisible()) await page.getByTestId("action-fold").click();
  else await page.getByTestId("action-check").click();
  await page.waitForTimeout(2500);
  await look("out of it");
});

test("the mission is on every phone in words, with every seat taken, and covers nothing", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await fullTable(browser);
  await expect(page.locator('.player-seat[data-bet-edge="top-center"]')).toBeVisible();
  // (When somebody has gone all in already there's nothing to raise: the next
  // hand, then.)
  for (let hand = 0; hand < 5 && !(await page.getByTestId("action-raise").isVisible()); hand++) {
    await page.getByTestId("action-fold").click();
    await page.getByTestId("start-hand-button").click({ timeout: 60_000 });
    await myTurn(page);
  }
  const titles = [...DARES.map((d) => d.title), ...Object.values(zh.club.dares).map((d) => d.title)];
  for (const phone of PHONES) for (const raising of [false, true]) {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    if (raising) await page.getByTestId("action-raise").click();
    await page.waitForTimeout(450);
    const problems = await page.evaluate(({ titles, keep }) => {
      const ticket = document.querySelector<HTMLElement>("[data-testid=dare-ticket]")!;
      const title = ticket.querySelector<HTMLElement>(".dare-text strong")!;
      const box = (el: Element) => el.getBoundingClientRect();
      const out: string[] = [];
      if (ticket.dataset.fit !== "strip") out.push(`fit ${ticket.dataset.fit}`);
      const t = box(ticket), stage = box(document.querySelector(".table-stage")!);
      if (t.left < stage.left || t.right > stage.right || t.top < stage.top || t.bottom > stage.bottom) out.push("off the stage");
      for (const sel of keep) for (const el of document.querySelectorAll(sel)) {
        const r = box(el);
        if (r.width && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top) out.push(`over ${sel}`);
      }
      // Every mission there is, in both languages: all of it, inside.
      const was = title.textContent, prize = ticket.querySelector(".dare-prize")!;
      for (const words of titles) {
        title.textContent = words;
        const range = document.createRange();
        range.selectNodeContents(title);
        const r = range.getBoundingClientRect(), p = box(prize), size = parseFloat(getComputedStyle(title).fontSize);
        if (r.top < t.top - 1 || r.bottom > t.bottom + 1 || r.right > t.right + 1) out.push(`"${words}" runs out of it`);
        if (r.left < p.right - 1 && r.right > p.left + 1 && r.top < p.bottom - 1 && r.bottom > p.top + 1) out.push(`"${words}" under the prize`);
        if (size < 10) out.push(`"${words}" at ${size}px`);
      }
      title.textContent = was;
      return [...new Set(out)];
    }, { titles, keep: [".player-seat .seat-panel", ".player-seat .seat-avatar", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".self-seat", ".community-board", ".pot-display", "[data-keep-clear]"] });
    expect.soft(problems, `${phone.name}${raising ? ", raising" : ""}`).toEqual([]);
    if (raising) await page.locator(".bet-keys > button").first().click();
  }

  // Tapped, it says what counts and how the night's going.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.getByTestId("dare-ticket").click();
  await expect(page.getByTestId("mission-card")).toBeVisible();
  await expect(page.locator(".mission-top strong")).toHaveText(await page.locator(".dare-ticket .dare-text strong").innerText());
  await expect(page.locator(".mission-rep")).toContainText("New face");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mission-card")).toHaveCount(0);
});
