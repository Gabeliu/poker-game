import { test, expect, type Page } from "./fixtures";
import { approveLatestRequest, createRoom, goAllIn, joinRoom, requestBuyIn } from "./helpers";

const voiceCalls = (page: Page) => page.evaluate(() => (window.__feltVoiceLog ?? []).length);

test.describe('"All in!" voice', () => {
  test("a shove is called out once for everyone, its call isn't, and the switch turns it off", async ({ browser }) => {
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
    // A tap on each page starts its sound, as on a real device.
    await guest.getByTestId("your-stack").click();
    await host.getByTestId("start-hand-button").click();
    await expect(host.getByTestId("start-hand-button")).toHaveCount(0);

    let shover: Page | null = null;
    for (let i = 0; i < 50 && !shover; i++) {
      for (const p of [host, guest]) if (!shover && (await p.getByTestId("action-raise").isVisible().catch(() => false))) shover = p;
      if (!shover) await host.waitForTimeout(200);
    }
    if (!shover) throw new Error("nobody was given the first action");
    const caller = shover === host ? guest : host;
    await goAllIn(shover);
    await expect.poll(() => voiceCalls(host), { timeout: 5_000 }).toBe(1);
    await expect.poll(() => voiceCalls(guest), { timeout: 5_000 }).toBe(1);

    // Calling it off puts the caller all in too, but that isn't announced again.
    await expect(caller.getByTestId("action-call")).toBeVisible({ timeout: 10_000 });
    await caller.waitForTimeout(1_700);
    await caller.getByTestId("action-call").click();
    await expect(caller.locator(".community-board .card-flipper")).not.toHaveCount(0, { timeout: 20_000 });
    await host.waitForTimeout(1_000);
    expect(await voiceCalls(host)).toBe(1);
    expect(await voiceCalls(guest)).toBe(1);

    // The switch is in the sound menu, and it's remembered.
    await host.getByTestId("sound-control-trigger").first().click();
    await expect(host.getByTestId("sound-voice-toggle")).toHaveAttribute("aria-checked", "true");
    await host.getByTestId("sound-voice-toggle").click();
    const stored = await host.evaluate(() => JSON.parse(localStorage.getItem("felt-audio-settings-v1") ?? "{}").allInVoice);
    expect(stored).toBe(false);

    await hostCtx.close();
    await guestCtx.close();
  });
});
