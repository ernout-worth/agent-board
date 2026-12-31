// The tab Prototype (AB-112) in the demo project: what you open stays open, and the filter buttons choose the stories.
import { expect, test } from '@playwright/test';

test('a story you opened is still open after a reload, and a filter button shows only its stories', async ({ page }) => {
  await page.goto('/#/demo/prototype');
  const story = page.locator('.pt-story > details').first();
  await expect(story).not.toHaveAttribute('open', '');
  await story.locator('> summary').click();
  await expect(story).toHaveAttribute('open', '');
  // The browser tells about an opened fold a moment later: reload once it is kept.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:demo'))).toContain('"prototype/P1":true');
  await page.reload();
  await expect(story).toHaveAttribute('open', '');

  const all = await page.locator('.pt-story').count();
  const built = page.getByRole('button', { name: /^Built \d+$/ });
  await built.click();
  await expect(built).toHaveAttribute('aria-pressed', 'true');
  await expect(built).toBeFocused();
  await expect(page.locator('.pt-story')).not.toHaveCount(all);
});

for (const [width, size] of [['wide', { width: 1280, height: 900 }], ['narrow', { width: 390, height: 844 }]]) {
  test(`Home has the number of the tab and its line goes there, ${width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/#/demo/home');
    const line = page.getByRole('link', { name: /^Prototype .*stories built/ });
    const [count] = (await line.textContent()).match(/\d+ of \d+ stories built/);
    const [percent] = (await line.textContent()).match(/\d+%/);
    await line.click();
    await expect(page).toHaveURL(/#\/demo\/prototype$/);
    await expect(page.locator('.pt-total strong')).toHaveText(count);
    await expect(page.locator('.pt-total .num')).toHaveText(percent);
  });
}

// AB-121: the card changes on its own while you are in it. What runs is made up here: nothing is started.
test('the keyboard stays in "Open the prototype" when the link comes and goes', async ({ page }) => {
  let running = null;
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.prototypeView.running = running;
    await route.fulfill({ response, json: data });
  });
  await page.goto('/#/demo/prototype');
  const card = page.locator('#pt-start');
  const link = card.locator('#pt-open');
  const readAgain = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  await card.getByRole('button', { name: 'Copy' }).focus();
  running = 4411;
  await readAgain();
  await expect(link).toBeVisible();
  await expect(card).toBeFocused();

  await link.focus();
  running = null;
  await readAgain();
  await expect(link).toHaveCount(0);
  await expect(card).toBeFocused();
});
