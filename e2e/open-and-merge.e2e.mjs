// A ticket opens on top of Home and closes after a merge; then the next one opens (AB-98). The demo merges in memory only.
// Both widths share one demo and run at the same time, so they merge from opposite ends of the list.
import { expect, test } from '@playwright/test';

test('on Home: open a ticket, merge it, and open the next one', async ({ page }, testInfo) => {
  await page.goto('/#/demo/home');
  const you = page.locator('.tiles .you');
  const mergeable = you.locator('li.verdict').filter({ has: page.locator('button:enabled', { hasText: 'Approve and merge' }) });
  await expect(mergeable.first()).toBeVisible();
  const url = await mergeable[testInfo.project.name === 'wide' ? 'first' : 'last']().locator('a').first().getAttribute('href');
  const row = you.locator('li.verdict').filter({ has: page.locator(`a[href="${url}"]`) });
  const link = row.locator('a').first();
  expect(url).toMatch(/^#\/demo\/home\/.+/);

  // Open it with the keyboard, close it with Escape: the same row has the keyboard again, with Home still underneath.
  await link.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#view .home')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator(`#view a[href="${url}"]`).first()).toBeFocused();

  await row.getByRole('button', { name: 'Approve and merge' }).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await panel.getByRole('button', { name: 'Merge now' }).click();

  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/#\/demo\/home$/);
  await expect(page.locator('#merged')).toBeVisible();
  await expect(page.locator('#merged')).toHaveText(/^DEMO-\d+ was merged$/);
  await expect(you.locator(`a[href="${url}"]`)).toHaveCount(0);
  const next = you.locator('.rows > li > a:focus');
  await expect(next).toBeFocused();

  const nextUrl = await next.getAttribute('href');
  await page.keyboard.press('Enter');
  if (nextUrl.startsWith('#/demo/home/')) {
    await expect(panel).toBeVisible();
    await expect(page.locator('#merged')).toBeHidden();
  }
});
