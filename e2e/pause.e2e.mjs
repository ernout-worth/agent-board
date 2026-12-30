// Epic: Pauze en play
// The sign after the name of each project says how it stands, and Pause and Play have a button of their own (AB-221).
// Each width has a demo of its own: a click here pauses a project, and the other tests must not see that.
import { spawn } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { END_WITH_US, freePort } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => {
  const port = await freePort();
  server = spawn(process.execPath, ['--import', END_WITH_US, 'server.mjs', '--demo'], { env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (c) => String(c).includes('Agent board:') && resolve());
    server.once('exit', (code) => reject(new Error(`the demo stopped with ${code}`)));
  });
  server.stdout.resume();
});
test.afterAll(() => server?.kill());

const signOf = (page, name) => page.locator('#projects a').filter({ hasText: name }).locator('.signs');
const button = (page) => page.locator('#pause-slot button');

test('Pause and Play work from Home, Board and after a ticket, with mouse and keyboard, and the button keeps the keyboard', async ({ page }) => {
  for (const address of ['home', 'board', 'board/7']) {
    await page.goto(`${base}/#/demo/${address}`);
    if (address === 'board/7') {
      await expect(page.locator('#panel')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#panel')).toBeHidden();
    }
    await expect(signOf(page, 'Demo')).toHaveAttribute('title', /./);
    const was = await signOf(page, 'Demo').getAttribute('title');
    for (const by of ['mouse', 'keyboard']) {
      for (const [word, then, sign] of [['Pause', 'Play', /^On pause\./], ['Play', 'Pause', was]]) {
        await expect(button(page)).toHaveText(new RegExp(`^${word}`));
        if (by === 'mouse') await button(page).click();
        else {
          await button(page).focus();
          await page.keyboard.press('Enter');
        }
        await expect(button(page)).toHaveText(new RegExp(`^${then}`));
        await expect(button(page)).toBeFocused();
        await expect(signOf(page, 'Demo')).toHaveAttribute('title', sign);
      }
    }
  }
});

test('a click on a sign opens the project and pauses nothing', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  // A project that is not open has its sign too.
  await expect(signOf(page, 'Greenhouse')).toHaveAttribute('title', 'Auto-fix is on. 1 at work.');
  await signOf(page, 'Greenhouse').click();
  await expect(page).toHaveURL(/#\/greenhouse\/home$/);
  await expect(button(page)).toHaveText(/^Pause/);
  await expect(signOf(page, 'Greenhouse')).toHaveAttribute('title', 'Auto-fix is on. 1 at work.');
});

test('the button is in view on a narrow screen while the tabs next to it scroll', async ({ page }) => {
  test.skip(page.viewportSize().width > 500, 'Only the narrow screen.');
  await page.goto(`${base}/#/demo/home`);
  await expect(button(page)).toBeInViewport({ ratio: 1 });
  const row = page.locator('#tabs');
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  const before = await button(page).boundingBox();
  await row.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  expect(await button(page).boundingBox()).toEqual(before);
  await expect(button(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('no name moves when the ring comes or goes, and it stands still with reduce motion and in the background', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  const sign = signOf(page, 'Greenhouse');
  await expect(sign).toHaveClass(/work/);
  const places = () => page.locator('#projects a').evaluateAll((all) => all.map((a) => [a.getBoundingClientRect().x, a.getBoundingClientRect().width]));
  const with_ = await places();
  await page.locator('#projects .signs').evaluateAll((all) => all.forEach((el) => el.classList.remove('work')));
  expect(await places()).toEqual(with_);
  await sign.evaluate((el) => el.classList.add('work'));
  const ring = () => sign.evaluate((el) => [getComputedStyle(el, '::after').animationName, getComputedStyle(el, '::after').animationPlayState]);
  expect(await ring()).toEqual(['at-work', 'running']);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await ring()).toEqual(['at-work', 'paused']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await ring())[0]).toBe('none');
});

test('every sign and ring reads well on the open tab and on the others, light and dark', async ({ page }) => {
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    // On the open tab each of the three states once: the shop, Greenhouse with its green sign and Week Planner on pause.
    for (const open of ['demo', 'greenhouse', 'planner']) {
      await page.goto(`${base}/#/${open}/home`);
      await expect(page.locator('#projects .signs.work')).toHaveCount(2);
      const low = await page.evaluate(() => {
        const light = (c) => {
          const [r, g, b] = c.match(/[\d.]+/g).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const behind = (el) => (getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)' ? behind(el.parentElement) : getComputedStyle(el).backgroundColor);
        const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
        return [...document.querySelectorAll('#projects .signs')].flatMap((sign) => {
          const colors = [...sign.querySelectorAll('svg')].map((svg) => getComputedStyle(svg).color);
          if (sign.classList.contains('work')) colors.push(getComputedStyle(sign, '::after').borderTopColor);
          return colors.map((c) => ratio(c, behind(sign))).filter((r) => r < 4.5).map((r) => `${sign.title} ${r.toFixed(1)}`);
        });
      });
      expect(low, `${colorScheme}, ${open} open`).toEqual([]);
    }
  }
});

test('Overview says in words how each project stands', async ({ page }) => {
  await page.goto(`${base}/#/overview`);
  const block = (name) => page.locator('#view h2, #view li').filter({ has: page.getByRole('link', { name, exact: true }) }).first();
  await expect(block('Demo')).toContainText('3 at work');
  await expect(block('Greenhouse')).toContainText('Auto-fix on');
  await expect(block('Greenhouse')).toContainText('1 at work');
  await expect(block('Week Planner')).toContainText('On pause since');
});

test('a changed sign leaves the links as they are, so the one with the keyboard is not read out again', async ({ page }) => {
  await page.goto(`${base}/#/library/home`);
  const sign = signOf(page, 'Library');
  await expect(sign).toHaveAttribute('title', /^Playing/);
  await expect(signOf(page, 'Greenhouse')).toHaveAttribute('title', /./);
  await page.locator('#projects a').evaluateAll((all) => all.forEach((a) => (a.stayed = true)));
  for (const then of [/^On pause/, /^Playing/]) {
    await button(page).click();
    await expect(sign).toHaveAttribute('title', then);
  }
  expect(await page.locator('#projects a').evaluateAll((all) => all.every((a) => a.stayed))).toBe(true);
});

test('the sign of a project you leave shows what you last saw of it', async ({ page }) => {
  await page.goto(`${base}/#/demo/board`);
  await expect(signOf(page, 'Greenhouse')).toHaveAttribute('title', /./);
  // No reading of the overview after this: only what was read of the project itself.
  await page.route('**/api/overview*', (route) => route.abort());
  await page.locator('#auto-fix').click();
  await page.locator('#auto-fix-yes').click();
  await expect(signOf(page, 'Demo')).toHaveAttribute('title', 'Auto-fix is on. 3 at work.');
  await page.locator('#projects a').filter({ hasText: 'Greenhouse' }).click();
  await expect(button(page)).toHaveText(/Greenhouse/);
  await expect(signOf(page, 'Demo')).toHaveAttribute('title', 'Auto-fix is on. 3 at work.');
});
