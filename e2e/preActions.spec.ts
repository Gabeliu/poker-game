import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

/** Heads-up, hand started; returns [the player to act first, the other]. */
async function headsUp(browser: import("@playwright/test").Browser) {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const roomId = await createRoom(host, "Host");
  await requestBuyIn(host, 1000);
  await approveLatestRequest(host, "Host");
  await joinRoom(guest, roomId, "Guest");
  await requestBuyIn(guest, 1000);
  await approveLatestRequest(host, "Guest");
  await expect(guest.getByTestId("your-stack")).toContainText("1,000", { timeout: 10_000 });
  await host.getByTestId("start-hand-button").click();
  let first: Page | null = null;
  for (let i = 0; i < 50 && !first; i++) {
    for (const p of [host, guest]) if (await p.getByTestId("action-fold").isVisible().catch(() => false)) first = p;
    if (!first) await host.waitForTimeout(200);
  }
  if (!first) throw new Error("nobody was given the first action");
  return { first, second: first === host ? guest : host, close: () => Promise.all([hostCtx.close(), guestCtx.close()]) };
}

test.describe("acting in advance", () => {
  test("Call Any is sent the moment the turn arrives, with no buttons shown", async ({ browser }) => {
    const { first, second, close } = await headsUp(browser);
    // Waiting on the button, the big blind ticks Call Any.
    await expect(second.getByTestId("preaction-call-any")).toBeVisible();
    await second.getByTestId("preaction-call-any").click();
    await expect(second.getByTestId("preaction-call-any")).toHaveAttribute("aria-pressed", "true");

    // The button raises; the call goes in by itself and the flop comes.
    await first.getByTestId("action-raise").click();
    await first.getByTestId("betcontrols-preset-3x").click();
    await first.getByTestId("betcontrols-confirm").click();
    await expect(second.locator(".community-board .card-flipper")).toHaveCount(3, { timeout: 15_000 });
    // Their own best hand is named under their stack once the flop is face up.
    await expect(second.getByTestId("made-hand")).toHaveText(/High|Pair|Trip|Set|Straight|Flush|Full|Quad/, { timeout: 5_000 });
    // Both put in the same: 1,000 less the 3x raise each.
    await expect(second.getByTestId("your-stack")).toHaveAttribute("data-your-chips", await first.getByTestId("your-stack").getAttribute("data-your-chips") ?? "");
    await close();
  });

  test("a ticked Check is dropped when someone bets, and the player decides", async ({ browser }) => {
    const { first, second, close } = await headsUp(browser);
    await first.getByTestId("action-call").click();
    await expect(second.getByTestId("action-check")).toBeVisible({ timeout: 10_000 });
    await second.getByTestId("action-check").click();
    // Flop: the big blind acts first heads-up. The button ticks Check...
    await expect(first.locator(".community-board .card-flipper")).toHaveCount(3, { timeout: 15_000 });
    await expect(first.getByTestId("preaction-check")).toBeVisible({ timeout: 10_000 });
    await first.getByTestId("preaction-check").click();
    // ...the big blind bets, so the tick goes and the button gets to choose.
    await expect(second.getByTestId("action-raise")).toBeVisible({ timeout: 10_000 });
    await second.getByTestId("action-raise").click();
    // First in after the flop, the sizes are fractions of the pot.
    for (const key of ["third", "half", "3q", "pot"]) await expect(second.getByTestId(`betcontrols-preset-${key}`)).toBeVisible();
    await second.getByTestId("betcontrols-preset-half").click();
    await second.getByTestId("betcontrols-confirm").click();
    await expect(first.getByTestId("action-call")).toBeVisible({ timeout: 10_000 });
    await expect(first.getByTestId("action-fold")).toBeVisible();
    await expect(first.getByTestId("preaction-check")).toHaveCount(0);
    // Facing a bet, a raise starts from the minimum.
    await first.getByTestId("action-raise").click();
    for (const key of ["min", "half", "3q", "pot"]) await expect(first.getByTestId(`betcontrols-preset-${key}`)).toBeVisible();
    await close();
  });
});
