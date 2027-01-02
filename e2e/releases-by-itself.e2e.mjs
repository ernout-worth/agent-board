// Epic: Vanzelf releasen naar test of sandbox
// Releases by itself through the screens (AB-312 to AB-316), at the width of the project: 1280 and 390.
// Every test has a demo of its own: a click moves a switch, asks a release or pauses, so they can run side by side.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

test.describe.configure({ mode: 'parallel' });

let server;
let base;
test.beforeEach(async () => ({ server, url: base } = await startDemo()));
test.afterEach(() => server?.kill());

const cardOf = (page, name) => page.locator('section.env', { has: page.getByRole('heading', { name }) });
const switchOn = (card) => card.getByRole('button', { name: /^Release by itself: on/ });
const switchOff = (card) => card.getByRole('button', { name: 'Release by itself: off' });
const cutOff = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** A time of day that is hours away, so no daily moment comes while the test runs. */
const later = (hours) => {
  const at = new Date(Date.now() + hours * 3600e3);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
};
const nextAt = (time) => new RegExp(`Next: (today|tomorrow) at ${time}`);

test('"Release by itself" with the keyboard: Enter twice turns nothing on, a half typed time stays, Escape goes back', async ({ page }) => {
  await page.goto(`${base}/#/demo/releases`);
  const card = cardOf(page, 'proefdraai');
  const off = switchOff(card);
  const question = card.getByRole('group', { name: 'Let proefdraai release by itself?' });
  // The demo starts with it on, so it goes off first.
  await switchOn(card).press('Enter');
  await off.focus();
  await page.keyboard.press('Enter');
  await expect(question).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(off).toHaveAttribute('aria-pressed', 'false');
  await expect(question).toBeVisible();
  const time = question.getByRole('textbox');
  await time.fill('1');
  await Promise.all([page.waitForResponse((r) => r.url().includes('refresh')), page.getByRole('button', { name: 'Refresh' }).click()]);
  await expect(time).toHaveValue('1');
  await time.focus();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(off).toBeFocused();
  await expect(off).toHaveAttribute('aria-pressed', 'false');
});

test('“Release now” with the keyboard: asked at once, then going on and done, and grey when nothing is new', async ({ page }) => {
  // The invented release takes 25 seconds.
  test.setTimeout(90_000);
  await page.goto(`${base}/#/demo/releases`);
  const card = cardOf(page, 'speeltuin');
  const release = card.getByRole('button', { name: 'Release now' });
  await release.press('Enter');
  await expect(card.getByText('Asked', { exact: true })).toBeVisible();
  await expect(release).toBeDisabled();
  // The button is held now, so the switch has the keyboard.
  await expect(switchOn(card)).toBeFocused();
  // The page reads again by itself: no click on Refresh is needed to see it going on.
  await expect(card.getByText('The project says: going on')).toBeVisible({ timeout: 30_000 });
  const again = async () => Promise.all([page.waitForResponse((r) => r.url().includes('refresh')), page.getByRole('button', { name: 'Refresh' }).click()]);
  await expect(async () => {
    await again();
    await expect(card.getByText('Nothing new since the last release.')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 45_000 });
  await expect(release).toBeDisabled();
});

test('in dark, each card says what the project reported and what the lead said, and production stays as it was', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${base}/#/demo/releases`);
  const sandbox = cardOf(page, 'speeltuin');
  await expect(sandbox.getByRole('heading', { name: 'The last release' })).toBeVisible();
  await expect(sandbox).toContainText(/The project says: done Since (today|yesterday) at \d\d:\d\d\./);
  await expect(sandbox).toContainText('49 tickets went along');
  await expect(sandbox.getByRole('link', { name: /DEMO-101/ }).first()).toBeVisible();
  await expect(sandbox).toContainText('Test data may change The lead: “The invented orders are emptied.”');

  const rehearsal = cardOf(page, 'proefdraai');
  await expect(rehearsal).toContainText('The project says: failed');
  await expect(rehearsal).toContainText('The lead: “The database step ran out of time. I am looking at it.”');
  await expect(rehearsal).toContainText('Stands still No daily moment until you click “Release now” or a release is done.');
  await expect(rehearsal.getByRole('button', { name: 'Release now' })).toBeEnabled();

  const shop = cardOf(page, 'winkel');
  await expect(shop).toContainText('Never. An environment for customers has no switch: a release here is always your own step.');
  await expect(shop.getByRole('button', { name: /^Release/ })).toHaveCount(0);
  await expect(shop).not.toContainText('The project says');

  // Further down, the build in the list says it too.
  await expect(page.locator('section.history summary').filter({ hasText: 'Build of' }).first()).toContainText('The project says: done');
  expect(await cutOff(page)).toBe(0);
});

test('the switch with the keyboard: Cancel changes nothing, on and a new time show the next moment, off asks nothing', async ({ page }) => {
  await page.goto(`${base}/#/demo/releases`);
  const card = cardOf(page, 'speeltuin');
  const question = card.getByRole('group', { name: 'Let speeltuin release by itself?' });
  await switchOn(card).press('Enter');
  await expect(card).toContainText('Nothing new is asked from now on.');
  await expect(question).toHaveCount(0);

  await switchOff(card).press('Enter');
  await question.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(question).toHaveCount(0);
  await expect(switchOff(card)).toBeFocused();
  await expect(switchOff(card)).toHaveAttribute('aria-pressed', 'false');

  const first = later(6);
  await switchOff(card).press('Enter');
  await question.getByRole('textbox').fill(first);
  await question.getByRole('button', { name: 'Turn on' }).press('Enter');
  await expect(switchOn(card)).toContainText(/on since \S/);
  await expect(card).toContainText(nextAt(first));

  const change = card.getByRole('button', { name: 'Change the time' });
  const time = card.getByRole('textbox');
  await change.press('Enter');
  await time.fill('2');
  await Promise.all([page.waitForResponse((r) => r.url().includes('refresh')), page.getByRole('button', { name: 'Refresh' }).click()]);
  await expect(time).toHaveValue('2');
  const second = later(9);
  await time.fill(second);
  await time.press('Enter');
  await expect(card).toContainText(nextAt(second));
  await expect(change).toBeFocused();
  // The button "Save" does the same as Enter in the time.
  const third = later(11);
  await change.press('Enter');
  await time.fill(third);
  await card.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(card).toContainText(nextAt(third));
  expect(await cutOff(page)).toBe(0);
});

test('on pause nothing is asked, and the card says when it goes on', async ({ page }) => {
  await page.goto(`${base}/#/demo/releases`);
  const card = cardOf(page, 'speeltuin');
  const release = card.getByRole('button', { name: 'Release now' });
  await expect(release).toBeEnabled();
  await page.locator('#pause-slot button').click();
  await expect(card).toContainText(/On pause: nothing is asked, also not at \d\d:\d\d\. It goes on at the first daily moment after Play\./);
  await expect(release).toBeDisabled();
  await page.locator('#pause-slot button').click();
  await expect(release).toBeEnabled();
});

test('Home says which release failed and leads to it, and asking it again takes the line away', async ({ page }) => {
  await page.goto(`${base}/#/demo/home`);
  const line = page.locator('.home-says').filter({ hasText: 'Release failed' });
  await expect(line).toContainText(/The release to proefdraai failed (today|yesterday) at \d\d:\d\d, the project says\. The daily moment stands still\./);
  expect(await cutOff(page)).toBe(0);
  await line.getByRole('link', { name: 'The release to proefdraai' }).click();
  const card = cardOf(page, 'proefdraai');
  await card.getByRole('button', { name: 'Release now' }).click();
  await expect(card.getByText('Asked', { exact: true })).toBeVisible();
  await page.goto(`${base}/#/demo/home`);
  await expect(page.locator('.home-head')).toContainText('Latest build on speeltuin');
  await expect(line).toHaveCount(0);
});
