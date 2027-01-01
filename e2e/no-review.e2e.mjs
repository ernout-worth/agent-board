// A pull request nobody reviewed (AB-346): the card says so and shows the change, and the user merges it there. The demo
// merges in memory only. Both widths share one demo and run at the same time, so each has a pull request of its own.
import { expect, test } from './test.mjs';

const CARDS = {
  wide: { ticket: '92', name: 'DEMO-92', why: 'Only the opening hours change', line: '+Saturday: 10:00 to 13:00' },
  narrow: { ticket: '89', name: 'DEMO-89', why: 'One word was spelled wrong', line: '+We deliver on weekdays.' },
};

test('read a change nobody reviewed and merge it', async ({ page }, testInfo) => {
  const { ticket, name, why, line } = CARDS[testInfo.project.name];
  const asked = [];
  page.on('request', (r) => { if (r.url().endsWith('/change')) asked.push(r.url()); });
  const panel = page.locator('#panel');
  const button = panel.getByRole('button', { name: 'Merge without a review' });

  await page.goto('/#/demo/board');
  // The board is read, and its card stands on it: nothing of a change is asked for that.
  await expect(page.locator(`a[href="#/demo/board/${ticket}"]`).first()).toBeAttached();
  expect(asked).toEqual([]);
  await expect(page.locator(`a.card[href="#/demo/board/${ticket}"]`).first().getByText('Nobody reviewed this')).toBeAttached();

  // A change that can't be shown: a link to GitHub, and nothing to merge with.
  await page.route('**/change', (route) => route.fulfill({ json: { headSha: 'unknown', files: null } }));
  await page.goto(`/#/demo/board/${ticket}`);
  await expect(panel.getByRole('link', { name: 'Read it on GitHub' })).toBeVisible();
  await expect(button).toHaveCount(0);
  await page.unroute('**/change');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();

  // Opened again, it is asked again.
  await page.goto(`/#/demo/board/${ticket}`);
  await expect(panel.getByText('Nobody reviewed this.')).toBeVisible();
  await expect(panel.getByText(why)).toBeVisible();
  await expect(panel.locator('pre.change .added').filter({ hasText: line })).toBeVisible();
  await expect(panel.getByText(/Would (not )?merge/)).toHaveCount(0);
  expect(asked).toHaveLength(2);
  // Nothing of the change pushes the panel wider than the screen.
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await button.click();
  await panel.getByRole('button', { name: 'Merge now' }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator('#merged')).toContainText(`${name} was merged`);
  await page.goto(`/#/demo/board/${ticket}`);
  await expect(panel.getByText('Merged without a review.')).toBeVisible();
});
