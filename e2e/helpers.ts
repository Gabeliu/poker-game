import { expect, type Page } from "@playwright/test";

/** Everyone picks a Regular on the way to a table: create/join opens the
 * picker (on the saved pick, if any). Take whichever it opens on. */
export async function confirmRegularIfAsked(page: Page): Promise<void> {
  const picker = page.getByTestId("character-picker");
  // Whichever comes first. (A busy machine can take a while over either.)
  await picker.or(page.getByTestId("buyin-trigger")).first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  if (!(await picker.isVisible())) return;
  await page.getByTestId("character-picker-confirm").click();
  await expect(picker).toHaveCount(0);
}

export async function createRoom(page: Page, hostName: string): Promise<string> {
  await page.goto("/");
  await page.getByTestId("create-table-trigger").click();
  await page.getByLabel("Your display name").fill(hostName);
  await page.getByTestId("create-table-submit").click();
  await confirmRegularIfAsked(page);
  await page.waitForURL(/\/table\/[A-Z0-9]+/);
  const url = page.url();
  return url.split("/table/")[1];
}

export async function joinRoom(page: Page, roomId: string, name: string): Promise<void> {
  await page.goto(`/table/${roomId}`);
  await page.getByLabel("Your display name").fill(name);
  await page.getByTestId("table-join-submit").click();
  await confirmRegularIfAsked(page);
  // The viewer never renders as their own player-seat (that's the "you" side
  // of the redesign — your identity is the big hole cards + stack panel
  // instead), so confirm the join by the room chrome being present instead.
  await expect(page.getByTestId("buyin-trigger")).toBeVisible({ timeout: 10_000 });
  await sitDown(page);
}

/** Joining the room no longer seats you automatically — take the first open
 * seat so callers that expect "joined == seated" (most of this suite) keep
 * working. */
export async function sitDown(page: Page): Promise<void> {
  const openSeat = page.locator('[data-testid="empty-seat"][data-seat-action="sit"]').first();
  await expect(openSeat).toBeVisible({ timeout: 10_000 });
  await openSeat.click();
  await expect(page.locator('[data-testid="empty-seat"][data-seat-action="sit"]')).toHaveCount(0);
}

export async function requestBuyIn(page: Page, amount: number): Promise<void> {
  await page.getByTestId("buyin-trigger").click();
  await page.getByLabel("Amount").fill(String(amount));
  await page.getByTestId("buyin-submit").click();
}

export async function approveLatestRequest(hostPage: Page, playerName: string): Promise<void> {
  await hostPage.getByTestId("host-requests-trigger").click();
  const row = hostPage.getByTestId("buyin-request-row").filter({ hasText: playerName }).first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: "Approve" }).click();
  await hostPage.keyboard.press("Escape");
}

export async function rejectLatestRequest(hostPage: Page, playerName: string): Promise<void> {
  await hostPage.getByTestId("host-requests-trigger").click();
  const row = hostPage.getByTestId("buyin-request-row").filter({ hasText: playerName }).first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: "Reject" }).click();
  await hostPage.keyboard.press("Escape");
}

/** If it's this page's turn, take the safest available action (check > call > fold).
 * Also resolves a run-it-once/twice prompt with "once" if one is showing, so
 * bot-driven hands in other specs don't stall on it now that
 * `runItTwiceEnabled` defaults to true and any 2-player all-in can trigger it. */
export async function actIfMyTurn(page: Page): Promise<boolean> {
  const runItOnce = page.getByTestId("runit-once");
  if (await runItOnce.isVisible().catch(() => false)) {
    await runItOnce.click();
    return true;
  }

  const check = page.getByTestId("action-check");
  const call = page.getByTestId("action-call");
  const fold = page.getByTestId("action-fold");

  if (await check.isVisible().catch(() => false)) {
    await check.click();
    return true;
  }
  if (await call.isVisible().catch(() => false)) {
    await call.click();
    return true;
  }
  if (await fold.isVisible().catch(() => false)) {
    await fold.click();
    return true;
  }
  return false;
}

/** Pushes all remaining chips in, whichever legal path gets there: opening a
 * raise and dragging it to the ALL-IN preset, or just calling/going all-in
 * when that's already the only way to put in the rest of the stack. */
export async function goAllIn(page: Page): Promise<void> {
  const raise = page.getByTestId("action-raise");
  if (await raise.isVisible().catch(() => false)) {
    await raise.click();
    await page.getByTestId("betcontrols-allin-preset").click();
    await page.getByTestId("betcontrols-confirm").click();
    return;
  }
  const call = page.getByTestId("action-call");
  if (await call.isVisible().catch(() => false)) {
    await call.click();
    return;
  }
  const allIn = page.getByTestId("action-allin");
  if (await allIn.isVisible().catch(() => false)) {
    await allIn.click();
    return;
  }
  throw new Error("No legal path to go all-in was visible");
}

/** Drives all pages through a full hand (check/call bot) until it reaches
 * hand-complete. `maxSteps` caps the actions taken; a stretch with nobody to
 * act (an all-in runout is dealt slowly, run twice takes about 25s) only
 * fails once it's gone on for `idleLimitMs`. */
export async function playHandToCompletion(pages: Page[], maxSteps = 60, idleLimitMs = 45_000): Promise<void> {
  let idleSince = Date.now();
  for (let i = 0; i < maxSteps; ) {
    const resultVisible = await pages[0].getByTestId("hand-result-summary").isVisible().catch(() => false);
    const startNextVisible = await pages[0]
      .getByTestId("start-hand-button")
      .isVisible()
      .catch(() => false);
    if (resultVisible || startNextVisible) {
      // pages[0] (the host) reaching hand-complete doesn't mean every other
      // client's broadcast has landed yet — give the rest a moment so
      // callers relying on THEIR state (e.g. a non-host requesting a
      // buy-in, which is only allowed between hands) don't race it.
      await Promise.all(pages.map((p) => p.waitForTimeout(300)));
      return;
    }

    let actedThisRound = false;
    for (const page of pages) {
      const acted = await actIfMyTurn(page);
      if (acted) {
        actedThisRound = true;
        await page.waitForTimeout(150);
      }
    }
    if (actedThisRound) {
      i++;
      idleSince = Date.now();
    } else {
      if (Date.now() - idleSince > idleLimitMs) break;
      await pages[0].waitForTimeout(200);
    }
  }
  throw new Error("Hand did not complete within the expected number of steps");
}

export interface CardCoverReport {
  /** Frames in which at least one pot stamp was visibly on screen. */
  stampFrames: number;
  /** Frames in which an under-the-cards layer was on screen. */
  underFrames: number;
  /** How each pot stamp was placed: data-cue → data-fit, in order. */
  fits: string[];
  /** Each pot stamp as it first appeared: its kind, its lettering, and
   * whether it let clicks through ("data-cue|TEXT|pointer-events"). */
  stamps: string[];
  /** The most pot stamps ever on the table at once (not counting one
   * already on its way out). */
  potStampsAtOnce: number;
  /** Every frame a visible effect was found over a card. */
  covers: string[];
}

/**
 * Watches every frame for a table effect drawn over a card. A pot stamp's
 * lettering is checked by geometry (any part at least 30% opaque counts);
 * the layers meant to sit under the cards are checked by hit-testing, with
 * their pointer events switched on for that instant only.
 *
 * Each frame is checked as it will be painted: after layout and after the
 * page's own resize observers (which may move lettering off a card that
 * the new layout put in its way), not at the start of the frame.
 */
export async function watchCardCover(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __cardCover: CardCoverReport };
    const report: CardCoverReport = { stampFrames: 0, underFrames: 0, fits: [], stamps: [], potStampsAtOnce: 0, covers: [] };
    w.__cardCover = report;
    const seenFits = new WeakSet<Element>();
    const seenStamps = new WeakSet<Element>();
    const style = document.createElement("style");
    style.textContent = "html.cover-probe :is(.table-cue:is([data-layer=under],[data-fit=under]), .card-3d), html.cover-probe :is(.table-cue:is([data-layer=under],[data-fit=under]), .card-3d) * { pointer-events: auto !important; }";
    const opacity = (el: Element) => {
      let o = 1;
      for (let at: Element | null = el; at && !at.classList.contains("table-cue"); at = at.parentElement) o *= parseFloat(getComputedStyle(at).opacity);
      return o;
    };
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    const describe = (el: Element) => {
      const cue = el.closest(".table-cue");
      return `${cue?.getAttribute("data-cue")}[${cue?.getAttribute("data-fit") ?? "unplaced"}]:${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`;
    };
    const where = (card: Element) => {
      const home = card.closest(".community-board, .opponent-cards, .self-cards, .table-deck");
      const box = card.getBoundingClientRect();
      const moving = card.getAnimations({ subtree: true }).some((a) => a.playState === "running");
      return `${card.getAttribute("aria-label") ?? "a card"} [${home?.classList[0] ?? "?"}${moving ? ", moving" : ""} @${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}×${Math.round(box.height)}]`;
    };
    const at = (r: DOMRect) => `@${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`;
    const check = () => {
      if (!style.isConnected && document.head) document.head.append(style);
      // Players' cards and the board; the deck is a prop.
      const cards = [...document.querySelectorAll(".poker-table .card-3d")].filter((el) => {
        if (el.closest(".table-deck")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      report.potStampsAtOnce = Math.max(report.potStampsAtOnce,
        document.querySelectorAll(".table-cue[data-role=pot]:not([data-leaving])").length);
      for (const cue of document.querySelectorAll(".table-cue[data-role=pot]")) {
        if (seenStamps.has(cue)) continue;
        seenStamps.add(cue);
        const art = cue.querySelector(".cue-art [data-testid]") ?? cue;
        const text = (cue.querySelector(".cue-art")?.textContent ?? "").replace(/\s+/g, " ").trim();
        report.stamps.push(`${cue.getAttribute("data-cue")}|${text}|${getComputedStyle(art).pointerEvents}`);
      }
      for (const cue of document.querySelectorAll(".table-cue[data-role=pot][data-fit]")) {
        if (seenFits.has(cue)) continue;
        seenFits.add(cue);
        report.fits.push(`${cue.getAttribute("data-cue")}→${cue.getAttribute("data-fit")}`);
      }
      // Lettering above the cards: never over one.
      let stampVisible = false;
      for (const part of document.querySelectorAll(".table-cue[data-role=pot][data-fit]:not([data-fit=under]) .cue-art :is(.hand-stamp > *, .allin-slashes i)")) {
        const r = part.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || getComputedStyle(part).visibility !== "visible" || opacity(part) < 0.3) continue;
        stampVisible = true;
        for (const card of cards) {
          if (overlap(r, card.getBoundingClientRect())) report.covers.push(`${describe(part)} ${at(r)} over ${where(card)}`);
        }
      }
      if (stampVisible) report.stampFrames++;
      // Every other effect on the table — callouts, payouts, chips — never
      // over a card that is face up.
      const faceUp = cards.filter((card) => card.getAttribute("aria-label") !== "Face-down card");
      for (const part of document.querySelectorAll(".table-cue:not([data-role=pot]):not([data-layer]):not([data-fit=under]) :is(.callout > *, .payout > *, .allin-slashes i, .pot-hit .impact)")) {
        const r = part.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || getComputedStyle(part).visibility !== "visible" || opacity(part) < 0.3) continue;
        for (const card of faceUp) {
          if (overlap(r, card.getBoundingClientRect())) report.covers.push(`${describe(part)} ${at(r)} over ${where(card)}`);
        }
      }
      // Layers meant to be beneath the cards: the card must be on top.
      const under = document.querySelectorAll(".table-cue:is([data-layer=under],[data-fit=under])");
      if (under.length) {
        report.underFrames++;
        document.documentElement.classList.add("cover-probe");
        try {
          for (const card of cards) {
            const r = card.getBoundingClientRect();
            for (const [x, y] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) {
              // Paint order, topmost first: the card must come before any cue.
              const stack = document.elementsFromPoint(r.left + r.width * x, r.top + r.height * y);
              const cardAt = stack.findIndex((el) => card.contains(el));
              const cueAt = stack.findIndex((el) => el.closest(".table-cue"));
              if (cardAt >= 0 && cueAt >= 0 && cueAt < cardAt) report.covers.push(`${describe(stack[cueAt])} drawn over ${where(card)}`);
            }
          }
        } finally {
          document.documentElement.classList.remove("cover-probe");
        }
      }
    };
    const tick = () => {
      // A new observer is told last, after every one the page already has.
      const last = new ResizeObserver(() => {
        last.disconnect();
        check();
      });
      last.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export async function cardCoverReport(page: Page): Promise<CardCoverReport> {
  return page.evaluate(() => (window as unknown as { __cardCover: CardCoverReport }).__cardCover);
}
