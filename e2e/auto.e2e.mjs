// Auto-fix and the three positions of auto-merge (AB-258) in the head of "Your review" with only the keyboard, wide and 390 wide. Each width has a demo project of its own,
// as both run against one demo at the same time.
import { expect, test } from '@playwright/test';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test('a wider choice asks first, a narrower one works at once, and the keyboard stays on it', async ({ page }, info) => {
  const wide = info.project.name === 'wide';
  const id = wide ? 'planner' : 'library';
  await page.goto(`/#/${id}/board`);
  const fix = page.locator('#auto-fix');
  const at = (position) => page.locator(`#auto-merge-${position}`);
  const [off, ordinary, all] = [at('off'), at('ordinary'), at('all')];
  const line = page.locator('.auto-line');
  await expect(fix).toHaveText('Auto-fix: off');
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText('Every ticket waits for you.');
  // Below each other, also in a narrow window.
  expect((await off.boundingBox()).y).toBeGreaterThan((await fix.boundingBox()).y);
  await fits(page);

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
  await page.keyboard.press('Tab'); // the first button after the question
  await expect(page.locator('#auto-fix-yes')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(fix).toHaveText(/^Auto-fix: on since /);
  await expect(fix).toBeFocused();

  // From off to ordinary tickets.
  const strip = page.locator('#auto-merge-ask');
  await press(page, ordinary);
  await expect(page.getByRole('group', { name: /^Let the board merge ordinary tickets in / })).toBeFocused();
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await expect(strip.locator('h4')).toHaveText(['What you let go', 'What stays as it is', 'What still waits for you']);
  await fits(page);
  await page.keyboard.press('Enter');
  await expect(strip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(strip).toHaveCount(0);
  await expect(ordinary).toBeFocused();

  // From off straight to almost all: the filled button is the smaller step, and a double click answers nothing.
  await press(page, all);
  await expect(page.getByRole('group', { name: /^Auto-merge is off now\./ })).toBeFocused();
  await expect(strip.locator('[data-merge-yes]')).toHaveText(['Start with ordinary tickets', 'Turn on for almost all']);
  await fits(page);
  await page.locator('#auto-merge-yes-all').hover();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(page.locator('#auto-merge-yes-all')).toBeEnabled();
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await press(page, all);
  await page.keyboard.press('Tab');
  await expect(page.locator('#auto-merge-yes-ordinary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await expect(ordinary).toBeFocused();
  await expect(line).toHaveText(/^Since .+\. Sensitive and large tickets wait for you\.$/);

  // From ordinary to almost all, first with Cancel.
  await press(page, all);
  await expect(page.getByRole('group', { name: /^Let the board merge almost all tickets in / })).toBeFocused();
  await press(page, page.locator('#auto-merge-no'));
  await expect(all).toBeFocused();
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await press(page, all);
  await press(page, page.locator('#auto-merge-yes-all'));
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(all).toBeFocused();
  await expect(line).toHaveText(/Sensitive and large tickets go too\.$/);
  await fits(page);

  // Narrower asks nothing.
  await press(page, ordinary);
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await expect(strip).toHaveCount(0);
  await press(page, off);
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  // The head changes while the keyboard is on a button, as when another window turns auto-merge on: the keyboard stays there.
  await page.evaluate(async (project) => {
    await fetch(`/api/projects/${project}/auto-merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"position":"ordinary"}' });
    document.getElementById('refresh').click(); // a click from a script leaves the keyboard where it is
  }, id);
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await expect(off).toBeFocused();

  await press(page, fix);
  await expect(fix).toHaveText('Auto-fix: off');
  await expect(page.locator('[data-auto-yes]')).toHaveCount(0);
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/#/overview');
  // Week Planner, the wide one, starts on pause: there the switch waits.
  await expect(page.locator('#view')).toContainText(wide ? 'Auto-merge waits' : 'Auto-merge: ordinary tickets');
  await page.goto(`/#/${id}/board`);
  await press(page, off);
  await expect(off).toHaveAttribute('aria-pressed', 'true');
});
