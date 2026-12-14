import { test, expect } from "./fixtures";

test("title menu stays in reach in portrait and landscape", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const id of ["guide-trigger", "create-table-trigger", "join-table-trigger"]) {
      const control = page.getByTestId(id);
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole("button", { name: "Flick the ace of spades" }).click();
  await page.getByRole("button", { name: "Flip the near chip" }).click();
  expect(await page.getByTestId("hero-stage").evaluate((el) =>
    el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
  )).toBe(0);
});

test("help and the two table dialogs return focus to the menu", async ({ page }) => {
  await page.goto("/");
  for (const id of ["guide-trigger", "join-table-trigger", "create-table-trigger"]) {
    const trigger = page.getByTestId(id);
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    if (id === "join-table-trigger") await expect(dialog.getByLabel("Room code")).toBeFocused();
    if (id === "create-table-trigger") await expect(dialog.getByLabel("Your display name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});
