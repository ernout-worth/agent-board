// The switches in the head of "Your review" with only the keyboard, wide and 390 wide. Each width has a demo project of its own,
// as both run against one demo at the same time.
import { expect, test } from '@playwright/test';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test('a switch asks before it goes on, goes off at once, and the keyboard stays on it', async ({ page }, info) => {
  const id = info.project.name === 'wide' ? 'planner' : 'library';
  await page.goto(`/#/${id}/board`);
  const fix = page.locator('#auto-fix');
  const merge = page.locator('#auto-merge');
  await expect(fix).toHaveText('Auto-fix: off');
  await expect(merge).toHaveText('Auto-merge: off');
  // Below each other, also in a narrow window.
  expect((await merge.boundingBox()).y).toBeGreaterThan((await fix.boundingBox()).y);

  await press(page, fix);
  await expect(page.getByRole('group', { name: /^Turn on auto-fix for / })).toBeVisible();
  await expect(page.locator('#auto-fix-yes')).toBeFocused();
  await fits(page);
  await press(page, page.locator('#auto-fix-no'));
  await expect(fix).toBeFocused();
  await expect(fix).toHaveAttribute('aria-pressed', 'false');

  await press(page, fix);
  await page.keyboard.press('Enter'); // OK has the keyboard
  await expect(fix).toHaveText(/^Auto-fix: on since /);
  await expect(fix).toHaveAttribute('aria-pressed', 'true');
  await expect(fix).toBeFocused();
  await expect(merge).toHaveAttribute('aria-pressed', 'false');
  // The head changes while the keyboard is on a switch, as when another window turns one on: the keyboard stays there.
  await page.evaluate(async (project) => {
    await fetch(`/api/projects/${project}/auto-merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"on":true}' });
    document.getElementById('refresh').click(); // a click from a script leaves the keyboard where it is
  }, id);
  await expect(merge).toHaveText(/^Auto-merge: on since /);
  await expect(fix).toBeFocused();
  await press(page, merge);
  await expect(merge).toHaveText('Auto-merge: off');
  await press(page, merge);
  await press(page, page.locator('#auto-merge-yes'));
  await expect(merge).toHaveText(/^Auto-merge: on since /);
  await expect(merge).toBeFocused();
  await fits(page);

  await press(page, fix);
  await expect(fix).toHaveText('Auto-fix: off');
  await expect(page.locator('[data-auto-yes]')).toHaveCount(0);
  await expect(merge).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/#/overview');
  // Week Planner, the wide one, starts on pause: there the switch waits.
  await expect(page.locator('#view')).toContainText(id === 'planner' ? 'Auto-merge waits' : 'Auto-merge on');
  await page.goto(`/#/${id}/board`);
  await press(page, merge);
  await expect(merge).toHaveText('Auto-merge: off');
});
