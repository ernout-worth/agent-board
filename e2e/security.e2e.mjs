// The screen Security in the demo: what only a browser shows, the clicks and where the keyboard stays.
import { day } from '../public/baseline-row.js';
import { localDay, termDue } from '../public/baselines-again.js';
import { expect, test } from './test.mjs';

/** The next look at the data gets another name for the project, so the page is drawn again. */
async function drawAgain(page) {
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), name: 'Renamed shop' } });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.docs-security')).toContainText('Renamed shop');
}

test('the filter narrows the list, and the keyboard stays on it and on an attack when the page is drawn again', async ({ page }) => {
  await page.goto('/#/demo/security');
  await page.locator('#show-risks-high').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#show-risks-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#show-risks-high')).toBeFocused();
  await expect(page.locator('.attack')).toHaveCount(3);
  await page.locator('#risk-4').focus();
  await drawAgain(page);
  await expect(page.locator('#risk-4')).toBeFocused();
});

/** The page learns a moment later that something was opened. A redraw before that draws it closed again. */
const saved = (page, fold) => expect.poll(() => page.evaluate(() => localStorage.getItem('lanes:demo'))).toContain(`"${fold}":true`);

// The demo keeps a request as long as it runs, so only one of the two widths can ask.
test('Make ticket asks the lead, and the measure says so with its issue', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'one request for one demo');
  await page.goto('/#/demo/security');
  await page.locator('#risk-4').press('Enter');
  await saved(page, 'security:4');
  await page.locator('#measure-4-0').getByRole('button', { name: /^Make ticket/ }).press('Enter');
  await expect(page.locator('#measure-4-0')).toContainText('Asked');
  await expect(page.locator('#measure-4-0').getByRole('link', { name: /^Issue #/ })).toBeVisible();
  await expect(page.locator('#measure-4-0')).toBeFocused();
});

test('the keyboard alone opens a list of the baselines and follows a gap to its attack, also when the filter hides it', async ({ page }) => {
  await page.goto('/#/demo/security');
  await expect(page.locator('.facts')).toContainText('5 gaps, 29 not looked at');
  await page.locator('.facts [data-goto="security-baselines"]').press('Enter');
  await expect(page.locator('#security-baselines')).toBeFocused();
  const list = page.locator('[data-fold-id="security:baseline-0"]');
  await list.locator('summary').first().press('Enter');
  await saved(page, 'security:baseline-0');
  await expect(list.getByRole('link', { name: 'A07 Authentication Failures' })).toHaveAttribute('target', '_blank');
  await drawAgain(page);
  await expect(list).toHaveAttribute('open', '');
  const gap = page.locator('.gaps').getByRole('button', { name: 'Risk 4' });
  await gap.press('Enter');
  await expect(page.locator('#risk-4')).toBeFocused();
  await expect(page.locator('#measure-4-0')).toBeVisible();
  // An attack that the filter leaves out is brought back.
  await page.locator('#show-risks-high').press('Enter');
  await expect(page.locator('#risk-2')).toHaveCount(0);
  // What is covered is folded, with its risk behind it.
  await list.locator('[data-fold-id="security:baseline-0:cov"] > summary').press('Enter');
  await list.getByRole('button', { name: 'Risk 2' }).press('Enter');
  await expect(page.locator('#risk-2')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the baseline of 168 items reads closed and open with the keyboard alone, and nothing falls off the page', async ({ page }) => {
  const fits = () => page.evaluate(() => {
    const block = document.querySelector('#security-baselines');
    return document.documentElement.scrollWidth <= window.innerWidth && [...block.querySelectorAll('*')].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 1);
  });
  await page.goto('/#/demo/security');
  const long = page.locator('[data-fold-id="security:baseline-4"]');
  const line = long.locator('> summary');
  await expect(line).toContainText('168 items');
  await expect(line.locator('.sq .q')).toHaveCount(168);
  await expect(line).toContainText(/3 gaps\s*20 partly\s*25 not looked at\s*46 covered\s*65 arranged elsewhere\s*9 do not apply/);
  expect(await fits()).toBe(true);
  await line.press('Enter');
  const groups = long.locator('.g > summary');
  await expect(groups).toHaveCount(4);
  await groups.first().press('Enter');
  const group = long.locator('.g').first();
  await expect(group.locator('.r > li').first()).toContainText('Gap');
  await group.locator('> .g-in > .sub > summary').filter({ hasText: 'Arranged elsewhere' }).press('Enter');
  const place = group.locator('.sub .sub > summary').filter({ hasText: 'Contract with the hosting party' });
  // The demo counts this end from the day it is run.
  await expect(place).toContainText(`until ${day(termDue(localDay(Date.now()), 7))}`);
  await place.press('Enter');
  await expect(group.locator('.sub .sub .r > li').filter({ visible: true }).first()).toContainText('Checked 28 Aug 2026');
  expect(await fits()).toBe(true);
  await expect(page.locator('.gaps > li').last()).toContainText('For the organisation, not for the software');
});

test('what changed since the comparison before reads beside a baseline and opens with the keyboard alone', async ({ page }) => {
  const fits = () => page.evaluate(() => {
    const block = document.querySelector('#security-baselines');
    return document.documentElement.scrollWidth <= window.innerWidth && [...block.querySelectorAll('*')].every((e) => e.closest('.visually-hidden') || e.getBoundingClientRect().right <= window.innerWidth + 1);
  });
  await page.goto('/#/demo/security');
  const long = page.locator('[data-fold-id="security:baseline-4"]');
  const line = long.locator('> summary');
  await expect(line.locator('.tr')).toContainText('Since 4 May 2026');
  await expect(line.locator('.tr')).toContainText('went forward');
  await expect(page.locator('[data-fold-id="security:baseline-1"] > summary .tr')).toContainText('No trend yet');
  expect(await fits()).toBe(true);
  await line.press('Enter');
  const changed = long.locator('[data-fold-id="security:baseline-4:changed"]');
  await changed.locator('> summary').press('Enter');
  await expect(changed.locator('h4').first()).toContainText('Went back');
  await expect(changed.locator('.before > li').last()).toContainText('The first comparison');
  await saved(page, 'security:baseline-4:changed');
  await drawAgain(page);
  await expect(changed).toHaveAttribute('open', '');
  expect(await fits()).toBe(true);
});
