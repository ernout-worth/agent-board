// What is better merged later for something that is no pull request (AB-279), on Home and on Board, wide and 390 wide.
import { expect, test } from '@playwright/test';

const ROWS = [
  ['DEMO-82', 'Advised to wait for a step of yours', 'First build the new version of the app.'],
  ['DEMO-88', 'Advised to wait for DEMO-193', 'The monthly letter has to be there first.'],
];

test('a step of yours and a ticket without a pull request stand under "better merged later", with the reason and since when', async ({ page }) => {
  for (const view of ['home', 'board']) {
    await page.goto(`/#/demo/${view}`);
    // On Board the line shows with "Needs you".
    if (view === 'board') await page.getByRole('button', { name: /^Needs you/ }).click();
    const later = page.locator('details.later');
    await later.locator('summary').click();
    for (const [key, mark, reason] of ROWS) {
      const row = later.locator('li', { hasText: key });
      await expect(row).toContainText(mark);
      await expect(row).toContainText(`${reason} · since yesterday`);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});
