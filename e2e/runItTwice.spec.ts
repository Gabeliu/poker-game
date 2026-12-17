import { test, expect } from "./fixtures";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "../src/lib/events";
import { approveLatestRequest, cardCoverReport, createRoom, goAllIn, joinRoom, requestBuyIn, watchCardCover } from "./helpers";

/** Sets up two heads-up players, ready to start a hand (equal 1,000 stacks
 * unless the guest's buy-in is overridden). */
async function setupHeadsUp(browser: import("@playwright/test").Browser, guestBuyIn = 1000) {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  // Notes each pot stamp as it appears: they are too brief to catch live.
  for (const page of [host, guest]) await watchCardCover(page);

  const roomId = await createRoom(host, "Host");
  await requestBuyIn(host, 1000);
  await approveLatestRequest(host, "Host");
  await joinRoom(guest, roomId, "Guest");
  await requestBuyIn(guest, guestBuyIn);
  await approveLatestRequest(host, "Guest");
  await expect(guest.getByTestId("your-stack")).toContainText(guestBuyIn.toLocaleString("en-US"), { timeout: 10_000 });

  await host.getByTestId("start-hand-button").click();
  // player-seat renders for any seated player regardless of hand phase (it
  // was already true before this click, since Guest was already seated) —
  // wait for the lobby's start button to actually disappear instead, which
  // only happens once the hand has genuinely started.
  await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
  return { hostCtx, guestCtx, host, guest };
}

/** Both players shove preflop — whichever page acts first raises to the
 * ALL-IN preset, the other calls it off, leaving 3 streets still to come. */
async function bothAllInPreflop(host: import("@playwright/test").Page, guest: import("@playwright/test").Page) {
  const pages = [host, guest];
  let firstMover: import("@playwright/test").Page | null = null;
  for (const page of pages) {
    if (await page.getByTestId("action-raise").isVisible().catch(() => false)) {
      firstMover = page;
      break;
    }
  }
  if (!firstMover) throw new Error("Neither page had a visible raise button to shove with");
  await goAllIn(firstMover);

  // Wait for the other player's turn to actually arrive (their broadcast
  // may not have landed yet the instant the shove resolves) before acting,
  // rather than a single point-in-time visibility check that can race the
  // update and silently call nothing.
  const other = firstMover === host ? guest : host;
  await expect(other.getByTestId("action-call")).toBeVisible({ timeout: 10_000 });
  await goAllIn(other);
}

function boardCards(page: import("@playwright/test").Page, label: string) {
  return page.locator(`[aria-label="${label} community cards"] [role="img"]`);
}

/** The dealt cards' own aria-labels ("A of hearts", ...) rather than their
 * rendered text, since the label is the authoritative identity regardless
 * of how the rank/suit glyphs are laid out visually. */
async function boardCardIdentities(page: import("@playwright/test").Page, label: string): Promise<string[]> {
  return boardCards(page, label).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
}

/** Each pot stamp the page has shown, as "kind|lettering|pointer-events". */
async function stamps(page: import("@playwright/test").Page): Promise<string[]> {
  return (await cardCoverReport(page)).stamps;
}

/** Every sound the page has played, in order (see AudioManager.logPlay). */
async function sounds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(() => (window.__feltAudioLog ?? []).map((e) => e.event as string));
}

test.describe("run it once / run it twice", () => {
  test("a called heads-up all-in is staged: face-off, the decision's stamp, and sound for both runs", async ({ browser }) => {
    test.setTimeout(90_000);
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    await bothAllInPreflop(host, guest);

    // Everyone sees the face-off land on the pot as the call goes in.
    for (const page of [host, guest]) {
      await expect.poll(() => stamps(page), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^faceoff\|All in!/));
    }
    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible();
    // Once is the default, and says so.
    await expect(guest.getByTestId("runit-once")).toContainText("Default");
    await host.getByTestId("runit-twice").click();
    // The other player is told who asked, with the asker's Regular on the
    // button that agrees, and hears the ask arrive.
    const hostCharacter = await host.getByTestId("regular-trigger").locator("[data-character]").getAttribute("data-character");
    await expect(guest.getByTestId("runit-asked")).toContainText("Host wants to run it twice");
    await expect(guest.getByTestId("runit-twice").locator(`[data-character="${hostCharacter}"]`)).toBeVisible();
    await expect.poll(() => sounds(guest)).toContain("runit-ask");
    expect(await sounds(host)).not.toContain("runit-ask");
    await guest.getByTestId("runit-twice").click();

    for (const page of [host, guest]) {
      await expect.poll(() => stamps(page), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^runit\|Run it twice/));
    }

    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    await expect(guest.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    for (const page of [host, guest]) {
      const log = await sounds(page);
      expect(log.filter((e) => e === "allin-showdown")).toHaveLength(1);
      expect(log.filter((e) => e === "runit-twice")).toHaveLength(1);
      expect(log).not.toContain("runit-once");
      // Each run's last card is sweated over, once.
      expect(log.filter((e) => e === "river-sweat")).toHaveLength(2);
      // Run 2 is announced, and its own streets are heard being dealt.
      const runTwo = log.indexOf("run-two");
      expect(runTwo).toBeGreaterThan(-1);
      expect(log.slice(runTwo).some((e) => e === "flop" || e === "turn" || e === "river")).toBe(true);
    }
    for (const page of [host, guest]) {
      const report = await cardCoverReport(page);
      // Each stamp takes the last one's place: one on the pot at a time.
      expect(report.potStampsAtOnce).toBe(1);
      expect(report.stamps.filter((s) => s.startsWith("runit|"))).toHaveLength(1);
      expect(report.stamps.filter((s) => s.startsWith("faceoff|"))).toHaveLength(1);
    }
    // Each player hears their own pick lock in.
    expect(await sounds(host)).toContain("runit-lock");
    expect(await sounds(guest)).toContain("runit-lock");

    await hostCtx.close();
    await guestCtx.close();
  });

  test("a refresh in the middle of the runout replays no stamp or sound, and the hand still finishes", async ({ browser }) => {
    test.setTimeout(90_000);
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    await bothAllInPreflop(host, guest);
    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });
    await host.getByTestId("runit-twice").click();
    await guest.getByTestId("runit-twice").click();
    await expect.poll(() => stamps(guest), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^runit\|/));

    // The boards are still being dealt.
    await guest.reload();
    await expect(guest.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });
    await guest.waitForTimeout(1_500);

    // Nothing from before the refresh comes back: no face-off, no run-it
    // stamp, none of their sounds. What is dealt after it is seen as usual.
    const after = await cardCoverReport(guest);
    expect(after.stamps.filter((s) => /^(faceoff|runit)\|/.test(s))).toEqual([]);
    const heard = await sounds(guest);
    for (const sound of ["allin-showdown", "runit-twice", "runit-once", "runit-lock"]) expect(heard).not.toContain(sound);
    expect([...new Set(after.covers)]).toEqual([]);
    // The other player saw it all, once.
    const hostHeard = await sounds(host);
    expect(hostHeard.filter((e) => e === "allin-showdown")).toHaveLength(1);
    expect(hostHeard.filter((e) => e === "runit-twice")).toHaveLength(1);

    await hostCtx.close();
    await guestCtx.close();
  });

  test("both players agreeing runs the board twice, identically for both clients, with a staged reveal", async ({ browser }) => {
    // Two whole runouts, dealt at a sweating pace.
    test.setTimeout(90_000);
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    await bothAllInPreflop(host, guest);

    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });
    await expect(guest.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });

    await host.getByTestId("runit-twice").click();
    await guest.getByTestId("runit-twice").click();

    // Run 1 is dealt and revealed first, alone — no second board at all
    // while it's still in progress.
    await expect(host.locator('[data-boards="2"]')).not.toBeVisible();
    await expect(host.getByTestId("hand-result-summary")).not.toBeVisible();

    // Run 1 resolves with its own "Run 1 — winner" beat — and at that exact
    // moment run 2 has no real cards yet, only empty placeholders (it
    // hasn't started dealing), even once the dual-board frame appears.
    await expect(host.getByTestId("run1-result-banner")).toBeVisible({ timeout: 25_000 });
    await expect(boardCards(host, "Run 2")).toHaveCount(0);

    // Run 2 then deals and resolves on its own.
    await expect(host.locator('[data-boards="2"]')).toBeVisible({ timeout: 10_000 });
    await expect(guest.locator('[data-boards="2"]')).toBeVisible({ timeout: 10_000 });

    // The reveal is staged (server-paced) — the final combined result
    // shouldn't already be showing the instant the dual board appears.
    await expect(host.getByTestId("hand-result-summary")).not.toBeVisible();

    // Eventually both boards finish and the result lands, on both clients.
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 25_000 });
    await expect(guest.getByTestId("hand-result-summary")).toBeVisible({ timeout: 25_000 });

    // Each board has 5 cards, and — being server-authoritative — the exact
    // same cards on both clients for the same run.
    await expect(boardCards(host, "Run 1")).toHaveCount(5);
    await expect(boardCards(host, "Run 2")).toHaveCount(5);
    const run1Host = await boardCardIdentities(host, "Run 1");
    const run1Guest = await boardCardIdentities(guest, "Run 1");
    const run2Host = await boardCardIdentities(host, "Run 2");
    const run2Guest = await boardCardIdentities(guest, "Run 2");
    expect(run1Host).toEqual(run1Guest);
    expect(run2Host).toEqual(run2Guest);

    await hostCtx.close();
    await guestCtx.close();
  });

  test("either player choosing 'once' resolves immediately without waiting on the other — single board", async ({ browser }) => {
    test.setTimeout(90_000); // the run-out itself now takes ~12s (twice: ~25s)
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    await bothAllInPreflop(host, guest);

    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });

    // Only the host answers, and picks "once" — should resolve right away,
    // not wait out the full decision timer.
    await host.getByTestId("runit-once").click();

    await expect(host.getByTestId("runit-decision-prompt")).not.toBeVisible();
    for (const page of [host, guest]) {
      await expect.poll(() => stamps(page), { timeout: 10_000 }).toContainEqual(expect.stringMatching(/^runit\|Run it once/));
      expect(await stamps(page)).not.toContainEqual(expect.stringMatching(/twice/));
    }
    await expect(host.locator('[data-boards="2"]')).not.toBeVisible();
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 25_000 });
    await expect(guest.getByTestId("hand-result-summary")).toBeVisible({ timeout: 25_000 });
    await expect(guest.locator('[data-boards="2"]')).not.toBeVisible();

    await hostCtx.close();
    await guestCtx.close();
  });

  test("a stray start-hand request mid-decision is rejected and doesn't stall the hand", async ({ browser }) => {
    test.setTimeout(90_000); // the run-out itself now takes ~12s (twice: ~25s)
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    const roomId = host.url().split("/table/")[1];
    await bothAllInPreflop(host, guest);
    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });

    // Straight to the socket, bypassing the UI (which hides the Start button
    // mid-hand) — the server itself must refuse, without side effects.
    const token = await host.evaluate((id) => localStorage.getItem(`poker:token:${id}`), roomId);
    const client: Socket<ServerToClientEvents, ClientToServerEvents> = io("http://localhost:3000", { autoConnect: false });
    try {
      client.connect();
      const joined = await client
        .timeout(5000)
        .emitWithAck("room:join", { roomId, displayName: "Host", playerToken: token ?? undefined });
      expect(joined.ok).toBe(true);
      const rejected = await client.timeout(5000).emitWithAck("host:startHand", { roomId });
      expect(rejected).toEqual({ ok: false, error: "A hand is already in progress." });
    } finally {
      client.disconnect();
    }

    // The decision is still live, and its own timeout still fires (nobody
    // clicks anything here — a manual choice would re-arm the timer and hide
    // exactly the stall this guards against) and the hand runs to completion.
    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible();
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 35_000 });

    await hostCtx.close();
    await guestCtx.close();
  });

  test("an unmatched excess is shown as an uncalled bet (not a side pot), and each run has one winner", async ({ browser }) => {
    test.setTimeout(90_000); // the run-out itself now takes ~12s (twice: ~25s)
    // Host 1,000 vs guest 200: both shove, so 800 of the host's chips can
    // never be matched.
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser, 200);
    await bothAllInPreflop(host, guest);
    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });
    await host.getByTestId("runit-twice").click();
    await guest.getByTestId("runit-twice").click();
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 40_000 });

    // The refund is called out as such, and there's no one-player side pot.
    await expect(host.getByTestId("uncalled-bet")).toContainText("Uncalled 800 returned to");
    await expect(host.getByText(/Side \d/)).toHaveCount(0);

    // Heads-up, no side pot: each run is won by exactly one player (or is a
    // chop) — never marked "(won)" for both players just because of the refund.
    const rows = host.locator('[data-testid="per-run-result"]');
    await expect(rows).toHaveCount(2);
    const texts = await rows.allTextContents();
    for (const run of ["Run 1", "Run 2"]) {
      const won = (t: string) => new RegExp(`${run}:[^·]*\(won\)`).test(t);
      const winners = texts.filter(won).length;
      const scooped = await host.getByText("Scoop").count();
      // one "(won)" per run, or that run's winner scooped both (no marker)
      expect(winners + scooped).toBeGreaterThanOrEqual(1);
      if (winners === 2) {
        // Both players marked as winning a run is only right when it's a
        // genuine chop — the board plays for both, so their hands read the same
        // (a random deal makes this happen now and then).
        const hand = (t: string) => t.match(new RegExp(`${run}: ([^·(]*)`))?.[1].trim();
        expect(hand(texts[0])).toBe(hand(texts[1]));
      }
    }

    await hostCtx.close();
    await guestCtx.close();
  });

  test("no response before the deadline defaults to running it once", async ({ browser }) => {
    test.setTimeout(90_000); // the run-out itself now takes ~12s (twice: ~25s)
    const { hostCtx, guestCtx, host, guest } = await setupHeadsUp(browser);
    await bothAllInPreflop(host, guest);

    await expect(host.getByTestId("runit-decision-prompt")).toBeVisible({ timeout: 10_000 });

    // Let the 10-second decision window expire without either page answering.
    await expect(host.getByTestId("runit-decision-prompt")).not.toBeVisible({ timeout: 14_000 });
    await expect(host.locator('[data-boards="2"]')).not.toBeVisible();
    await expect(host.getByTestId("hand-result-summary")).toBeVisible({ timeout: 25_000 });

    await hostCtx.close();
    await guestCtx.close();
  });
});
