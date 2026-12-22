import { test as base } from "@playwright/test";

export { expect, devices } from "@playwright/test";
/** The server under test: `npm run dev`'s, unless E2E_URL says otherwise. */
export const SERVER = process.env.E2E_URL ?? "http://localhost:3000";
export type { Browser, BrowserContext, Page } from "@playwright/test";

/**
 * Specs import `test` from here rather than from Playwright directly.
 *
 * A browser context a test opens itself (`browser.newContext()`, one per
 * player) is not closed by Playwright when the test ends: the whole run
 * shares one browser, so every table from every earlier test stayed open,
 * live and animating, for the rest of the suite. By the end dozens of them
 * competed for the CPU and timing-sensitive tests failed at random. This
 * closes them once a test has passed. A failed test keeps its windows, so
 * Playwright's failure screenshots still show every player's screen.
 */
export const test = base.extend<{ closeStrayContexts: void }>({
  closeStrayContexts: [
    async ({ browser, context }, use, testInfo) => {
      const before = new Set(browser.contexts());
      await use();
      if (testInfo.status !== testInfo.expectedStatus) return;
      for (const opened of browser.contexts()) {
        if (opened !== context && !before.has(opened)) await opened.close().catch(() => {});
      }
    },
    { auto: true },
  ],
});
