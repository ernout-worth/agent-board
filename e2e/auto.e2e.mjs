// Auto-fix and the three positions of auto-merge (AB-258), on their line above the columns (AB-327), with only the keyboard, wide and 390 wide. Each width has a demo project of its own,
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
  // Wide, the two switches stand on one line and are as high as each other; on a phone below each other.
  const [left, right] = [await fix.boundingBox(), await page.locator('.switches .seg').boundingBox()];
  expect(Math.abs(right.height - left.height)).toBeLessThanOrEqual(1);
  if (wide) expect(Math.abs(right.y - left.y)).toBeLessThanOrEqual(1);
  else expect(right.y).toBeGreaterThan(left.y + left.height);
  await fits(page);

  await press(page, fix);
  await expect(page.getByRole('group', { name: /^Turn on auto-fix for / })).toBeVisible();
  const ask = page.locator('#auto-ask');
  await expect(ask).toBeFocused();
  await expect(fix).toHaveAttribute('aria-expanded', 'true');
  await fits(page);
  // Under the line of the switches, over the width of the board, and the column heads come after it.
  const [question, bar, heads] = [await ask.boundingBox(), await page.locator('.switches').boundingBox(), await page.locator('.heads').boundingBox()];
  expect(question.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(heads.y).toBeGreaterThanOrEqual(question.y + question.height);
  expect(question.width).toBeGreaterThanOrEqual(heads.width - 1);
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
  await expect(strip).toHaveCount(0);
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

test('the column heads are only as high as their names and hints, with auto-merge off and on', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'columns stand next to each other only in a wide window');
  const id = 'planner';
  const merge = (position) => page.evaluate(async ([project, to]) => {
    await fetch(`/api/projects/${project}/auto-merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position: to }) });
  }, [id, position]);
  // The heads are cells of one row and always as high as each other. So: how much higher is each than the name and hint
  // of the fullest one? Something more in one head leaves that much empty space under all the others.
  const spare = () => page.locator('.col-head').evaluateAll((all) => {
    const text = Math.max(...all.map((e) => e.querySelector('.hint').getBoundingClientRect().bottom - e.getBoundingClientRect().top));
    return all.map((e) => Math.round(e.getBoundingClientRect().height - text));
  });
  await page.goto(`/#/${id}/board`);
  for (const position of ['off', 'ordinary']) {
    await merge(position);
    await page.reload();
    await expect(page.locator(`#auto-merge-${position}`)).toHaveAttribute('aria-pressed', 'true');
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const all = await spare();
      expect(all.length).toBeGreaterThan(3);
      expect(Math.max(...all), `${position} at ${width}: ${all}`).toBeLessThanOrEqual(1);
      await fits(page);
    }
  }
  await merge('off');
});

test('at 1440 the switches and their sentence take one row', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'on a phone they stand below each other');
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/#/planner/board');
  await expect(page.locator('.auto-line')).toBeVisible();
  const middles = await page.locator('#auto-fix, .switches .three > *').evaluateAll((all) => all.map((e) => { const box = e.getBoundingClientRect(); return Math.round(box.y + box.height / 2); }));
  expect(Math.max(...middles) - Math.min(...middles), `${middles}`).toBeLessThanOrEqual(2);
});

test('on a real board at 1280, where the line takes two rows, auto-fix stays level with auto-merge', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'on a phone they stand below each other');
  // What the demo doesn't have: the widest position is still to come, and both switches are on since an earlier year.
  await page.route('**/api/projects/planner', async (route) => {
    const response = await route.fetch();
    const d = await response.json();
    const since = '2020-12-10T10:00:00Z';
    d.auto = { ...d.auto, fix: { ...d.auto.fix, on: true, since }, merge: { ...d.auto.merge, on: true, since, allBuilt: false } };
    await route.fulfill({ response, json: d });
  });
  await page.goto('/#/planner/board');
  await expect(page.locator('#auto-merge-all-later')).toBeVisible();
  const [fix, merge, later] = [await page.locator('#auto-fix').boundingBox(), await page.locator('.switches .seg').boundingBox(), await page.locator('#auto-merge-all-later').boundingBox()];
  expect(later.y, 'the line has a second row').toBeGreaterThanOrEqual(merge.y + merge.height);
  expect(Math.abs(merge.y - fix.y)).toBeLessThanOrEqual(1);
  await fits(page);
});
