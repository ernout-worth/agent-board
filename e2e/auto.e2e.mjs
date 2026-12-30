// The switches in the head of "Your review" with only the keyboard, wide and 390 wide. Each width has a demo project of its own,
// as both run against one demo at the same time.
import { expect, test } from '@playwright/test';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test('a switch asks before it goes on, goes off at once, and the keyboard stays on it', async ({ page }, info) => {
  const wide = info.project.name === 'wide';
  const id = wide ? 'planner' : 'library';
  await page.goto(`/#/${id}/board`);
  const fix = page.locator('#auto-fix');
  const merge = page.locator('#auto-merge');
  await expect(fix).toHaveText('Auto-fix: off');
  await expect(merge).toHaveText('Auto-merge: off');
  // Below each other, also in a narrow window.
  expect((await merge.boundingBox()).y).toBeGreaterThan((await fix.boundingBox()).y);

  await press(page, fix);
  await expect(page.getByRole('group', { name: /^Turn on auto-fix for / })).toBeVisible();
  const ask = page.locator('#auto-ask');
  await expect(ask).toBeFocused();
  await expect(fix).toHaveAttribute('aria-expanded', 'true');
  await fits(page);
  // Under the heads, and wide enough to read: at 1280 at least twice as wide as the column of the switch.
  const [question, head] = [await ask.boundingBox(), await page.locator('.col-head.head-review').boundingBox()];
  expect(question.y).toBeGreaterThanOrEqual((await page.locator('.heads').boundingBox()).y + (await page.locator('.heads').boundingBox()).height);
  expect(question.width).toBeGreaterThanOrEqual(wide ? head.width * 2 : (await page.locator('.heads').boundingBox()).width - 1);
  // Enter once more, on the question, turns nothing on.
  await page.keyboard.press('Enter');
  await expect(ask).toBeVisible();
  await expect(fix).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(fix).toBeFocused();
  await press(page, fix);
  await press(page, page.locator('#auto-fix-no'));
  await expect(fix).toBeFocused();
  await expect(fix).toHaveAttribute('aria-pressed', 'false');

  // The page can move under the pointer, so that the second click of a double click lands on "OK": it answers nothing.
  await press(page, fix);
  await page.locator('#auto-fix-yes').hover();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  // Not on its way either: a button that was taken says "Turning on…" at once.
  await expect(page.locator('#auto-fix-yes')).toHaveText('OK');
  await expect(fix).toHaveAttribute('aria-pressed', 'false');
  await press(page, page.locator('#auto-fix-no'));

  await press(page, fix);
  await page.keyboard.press('Tab'); // the first button after the question
  await expect(page.locator('#auto-fix-yes')).toBeFocused();
  await page.keyboard.press('Enter');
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
  await expect(page.locator('#view')).toContainText(wide ? 'Auto-merge waits' : 'Auto-merge on');
  await page.goto(`/#/${id}/board`);
  await press(page, merge);
  await expect(merge).toHaveText('Auto-merge: off');
});
