// Epic: Documenten (AB-347): the questions only you can answer about a baseline, on Home and on Security.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => ({ server, url: base } = await startDemo()));
test.afterAll(() => server?.kill());

test('from the row on Home to the question, and to what the baseline under it says', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  const row = page.getByRole('link', { name: 'Security: 4 questions about the baselines' });
  await expect(row).toHaveCount(1);
  await row.focus();
  await page.keyboard.press('Enter');
  const block = page.locator('#baseline-questions');
  await expect(block).toBeFocused();
  await expect(block.getByRole('heading', { name: 'Questions for you 4' })).toBeVisible();
  const first = block.locator('details').first();
  await expect(first).toContainText('About A03 Software Supply Chain Failures in OWASP Top 10, edition 2025');
  await expect(first.getByText('Why the specialist can’t see it')).toBeVisible();

  // The next one opens with the keyboard, and stays open when the page is read again.
  const second = block.locator('details').nth(1);
  await expect(second.getByText('Why the specialist can’t see it')).toBeHidden();
  await second.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(second.getByText('Why the specialist can’t see it')).toBeVisible();
  // The page learns a moment later that something was opened. A reload before that draws it closed again.
  const id = await second.getAttribute('data-fold-id');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:demo'))).toContain(`"${id}":true`);
  await page.reload();
  await expect(second).toHaveAttribute('open', '');

  const asvs = page.locator('.b-card', { hasText: 'OWASP ASVS' });
  await expect(asvs.locator('summary').first()).toContainText('1 waits for your answer');
  await expect(asvs.locator('summary').first()).toContainText('1 answered, no outcome');
  await asvs.locator('summary').first().click();
  await expect(asvs).toContainText('Answered by the user, 18 Dec 2026: “Yes, a second person reads it, also for a small fix.”');
  await expect(asvs).toContainText('The answer is not in the file. It is on the computer it was given on.');
});

test('the box at the top leads to the questions, and on a narrow screen nothing falls off it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${base}/#/demo/security`);
  await page.getByRole('button', { name: 'below the attacks', exact: true }).last().click();
  await expect(page.locator('#baseline-questions')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  // The amber block stays light in the dark.
  expect(await page.locator('#baseline-questions').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(23, 36, 47)');
});
