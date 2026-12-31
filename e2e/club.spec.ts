import { test, expect, type Browser, type Page } from "./fixtures";
import { actIfMyTurn, approveLatestRequest, confirmRegularIfAsked, createRoom, joinRoom, requestBuyIn } from "./helpers";

/**
 * The club: the game around the game (lib/club.ts). Calls from the rail,
 * the Regulars' missions, things thrown at avatars, and Rep. None of it ever
 * touches chips, and none of it covers the game.
 */

async function table(browser: Browser, names: string[], viewport = { width: 1280, height: 800 }): Promise<Page[]> {
  const pages: Page[] = [];
  for (const name of names) {
    const page = await (await browser.newContext({ viewport })).newPage();
    if (pages.length === 0) await createRoom(page, name);
    else await joinRoom(page, pages[0].url().split("/table/")[1], name);
    await requestBuyIn(page, 1000);
    await approveLatestRequest(pages[0] ?? page, name);
    pages.push(page);
  }
  return pages;
}

/** Whoever is first to act folds, and is returned: they're on the rail. */
async function foldFirstToAct(pages: Page[]): Promise<Page> {
  for (let i = 0; i < 40; i++) {
    for (const page of pages) {
      if (await page.getByTestId("action-fold").isVisible().catch(() => false)) {
        await page.getByTestId("action-fold").click();
        return page;
      }
    }
    await pages[0].waitForTimeout(150);
  }
  throw new Error("Nobody was asked to act");
}

async function myRep(page: Page): Promise<number> {
  const text = await page.locator(".club-board-row.is-me .club-board-rep").textContent();
  return Number(text?.replace("★", ""));
}

const colorOf = (label: string) => (/hearts|diamonds/.test(label) ? "red" : "black");

test.describe("The club", () => {
  test("a folded player calls the flop and the pot from the rail, and right calls earn Rep, not chips", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, ["Host", "Bea", "Cal"]);
    const [host] = pages;
    await host.getByTestId("start-hand-button").click();

    // Everyone sees the same mission.
    const dares = await Promise.all(pages.map(async (p) => {
      await expect(p.getByTestId("dare-ticket")).toBeVisible();
      return p.getByTestId("dare-ticket").getAttribute("data-dare");
    }));
    expect(new Set(dares).size).toBe(1);

    const rail = await foldFirstToAct(pages);
    const players = pages.filter((p) => p !== rail);
    // Only the rail can call; players in the hand never see it.
    for (const p of players) await expect(p.getByTestId("rail-calls")).toHaveCount(0);
    await expect(rail.getByTestId("rail-calls")).toBeVisible();
    const chipsBefore = await Promise.all(pages.map((p) => p.getByTestId("your-stack").getAttribute("data-your-chips")));

    await rail.getByTestId("call-red").click();
    await expect(rail.getByTestId("call-red")).toHaveAttribute("aria-pressed", "true");
    await expect(rail.getByTestId("call-black")).toBeDisabled();
    const pick = await rail.getByTestId("call-winner").first().getAttribute("data-player-id");
    await rail.getByTestId("call-winner").first().click();
    await expect(rail.getByTestId("call-winner").first()).toHaveAttribute("aria-pressed", "true");
    // Calling changed nobody's chips.
    expect(await Promise.all(pages.map((p) => p.getByTestId("your-stack").getAttribute("data-your-chips")))).toEqual(chipsBefore);

    // Play to the flop; the flop's majority colour settles the call.
    const flop = rail.locator(".community-board [role=img][aria-label*=' of ']");
    for (let i = 0; i < 40 && (await flop.count()) < 3; i++) {
      for (const p of players) await actIfMyTurn(p);
      await rail.waitForTimeout(250);
    }
    await expect(flop).toHaveCount(3);
    const labels = await flop.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
    const reds = labels.filter((l) => colorOf(l) === "red").length;
    const flopRight = reds >= 2;
    await expect.poll(() => myRep(rail)).toBe(flopRight ? 1 : 0);
    // And the next street can be called.
    await expect(rail.getByTestId("call-red")).toBeEnabled();

    // Play the hand out; the pot call settles with it.
    for (let i = 0; i < 80; i++) {
      if (await rail.getByTestId("hand-result-summary").isVisible().catch(() => false)) break;
      for (const p of players) await actIfMyTurn(p);
      await rail.waitForTimeout(250);
    }
    await expect(rail.getByTestId("hand-result-summary")).toBeVisible();
    const winners = await rail.locator("[data-testid=player-seat].seat-winner").evaluateAll((els) => els.map((e) => e.getAttribute("data-player-id")));
    const potRight = winners.includes(pick);
    await expect.poll(() => myRep(rail)).toBe((flopRight ? 1 : 0) + (potRight ? 2 : 0));
  });

  test("a throw lands inside the target's picture on every screen, and you can keep throwing", async ({ browser }) => {
    test.setTimeout(90_000);
    const pages = await table(browser, ["Host", "Bea", "Cal"]);
    const [host, bea, cal] = pages;
    const beaId = await cal.locator("[data-testid=player-seat][data-player-name=Bea]").getAttribute("data-player-id");

    // Record every landing as it mounts, with whether it sat inside the picture.
    for (const page of [bea, cal]) {
      await page.evaluate(() => {
        const w = window as unknown as { __landed: { item: string; inside: boolean }[] };
        w.__landed = [];
        new MutationObserver(() => {
          for (const el of document.querySelectorAll<HTMLElement>(".throw-land:not([data-seen])")) {
            el.dataset.seen = "1";
            // The picture itself (tilted like the layer over it).
            const tile = el.closest(".seat-avatar, .self-avatar")!.querySelector(":scope > div:first-child")!.getBoundingClientRect();
            const fx = el.closest(".avatar-fx")!.getBoundingClientRect();
            const inside = fx.left >= tile.left - 1.5 && fx.right <= tile.right + 1.5 && fx.top >= tile.top - 1.5 && fx.bottom <= tile.bottom + 1.5;
            w.__landed.push({ item: el.dataset.throw ?? "", inside, ...(inside ? {} : { tile: [tile.left, tile.top, tile.width, tile.height], fx: [fx.left, fx.top, fx.width, fx.height] }) });
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
    }

    await host.locator(`[data-testid=player-seat][data-player-id="${beaId}"] [data-testid=throw-trigger]`).click();
    await expect(host.getByTestId("throw-menu")).toBeVisible();
    await host.getByTestId("throw-tomato").click();
    // The menu stays, ready for the next one.
    await expect(host.getByTestId("throw-menu")).toBeVisible();

    // Bea sees it on her own picture; Cal sees it on Bea's seat.
    await expect(bea.locator(".self-avatar .throw-land[data-throw=tomato]")).toHaveCount(1);
    await expect(cal.locator(`[data-testid=player-seat][data-player-id="${beaId}"] .throw-land[data-throw=tomato]`)).toHaveCount(1);
    for (const page of [bea, cal]) {
      const landed = await page.evaluate(() => (window as unknown as { __landed: { item: string; inside: boolean }[] }).__landed);
      expect(landed).toEqual([{ item: "tomato", inside: true }]);
    }

    const landed = (page: Page) => page.evaluate(() => (window as unknown as { __landed: { item: string; inside: boolean }[] }).__landed);
    // Every one of these taps counts.
    for (let i = 0; i < 10; i++) {
      await host.getByTestId("throw-rose").click();
      await host.waitForTimeout(130);
    }
    await expect.poll(async () => (await landed(bea)).filter((l) => l.item === "rose").length).toBe(10);

    // Held down, it keeps going until you let go.
    await host.getByTestId("throw-fish").hover();
    await host.mouse.down();
    await expect.poll(async () => (await landed(bea)).filter((l) => l.item === "fish").length, { timeout: 15_000 }).toBeGreaterThan(15);
    await expect(bea.locator(".self-avatar").getByTestId("throw-count")).toBeVisible();
    await host.mouse.up();
    await host.waitForTimeout(600);
    const after = (await landed(bea)).length;
    await host.waitForTimeout(1000);
    expect((await landed(bea)).length).toBe(after);
    for (const page of [bea, cal]) expect((await landed(page)).filter((l) => !l.inside)).toEqual([]);

    // No complaints, and the pile on one picture stays small.
    await expect(host.locator("[data-sonner-toast][data-type=error]")).toHaveCount(0);
    expect(await cal.locator(".throw-land").count()).toBeLessThanOrEqual(8);

    // Tapping away puts the menu down, and the table still works at once.
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("throw-menu")).toHaveCount(0);
    await expect(host.locator(".self-cards [role=img]")).toHaveCount(2);
  });

  test("every throw flies across, however fast they come", async ({ browser }) => {
    test.setTimeout(90_000);
    const [host, bea] = await table(browser, ["Host", "Bea"]);
    for (const page of [host, bea]) {
      await page.evaluate(() => {
        const seen = { flew: 0, landed: 0 };
        (window as unknown as { __throws: typeof seen }).__throws = seen;
        new MutationObserver((changes) => {
          for (const el of changes.flatMap((c) => [...c.addedNodes])) {
            if (!(el instanceof Element)) continue;
            if (el.matches(".fly")) seen.flew++;
            if (el.matches(".throw-land")) seen.landed++;
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
    }
    await host.getByTestId("throw-trigger").first().click();
    // About as fast as anyone can tap.
    await host.getByTestId("throw-tomato").evaluate(async (button) => {
      for (let i = 0; i < 40; i++) {
        button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        window.dispatchEvent(new PointerEvent("pointerup"));
        await new Promise((r) => setTimeout(r, 105));
      }
    });
    for (const page of [host, bea]) {
      const seen = () => page.evaluate(() => (window as unknown as { __throws: { flew: number; landed: number } }).__throws);
      await expect.poll(async () => (await seen()).landed).toBeGreaterThan(35);
      await expect(page.locator(".throw-land")).toHaveCount(0, { timeout: 8_000 });
      const { flew, landed } = await seen();
      expect(flew).toBe(landed);
    }
  });

  test("throwing never uses up the moves you need to play", async ({ browser }) => {
    test.setTimeout(90_000);
    const pages = await table(browser, ["Host", "Bea"]);
    const [host, bea] = pages;
    await host.getByTestId("start-hand-button").click();
    const toAct = async (page: Page) => page.getByTestId("action-fold").isVisible();
    await expect.poll(async () => (await toAct(host)) !== (await toAct(bea))).toBe(true);
    const [deciding, waiting] = (await toAct(host)) ? [host, bea] : [bea, host];

    // Whoever has to decide sees it land, but nothing crosses their cards.
    await waiting.getByTestId("throw-trigger").first().click();
    await waiting.getByTestId("throw-tomato").hover();
    await waiting.mouse.down();
    await expect(deciding.getByTestId("throw-count")).toBeVisible();
    await expect(deciding.locator(".fly")).toHaveCount(0);
    await expect.poll(() => waiting.locator(".fly").count()).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) {
      expect(await deciding.locator(".fly").count()).toBe(0);
      await deciding.waitForTimeout(100);
    }
    await waiting.mouse.up();

    // What they throw themselves does fly, on their own turn too.
    await deciding.getByTestId("throw-trigger").first().click();
    await deciding.getByTestId("throw-tomato").hover();
    await deciding.mouse.down();
    await expect(waiting.locator(".self-avatar").getByTestId("throw-count")).toContainText(/×([5-9]|\d\d)/);
    for (let i = 0; i < 10; i++) {
      expect(await deciding.locator(".fly").count()).toBeGreaterThan(0);
      await deciding.waitForTimeout(100);
    }
    // A long hold, more than the connection's whole allowance of anything else.
    await deciding.waitForTimeout(9_000);
    await deciding.mouse.up();
    const folder = await foldFirstToAct(pages);
    await expect(folder.getByTestId("action-fold")).toHaveCount(0);
    await expect(bea.getByTestId("hand-result-summary")).toBeVisible();
    await expect(host.locator("[data-sonner-toast][data-type=error]")).toHaveCount(0);
  });

  test("the winner of an uncontested pot can show their cards to the table", async ({ browser }) => {
    test.setTimeout(90_000);
    const pages = await table(browser, ["Host", "Bea"]);
    const [host] = pages;
    await host.getByTestId("start-hand-button").click();
    const folder = await foldFirstToAct(pages);
    const winner = pages.find((p) => p !== folder)!;
    await expect(folder.getByTestId("show-cards")).toHaveCount(0);
    await expect(winner.getByTestId("show-cards")).toBeVisible();
    await winner.getByTestId("show-cards").click();
    await expect(winner.getByTestId("show-cards")).toHaveCount(0);
    // The shower is told: on their own screen the cards look the same either way.
    await expect(winner.getByTestId("cards-shown-note")).toHaveText(/table can see your cards/);
    await expect(winner.getByTestId("cards-shown-stamp")).toBeVisible();
    await expect(folder.getByTestId("cards-shown-stamp")).toHaveCount(0);
    const shown = folder.locator(".opponent-cards-revealed [role=img]");
    await expect(shown).toHaveCount(2);
    const labels = await shown.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(labels.every((l) => l && l !== "Face-down card")).toBe(true);
  });

  test("after a hand ends early, anyone can rabbit hunt the board that would have come, once", async ({ browser }) => {
    test.setTimeout(90_000);
    const pages = await table(browser, ["Host", "Bea"]);
    const [host] = pages;
    await host.getByTestId("start-hand-button").click();
    await foldFirstToAct(pages);
    for (const p of pages) await expect(p.getByTestId("rabbit-hunt")).toBeVisible();
    const before = await Promise.all(pages.map((p) => p.getByTestId("your-stack").getAttribute("data-your-chips")));
    await pages[1].getByTestId("rabbit-hunt").click();
    for (const p of pages) {
      await expect(p.locator(".community-board .rabbit-card")).toHaveCount(5);
      await expect(p.getByTestId("rabbit-hunt")).toHaveCount(0);
    }
    // Every screen sees the same five cards, and nobody's chips moved.
    const boards = await Promise.all(pages.map((p) => p.locator(".community-board .rabbit-card").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))));
    expect(boards[0]).toEqual(boards[1]);
    expect(new Set(boards[0]).size).toBe(5);
    expect(await Promise.all(pages.map((p) => p.getByTestId("your-stack").getAttribute("data-your-chips")))).toEqual(before);
    // The next deal clears it.
    await host.getByTestId("start-hand-button").click();
    await expect(host.locator(".community-board .rabbit-card")).toHaveCount(0);
  });

  test("a full table: the mission never covers a seat, card or control, at any size", async ({ browser }) => {
    test.setTimeout(240_000);
    const names = ["Host", "Bob", "Carol", "Dave", "Erin", "Frank", "Grace", "Heidi"];
    const pages = await table(browser, names, { width: 390, height: 844 });
    const [host] = pages;
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("dare-ticket")).toBeVisible();
    await host.waitForTimeout(2000);
    const keep = [
      ".player-seat .seat-panel", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".self-seat",
      ".community-board", ".pot-display", "[data-keep-clear]",
    ];
    const sizes: [number, number][] = [[1280, 720], [1024, 640], [1440, 900], [900, 600], [768, 1024], [390, 844], [360, 640], [844, 390], [667, 375]];
    // As dealt, and then at its longest, lit up because you're holding what it
    // asks for: that one's a line taller, and only comes up now and then.
    for (const [width, height, long] of sizes.flatMap(([w, h]) => [[w, h, false], [w, h - 1, true]] as const)) {
      if (long) await host.evaluate(() => {
        const ticket = document.querySelector<HTMLElement>("[data-testid=dare-ticket]")!;
        ticket.dataset.outlook = "fits";
        ticket.querySelector(".dare-kicker")!.textContent = "You've got it: win this pot";
        ticket.querySelector(".dare-line")!.textContent = "“Red looks good on a winner. Trust me, and mind the paint.”";
      });
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(400);
      const { hits, fit } = await host.evaluate((sel) => {
        const ticket = document.querySelector<HTMLElement>("[data-testid=dare-ticket]")!;
        const t = ticket.getBoundingClientRect();
        const hits: string[] = [];
        for (const s of sel) for (const el of document.querySelectorAll(s)) {
          const r = el.getBoundingClientRect();
          if (r.width && t.width && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top) hits.push(s);
        }
        return { hits, fit: ticket.dataset.fit };
      }, keep);
      expect(hits, `${width}×${height}${long ? ", at its longest" : ""}`).toEqual([]);
      // On a phone, always in words (legible.spec.ts); on anything bigger,
      // somewhere on the wall, if only as a face.
      const phone = width < 768 || height <= 520;
      if (phone) expect(fit, `${width}×${height}`).toBe("strip");
      else expect(fit, `${width}×${height}`).toMatch(/full|compact|mini/);
    }
  });

  test("whoever keeps winning catches fire, for everyone to see, until somebody else wins", async ({ browser }) => {
    test.setTimeout(120_000);
    const pages = await table(browser, ["Host", "Bea"]);
    const [host, bea] = pages;
    /** One hand, given up by this player before the flop. */
    const givesUp = async (page: Page) => {
      await host.getByTestId("start-hand-button").click();
      await expect(host.getByTestId("hand-result-summary")).toHaveCount(0);
      await expect(async () => {
        for (const p of pages) {
          if (await p.getByTestId("action-fold").isVisible().catch(() => false) && p === page) await p.getByTestId("action-fold").click({ timeout: 1000 });
          else await actIfMyTurn(p);
        }
        await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 400 });
      }).toPass({ timeout: 25_000 });
    };
    for (let i = 0; i < 3; i++) await givesUp(bea);
    for (const page of pages) {
      await expect(page.getByTestId("seat-fire")).toHaveCount(1);
      await expect(page.getByTestId("seat-fire")).toHaveText("3");
      await expect(page.getByTestId("seat-fire")).toHaveAttribute("data-lit", "true");
    }
    await expect(host.locator(".self-seat")).toHaveAttribute("data-fire", "true");
    await expect(bea.locator(".player-seat[data-fire]")).toHaveCount(1);
    await givesUp(host);
    for (const page of pages) await expect(page.getByTestId("seat-fire")).toHaveCount(0);
    await expect(bea.locator(".club-board-row.is-me .club-board-rep")).toHaveText(/★[2-9]/);
  });

  test("Cindy walking in mid-hand covers nobody's cards, name or chips, on phones either way up", async ({ browser }) => {
    test.skip(Boolean(process.env.CINDY_KEY), "needs Cindy's passcode");
    test.setTimeout(180_000);
    // Everyone there can be: hers is the last seat, and the one right under
    // the top edge, where her small entrance plays, is taken on these screens.
    const pages = await table(browser, ["Host", "Bob", "Carol", "Dave", "Erin", "Frank", "Grace"], { width: 390, height: 844 });
    const [host] = pages;
    await host.getByTestId("start-hand-button").click();
    await expect(host.locator(".player-seat .opponent-cards")).toHaveCount(6);
    const screens: [Page, number, number][] = [[pages[0], 390, 664], [pages[1], 360, 640], [pages[2], 844, 340], [pages[3], 1280, 720], [pages[4], 667, 375], [pages[5], 1024, 640], [pages[6], 932, 430]];
    for (const [page, width, height] of screens) await page.setViewportSize({ width, height });
    const cindy = await (await browser.newContext()).newPage();
    await cindy.goto(`/table/${host.url().split("/table/")[1]}`);
    await cindy.getByLabel("Your display name").fill("Cindy");
    await cindy.getByTestId("table-join-submit").click();
    const arrivals = screens.map(async ([page, width, height]) => {
      await page.getByTestId("vip-entrance").waitFor({ timeout: 20_000 });
      // She found a free spot to land in, with her line, and she's down,
      // scroll open and sealed. The mission steps aside for her.
      await expect(page.locator(".fairy-scene"), `${width}×${height}`).toHaveAttribute("data-fit", /full|short|tight/);
      await expect(page.getByTestId("dare-ticket")).toBeHidden();
      await page.waitForFunction(() => Number(document.querySelector(".fairy-descent")?.getAnimations()[0]?.currentTime) >= 2900);
      const hits = await page.evaluate((sel) => {
        const scene = [...document.querySelectorAll(".fairy-moon, .fairy-cloud, .fairy-silk-strip, .fairy-rod, .fairy-seal")].map((e) => e.getBoundingClientRect());
        return sel.filter((s) => [...document.querySelectorAll(s)].some((el) => {
          const r = el.getBoundingClientRect();
          return r.width && scene.some((t) => r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top);
        }));
      }, [".player-seat .seat-panel", ".player-seat .opponent-cards", ".player-seat .seat-bet", ".self-seat", ".community-board", ".pot-display"]);
      expect(hits, `${width}×${height}`).toEqual([]);
      await expect(page.getByTestId("dare-ticket")).toBeVisible({ timeout: 8_000 });
    });
    await confirmRegularIfAsked(cindy);
    await Promise.all(arrivals);
  });
});
