// What the board showed is there at once (AB-265). Both widths: playwright.config.mjs runs this file wide and at 390.
import { expect, test } from '@playwright/test';

/** Holds every answer about this project until `go()`, so only what the page already has can be on the screen. */
async function held(page, id) {
  let go;
  const waiting = new Promise((resolve) => (go = resolve));
  await page.route(`**/api/projects/${id}`, async (route) => {
    await waiting;
    await route.continue();
  });
  return () => go();
}

test('going back to a project shows it at once, and one not seen yet says it is being read', async ({ page }) => {
  const [first, second] = await (await page.request.get('/api/projects')).json();
  const projects = page.getByRole('navigation', { name: 'Projects' });
  const view = page.locator('#view');
  const title = () => page.title();

  const goSecond = await held(page, second.id);
  await page.goto(`/#/${first.id}/board`);
  await expect(view.locator('[data-ticket], .card').first()).toBeVisible();
  const shown = await view.innerText();
  await projects.getByRole('link', { name: second.name, exact: true }).click();
  await expect(view).toHaveText('Reading the board…');
  goSecond();
  await expect.poll(title).toBe(`${second.name} · Agent board`);

  const goFirst = await held(page, first.id);
  await projects.getByRole('link', { name: first.name, exact: true }).click();
  await expect.poll(title).toBe(`${first.name} · Agent board`);
  expect(await view.innerText()).toBe(shown);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  goFirst();
});

test('while the board reads anew, the top says how old GitHub is and that it is reading', async ({ page }) => {
  const [first] = await (await page.request.get('/api/projects')).json();
  let reading = true;
  await page.route(`**/api/projects/${first.id}`, async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: { ...data, readAt: Date.now() - 3 * 60 * 60_000, ...(reading && { reading: true }) } });
  });
  await page.goto(`/#/${first.id}/board`);
  const sync = page.locator('#sync');
  await expect(sync).toHaveText('GitHub read 3 h ago · Reading GitHub…');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  // The page asks again soon, and takes the words away when the new reading is in.
  reading = false;
  await expect(sync).toHaveText('GitHub read 3 h ago', { timeout: 8000 });
});
