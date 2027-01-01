// The tab Team (AB-123) in the demo: who works on what, with the keyboard only, wide and 390 wide.
import { expect, test } from './test.mjs';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};

test('every ticket of an agent opens on top of Team with the keyboard, and closing it brings you back to its row', async ({ page }) => {
  await page.goto('/#/demo/team');
  await expect(page.getByRole('heading', { name: 'Now' })).toBeVisible();
  const links = page.locator('.tm-work a[href*="/team/"]');
  const ids = await links.evaluateAll((list) => list.map((a) => a.id));
  expect(ids.length).toBeGreaterThan(3);
  for (const id of ids) {
    const link = page.locator(`[id="${id}"]`);
    const name = await link.evaluate((a) => a.lastChild.textContent.trim());
    await press(page, link);
    await expect(page).toHaveURL(/#\/demo\/team\/[\w-]+$/);
    await expect(page.locator('#panel h2').first()).toContainText(name);
    // Read again meanwhile, as every quarter of a minute: the row is another element then.
    await page.evaluate(() => { document.getElementById('view').innerHTML = document.getElementById('view').innerHTML; });
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/demo\/team$/);
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport();
  }
});

test('the brief of an agent opens on top of Team, and closing it in any way brings you back to its row', async ({ page }) => {
  await page.goto('/#/demo/team');
  const link = page.locator('.tm-work a[href*="/brief-"]');
  const panel = page.locator('#panel');
  const ways = {
    button: () => press(page, panel.getByRole('button', { name: 'Close', exact: true })),
    escape: () => page.keyboard.press('Escape'),
    beside: () => page.mouse.click(2, 2),
  };
  for (const [way, close] of Object.entries(ways)) {
    await press(page, link);
    await expect(page, way).toHaveURL(/#\/demo\/team\/brief-gift-wrapping$/);
    await expect(panel.locator('h2').first()).toContainText('Gift wrapping');
    await close();
    await expect(page, way).toHaveURL(/#\/demo\/team$/);
    await expect(panel).toBeHidden();
    await expect(link, way).toBeFocused();
    await expect(link, way).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});

test('a brief opened through an address of Home closes to Home', async ({ page }) => {
  await page.goto('/#/demo/home/brief-gift-wrapping');
  await expect(page.locator('#panel h2').first()).toContainText('Gift wrapping');
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page).toHaveURL(/#\/demo\/home$/);
});

test('the number at work is the same on Team and on Overview, and where nobody works Team says who was last', async ({ page }) => {
  await page.goto('/#/demo/team');
  // `count` does not wait for the page to be drawn.
  await expect(page.locator('.tm-agents')).toBeVisible();
  const working = await page.locator('.tm-agent.is-work').count();
  await expect(page.locator('.tm-now')).toContainText(`${working} agents at work`);
  await page.goto('/#/overview');
  await expect(page.locator('#view section').filter({ has: page.locator('#pause-demo') })).toContainText(`${working} at work`);
  await page.goto('/#/library/team');
  await expect(page.locator('.tm-now')).toContainText('No agent is working. The last one was the architect, 3 h ago: Brief Library');
  await expect(page.locator('.tm-agents')).toHaveCount(0);
});

test('the line about tests opens into the expected order, wide and narrow, and an agent says what it does with its run', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/demo/team');
    await expect(page.locator('.tm-tests')).toContainText('1 run going on, 2 waiting on this computer: Demo 1 going on and 1 waiting, Greenhouse 1 waiting.');
    const fold = page.locator('[data-fold-id="team/tests"]');
    if (!(await fold.evaluate((d) => d.open))) await press(page, fold.locator('summary'));
    await expect(fold.locator('li')).toHaveText([/DEMO-5 · Demo · going on/, /GH-2 · Greenhouse · waiting/, /DEMO-18 · Demo · waiting/]);
    await expect(page.locator('.tm-agent').filter({ hasText: 'Testing for' })).toContainText('At work');
    await expect(page.locator('.tm-agent').filter({ hasText: 'In the queue for' })).toContainText('Waits to test');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
