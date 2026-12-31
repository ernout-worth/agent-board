// The tab Team (AB-123) in the demo: who works on what, with the keyboard only, wide and 390 wide.
import { expect, test } from '@playwright/test';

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

test('the brief of an agent opens on Home, and Back brings you to Team again', async ({ page }) => {
  await page.goto('/#/demo/team');
  await press(page, page.locator('.tm-work a[href*="/home/"]'));
  await expect(page).toHaveURL(/#\/demo\/home\/brief-gift-wrapping$/);
  await expect(page.locator('#panel h2').first()).toContainText('Gift wrapping');
  await page.goBack();
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('.tm-agents')).toBeVisible();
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
