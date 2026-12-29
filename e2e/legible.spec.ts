import { io } from "socket.io-client";
import { test, expect, SERVER, type Browser, type Page } from "./fixtures";
import { DARES } from "../src/lib/club";
import { zh } from "../src/lib/i18n/zh";
import type { ClientRoomView } from "../src/lib/types";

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
    displayName: "Gabriella", settings: { roomName: "Friday Night", turnTimeLimitSeconds: 60 }, character: "ace",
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

/** The contrast each text is drawn with: its own pixels against the same
 * pixels without it, from two pictures of one frozen frame. */
async function readings(page: Page, selectors: string[]): Promise<{ what: string; text: string; size: number; ratio: number | null }[]> {
  await page.addStyleTag({ content: `
    .still *, .still *::before, .still *::after { animation-play-state: paused !important; transition: none !important; }
    .wordless [data-read], .wordless [data-read] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }` });
  const items = await page.evaluate((sels) => {
    document.documentElement.classList.add("still");
    const wrap = document.querySelector(".poker-table-wrap")!;
    const scale = new DOMMatrix(getComputedStyle(wrap).transform).a;
    return sels.flatMap((what) => [...document.querySelectorAll<HTMLElement>(what)].flatMap((el) => {
      const words = document.createRange();
      words.selectNodeContents(el);
      const r = words.getBoundingClientRect();
      if (r.width < 3 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
      el.setAttribute("data-read", "");
      return [{ what, text: el.textContent!.trim(), x: r.left, y: r.top, w: r.width, h: r.height, size: parseFloat(getComputedStyle(el).fontSize) * (wrap.contains(el) ? scale : 1) }];
    }));
  }, selectors);
  const drawn = (await page.screenshot()).toString("base64");
  await page.evaluate(() => document.documentElement.classList.add("wordless"));
  const bare = (await page.screenshot()).toString("base64");
  await page.evaluate(() => {
    document.documentElement.classList.remove("still", "wordless");
    document.querySelectorAll("[data-read]").forEach((el) => el.removeAttribute("data-read"));
  });
  return page.evaluate(async ({ items, drawn, bare }) => {
    const pixels = async (png: string) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const pen = canvas.getContext("2d", { willReadFrequently: true })!;
      pen.drawImage(img, 0, 0);
      return pen.getImageData(0, 0, img.width, img.height);
    };
    const [a, b] = [await pixels(drawn), await pixels(bare)];
    const linear = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    const light = (d: Uint8ClampedArray, i: number) => 0.2126 * linear(d[i]) + 0.7152 * linear(d[i + 1]) + 0.0722 * linear(d[i + 2]);
    const middle = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
    const k = a.width / innerWidth;
    return items.map(({ what, text, size, x, y, w, h }) => {
      const found: [number, number, number][] = [];
      for (let py = Math.max(0, Math.round(y * k)); py < Math.min(a.height, (y + h) * k); py++) {
        for (let px = Math.max(0, Math.round(x * k)); px < Math.min(a.width, (x + w) * k); px++) {
          const i = (py * a.width + px) * 4;
          const change = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
          if (change > 24) found.push([change, light(a.data, i), light(b.data, i)]);
        }
      }
      // The heart of the letters, not their soft edges.
      const core = found.sort((p, q) => q[0] - p[0]).slice(0, Math.max(6, found.length >> 2));
      if (core.length < 6) return { what, text, size, ratio: null }; // behind something else
      const [ink, ground] = [middle(core.map((c) => c[1])), middle(core.map((c) => c[2]))];
      return { what, text, size, ratio: (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05) };
    });
  }, { items, drawn, bare });
}

test("every name, stack, bet and pot stands out from what's behind it, on phones and a computer", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await fullTable(browser);
  const look = async (when: string) => {
    for (const phone of [...PHONES, { name: "computer", width: 1280, height: 800, stack: 14, label: 11 }]) {
      await page.setViewportSize({ width: phone.width, height: phone.height });
      await page.waitForTimeout(450);
      const read = await readings(page, TEXTS);
      expect(read.filter((r) => r.what === ".seat-name" && r.ratio), `${phone.name}, ${when}: names found`).not.toHaveLength(0);
      const faint = read.filter((r) => r.ratio !== null && r.ratio < LEAST).map((r) => `${r.what} "${r.text}" ${r.ratio!.toFixed(1)}:1`);
      expect.soft(faint, `${phone.name}, ${when}: too faint`).toEqual([]);
      // (Where the stack was, somebody who's all in has a tag that says so.)
      const least = (r: { what: string; text: string }) => r.what === ".seat-info > :last-child" && /\d/.test(r.text) ? phone.stack : [".seat-name", ".seat-info > :last-child"].includes(r.what) ? phone.label : 0;
      const small = read.filter((r) => r.size < least(r)).map((r) => `${r.what} "${r.text}" ${r.size.toFixed(1)}px`);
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
  test.setTimeout(150_000);
  const page = await fullTable(browser);
  await expect(page.locator('.player-seat[data-bet-edge="top-center"]')).toBeVisible();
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
