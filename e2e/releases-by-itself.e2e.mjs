// Releases by itself through the screens: the switch and "Release now" (AB-313, AB-314).
// Each width has a demo of its own: a click here moves a switch and asks a release, and the other tests must not see that.
import { expect, test } from './test.mjs';
import { startDemo } from '../test/ports.mjs';

let server;
let base;
test.beforeAll(async () => ({ server, url: base } = await startDemo()));
test.afterAll(() => server?.kill());

test('"Release by itself" with the keyboard: Enter twice turns nothing on, a half typed time stays, Escape goes back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${base}/#/demo/releases`);
  const card = page.locator('section.env', { has: page.getByRole('heading', { name: 'proefdraai' }) });
  const off = card.getByRole('button', { name: 'Release by itself: off' });
  const question = card.getByRole('group', { name: 'Let proefdraai release by itself?' });
  // The demo starts with it on, so it goes off first.
  await card.getByRole('button', { name: /^Release by itself: on/ }).press('Enter');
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
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${base}/#/demo/releases`);
  const card = page.locator('section.env', { has: page.getByRole('heading', { name: 'speeltuin' }) });
  const release = card.getByRole('button', { name: 'Release now' });
  await release.press('Enter');
  await expect(card.getByText('Asked', { exact: true })).toBeVisible();
  await expect(release).toBeDisabled();
  // The button is held now, so the switch has the keyboard.
  await expect(card.getByRole('button', { name: /^Release by itself: on/ })).toBeFocused();
  // The page reads again by itself: no click on Refresh is needed to see it going on.
  await expect(card.getByText('The project says: going on')).toBeVisible({ timeout: 30_000 });
  const again = async () => Promise.all([page.waitForResponse((r) => r.url().includes('refresh')), page.getByRole('button', { name: 'Refresh' }).click()]);
  await expect(async () => {
    await again();
    await expect(card.getByText('Nothing new since the last release.')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 45_000 });
  await expect(release).toBeDisabled();
});
