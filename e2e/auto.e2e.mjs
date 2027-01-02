// The two switches under "Your review" and the panel each opens (AB-334), with only the keyboard, wide and 390 wide. Each
// width has a demo project of its own, as both run against one demo at the same time.
import { expect, test } from './test.mjs';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};
const fits = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
const set = (page, id, which, body) => page.evaluate(async ([project, to, sent]) => {
  await fetch(`/api/projects/${project}/auto-${to}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) });
}, [id, which, body]);

test('a switch opens its panel, a wider choice asks first, a narrower one works at once, and the keyboard stays on it', async ({ page }, info) => {
  const wide = info.project.name === 'wide';
  const id = wide ? 'planner' : 'library';
  await page.goto(`/#/${id}/board`);
  const fix = page.locator('#auto-fix');
  const merge = page.locator('#auto-merge');
  const panel = page.locator('#switch-panel');
  const at = (position) => page.locator(`#auto-merge-${position}`);
  const [off, ordinary, all] = [at('off'), at('ordinary'), at('all')];
  const line = page.locator('.auto-line');
  await expect(fix).toHaveAccessibleName('Auto-fix: off');
  await expect(merge).toHaveAccessibleName('Auto-merge: off');
  await expect(fix).toHaveText('Off');
  await expect(panel).toHaveCount(0);
  await fits(page);

  // Enter opens, Enter again changes nothing, Escape closes and the keyboard is back on the switch.
  await press(page, fix);
  await expect(panel).toBeFocused();
  await expect(fix).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('group', { name: /^Turn on auto-fix for / })).toBeVisible();
  // Right under the column heads and over the width of the board, before the lanes, where there are tickets.
  expect(await panel.evaluate((e) => e.previousElementSibling.className)).toBe('heads');
  const [box, heads] = [await panel.boundingBox(), await page.locator('.heads').boundingBox()];
  expect(box.y).toBeGreaterThanOrEqual(heads.y + heads.height);
  expect(box.width).toBeGreaterThanOrEqual(heads.width - 1);
  await fits(page);
  await page.keyboard.press('Enter');
  await expect(panel).toBeFocused();
  await expect(fix).toHaveAccessibleName('Auto-fix: off');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(fix).toBeFocused();
  await press(page, fix);
  await page.keyboard.press('Tab'); // the first button after the question
  await expect(page.locator('#auto-fix-yes')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(fix).toHaveAccessibleName('Auto-fix: on');
  await expect(panel).toHaveCount(0);
  await expect(fix).toBeFocused();

  // The choice of three, in the panel of auto-merge.
  await press(page, merge);
  await expect(panel).toBeFocused();
  await expect(line).toHaveText('Every ticket waits for you.');
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await fits(page);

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

  // The documents of this demo project don't say whether it is live: the board asks that first, and "Not yet" leads on to the question itself.
  await press(page, all);
  await expect(page.getByRole('group', { name: /^Is .+ in production\?$/ })).toBeFocused();
  await fits(page);
  await press(page, page.locator('#auto-merge-not-yet'));

  // From off straight to almost all: the filled button is the smaller step, and a double click answers nothing.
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
  await page.keyboard.press('Tab'); // what "Not yet" said can be taken back, above the buttons
  await expect(page.locator('#auto-merge-live')).toBeFocused();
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
  await expect(merge).toHaveAccessibleName('Auto-merge: ordinary tickets');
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
  await press(page, page.locator('#switch-close'));
  await expect(panel).toHaveCount(0);
  await expect(merge).toBeFocused();

  // Turning auto-fix off takes the switch and then "Turn off".
  await press(page, fix);
  await expect(panel).toBeFocused();
  await expect(panel).toContainText('Auto-fix is on');
  await expect(panel).toContainText(/Since \d\d:\d\d\./);
  await page.keyboard.press('Enter');
  await expect(fix).toHaveAccessibleName('Auto-fix: on');
  await press(page, page.locator('#auto-fix-off'));
  await expect(fix).toHaveAccessibleName('Auto-fix: off');
  await expect(fix).toBeFocused();
  await expect(panel).toHaveCount(0);

  await page.goto('/#/overview');
  // Week Planner, the wide one, starts on pause: there the switch waits.
  await expect(page.locator('#view')).toContainText(wide ? 'Auto-merge waits' : 'Auto-merge: ordinary tickets');
  await page.goto(`/#/${id}/board`);
  await press(page, merge);
  await press(page, off);
  await expect(off).toHaveAttribute('aria-pressed', 'true');
});

test('all column heads have one height, with the switches off and on, "Your review" empty, one column chosen and "Needs you"', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'columns stand next to each other only in a wide window');
  const id = 'planner';
  // Cells of one row are as high as each other. So also: how much empty space does the fullest head have? More than the
  // little a button needs would mean that something makes every head higher.
  const heads = () => page.locator('.col-head').evaluateAll((all) => {
    const heights = all.map((e) => Math.round(e.getBoundingClientRect().height));
    const content = Math.max(...all.map((e) => e.lastElementChild.getBoundingClientRect().bottom - e.getBoundingClientRect().top));
    return { heights, spare: Math.round(heights[0] - content) };
  });
  const switches = () => page.locator('.head-review .sw').evaluateAll((all) => all.map((e) => { const box = e.getBoundingClientRect(); const head = e.closest('.col-head').getBoundingClientRect(); return { top: Math.round(box.y), out: Math.round(box.right - head.right), column: Math.round(head.width) }; }));
  let empty = false;
  const check = async (state) => {
    for (const width of [1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      const { heights, spare } = await heads();
      expect(heights.length).toBeGreaterThan(3);
      expect(Math.max(...heights) - Math.min(...heights), `${state} at ${width}: ${heights}`).toBeLessThanOrEqual(1);
      expect(spare, `${state} at ${width}`).toBeLessThanOrEqual(1);
      const two = await switches();
      expect(two, `${state} at ${width}`).toHaveLength(2);
      expect(two[0].top, `${state} at ${width}: side by side`).toBe(two[1].top);
      expect(Math.max(...two.map((s) => s.out)), `${state} at ${width}: inside "Your review"`).toBeLessThanOrEqual(1);
      expect(two[0].column, `${state} at ${width}: "Your review" is at least 13rem`).toBeGreaterThanOrEqual(194);
      await fits(page);
    }
  };
  // The demo has tickets in "Your review": an answer without them shows the empty column.
  await page.route(`**/api/projects/${id}`, async (route) => {
    if (!empty) return route.fallback();
    const response = await route.fetch();
    const d = await response.json();
    await route.fulfill({ response, json: { ...d, cards: d.cards.filter((c) => c.column !== 'review') } });
  });
  await page.goto(`/#/${id}/board`);
  for (const [state, on, position] of [['off', false, 'off'], ['on', true, 'ordinary']]) {
    await set(page, id, 'fix', { on });
    await set(page, id, 'merge', { position });
    await page.reload();
    await expect(page.locator('#auto-fix')).toHaveAccessibleName(`Auto-fix: ${on ? 'on' : 'off'}`);
    await check(state);
    await page.locator('#column-ready').click();
    await check(`${state}, one column`);
    await page.locator('#column-ready').click();
    await page.getByRole('button', { name: /^Needs you/ }).click();
    await check(`${state}, needs you`);
    await page.getByRole('button', { name: /^Needs you/ }).click();
    empty = true;
    await page.reload();
    await expect(page.locator('#column-review .count')).toHaveText('0');
    await check(`${state}, empty`);
    empty = false;
  }
  // The widest the two buttons get: the longest word, two triangles, and the one that is open.
  await set(page, id, 'merge', { notYet: true });
  await set(page, id, 'merge', { position: 'all' });
  await page.reload();
  await expect(page.locator('#auto-merge')).toHaveText('Almost all');
  await page.locator('#auto-merge').click();
  await check('almost all, open');
  // A font wider than the column allows for, as on another computer: the second goes under the first, never outside.
  await page.addStyleTag({ content: '.sw { letter-spacing: .2em; }' });
  await page.setViewportSize({ width: 1024, height: 800 });
  const two = await switches();
  expect(two[1].top).toBeGreaterThan(two[0].top);
  expect(Math.max(...two.map((s) => s.out))).toBeLessThanOrEqual(1);
  await fits(page);
  await set(page, id, 'fix', { on: false });
  await set(page, id, 'merge', { position: 'off' });
});

test('scrolled down, the panel opens in sight, under the column heads', async ({ page }, info) => {
  await page.setViewportSize({ width: info.project.name === 'wide' ? 1280 : 390, height: 500 });
  // The demo project with the most tickets, so there is something to scroll. Opening a panel changes nothing.
  await page.goto('/#/demo/board');
  for (const which of ['fix', 'merge']) {
    await page.locator('#auto-fix').waitFor();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    const button = page.locator(`#auto-${which}`);
    // Wide, the heads stay in sight and the switch is pressed there; on a phone they scroll away, so from the keyboard.
    if (info.project.name === 'wide') await button.click();
    else await press(page, button);
    const panel = page.locator('#switch-panel');
    await expect(panel).toBeInViewport();
    const [box, heads] = [await panel.boundingBox(), await page.locator('.heads').boundingBox()];
    expect(box.y).toBeGreaterThanOrEqual(info.project.name === 'wide' ? heads.y + heads.height - 1 : -1);
    await page.keyboard.press('Escape');
  }
  // In a window too low for it, the panel shows from its start. Wide, where it is pressed while it lies above the screen.
  if (info.project.name !== 'wide') return;
  await page.setViewportSize({ width: 1280, height: 250 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.locator('#auto-fix').click();
  const panel = page.locator('#switch-panel');
  await expect(panel).toBeInViewport();
  const [box, heads] = [await panel.boundingBox(), await page.locator('.heads').boundingBox()];
  expect(box.height, 'the panel does not fit under the heads').toBeGreaterThan(250 - heads.height);
  expect(box.y).toBeGreaterThanOrEqual(heads.y + heads.height - 1);
});

test('at 390 wide both switches stand under the name and can be used', async ({ page }, info) => {
  test.skip(info.project.name !== 'narrow', 'the phone layout');
  await page.goto('/#/library/board');
  const [name, fix, merge] = [await page.locator('#column-review').boundingBox(), await page.locator('#auto-fix').boundingBox(), await page.locator('#auto-merge').boundingBox()];
  expect(fix.y).toBeGreaterThanOrEqual(name.y + name.height);
  expect(merge.y).toBe(fix.y);
  expect(Math.min(fix.height, merge.height)).toBeGreaterThanOrEqual(24);
  for (const which of ['fix', 'merge']) {
    await page.locator(`#auto-${which}`).click();
    await expect(page.locator('#switch-panel')).toBeVisible();
    await fits(page);
    await page.locator(`#auto-${which}`).click();
    await expect(page.locator('#switch-panel')).toHaveCount(0);
  }
});

test('on a real board the widest position says that it comes later, and the panel fits', async ({ page }, info) => {
  // What the demo doesn't have: the widest position is still to come, and both switches are on since an earlier year.
  const id = info.project.name === 'wide' ? 'planner' : 'library';
  await page.route(`**/api/projects/${id}`, async (route) => {
    const response = await route.fetch();
    const d = await response.json();
    const since = '2020-12-10T10:00:00Z';
    d.auto = { ...d.auto, fix: { ...d.auto.fix, on: true, since }, merge: { ...d.auto.merge, on: true, since, all: false, allBuilt: false } };
    await route.fulfill({ response, json: d });
  });
  await page.goto(`/#/${id}/board`);
  await page.locator('#auto-merge').click();
  await expect(page.locator('#auto-merge-all-later')).toBeVisible();
  await expect(page.locator('#auto-merge')).toHaveText('Ordinary');
  await fits(page);
});
