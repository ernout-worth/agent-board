// Releases through the screens: the two cards, the steps of a build, the environment of the rows and the filter Part.
import { expect, test } from './test.mjs';

const history = (page) => page.locator('section.history');

test('both cards are in view at 1280 wide, and "Show the steps" opens that build below with its tickets', async ({ page }) => {
  // Both side by side. The second row, Tests and Releases, takes its height too.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/#/demo/releases');
  const cards = page.locator('section.env');
  await expect(cards).toHaveCount(3);
  // Side by side. The first two environments report their releases: there the first screen holds what the project says,
  // and whether the latest build was tested comes below it. The third card holds that question. The rest can be below.
  for (const card of await cards.all()) await expect(card.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('The last release')).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('The project says: done').first()).toBeInViewport({ ratio: 1 });
  await expect(cards.first().getByText('Was it tested?')).toBeVisible();
  await expect(cards.nth(1).getByText('The project says: failed')).toBeInViewport({ ratio: 1 });
  await expect(cards.nth(2).getByText('Was it tested?')).toBeInViewport({ ratio: 1 });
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

for (const width of [1280, 390]) {
  test(`at ${width} wide, only a project that rolls out has Releases, and Tests says why another has not`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/demo/tests');
    const screens = page.getByRole('navigation', { name: 'Screens of Tests & releases' });
    await expect(screens.getByRole('link', { name: 'Releases' })).toBeVisible();
    await expect(page.locator('.no-releases')).toHaveCount(0);

    // The address of Releases of a project that has none brings you to Tests.
    await page.goto('/#/greenhouse/releases');
    await expect(page.getByRole('heading', { level: 1, name: 'Tests' })).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Views' });
    await expect(tabs.getByRole('link', { name: 'Tests', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(tabs.getByRole('link', { name: /Releases/ })).toHaveCount(0);
    await expect(page.locator('.no-releases')).toContainText('This project rolls nothing out, so there is no screen Releases.');
    await expect(page.locator('.no-releases').getByRole('link')).toHaveAttribute('href', 'https://github.com/example/greenhouse/blob/main/docs/releases.md');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}
