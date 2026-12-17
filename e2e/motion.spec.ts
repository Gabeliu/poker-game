import { expect, test } from "./fixtures";

test.describe("Motion Studio", () => {
  test("the real table previews both variants and retires each effect", async ({ page }) => {
    await page.goto("/motion");
    await page.getByRole("tab", { name: "Table motion" }).click();
    const table = page.locator(".poker-table");
    await expect(table).toBeVisible();
    await expect(table.locator(".hand-stamp")).toHaveText("Full house");
    await page.getByRole("button", { name: "All in" }).click();
    await expect(table.locator('[data-cue="bet"]')).toHaveCount(1);
    await expect(table.locator(".chip-path")).toHaveCount(5);
    await expect(table.locator(".table-cue")).toHaveCount(0);
    await page.getByLabel("Style").selectOption("Glide");
    await page.getByRole("button", { name: "Flop" }).click();
    await expect(table.locator(".community-board .card-flipper")).toHaveCount(3);
    await expect(table.locator(".community-board .card-flipper").first()).toHaveCSS("animation-name", "peel");
    await page.getByRole("button", { name: "Replay" }).click();
    await expect(table.locator(".community-board .card-flipper")).toHaveCount(3);
    await page.getByRole("combobox", { name: "Player" }).selectOption({ label: "Clover" });
    await page.getByLabel("Winning hand").selectOption({ label: "Flush" });
    await expect(table.locator('.seat-winner[data-player-name="Clover"]')).toBeVisible();
    await expect(table.locator(".hand-stamp")).toHaveText("Flush");
    await expect(table.locator(".card-winning")).toHaveCount(5);
  });

  test("a phone with reduced motion sees the faces and payout without travel", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/motion");
    await page.getByRole("tab", { name: "Table motion" }).click();
    const board = page.locator(".community-board");
    await expect(board.locator(".card-3d")).toHaveCount(5);
    await expect(page.getByTestId("win-float")).toHaveText("Takes 450");
    await expect(page.locator(".chip-volley")).toBeHidden();
    await expect(page.locator(".table-cue")).toHaveCount(0);
    await page.getByRole("button", { name: "Flop" }).click();
    await expect(board.locator(".card-3d")).toHaveCount(3);
    await expect(board.locator(".card-face-back-side").first()).toBeHidden();
    expect(await board.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
