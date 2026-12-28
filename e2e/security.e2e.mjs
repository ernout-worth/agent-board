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

/** The page learns a moment later that something was opened. A redraw before that draws it closed again. */
const saved = (page, fold) => expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:demo'))).toContain(`"${fold}":true`);

// The demo keeps a request as long as it runs, so only one of the two widths can ask.
test('Make ticket asks the lead, and the measure says so with its issue', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'one request for one demo');
  await page.goto('/#/demo/security');
  await page.locator('#risk-4').press('Enter');
  await saved(page, 'security:4');
  await page.locator('#measure-4-0').getByRole('button', { name: /^Make ticket/ }).press('Enter');
  await expect(page.locator('#measure-4-0')).toContainText('Asked');
  await expect(page.locator('#measure-4-0').getByRole('link', { name: /^Issue #/ })).toBeVisible();
  await expect(page.locator('#measure-4-0')).toBeFocused();
});

test('the keyboard alone opens a list of the baselines and follows a gap to its attack, also when the filter hides it', async ({ page }) => {
  await page.goto('/#/demo/security');
  await expect(page.locator('.facts')).toContainText('3 gaps');
  await page.locator('.facts [data-goto="security-baselines"]').press('Enter');
  await expect(page.locator('#security-baselines')).toBeFocused();
  const list = page.locator('[data-fold-id="security:baseline-0"]');
  await list.locator('summary').press('Enter');
  await saved(page, 'security:baseline-0');
  await expect(list.getByRole('link', { name: 'A07 Authentication Failures' })).toHaveAttribute('target', '_blank');
  await drawAgain(page);
  await expect(list).toHaveAttribute('open', '');
  const gap = page.locator('.gaps').getByRole('button', { name: 'Risk 4' });
  await gap.press('Enter');
  await expect(page.locator('#risk-4')).toBeFocused();
  await expect(page.locator('#measure-4-0')).toBeVisible();
  // An attack that the filter leaves out is brought back.
  await page.locator('#show-risks-high').press('Enter');
  await expect(page.locator('#risk-2')).toHaveCount(0);
  await list.getByRole('button', { name: 'Risk 2' }).press('Enter');
  await expect(page.locator('#risk-2')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
