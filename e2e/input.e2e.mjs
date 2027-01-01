// Input in the demo, wide and 390 wide: the panel "Add" with the keyboard, and what is added.
import { expect, test } from './test.mjs';

test('"Add" opens a panel; Escape closes it and the keyboard is back on "Add"', async ({ page }) => {
  await page.goto('/#/demo/feedback');
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await add.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#add');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Idea' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Half a thought');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('textbox')).toHaveValue('');
});

test('what you add as a bug with a part stands in the list, and the filters narrow it', async ({ page }) => {
  await page.goto('/#/demo/feedback');
  const rows = page.locator('.in-row:visible');
  await page.getByRole('button', { name: /^Bugs / }).click();
  await expect(rows.locator('.in-kind')).toHaveText(Array(await rows.count()).fill('Bug'));
  const bugs = await rows.count();
  await page.getByLabel('Part', { exact: true }).selectOption('Checkout');
  await expect.poll(() => rows.count()).toBeLessThan(bugs);
  await page.getByLabel('Part', { exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const panel = page.locator('#add');
  await panel.getByRole('radio', { name: 'Bug' }).check();
  await panel.getByRole('textbox').fill(`The invented mail is late, ${test.info().project.name}`);
  await panel.getByLabel(/^Part/).selectOption('Mail');
  await panel.getByRole('button', { name: 'Add to the list' }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator('.input > .notice')).toContainText('The demo keeps nothing');
  const made = rows.filter({ hasText: `The invented mail is late, ${test.info().project.name}` });
  await expect(made.locator('.in-kind')).toHaveText('Bug');
  await expect(made).toContainText('Your bug report');
  await expect(made.locator('.tag.part')).toHaveText('Mail');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a click that is refused says so on its row, and the keyboard stays on the button', async ({ page }) => {
  await page.route('**/api/projects/demo/feedback/*/accept', (route) => route.fulfill({ status: 409, body: 'GitHub did not answer.' }));
  await page.goto('/#/demo/feedback');
  const row = page.locator('.in-unrated .in-row.to-accept').last();
  const accept = row.getByRole('button', { name: 'Accept' });
  await accept.focus();
  await page.keyboard.press('Enter');
  await expect(row.getByRole('alert')).toContainText('GitHub did not answer.');
  await expect(row.getByRole('alert')).toBeInViewport();
  await expect(accept).toBeFocused();
});

test('after an action and after a redraw the keyboard keeps its place in the list', async ({ page }) => {
  // Invented: the demo is shared, so the click is answered here and the list stays as it is.
  await page.route('**/api/projects/demo/feedback/*/accept', (route) => route.fulfill({ json: { message: 'Accepted.' } }));
  // Later the same list comes with one row that has grown older, as when the time on a row moves on.
  let older = false;
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    if (older) data.feedback.items.find((x) => x.name === 'Dark mode').createdAt = '2026-01-01T10:00:00Z';
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/feedback');
  const first = page.locator('.in-unrated .in-row.to-accept').first();
  await first.getByRole('button', { name: 'Accept' }).focus();
  await page.keyboard.press('Enter');
  await expect(first.locator('.in-name')).toBeFocused();
  const row = page.locator('.in-row').filter({ hasText: 'Dark mode' });
  const was = await row.locator('.muted').first().textContent();
  await row.locator('.in-name').focus();
  older = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(row.locator('.muted').first()).not.toHaveText(was);
  await expect(row.locator('.in-name')).toBeFocused();
});

test('with the keyboard only: two stars are heard as "2 stars", and the row moves to "By your stars"', async ({ page }) => {
  // The demo is shared by the two widths, so each one gives its stars to a row of its own.
  const name = test.info().project.name === 'narrow' ? 'A weekly summary email' : 'Search should remember my last query';
  await page.goto('/#/demo/feedback');
  const stars = page.getByRole('group', { name: `Stars for ${name}`, exact: true });
  const two = stars.getByRole('button', { name: '2 stars', exact: true });
  if ((await two.getAttribute('aria-pressed')) !== 'true') {
    await two.focus();
    await page.keyboard.press('Enter');
  }
  await expect(two).toHaveAttribute('aria-pressed', 'true');
  await expect(two).toBeFocused();
  await expect(page.locator('#said')).toContainText('2 stars for #');
  await expect(page.locator('.in-rated .in-row').filter({ hasText: name })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('"Add to the list" that fails after you went on says so there, and its link opens the text again', async ({ page }) => {
  let fail;
  await page.route('**/api/projects/demo/ideas', async (route) => {
    await new Promise((resolve) => (fail = resolve));
    await route.fulfill({ status: 409, body: 'GitHub did not answer.' });
  });
  await page.goto('/#/demo/feedback');
  await page.locator('#input-add').click();
  await page.locator('#add-text').fill('The invented mail is late');
  await page.locator('#add-send').click();
  await expect.poll(() => typeof fail).toBe('function');
  await page.evaluate(() => (location.hash = '#/demo/home'));
  await expect(page.locator('#add')).toBeHidden();
  fail();
  const line = page.locator('#add-failed').getByRole('alert');
  await expect(line).toContainText('“The invented mail is late” was not added to Demo. GitHub did not answer.');
  await line.getByRole('link', { name: 'Open it on Input' }).click();
  await expect(page.locator('#add')).toBeVisible();
  await expect(page.locator('#add-text')).toHaveValue('The invented mail is late');
  await expect(page.locator('#add-text')).toBeFocused();
  await expect(line).toHaveCount(0);
});

// The demo is one for both widths, so each takes a point of its own and drops it at the end.
test('with the keyboard only: tick a point on Tests, send it to Input, and drop it there', async ({ page }) => {
  const title = test.info().project.name === 'wide' ? 'The day picker could name the weekday' : 'The gift text stood twice in a mail';
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto('/#/demo/tests');
  const send = page.getByRole('button', { name: 'Send to Input' });
  await expect(send).toBeDisabled();
  await expect(page.locator('#tests-send-why')).toHaveText('Tick a point first.');
  const tick = page.getByRole('checkbox', { name: `Send to Input: ${title}` });
  await tick.focus();
  await page.keyboard.press('Space');
  await expect(tick).toBeChecked();
  await expect(tick).toBeFocused();
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#tests-sent')).toContainText('Sent to Input: 1 point.');
  await expect(page.locator('#tests-sent')).toBeFocused();
  await expect(tick).toHaveCount(0);
  const finding = page.locator('.finds > li').filter({ hasText: title }).first();
  await expect(finding.locator('summary')).toContainText('On Input');
  expect(await sideways()).toBe(0);
  await finding.locator('summary').press('Enter');
  await finding.getByRole('link', { name: 'Open it on Input' }).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Input' }).press('Enter');
  const row = page.locator('.in-row').filter({ hasText: title });
  await expect(row).toContainText('From a test');
  expect(await sideways()).toBe(0);
  // Drop takes the row away, and the keyboard goes to a row next to it. Which one depends on what the other width does.
  await row.getByRole('button', { name: `Drop ${title}` }).press('Enter');
  await page.getByRole('button', { name: 'Drop it' }).press('Enter');
  await expect(row).toHaveCount(0);
  await expect(page.locator('.in-unrated .in-name:focus')).toHaveCount(1);
});

test('the label "Improvement" is one line high, light and dark, and the improvement stands under Ideas', async ({ page }) => {
  // Invented, and only in this page: the demo is shared, so nothing is sent to its Input.
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.feedback.items.push({ id: 'invented', type: 'improvement', name: 'An invented improvement', column: 'new', createdAt: '2026-12-20T10:00:00Z', point: { report: 1, steps: [] } });
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/feedback');
  await page.getByRole('button', { name: /^Ideas / }).click();
  const tag = page.locator('.in-row').filter({ hasText: 'An invented improvement' }).locator('.in-kind .tag');
  await expect(tag).toHaveText('Improvement');
  const other = page.locator('.in-row .in-kind .tag').filter({ hasText: /^Idea$/ }).first();
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    expect((await tag.boundingBox()).height).toBe((await other.boundingBox()).height);
    // The word stays inside its column, and nothing falls off the side.
    expect(await tag.evaluate((el) => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 0.5)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});
