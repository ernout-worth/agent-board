// Releases through the screens: the two cards, the steps of a build, the environment of the rows and the filter Part.
import { expect, test } from './test.mjs';

const history = (page) => page.locator('section.history');

test('both cards are in view at 1280 wide, and "Show the steps" opens that build below with its tickets', async ({ page }) => {
  // Both side by side. The second row, Tests and Releases, takes its height too.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/#/demo/releases');
  const cards = page.locator('section.env');
  await expect(cards).toHaveCount(3);
  // Side by side. The first project reports its releases: there the first screen holds what it says, and whether the
  // latest build was tested comes below it. The other cards hold that question. The rest can be below a low screen.
  for (const card of await cards.all()) await expect(card.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('The last release')).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('The project says: done').first()).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('Was it tested?')).toBeVisible();
  for (const card of [cards.nth(1), cards.nth(2)]) await expect(card.getByText('Was it tested?')).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByRole('link', { name: 'Open speeltuin.example.com (opens in a new window)' })).toHaveAttribute('href', 'https://speeltuin.example.com');
  await expect(cards.nth(1).getByRole('link', { name: /^Open/ })).toHaveCount(0);

  // The other environment's rows come with its button, and its rolled back build says so.
  await cards.nth(1).getByRole('button', { name: 'Show the steps' }).click();
  await expect(page.getByRole('button', { name: 'proefdraai', pressed: true })).toBeVisible();
  const opened = history(page).locator('details[open] > summary:focus');
  await expect(opened).toContainText('Build of');
  await expect(opened).toBeInViewport();
});

test('at 390 wide and dark, the keyboard opens a build and its steps, and nothing is cut off', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/releases');
  await page.getByRole('button', { name: 'Show the steps' }).first().focus();
  await page.keyboard.press('Enter');
  const build = history(page).locator('details[open] > summary:focus');
  await expect(build).toContainText('Build of');
  // Closed and opened again, then on to the first ticket.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const ticket = history(page).locator('li.build details[open] details').first();
  await ticket.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(ticket.locator('.rel-lines')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('the environment and the filter Part change the rows, and the keyboard stays on the control', async ({ page }) => {
  await page.goto('/#/demo/releases');
  const other = page.getByRole('button', { name: 'proefdraai', pressed: false });
  await other.click();
  await expect(page.getByRole('button', { name: 'proefdraai', pressed: true })).toBeFocused();
  await expect(history(page)).toContainText('Rolled back');

  await page.getByRole('combobox', { name: 'Part' }).selectOption('m:Cart');
  await expect(page.getByRole('combobox', { name: 'Part' })).toBeFocused();
  await expect(history(page)).toContainText('in Cart');
  await expect(history(page).locator('.tag.part').filter({ hasText: 'Accounts' })).toHaveCount(0);

  await page.getByRole('button', { name: 'the document below' }).click();
  await expect(page.getByRole('heading', { name: 'How Demo rolls out' })).toBeFocused();
});

test('from a build to its test report and back, with what you asked for open and in view', async ({ page }) => {
  await page.goto('/#/demo/releases');
  const card = page.locator('section.env').first();
  // What was merged after the test, and the sure bug whose ticket is open, by name.
  await expect(card.locator('.tested')).toContainText('Partly in tested code');
  await expect(card.locator('.tested')).toContainText('DEMO-170');
  await expect(card.locator('.tested')).toContainText('DEMO-178');
  await card.getByRole('link', { name: /^test of / }).press('Enter');
  await expect(page.locator('p[id^="report-"]:focus')).toBeInViewport();
  const builds = page.locator('.in-build li').filter({ hasText: 'proefdraai' });
  await builds.getByRole('link', { name: 'Open the build on Releases' }).press('Enter');
  // The other environment than the one you came from is chosen, and its build is open.
  await expect(page.getByRole('button', { name: 'proefdraai', pressed: true })).toBeVisible();
  const opened = history(page).locator('details[open] > summary:focus');
  await expect(opened).toContainText('Build of');
  await expect(opened).toBeInViewport();
});

test('"Release by itself" with the keyboard: Enter twice turns nothing on, a half typed time stays, Escape goes back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/#/demo/releases');
  const card = page.locator('section.env', { has: page.getByRole('heading', { name: 'proefdraai' }) });
  const off = card.getByRole('button', { name: 'Release by itself: off' });
  const question = card.getByRole('group', { name: 'Let proefdraai release by itself?' });
  await off.focus();
  await page.keyboard.press('Enter');
  await expect(question).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(off).toHaveAttribute('aria-pressed', 'false');
  await expect(question).toBeVisible();
  const time = question.getByRole('textbox');
  await time.fill('1');
  await Promise.all([page.waitForResponse((r) => r.url().includes('refresh')), page.getByRole('button', { name: 'Refresh' }).click()]);
  await expect(time).toHaveValue('1');
  await time.focus();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(off).toBeFocused();
  await expect(off).toHaveAttribute('aria-pressed', 'false');
});
