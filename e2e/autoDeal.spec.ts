import { test, expect } from "./fixtures";
import { approveLatestRequest, createRoom, joinRoom, requestBuyIn } from "./helpers";

test.describe("auto-deal", () => {
  test("with it on, the next hand deals itself after a countdown", async ({ browser }) => {
    test.setTimeout(90_000);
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

    await host.getByTestId("host-settings-trigger").click();
    await host.getByTestId("settings-auto-deal").click();
    await expect(host.getByTestId("settings-auto-deal")).toHaveAttribute("aria-checked", "true");
    await host.getByTestId("settings-save").click();
    await expect(host.getByTestId("settings-save")).toHaveCount(0);

    // The first hand is still the host's to start.
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);
    let folded = false;
    for (let i = 0; i < 50 && !folded; i++) {
      for (const p of [host, guest]) {
        if (!folded && (await p.getByTestId("action-fold").isVisible().catch(() => false))) {
          await p.getByTestId("action-fold").click();
          folded = true;
        }
      }
      if (!folded) await host.waitForTimeout(200);
    }
    expect(folded).toBe(true);

    // Everyone sees the countdown; the host can still deal at once.
    await expect(guest.getByTestId("next-hand-countdown")).toContainText(/Next hand in \d/, { timeout: 10_000 });
    await expect(host.getByTestId("next-hand-countdown")).toBeVisible();
    await expect(host.getByTestId("start-hand-button")).toBeVisible();
    // Then it deals by itself, with nobody pressing anything.
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0, { timeout: 10_000 });
    await expect(guest.getByTestId("next-hand-countdown")).toHaveCount(0);
    await expect(host.locator('[data-testid="action-fold"], [data-testid="preaction-call-any"]').first()).toBeVisible();

    await hostCtx.close();
    await guestCtx.close();
  });
});
