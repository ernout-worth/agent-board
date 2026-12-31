// What every test through the screens shares (AB-328): take `test` from here, not from Playwright.
import { expect, test as base } from '@playwright/test';

export { chromium } from '@playwright/test';
export { expect };

export const test = base.extend({
  context: async ({ context }, use) => {
    await use(context);
    // The test is done, and a handler of `route` can still be asking the server or reading its answer. What that one
    // throws now says nothing about the test, so it is left out. An error from while the test ran has failed it already.
    for (const routed of [...context.pages(), context]) await routed.unrouteAll({ behavior: 'ignoreErrors' });
  },
});
