// Epic: Vragen bij een baseline beantwoorden op het bord
// AB-349: answer two questions, see what goes out, and send, with the keyboard only. The demo goes the route without GitHub.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => ({ server, url: base } = await startDemo()));
test.afterAll(() => server?.kill());

const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('what goes out is shown first; "Not yet" sends nothing, and after sending the questions make place for where they are', async ({ page }) => {
  await page.goto(`${base}/#/demo/security`);
  const block = page.locator('#baseline-questions');
  const rows = block.locator('.bq-row');
  const answer = async (row, words, here) => {
    await row.getByLabel('Your own answer').fill(words);
    if (here) await row.getByRole('radio', { name: /Only on this computer/ }).check();
    await row.getByRole('button', { name: 'Save answer' }).press('Enter');
  };
  await answer(rows.nth(0), 'The owner decides.');
  await expect(rows.nth(1).locator('summary')).toBeFocused();
  await answer(rows.nth(1), 'Not yet, we asked.', true);
  await expect(rows.nth(2).locator('summary')).toBeFocused();

  const done = block.getByRole('button', { name: 'I’m done' });
  await done.press('Enter');
  const heading = block.getByRole('heading', { name: 'This is what goes out' });
  await expect(heading).toBeFocused();
  await expect(block.locator('.bq-line').first()).toContainText('“The owner decides.”');
  await expect(block.locator('.bq-line').nth(1)).toContainText('The answer is not in this file.');
  await expect(block.locator('.bq-line').nth(1)).not.toContainText('Not yet, we asked');
  await expect(block.locator('.bq-here')).toContainText('Not yet, we asked.');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await noSideways(page)).toBe(0);

  await block.getByRole('button', { name: 'Not yet' }).press('Enter');
  await expect(done).toBeFocused();
  await done.press('Enter');
  await block.getByRole('button', { name: 'Keep on this computer' }).press('Enter');
  await expect(block.getByRole('button', { name: 'Put in the file' })).toHaveCount(2);
  await block.getByRole('button', { name: 'Put in the file' }).first().press('Enter');
  await expect(block.getByRole('button', { name: 'Keep on this computer' })).toHaveCount(1);

  await page.goto(`${base}/#/demo/home`);
  await expect(page.getByRole('link', { name: /^Security: 2 questions about the baselines, 2 answered, not sent yet$/ })).toHaveCount(1);
  await page.goto(`${base}/#/demo/security`);
  await block.getByRole('button', { name: 'Send these 2' }).press('Enter');
  await expect(block.locator('.bq-sent')).toContainText('You sent 2 answers');
  await expect(block.getByRole('heading', { name: 'Questions for you 2' })).toBeVisible();
  await expect(block.getByRole('button', { name: 'I’m done' })).toHaveCount(0);
  expect(await noSideways(page)).toBe(0);
  await page.goto(`${base}/#/demo/home`);
  await expect(page.getByRole('link', { name: 'Security: 2 questions about the baselines' })).toHaveCount(1);
});

test('the project whose repository became public sends nothing, and says why', async ({ page }) => {
  await page.goto(`${base}/#/bakery/security`);
  const block = page.locator('#baseline-questions');
  await block.getByLabel('Your own answer').fill('The owner.');
  await block.getByRole('button', { name: 'Save answer' }).press('Enter');
  await block.getByRole('button', { name: 'I’m done' }).press('Enter');
  await block.getByRole('button', { name: 'Send this one' }).press('Enter');
  await expect(block.getByRole('alert')).toContainText('the repository of Bakery is public now');
  // Every answer stays here now, and what would go says so.
  await expect(block.locator('.bq-line')).toContainText('The answer is not in this file.');
  await expect(block.locator('.bq-sent')).toHaveCount(0);
});
