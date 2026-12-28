// The panel of a review in a real browser, with the keyboard only: its folds, and what stays when it is drawn again.
import { expect, test } from '@playwright/test';

/** The next read of the project says something else about the card, and the page reads it at once: the panel is drawn again. */
async function drawAgain(page, id, name) {
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    data.cards.find((c) => c.id === id).name = name;
    await route.fulfill({ response: res, json: data });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#panel-title')).toHaveText(name);
  await page.unroute('**/api/projects/demo');
}

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};

test('both folds open and close, and stay as they were with the focus when the panel is drawn again', async ({ page }) => {
  await page.goto('/#/demo/board/12');
  const details = page.locator('details[data-key="details"]');
  const notes = page.locator('details[data-key="agent"]');
  await expect(details).not.toHaveAttribute('open', '');
  await press(page, page.locator('#details-summary'));
  await press(page, page.locator('#agent-summary'));
  await press(page, page.locator('#agent-summary'));
  await expect(details).toHaveAttribute('open', '');
  await expect(notes).not.toHaveAttribute('open', '');

  // A solved point under Details, and the explanation of a point to choose.
  await press(page, page.locator('#finding-f4'));
  await press(page, page.locator('#explain-f0'));
  const box = page.locator('#pick-1');
  await box.focus();
  await page.keyboard.press('Space');
  await page.locator('#details-summary').focus();
  await drawAgain(page, '12', 'Gift cards, drawn again');
  await expect(page.locator('#details-summary')).toBeFocused();
  await expect(details).toHaveAttribute('open', '');
  await expect(notes).not.toHaveAttribute('open', '');
  await expect(page.locator('details[data-key="f4"]')).toHaveAttribute('open', '');
  await expect(page.locator('details[data-key="explain-f0"]')).toHaveAttribute('open', '');
  await expect(box).toBeChecked();

  // Copy under Notes keeps the focus too.
  await press(page, page.locator('#agent-summary'));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await press(page, page.locator('#copy-f0'));
  await expect(page.locator('#copy-f0')).toHaveText('Copied');
  await drawAgain(page, '12', 'Gift cards, once more');
  await expect(page.locator('#copy-f0')).toBeFocused();

  expect(await page.evaluate(() => { const p = document.getElementById('panel'); return p.scrollWidth - p.clientWidth; })).toBe(0);
});

test('the word Details in "No summary yet" opens that fold and takes the keyboard there', async ({ page }) => {
  await page.goto('/#/demo/board/4');
  await press(page, page.getByRole('button', { name: 'Details', exact: true }));
  await expect(page.locator('details[data-key="details"]')).toHaveAttribute('open', '');
  await expect(page.locator('#details-summary')).toBeFocused();
});
