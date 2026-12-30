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
  // A read can still be running, so it is waited for. Nothing else is routed where this is used.
  await page.unrouteAll({ behavior: 'wait' });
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
  await press(page, page.locator('#minor-summary'));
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

test('a minor finding and a note are reached, ticked and typed, and stay when the panel is drawn again or after Cancel', async ({ page }) => {
  await page.goto('/#/demo/board/12');
  const minor = page.locator('details[data-key="minor"]');
  await expect(minor).not.toHaveAttribute('open', '');
  await press(page, page.locator('#minor-summary'));
  await page.locator('#pick-2').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#minor-ticked')).toHaveText(', 1 ticked');
  await press(page, page.locator('#note-summary'));
  await page.keyboard.press('Tab');
  await page.keyboard.type('One more thing');
  const note = page.locator('#fix-note');
  await expect(note).toBeFocused();
  await drawAgain(page, '12', 'Gift cards, with a note');
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('One more thing');
  await expect(page.locator('#pick-2')).toBeChecked();
  await expect(minor).toHaveAttribute('open', '');
  await page.keyboard.press('Tab');
  await expect(page.locator('#fix')).toBeFocused();

  // The question before a merge and "Cancel" draw the choices anew: the folds with something in them are open.
  await press(page, page.locator('#approve'));
  await press(page, page.getByRole('button', { name: 'Cancel' }));
  await expect(minor).toHaveAttribute('open', '');
  await expect(page.locator('details[data-key="note"]')).toHaveAttribute('open', '');
  await expect(page.locator('#pick-2')).toBeChecked();
  await expect(note).toHaveValue('One more thing');
});

test('the choice of a review with one important point stands in the first screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'wide', 'The ticket asks this of a window of 1280 by 800.');
  await page.goto('/#/demo/board/12');
  for (const locator of [page.getByRole('heading', { name: 'What it is about' }), page.locator('.verdict-line'), page.locator('.picks.choose'), page.locator('#fix'), page.locator('#approve')]) await expect(locator).toBeInViewport({ ratio: 1 });
});

test('after "Fix selected" the panel keeps its form, and after "Withdraw" the points are back, each time with the keyboard on "Your decision"', async ({ page }, info) => {
  // One size after the other: the demo server keeps a request until it is withdrawn. No test merges DEMO-4: its checks run and it conflicts.
  test.skip(info.project.name !== 'wide', 'Both widths are walked here.');
  // DEMO-4 is advised to wait for DEMO-3 until another test has merged that one on the shared demo server, and advised to
  // wait its tag is grey (D206). This test is about the form and the keyboard, so it reads the demo without the advice.
  await page.route('**/api/projects/demo', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.cards.find((c) => c.pr?.number === 424).advisedWait;
    await route.fulfill({ response, json });
  });
  await page.goto('/#/demo/board/4');
  const heading = page.getByRole('heading', { name: 'Your decision' });
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await press(page, page.locator('#fix'));
    await expect(heading).toBeFocused();
    await expect(page.getByText('You asked for a fix')).toBeVisible();
    await expect(page.locator('.panel-head .tag[class*="state-"]')).toHaveText('Building');
    await expect(page.locator('#approve')).toBeDisabled();
    await expect(page.locator('#approve')).toHaveAccessibleDescription(/A fix was asked for on this commit\. Withdraw the fix request first\./);
    await press(page, page.locator('#withdraw'));
    await expect(heading).toBeFocused();
    await expect(page.locator('#fix')).toBeVisible();
    await expect(page.locator('.panel-head .tag[class*="state-"]')).toHaveText('Your review');
    expect(await page.evaluate(() => { const p = document.getElementById('panel'); return p.scrollWidth - p.clientWidth; })).toBe(0);
  }
});

test('the "N more" list of a brief stays open when the panel is drawn again', async ({ page }) => {
  let title = 'Returns';
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    const brief = data.briefs.find((b) => b.slug === 'returns');
    brief.body = brief.body.replace('## What it is\n\n', `## What it is\n\n${Array.from({ length: 10 }, (_, i) => `- Point ${i}`).join('\n')}\n`);
    data.cards.find((c) => c.id === 'brief-returns').name = title;
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/board/brief-returns');
  const rest = page.locator('#panel details[data-fold-id="home/returns-is"]');
  await press(page, rest.locator('summary'));
  await expect(rest).toHaveAttribute('open', '');
  title = 'Returns, drawn again';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#panel-title')).toHaveText(title);
  await expect(rest).toHaveAttribute('open', '');
});

test('after "My review is done" under Details, the line that says so is in view', async ({ page }) => {
  // Answered here, so the demo keeps no request that other tests would see.
  let said = null;
  await page.route('**/api/projects/demo/prs/426/reviewed', async (route) => {
    said = { kind: 'reviewed', status: 'new', headSha: route.request().postDataJSON().headSha, requestedAt: new Date().toISOString() };
    await route.fulfill({ json: { message: 'Noted.' } });
  });
  await page.route('**/api/projects/demo', async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    if (said) data.cards.find((c) => c.id === '12').fix = said;
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/#/demo/board/12');
  await press(page, page.locator('#details-summary'));
  await press(page, page.locator('#reviewed'));
  const line = page.locator('#reviewed-line');
  await expect(line).toBeFocused();
  await expect(line).toBeInViewport({ ratio: 1 });
});
