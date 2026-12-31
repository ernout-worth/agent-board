// Epic: Testen op het bord
// What the epic promises, walked through the screens of the demo: the tab Tests, a sure bug on Input, picking points,
// Drop and "Make ticket". Stars have their test in input.e2e.mjs.
import { expect, test as base } from '@playwright/test';
import { startSharedDemo } from './setup.mjs';

// These clicks change what the demo remembers, so every test starts a demo of its own: none depends on another, or on
// the other width. And no screen it passes may give an error in the console.
const test = base.extend({
  baseURL: async ({}, use) => {
    const { AGENT_BOARD_E2E_PORT: _, ...env } = process.env;
    const { port, server } = await startSharedDemo({ ...env, AGENT_BOARD_DEMO_STILL: '1' });
    await use(`http://127.0.0.1:${port}`);
    server.kill();
  },
  consoleErrors: [async ({ page }, use) => {
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
});

// Points of the demo. A sure bug that waits on Input; it is in the older report of the returns.
const SURE = 'The reason for a return is lost';
// The demo has a ticket of this one, and its report is the latest.
const TICKETED = 'A holiday on a Monday can still be picked';
const IMPROVEMENT = 'The day picker could name the weekday';

const point = (page, title) => page.getByRole('listitem').filter({ hasText: title }).first();
const row = (page, title) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) });
const tick = (page, title) => page.getByRole('checkbox', { name: `Send to Input: ${title}`, exact: true });
const send = (page) => page.getByRole('button', { name: 'Send to Input', exact: true });
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('Tests shows the latest report, a point opens with its steps and screenshot, and the older reports are folded', async ({ page }) => {
  await page.goto('/#/demo/tests');
  await expect(page.getByRole('heading', { name: 'What the tester saw' })).toBeVisible();
  await expect(page.getByText(/^Tested .+ ago$/)).toBeVisible();
  await expect(page.getByText('Ordering with a delivery day works.')).toBeVisible();
  const latest = point(page, TICKETED);
  const step = latest.getByText('Put something in the cart and go to checkout.');
  await expect(step).toBeHidden();
  await latest.getByText(TICKETED, { exact: true }).click();
  await expect(step).toBeVisible();
  const shot = latest.getByRole('img', { name: `Screenshot: ${TICKETED}` });
  await shot.scrollIntoViewIfNeeded();
  await expect.poll(() => shot.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: /^Older reports/ })).toBeVisible();
  const older = page.getByText(SURE, { exact: true });
  await expect(older).toBeHidden();
  await page.getByText(/Returns.* 2 points/i).click();
  await expect(older).toBeVisible();
  expect(await sideways(page)).toBe(0);
});

test('a sure bug stands on Input as a bug from a test, and "Drop" takes it away', async ({ page }) => {
  await page.goto('/#/demo/feedback');
  const bug = row(page, SURE);
  await expect(bug.getByText('Bug', { exact: true })).toBeVisible();
  await expect(bug.getByRole('link', { name: 'From a test' })).toBeVisible();
  await bug.getByRole('button', { name: `Drop ${SURE}` }).click();
  await page.getByRole('button', { name: 'Drop it' }).click();
  await expect(bug).toHaveCount(0);
  await page.goto('/#/demo/tests');
  await page.getByText(/Returns.* 2 points/i).click();
  await expect(point(page, SURE).getByText(SURE, { exact: true })).toBeVisible();
  await expect(page.getByText('Dropped', { exact: true })).toBeVisible();
});

test('an improvement you tick on Tests and send stands on Input', async ({ page }) => {
  await page.goto('/#/demo/tests');
  await expect(send(page)).toBeDisabled();
  await tick(page, IMPROVEMENT).check();
  await send(page).click();
  await expect(page.getByText(/^Sent to Input: 1 point\./).first()).toBeVisible();
  await expect(point(page, IMPROVEMENT).getByText('On Input', { exact: true })).toBeVisible();
  await expect(tick(page, IMPROVEMENT)).toHaveCount(0);
  await page.goto('/#/demo/feedback');
  await expect(row(page, IMPROVEMENT).getByText('Improvement', { exact: true })).toBeVisible();
  await expect(row(page, IMPROVEMENT).getByRole('link', { name: 'From a test' })).toBeVisible();
});

test('a title with quotes and a tag in it is ticked and sent as it is written', async ({ page }) => {
  // Invented: the demo has no such title, so the answer of the demo gets one on its way to the page.
  const title = 'The "today" <b>button</b> & its label';
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    for (const report of data.tests.reports) for (const finding of report.findings ?? []) if (finding.title === IMPROVEMENT) finding.title = title;
    await route.fulfill({ response: res, json: data });
  });
  let sent;
  await page.route('**/api/projects/demo/tests/*/ideas', async (route) => {
    sent = route.request().postDataJSON().titles;
    await route.fulfill({ json: { message: 'Sent to Input: 1 point.' } });
  });
  await page.goto('/#/demo/tests');
  await tick(page, title).check();
  await expect(tick(page, title)).toBeChecked();
  await send(page).click();
  await expect.poll(() => sent).toEqual([title]);
});

test('a newer report takes the ticks of the one before away', async ({ page }) => {
  // Invented: the same report comes back under a new number, as when the tester wrote one meanwhile.
  let newer = false;
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    if (newer) data.tests.reports[0].n = 9;
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/tests');
  await tick(page, IMPROVEMENT).check();
  await expect(send(page)).toBeEnabled();
  newer = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(tick(page, IMPROVEMENT)).not.toBeChecked();
  await expect(send(page)).toBeDisabled();
});

test('"Make ticket" gives a point to the lead: it waits on its row, without buttons', async ({ page }) => {
  await page.goto('/#/demo/feedback');
  const bug = row(page, SURE);
  await bug.getByRole('button', { name: `Make ticket of ${SURE}` }).click();
  await expect(bug.getByText('The lead is writing the ticket')).toBeVisible();
  await expect(bug.getByRole('button', { name: /^(Make ticket|Drop) / })).toHaveCount(0);
  await page.reload();
  await expect(bug.getByText('The lead is writing the ticket')).toBeVisible();
});

test('a "Make ticket" that is refused says why on its row, and the point keeps its buttons', async ({ page, consoleErrors }) => {
  await page.route('**/api/projects/demo/tests/*/ticket', (route) => route.fulfill({ status: 409, body: 'The invented reason it was refused.' }));
  await page.goto('/#/demo/feedback');
  const bug = row(page, SURE);
  await bug.getByRole('button', { name: `Make ticket of ${SURE}` }).click();
  await expect(bug.getByRole('alert')).toContainText('The invented reason it was refused.');
  await expect(bug.getByRole('button', { name: `Make ticket of ${SURE}` })).toBeEnabled();
  // Chrome itself reports the refused request.
  await expect.poll(() => consoleErrors.length).toBe(1);
  expect(consoleErrors.pop()).toContain('409');
});

test('a point that is a ticket says its number on Tests and links to it', async ({ page }) => {
  await page.goto('/#/demo/tests');
  const ticketed = point(page, TICKETED);
  await expect(ticketed.getByText('Ticket #178', { exact: true })).toBeVisible();
  await ticketed.getByText(TICKETED, { exact: true }).click();
  await expect(ticketed.getByRole('link', { name: 'Open ticket #178 on GitHub' })).toHaveAttribute('href', /\/issues\/178$/);
});

test('a project whose repository is not known to be private has Input with points from tests only', async ({ page }) => {
  const picked = 'The list of books has no order';
  await page.goto('/#/library/tests');
  await tick(page, picked).check();
  await send(page).click();
  await expect(page.getByText(/^Sent to Input: 1 point\./).first()).toBeVisible();
  await page.goto('/#/library/feedback');
  await expect(page.getByRole('heading', { level: 1, name: 'Input' })).toBeVisible();
  await expect(page.getByText('No report or idea from GitHub is shown here')).toBeVisible();
  await expect(row(page, 'A returned book stays lent').getByText('Bug', { exact: true })).toBeVisible();
  await expect(row(page, picked).getByText('Improvement', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  expect(await sideways(page)).toBe(0);
});
