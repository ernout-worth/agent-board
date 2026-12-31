// The order of merging of the lead on Home and in "Your review" (AB-278), wide and 390 wide. The demo has DEMO-13 before DEMO-12.
import { expect, test } from '@playwright/test';

const REASON = 'Both change the receipt, and the smaller one goes first.';

test('Home and "Your review" show the two in the order of the lead, each with the reason', async ({ page }) => {
  for (const [view, list] of [['home', (p) => p.locator('li.verdict')], ['board', (p) => p.locator('section.cell[aria-label="Your review"] a.card')]]) {
    await page.goto(`/#/demo/${view}`);
    // Home lists the first few; the rest opens in the same place.
    if (view === 'home') await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
    const rows = list(page).filter({ hasText: /DEMO-1[23]\b/ });
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('DEMO-13');
    await expect(rows.nth(0).locator('.merge-order')).toHaveText(`Best before DEMO-12: ${REASON}`);
    await expect(rows.nth(1)).toContainText('DEMO-12');
    await expect(rows.nth(1).locator('.merge-order')).toHaveText(`Best after DEMO-13: ${REASON}`);
    await expect(page.locator('.merge-order')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});
