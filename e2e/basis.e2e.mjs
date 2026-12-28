// The first test through the screens: the demo project opens, and each of its tabs.
import { expect, test } from '@playwright/test';

const TABS = ['Home', 'Specs', 'ADR', 'Design system', 'Security', 'Releases', 'Board', 'Feedback', 'Stories', 'Designs'];

test('every tab of the demo project opens without an error in the console', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));

  await page.goto('/#/demo/home');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link')).toHaveText(TABS);

  for (const name of TABS) {
    await tabs.getByRole('link', { name, exact: true }).click();
    await expect(tabs.locator('[aria-current="page"]')).toHaveText(name);
    await expect(page.locator('#view > *').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
  }

  expect(errors).toEqual([]);
});

test('the row of the specs under "Waiting for you" lands on "Still open"', async ({ page }) => {
  await page.goto('/#/demo/home');
  await page.getByRole('link', { name: 'Specs: 2 open questions' }).click();
  await expect(page).toHaveURL(/#\/demo\/specs$/);
  await expect(page.locator('#still-open')).toBeFocused();
  await expect(page.locator('#still-open')).toBeInViewport();
});
