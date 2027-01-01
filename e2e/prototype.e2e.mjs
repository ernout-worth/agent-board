// The tab Prototype (AB-112) in the demo project: what you open stays open, and the filter buttons choose the stories.
import { expect, test } from './test.mjs';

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

// AB-116: what the page does with a click. The answer to a click is made up here, so the demo that the tests share
// stays as it is; what the server does with one, test/prototype-server.test.mjs has.
test('ticking, asking a plan and leaving out work from the keyboard', async ({ page }) => {
  const sent = [];
  await page.route('**/api/projects/demo/prototype-*', async (route) => {
    sent.push([new URL(route.request().url()).pathname.split('/').at(-1), route.request().postDataJSON()]);
    await route.fulfill({ status: 200, json: { message: 'Done.' } });
  });
  await page.goto('/#/demo/prototype');
  const epic = page.locator('[data-pt-tick-epic]').first();
  const free = (await epic.getAttribute('data-pt-tick-epic')).split(' ');
  expect(free.length).toBeGreaterThan(1);
  await epic.focus();
  await page.keyboard.press('Space');
  await expect(epic).toBeChecked();
  await expect(page.locator('.pt-go strong')).toHaveText(`${free.length} stories ticked`);

  await page.locator(`#pt-tick-${free[0]}`).focus();
  await page.keyboard.press('Space');
  await expect.poll(() => epic.evaluate((x) => x.indeterminate)).toBe(true);

  await page.locator('#pt-plan').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pt-ask')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pt-plan')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('#pt-ask-yes').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pt-said')).toBeFocused();
  expect(sent).toEqual([['prototype-plan', { stories: free.slice(1), version: expect.any(Number) }]]);

  // With a filter on there is no group "Left out": the keyboard goes to the filter that is on.
  const todo = page.getByRole('button', { name: /^Not brought over \d+$/ });
  await todo.click();
  await page.locator(`[data-fold-id="prototype/${free[0]}"] > summary`).click();
  await page.locator(`#pt-leave-${free[0]}`).focus();
  await page.keyboard.press('Enter');
  await expect(todo).toBeFocused();
  expect(sent.at(-1)).toEqual(['prototype-left-out', { story: free[0], out: true, version: expect.any(Number) }]);
});

test('at 390 wide the keyboard is never behind the strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/demo/prototype');
  await page.locator('[data-pt-tick-epic]').first().check();
  await page.locator('[data-pt-tick-epic]').first().focus();
  let seen = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const on = document.activeElement;
      if (!on.closest('.pt-story')) return null;
      return { id: on.id || on.textContent.slice(0, 20), bottom: on.getBoundingClientRect().bottom, strip: document.querySelector('.pt-go').getBoundingClientRect().top };
    });
    if (!at) continue;
    seen++;
    expect(at.bottom, at.id).toBeLessThanOrEqual(at.strip + 1);
  }
  expect(seen).toBeGreaterThan(10);
});
