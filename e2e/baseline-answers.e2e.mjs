// Epic: Documenten (AB-348): answering a question about a baseline on Security, with the keyboard. The demo keeps the answers
// while it runs.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => ({ server, url: base } = await startDemo()));
test.afterAll(() => server?.kill());

test('an answer is typed, kept while the page is read again, saved and changed; Home counts what is left', async ({ page }) => {
  await page.goto(`${base}/#/demo/security`);
  const block = page.locator('#baseline-questions');
  const rows = block.locator('.bq-row');
  const first = rows.first();
  const words = first.getByLabel('Your own answer');
  await words.fill('The owner decides.');
  await page.locator('#refresh').click();
  await expect(words).toHaveValue('The owner decides.');

  // Empty is refused, and says why where you are.
  await words.fill('');
  await first.getByRole('button', { name: 'Save answer' }).press('Enter');
  await expect(first.getByRole('alert')).toContainText('Write your answer first');
  await words.fill('The owner decides.');
  await first.getByRole('radio', { name: /Only on this computer/ }).check();
  await first.getByRole('button', { name: 'Save answer' }).press('Enter');
  // On to the next question, which is open.
  await expect(rows.nth(1).locator('summary')).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute('open', '');
  await expect(first).not.toHaveAttribute('open', '');
  await expect(first.locator('summary')).toContainText('You answered: “The owner decides.”');
  await expect(first.locator('summary')).toContainText('Not sent yet');
  await expect(first.locator('summary')).toContainText('Stays on this computer');
  await expect(block.getByRole('heading', { name: 'Questions for you 3' })).toBeVisible();

  await rows.nth(1).getByRole('button', { name: 'Not now' }).press('Enter');
  await expect(block.getByText('Put aside until the next comparison')).toBeVisible();
  await block.getByText('Put aside until the next comparison').press('Enter');
  await block.getByRole('button', { name: /^Put back/ }).press('Enter');
  await expect(block.getByText('Put aside until the next comparison')).toHaveCount(0);
  await expect(rows.nth(1).locator('summary')).toBeFocused();

  await first.locator('summary').press('Enter');
  await first.getByRole('button', { name: 'Change' }).press('Enter');
  await expect(words).toBeFocused();
  await expect(words).toHaveValue('The owner decides.');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

  await page.goto(`${base}/#/demo/home`);
  await expect(page.getByRole('link', { name: 'Security: 3 questions about the baselines, 1 answered, not sent yet' })).toHaveCount(1);
});
