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
