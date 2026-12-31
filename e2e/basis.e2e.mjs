// The first test through the screens: the demo project opens, and each of its tabs and screens.
import { expect, test } from './test.mjs';

// The eight tabs of the demo shop, each with the screens of its second row.
const TABS = [['Home'], ['Context', ['Specs', 'ADR', 'Design system', 'Security']], ['Board', ['Tickets', 'Stories']], ['Input'], ['Designs'], ['Prototype'], ['Tests & releases', ['Tests', 'Releases']], ['Team', ['How it goes', 'Per plan']]];

// Both sizes of playwright.config.mjs run this: wide and 390 wide.
test('every tab and screen of the demo project opens without an error and without scrolling sideways', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));

  await page.goto('/#/demo/home');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link')).toHaveText(TABS.map(([name]) => name));
  const fits = async () => {
    await expect(page.locator('#view > *').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), page.url()).toBe(0);
  };

  for (const [name, screens] of TABS) {
    await tabs.getByRole('link', { name, exact: true }).click();
    await expect(tabs.locator('[aria-current]')).toHaveText(name);
    await expect(tabs.locator('[aria-current]')).toBeInViewport({ ratio: 1 });
    const second = page.getByRole('navigation', { name: `Screens of ${name}` });
    if (!screens) await expect(page.locator('#subtabs')).toBeHidden();
    for (const screen of screens ?? []) {
      await second.getByRole('link', { name: new RegExp(`^${screen}( \\d+)?$`) }).click();
      await expect(second.locator('[aria-current="page"]')).toContainText(screen);
      await expect(second.locator('[aria-current="page"]')).toBeInViewport({ ratio: 1 });
      await fits();
    }
    if (!screens) await fits();
  }
  expect(errors).toEqual([]);
});

test('with the keyboard both rows are reached, and the focus stays on the tab that was opened', async ({ page }) => {
  await page.goto('/#/demo/home');
  const context = page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Context' });
  await context.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/demo\/specs$/);
  await expect(context).toBeFocused();
  const second = page.getByRole('navigation', { name: 'Screens of Context' });
  for (let i = 0; i < 12 && !(await second.getByRole('link', { name: /^ADR/ }).evaluate((a) => a === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/demo\/adr$/);
  await expect(second.getByRole('link', { name: /^ADR/ })).toBeFocused();
});

test('the row of the specs under "Waiting for you" lands on "Still open"', async ({ page }) => {
  await page.goto('/#/demo/home');
  await page.getByRole('link', { name: 'Specs: 2 open questions' }).click();
  await expect(page).toHaveURL(/#\/demo\/specs$/);
  await expect(page.locator('#still-open')).toBeFocused();
  await expect(page.locator('#still-open')).toBeInViewport();
});

test('in a window that gets narrow, and with the keyboard, the whole name of the tab is in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/demo/team');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  const last = tabs.getByRole('link', { name: 'Team' });
  await expect(last).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(last).toBeInViewport({ ratio: 1 });
  // Opened in a narrow window it is not behind Pause either.
  await page.reload();
  await expect(last).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#pause-slot button')).toBeVisible();
  await expect(last).toBeInViewport({ ratio: 1 });

  await page.goto('/#/demo/tests');
  const before = tabs.getByRole('link', { name: 'Tests & releases' });
  await expect(before).toHaveAttribute('aria-current', 'page');
  // Pause or Play stands next to the row: wider by that much, so the last tab is partly in view as before.
  const beside = (await page.locator('#pause-slot').boundingBox()).width;
  const halfOfTheLast = () => last.evaluate((tab) => {
    const row = tab.closest('#tabs') ?? tab.parentElement;
    row.scrollLeft += tab.getBoundingClientRect().left + tab.offsetWidth / 2 - row.getBoundingClientRect().right;
  });
  await page.setViewportSize({ width: 390 + Math.round(beside), height: 844 });
  // A click on the part that shows lands: the row does not move under the mouse.
  await halfOfTheLast();
  const [row, cut] = [await tabs.boundingBox(), await last.boundingBox()];
  await page.mouse.click(row.x + row.width - 3, cut.y + cut.height / 2);
  await expect(page).toHaveURL(/#\/demo\/team$/);

  await page.goto('/#/demo/tests');
  await expect(before).toHaveAttribute('aria-current', 'page');
  await halfOfTheLast();
  await before.focus();
  // Partly in view: the browser itself would leave the row where it is.
  await expect(last).not.toBeInViewport({ ratio: 1 });
  await expect(last).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
});
