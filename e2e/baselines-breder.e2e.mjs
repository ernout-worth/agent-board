// Epic: Baselines op Security, ook andere dan OWASP
// The advice to compare with the baselines again after a build for production (AB-311): on Security and on Releases, with
// the keyboard. Both clicks are kept by the demo as long as it runs, so every test here has a demo of its own.
import { fileURLToPath } from 'node:url';
import { freePort, startDemo } from '../test/ports.mjs';
import { expect, test } from './test.mjs';

let server;
let base;
test.beforeEach(async () => {
  const port = await freePort();
  ({ server } = await startDemo({ cwd: fileURLToPath(new URL('..', import.meta.url)), port, env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1' } }));
  base = `http://localhost:${port}`;
});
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
