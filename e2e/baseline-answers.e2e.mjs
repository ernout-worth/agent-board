// Epic: Documenten (AB-348): answering a question about a baseline on Security, with the keyboard. The demo keeps the answers
// while it runs.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => ({ server, url: base } = await startDemo()));
test.afterAll(() => server?.kill());

// The page can show what a send brought before the send is done, and its buttons are shut until then: a press on a shut
// button does nothing at all (AB-358).
const press = async (button) => {
  await expect(button).toBeEnabled();
  await button.press('Enter');
};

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
  await press(first.getByRole('button', { name: 'Save answer' }));
  await expect(first.getByRole('alert')).toContainText('Write your answer first');
  await words.fill('The owner decides.');
  await first.getByRole('radio', { name: /Only on this computer/ }).check();
  await press(first.getByRole('button', { name: 'Save answer' }));
  // On to the next question, which is open.
  await expect(rows.nth(1).locator('summary')).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute('open', '');
  await expect(first).not.toHaveAttribute('open', '');
  await expect(first.locator('summary')).toContainText('You answered: “The owner decides.”');
  await expect(first.locator('summary')).toContainText('Not sent yet');
  await expect(first.locator('summary')).toContainText('Stays on this computer');
  await expect(block.getByRole('heading', { name: 'Questions for you 3' })).toBeVisible();
  // Drawn again right after saving, by a read that brings something else: the keyboard stays on the next question.
  // The button is clicked by script, so the click itself doesn't move the keyboard.
  await page.route('**/api/projects/demo?refresh', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: 'Renamed shop' } });
  });
  const drawn = await block.elementHandle();
  await page.locator('#refresh').evaluate((button) => button.click());
  await expect(page.locator('.screen-head')).toContainText('Renamed shop');
  expect(await drawn.evaluate((el) => el.isConnected)).toBe(false);
  await expect(rows.nth(1).locator('summary')).toBeFocused();
  await page.unroute('**/api/projects/demo?refresh');

  await press(rows.nth(1).getByRole('button', { name: 'Not now' }));
  await expect(block.getByText('Put aside until the next comparison')).toBeVisible();
  await block.getByText('Put aside until the next comparison').press('Enter');
  await press(block.getByRole('button', { name: /^Put back/ }));
  await expect(block.getByText('Put aside until the next comparison')).toHaveCount(0);
  await expect(rows.nth(1).locator('summary')).toBeFocused();

  await first.locator('summary').press('Enter');
  await press(first.getByRole('button', { name: 'Change' }));
  await expect(words).toBeFocused();
  await expect(words).toHaveValue('The owner decides.');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

  await page.goto(`${base}/#/demo/home`);
  await expect(page.getByRole('link', { name: 'Security: 3 questions about the baselines, 1 answered, not sent yet' })).toHaveCount(1);
});

// AB-359: the save is held back, so the typing in another question starts before it ends. The board's answer is made up
// here, so the demo stays as it is for the test above.
for (const [said, answer] of [
  ['saved', { status: 200, json: { message: 'Answer saved.' } }],
  ['refused', { status: 409, body: 'Nothing was saved: invented reason.' }],
]) {
  test(`typing in another question goes on when the answer before it is ${said}`, async ({ page }) => {
    let release;
    const held = new Promise((done) => { release = done; });
    await page.route('**/api/projects/demo/baseline-answer', async (route) => {
      await held;
      await route.fulfill(answer);
    });
    await page.goto(`${base}/#/demo/security`);
    // Only those that wait: the test above can have answered one in the same demo.
    const rows = page.locator('#baseline-questions .bq-row[data-bq-waits]');
    await rows.nth(0).getByLabel('Your own answer').fill('The owner.');
    await press(rows.nth(0).getByRole('button', { name: 'Save answer' }));
    await rows.nth(1).locator('summary').press('Enter');
    const other = rows.nth(1).getByLabel('Your own answer');
    await other.pressSequentially('Half a sentence, ');
    release();
    // Done with the first: its buttons are open again, and what the board said stands there.
    await expect(rows.nth(0).locator('button[data-bq="save"]')).toBeEnabled();
    if (said === 'refused') await expect(rows.nth(0).locator('[role="alert"]')).toContainText('invented reason');
    else await expect(rows.nth(0)).not.toHaveAttribute('open', '');
    await expect(other).toBeFocused();
    await page.keyboard.type('and the other half.');
    await expect(other).toHaveValue('Half a sentence, and the other half.');
  });
}

test('no link in the boxes at the top of Security runs out of its box', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${base}/#/demo/security`);
    const links = page.locator('.docs-security .facts .link-like');
    await expect(links).toHaveCount(3);
    const measured = await page.locator('.docs-security .facts li').evaluateAll((boxes) => boxes.map((box) => {
      const { left, right } = box.getBoundingClientRect();
      const out = [...box.querySelectorAll('.link-like')].filter((a) => a.getBoundingClientRect().left < left - 0.5 || a.getBoundingClientRect().right > right + 0.5);
      return out.map((a) => a.textContent);
    }));
    expect(measured.length).toBe(6);
    expect(measured.flat(), `at ${width}`).toEqual([]);
  }
});
