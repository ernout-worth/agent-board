// What the board showed is there at once (AB-265). Both widths: playwright.config.mjs runs this file wide and at 390.
import { expect, test } from '@playwright/test';

/** The link in the bar: its name goes on with how the project stands (AB-221). */
const linkTo = (p) => ({ name: new RegExp(`^${p.name}\\b`) });

// A test can end while a stand-in answer is still on its way (AB-280).
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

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
  await projects.getByRole('link', linkTo(second)).click();
  await expect(view).toHaveText('Reading the board…');
  // Not the time of the project you came from.
  await expect(page.locator('#sync')).toHaveText('');
  goSecond();
  await expect.poll(title).toBe(`${second.name} · Agent board`);

  const goFirst = await held(page, first.id);
  await projects.getByRole('link', linkTo(first)).click();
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

test('nothing is kept of a project that is gone from the board', async ({ page }) => {
  const all = await (await page.request.get('/api/projects')).json();
  const [first, second] = all;
  const projects = page.getByRole('navigation', { name: 'Projects' });
  await page.goto(`/#/${second.id}/board`);
  await expect.poll(() => page.title()).toBe(`${second.name} · Agent board`);
  // The answer for the first one no longer names the second.
  await page.route(`**/api/projects/${first.id}`, async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: { ...data, projects: data.projects.filter((p) => p.id !== second.id) } });
  });
  await projects.getByRole('link', linkTo(first)).click();
  await expect(projects.getByRole('link', linkTo(second))).toHaveCount(0);
  // It is added again under the same id: what the page had of the old one is not shown for it.
  // A second read of the first one can still be running, so it is waited for.
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await held(page, second.id);
  await projects.getByRole('link', linkTo(second)).click();
  await expect(page.locator('#view')).toHaveText('Reading the board…');
});

/**
 * Answers a choice on Home, goes `away` while the answer is being sent, lets `end` finish the request, and comes back to a page
 * on which the lead has taken the choice off. The demo keeps its choices: nothing reaches its server.
 */
async function answerAndLeave(page, away, end) {
  let taken = null;
  let finish;
  const going = new Promise((resolve) => (finish = resolve));
  let asked = null;
  await page.route(/\/api\/projects\/demo\/choices\/(\d+)\/answer$/, async (route) => {
    asked = Number(route.request().url().match(/choices\/(\d+)/)[1]);
    await going;
    taken = asked;
    await end(route);
  });
  await page.route(/\/api\/projects\/demo$/, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.choices = data.choices.filter((c) => c.n !== taken);
    await route.fulfill({ response, json: data });
  });
  await page.goto('/#/demo/home');
  const rows = page.locator('.tiles .you .rows > li.choice');
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();
  await rows.first().locator('[data-answer-choice]').first().click();
  await expect.poll(() => asked).not.toBeNull();
  const projects = page.getByRole('navigation', { name: 'Projects' });
  await projects.getByRole('link', { name: away.link }).click();
  await expect.poll(() => page.title()).toBe(away.title);
  const read = page.waitForResponse((r) => r.url().endsWith(away.reads));
  finish();
  await read;
  await projects.getByRole('link', { name: /^Demo\b/ }).click();
  await expect(rows).toHaveCount(before - 1);
}

const AWAY = {
  'by way of Overview': { link: /^Overview\b/, title: 'Overview · Agent board', reads: '/api/overview' },
  'by way of another project': { link: /^Greenhouse\b/, title: 'Greenhouse · Agent board', reads: '/api/projects/greenhouse' },
};
const notSaved = (page) => page.getByRole('alert').filter({ hasText: 'was not saved' });

for (const [how, away] of Object.entries(AWAY)) {
  test(`a lost reply is not called a refusal, ${how}`, async ({ page }) => {
    await answerAndLeave(page, away, (route) => route.abort());
    await expect(notSaved(page)).toHaveCount(0);
  });

  test(`a refused answer is said on Home, ${how}`, async ({ page }) => {
    await answerAndLeave(page, away, (route) => route.fulfill({ status: 409, body: 'The lead took this choice off the board.' }));
    await expect(notSaved(page)).toContainText('The lead took this choice off the board.');
  });
}
