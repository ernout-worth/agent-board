// Epic: Een project goed inrichten
// The list at the foot of Home (AB-213, AB-214), by what is read on the screen, wide and 390 wide. Each test has a demo of its
// own: a click here is kept by the server, and no other test or width may see it.
import { spawn } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { END_WITH_US, freePort } from '../test/ports.mjs';

let server;
let base;
test.beforeEach(async () => {
  const port = await freePort();
  server = spawn(process.execPath, ['--import', END_WITH_US, 'server.mjs', '--demo'], { env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (c) => String(c).includes('Agent board:') && resolve());
    server.once('exit', (code) => reject(new Error(`the demo stopped with ${code}`)));
  });
  server.stdout.resume();
});
test.afterEach(() => server?.kill());

const fold = (page) => page.locator('details.setup');
const summary = (page) => fold(page).locator(':scope > summary');
const rows = (page) => fold(page).locator(':scope > .rows > li');
const off = (page) => fold(page).locator('.setup-off');
const row = (page, point) => page.locator(`#setup-${point}`);
const button = (page, point, word) => row(page, point).getByRole('button', { name: new RegExp(`^${word} ?:`) });

/** The shop as it starts: what is set up, what is not, and what you said is not needed. */
const AT_START = 'Set up: 3 of 6 Not set up: Language';

async function openShop(page) {
  await page.goto(`${base}/#/demo/home`);
  await summary(page).focus();
  await page.keyboard.press('Enter');
  await expect(rows(page).first()).toBeVisible();
}

test('the line at the foot of Home is closed, says how much is set up and opens with the keyboard', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  await expect(summary(page)).toHaveText(AT_START);
  await expect(fold(page)).not.toHaveAttribute('open');
  await expect(rows(page).first()).toBeHidden();

  await summary(page).focus();
  await page.keyboard.press('Enter');
  await expect(fold(page)).toHaveAttribute('open');
  // Each point says where it stands and what it gives.
  const stands = [['security', 'On'], ['language', 'Not set up'], ['designs', 'Set up'], ['prototype', 'Agreed, not there yet'], ['modules', 'Later'], ['environments', 'Set up']];
  await expect(rows(page)).toHaveCount(stands.length);
  for (const [point, words] of stands) {
    await expect(row(page, point).locator('.tag')).toHaveText(new RegExp(`${words}$`));
    await expect(row(page, point).locator('p.muted')).toHaveText(/\w/);
  }
  await expect(row(page, 'prototype')).toContainText('The lead arranges it.');
  await expect(off(page).locator(':scope > summary')).toHaveText('Not needed: 1');
  await expect(off(page)).not.toHaveAttribute('open');
  await expect(row(page, 'tester')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  // What you left open is open again after a reload, and Enter closes it.
  await page.reload();
  await expect(fold(page)).toHaveAttribute('open');
  await summary(page).focus();
  await page.keyboard.press('Enter');
  await expect(fold(page)).not.toHaveAttribute('open');
});

test('"Not needed" moves a point to the small fold, "Put back" brings it back, and the keyboard stays on its row', async ({ page }) => {
  await openShop(page);
  const inRows = rows(page).and(row(page, 'language'));
  const inOff = off(page).locator('#setup-language');

  await button(page, 'language', 'Not needed').focus();
  await page.keyboard.press('Enter');
  await expect(inOff).toBeVisible();
  await expect(inRows).toHaveCount(0);
  await expect(row(page, 'language')).toBeFocused();
  await expect(summary(page)).toHaveText('Set up: 3 of 5');
  await expect(off(page).locator(':scope > summary')).toHaveText('Not needed: 2');
  await expect(page.locator('#said')).toHaveText('Language: not needed.');

  await button(page, 'language', 'Put back').click();
  await expect(inRows).toBeVisible();
  await expect(inOff).toHaveCount(0);
  await expect(row(page, 'language')).toBeFocused();
  await expect(summary(page)).toHaveText(AT_START);
  await expect(off(page).locator(':scope > summary')).toHaveText('Not needed: 1');
  await expect(row(page, 'language').locator('.tag')).toHaveText('Not set up');
  await expect(page.locator('#said')).toHaveText('Language is put back.');
});

test('a role goes off and on, and its row says so each time', async ({ page }) => {
  await openShop(page);
  const mark = row(page, 'security').locator('.tag');
  const inRows = rows(page).and(row(page, 'security'));
  const inOff = off(page).locator('#setup-security');
  await expect(mark).toHaveText(/On$/);

  for (let round = 1; round <= 2; round++) {
    await button(page, 'security', 'Turn off').focus();
    await page.keyboard.press('Enter');
    await expect(inOff).toBeVisible();
    await expect(inRows).toHaveCount(0);
    await expect(mark).toHaveCount(0);
    await expect(button(page, 'security', 'Turn on')).toBeVisible();
    await expect(row(page, 'security')).toBeFocused();
    await expect(page.locator('#said')).toHaveText('Security specialist is off for Demo.');
    await expect(summary(page)).toHaveText('Set up: 2 of 5 Not set up: Language');

    await button(page, 'security', 'Turn on').click();
    await expect(inRows).toBeVisible();
    await expect(inOff).toHaveCount(0);
    await expect(mark).toHaveText(/On$/);
    await expect(button(page, 'security', 'Turn off')).toBeVisible();
    await expect(row(page, 'security')).toBeFocused();
    await expect(page.locator('#said')).toHaveText('Security specialist is on for Demo.');
    await expect(summary(page)).toHaveText(AT_START);
  }
});

test('what is set up, or not, changes nothing in "Waiting for you" or in the number at Overview', async ({ page }) => {
  /** What waits, as you read it: the heading, the rows under it and the number behind "Overview". */
  const waiting = async () => {
    const box = page.locator('.tiles .you');
    const number = page.locator('#projects .bar-count');
    await expect(number).toBeVisible();
    return {
      heading: await box.locator('h2').first().innerText(),
      rows: await box.locator('.rows > li').evaluateAll((all) => all.map((li) => li.querySelector('a, button')?.textContent.trim())),
      more: await box.locator('#waiting-more').allInnerTexts(),
      overview: await number.innerText(),
    };
  };
  await openShop(page);
  const before = await waiting();
  expect(before.rows.length).toBeGreaterThan(0);

  // Read again from the start after each click, so the number at Overview is counted anew.
  const sameAfter = async (point, word, then) => {
    await button(page, point, word).click();
    await expect(summary(page)).toHaveText(then);
    await page.reload();
    await expect(summary(page)).toHaveText(then);
    expect(await waiting(), `after ${word} on ${point}`).toEqual(before);
  };
  await sameAfter('language', 'Not needed', 'Set up: 3 of 5');
  await sameAfter('language', 'Put back', AT_START);
  // "Not needed" above left the small fold open, where the tester stands.
  await expect(off(page)).toHaveAttribute('open');
  await sameAfter('tester', 'Turn on', 'Set up: 4 of 7 Not set up: Language');
  await sameAfter('tester', 'Turn off', AT_START);
  // With the security specialist off, a sensitive pull request no longer waits for that review and is yours: the same again once it is back on.
  await button(page, 'security', 'Turn off').click();
  await expect(summary(page)).toHaveText('Set up: 2 of 5 Not set up: Language');
  await sameAfter('security', 'Turn on', AT_START);
});

test('a project with little set up names what is missing, and one that can’t be read says "Not known now"', async ({ page }) => {
  await page.goto(`${base}/#/greenhouse/home`);
  await expect(summary(page)).toHaveText('Set up: 3 of 6 Not set up: Language, Prototype, Modules');
  await summary(page).click();
  for (const point of ['language', 'prototype', 'modules']) await expect(row(page, point).locator('.tag')).toHaveText('Not set up');
  // Nothing here waits for you, in the list or at the top of Home.
  await expect(fold(page).locator('.tag.waits')).toHaveCount(0);
  await expect(page.locator('.tiles .you h2').first()).toHaveText('Nothing is waiting for you');

  await page.goto(`${base}/#/orchard/home`);
  await expect(summary(page)).toHaveText('Set up: 1 of 7, 4 not known now Not set up: Designs, Prototype');
  await summary(page).click();
  for (const point of ['security', 'language', 'modules', 'environments']) {
    await expect(row(page, point).locator('.tag')).toHaveText('Not known now');
    await expect(row(page, point)).toContainText('GitHub could not be read');
  }
  await expect(fold(page).locator('.tag.waits')).toHaveCount(0);
});

test('a click in "Set up" is said on its row while it is on its way, and after it the row is in view', async ({ page }) => {
  await openShop(page);
  let release;
  await page.route('**/api/projects/demo/setup/language', async (route) => {
    await new Promise((resolve) => (release = resolve));
    await route.continue();
  });
  await button(page, 'language', 'Not needed').focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'language')).toContainText('Your click is on its way…');
  await expect(row(page, 'language')).toBeFocused();
  await expect(row(page, 'language').locator('button:disabled')).toHaveCount(0);
  // Scrolled away in the meantime: the row comes back into view where it went.
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => typeof release).toBe('function');
  release();
  await expect(off(page).locator('#setup-language')).toBeVisible();
  await expect(row(page, 'language')).not.toContainText('on its way');
  await expect(row(page, 'language')).toBeInViewport();
  await expect(row(page, 'language')).toBeFocused();
});
