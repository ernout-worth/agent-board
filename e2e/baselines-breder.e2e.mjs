// Epic: Baselines op Security, ook andere dan OWASP
// The lines under "Click through" of the tickets of this plan that a browser test can walk: choosing the baselines and the
// environments (AB-307, AB-310), checking items again (AB-309) and the advice to compare again (AB-311), with the keyboard.
// The glance at every baseline (AB-306) and the trend (AB-308) are walked in e2e/security.e2e.mjs, and not again here.
// A click is kept by the demo as long as it runs, so every test here has a demo of its own.
import { startDemo } from '../test/ports.mjs';
import { expect, test } from './test.mjs';

let server;
let base;
test.beforeEach(async () => ({ server, url: base } = await startDemo()));
test.afterEach(() => server?.kill());

const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const advice = (page) => page.locator('#advice');
const ask = (page) => advice(page).getByRole('button', { name: 'Ask to compare again', exact: true });
const aside = (page) => advice(page).getByRole('button', { name: 'Put aside', exact: true });

/** The list with items past their date, opened with the keyboard. */
async function openList(page) {
  const list = page.locator('#security-baselines details[data-fold-id]').filter({ has: page.locator('summary', { hasText: 'OWASP API Security Top 10' }) }).first();
  await list.locator('summary').first().press('Enter');
  return list;
}

test('Security advises once, and an item keeps no button of its own while it does', async ({ page }) => {
  await page.goto(`${base}/#/demo/security`);
  await expect(advice(page)).toContainText('A good moment to compare again');
  await expect(advice(page)).toContainText('A build for production was merged on');
  await expect(ask(page)).toHaveCount(1);
  const list = await openList(page);
  await expect(list.getByRole('button', { name: 'Only check these 5' })).toBeVisible();
  await expect(list.getByRole('button', { name: /^Ask to check/ })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
});

test('Put aside with the keyboard on Releases: the part goes, Security says so, and "after all" asks', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${base}/#/demo/releases`);
  await expect(advice(page)).toContainText('Security baselines');
  await expect(page.locator('section.env', { has: advice(page) }).getByRole('heading', { level: 2 })).toHaveText('winkel');
  await expect(ask(page)).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  await aside(page).press('Enter');
  await expect(advice(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'winkel' })).toBeFocused();

  await page.goto(`${base}/#/demo/security`);
  await expect(advice(page)).toContainText('You put the advice to compare again aside on');
  const list = await openList(page);
  await expect(list.getByRole('button', { name: 'Ask to check these 5 again' })).toBeVisible();
  await advice(page).getByRole('button', { name: 'Ask to compare again after all' }).press('Enter');
  await expect(advice(page)).toContainText('You asked to compare again');
  await expect(advice(page)).toBeFocused();
});

test('asked on Security, Releases says so', async ({ page }) => {
  await page.goto(`${base}/#/demo/security`);
  await ask(page).press('Enter');
  await expect(advice(page)).toContainText('You asked to compare again');
  await expect(advice(page)).toBeFocused();
  await page.goto(`${base}/#/demo/releases`);
  await expect(advice(page)).toContainText('Asked');
  await expect(advice(page).getByRole('button')).toHaveCount(0);
  await advice(page).getByRole('link', { name: 'See where they stand' }).press('Enter');
  await expect(page.locator('#security-baselines')).toBeFocused();
});

test('Home names the chosen baselines and the environments, Security the one not compared yet, Releases has production', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  await page.locator('details.setup > summary').press('Enter');
  await expect(page.locator('#setup-baselines')).toContainText('In use: OWASP Top 10, edition 2025');
  await expect(page.locator('#setup-baselines')).toContainText('Not compared yet: 1.');
  await expect(page.locator('#setup-environments .tag')).toHaveText(/Set up$/);
  await page.goto(`${base}/#/demo/security`);
  await expect(page.locator('#security-baselines')).toContainText('OWASP Top 10 for LLM Applications');
  await expect(page.locator('#security-baselines')).toContainText(/not compared yet/i);
  await page.goto(`${base}/#/demo/releases`);
  await expect(page.locator('section.env').filter({ has: page.getByRole('heading', { level: 2, name: 'winkel' }) })).toContainText('An environment for customers');
  expect(await fits(page)).toBe(true);
});

test('one item is asked to be checked again, then the other four, and nothing new waits for you', async ({ page }) => {
  const waiting = page.getByRole('heading', { name: /waiting for you$/ });
  await page.goto(`${base}/#/overview`);
  const before = await waiting.textContent();
  await page.goto(`${base}/#/demo/security`);
  // While the advice stands the items have no button of their own.
  await aside(page).press('Enter');
  await expect(advice(page)).toContainText('You put the advice to compare again aside on');
  const list = await openList(page);
  await expect(list.locator('> summary')).toContainText('5 to check again');
  const past = list.locator('.due-head + p + ul > li');
  await expect(past).toHaveCount(5);
  const outcome = await past.first().locator('> :first-child').textContent();
  await past.first().getByRole('button', { name: 'Ask to check again' }).press('Enter');
  await expect(past.first()).toContainText('Asked');
  await expect(past.first().locator('> :first-child')).toHaveText(outcome);
  await list.getByRole('button', { name: 'Ask to check the other 4 again' }).press('Enter');
  await expect(past.filter({ hasText: 'Asked' })).toHaveCount(5);
  expect(await fits(page)).toBe(true);
  await page.goto(`${base}/#/overview`);
  await expect(waiting).toHaveText(before);
});

test('a folded baseline says how many items need a ticket, and opened each one says what is done about it (AB-345)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/#/demo/security`);
  const list = page.locator('#security-baselines details.b-card').filter({ has: page.locator('summary', { hasText: 'OWASP ASVS' }) });
  await expect(list.locator('> summary')).toContainText(/\d+ needs? a ticket/);
  await list.locator('> summary').press('Enter');
  const item = (code) => list.locator('li').filter({ has: page.locator('.code', { hasText: new RegExp(`^${code}$`) }) }).last();
  await expect(item('V6')).toContainText('Needs a ticket');
  await expect(item('V7')).toContainText('DEMO-7 Audit log');
  await expect(item('V7')).toContainText('Not started.');
  await expect(item('V7')).not.toContainText('Needs a ticket');
  await expect(item('V16')).toContainText('Not on the board.');
  expect(await fits(page)).toBe(true);
});
