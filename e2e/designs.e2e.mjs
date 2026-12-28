// Designs through the screens of the demo: choose a design, look at its screens large, and come back. Wide and 390 wide.
import { expect, test } from '@playwright/test';

/** Wide, a design is chosen from the list; at 390 from the one list above the open design. */
const choose = async (page, title, id) => {
  const list = page.getByRole('navigation', { name: 'Designs' });
  if (!(await list.isVisible())) return page.getByRole('combobox', { name: /^Design/ }).selectOption(id);
  await list.getByRole('link', { name: new RegExp(`^${title}`) }).focus();
  await page.keyboard.press('Enter');
  // The page is drawn again with another design; the keyboard is still on the row.
  await expect(page.locator(`#design-row-${id}`)).toBeFocused();
};

test('choose a design, open a screen large, go to the next and close it with the keyboard', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/demo/designs');
  const title = page.locator('#design-title');
  await expect(title).toHaveText('Returns');

  await choose(page, 'Checkout', 'checkout');
  await expect(page).toHaveURL(/#\/demo\/designs\/checkout$/);
  await expect(title).toHaveText('Checkout');

  const first = page.locator('#design-shot-1');
  await first.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('screen 1 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(panel).toContainText('screen 2 of 2');
  await expect(panel.getByRole('button', { name: /Next screen/ })).toBeFocused();
  await panel.getByRole('button', { name: /Previous screen/ }).click();
  await expect(panel).toContainText('screen 1 of 2');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // The design that was open stays open, not the first of the list.
  await expect(page).toHaveURL(/#\/demo\/designs\/checkout$/);
  await expect(title).toHaveText('Checkout');
  await expect(first).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  expect(errors).toEqual([]);
});

test('the proposal and the brief open in the panel, and the tickets open on the Board', async ({ page }) => {
  await page.goto('/#/demo/designs/returns');
  await page.getByRole('link', { name: 'Read the proposal' }).click();
  await expect(page.getByRole('dialog')).toContainText('An invented proposal of the demo shop.');
  await page.keyboard.press('Escape');
  await page.locator('#design-brief').click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Returns', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/#/demo/designs/checkout');
  await page.getByRole('link', { name: 'Show them on Board' }).click();
  await expect(page).toHaveURL(/#\/demo\/board$/);
  expect(await page.evaluate(() => localStorage.getItem('epic:demo'))).toBe('8');
});

test('the Board of a finished design says which epic it shows, and gives the way back, also after a reload', async ({ page }) => {
  await page.goto('/#/demo/designs/skeleton');
  await page.getByRole('link', { name: 'Show them on Board' }).click();
  const list = page.getByRole('combobox', { name: 'Show' });
  for (const _ of ['as opened', 'after a reload']) {
    await expect(list.locator('option:checked')).toHaveText('DEMO · The skeleton');
    await expect(page.getByText(/This filter hides \d+ tickets? that waits? for you/)).toBeVisible();
    await page.reload();
  }
  await list.selectOption({ label: 'all epics' });
  await expect(page.getByText(/This filter hides/)).toBeHidden();
});

// The demo has too few designs to fill the window, so the answer of the board gets forty more.
test('in a long list, a design far down opens in sight and the list stays where it was', async ({ page }) => {
  test.skip(page.viewportSize().width < 900, 'at 390 there is no list beside the design, only a list to choose from');
  const data = await (await page.request.get('/api/projects/demo')).json();
  const more = Array.from({ length: 40 }, (_, i) => ({ ...data.designs[0], id: `more-${i + 10}`, title: `More ${i + 10}`, brief: null, replaces: null, changedAt: new Date(Date.UTC(2020, 0, 40 - i)).toISOString(), screens: Array.from({ length: 30 }, (_, n) => ({ ...data.designs[0].screens[0], key: `more-${i + 10}/${n}.html` })) }));
  await page.route('**/api/projects/demo', (route) => route.fulfill({ json: { ...data, designs: [...data.designs, ...more] } }));
  await page.goto('/#/demo/designs/more-45');
  const list = page.getByRole('navigation', { name: 'Designs' });
  // An address that names a design halfway shows its row.
  await expect(page.locator('#design-row-more-45')).toBeInViewport();

  await list.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.evaluate(() => window.scrollTo(0, 600));
  const row = page.locator('#design-row-more-12');
  await row.scrollIntoViewIfNeeded();
  const scrolled = await list.evaluate((e) => e.scrollTop);
  await row.click();
  await expect(page.locator('#design-title')).toHaveText('More 12');
  await expect(page.locator('#design-title')).toBeInViewport();
  await expect(row).toBeInViewport();
  expect(await list.evaluate((e) => e.scrollTop)).toBe(scrolled);
  // Far down in the screens of one design, the next one does not start above the window.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('#design-title')).not.toBeInViewport();
  // The list is still there beside the screens you are looking at.
  await expect(page.locator('#design-row-more-13')).toBeInViewport();
  await page.locator('#design-row-more-13').click();
  await expect(page.locator('#design-title')).toBeInViewport();
});
