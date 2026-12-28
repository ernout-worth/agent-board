// The screen Security in the demo: what only a browser shows, the clicks and where the keyboard stays.
import { expect, test } from '@playwright/test';

/** The next look at the data gets another name for the project, so the page is drawn again. */
async function drawAgain(page) {
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), name: 'Renamed shop' } });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.docs-security')).toContainText('Renamed shop');
}

test('the filter narrows the list, and the keyboard stays on it and on an attack when the page is drawn again', async ({ page }) => {
  await page.goto('/#/demo/security');
  await page.locator('#show-risks-high').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#show-risks-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#show-risks-high')).toBeFocused();
  await expect(page.locator('.attack')).toHaveCount(3);
  await page.locator('#risk-4').focus();
  await drawAgain(page);
  await expect(page.locator('#risk-4')).toBeFocused();
});

// The demo keeps a request as long as it runs, so only one of the two widths can ask.
test('Make ticket asks the lead, and the measure says so with its issue', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'one request for one demo');
  await page.goto('/#/demo/security');
  await page.locator('#risk-4').press('Enter');
  await page.locator('#measure-4-0').getByRole('button', { name: /^Make ticket/ }).press('Enter');
  await expect(page.locator('#measure-4-0')).toContainText('Asked');
  await expect(page.locator('#measure-4-0').getByRole('link', { name: /^Issue #/ })).toBeVisible();
  await expect(page.locator('#measure-4-0')).toBeFocused();
});
