// A ticket opens on top of Home and closes after a merge; then the next one opens (AB-98). The demo merges in memory only.
// Both widths share one demo and run at the same time, so they merge from opposite ends of the list.
import { expect, test } from '@playwright/test';

/** The page ends above the sentence, so no button, link or text is under it, and a tap on it reaches only itself. */
async function expectClear(page) {
  const found = await page.evaluate(() => {
    const line = document.getElementById('merged');
    const at = line.getBoundingClientRect();
    const view = document.body.getBoundingClientRect();
    const over = [...document.querySelectorAll('a[href], button, summary')].filter((el) => {
      const r = el.getBoundingClientRect();
      // Only the part inside the page's own box is seen.
      return r.width && r.left < at.right && r.right > at.left && Math.max(r.top, view.top) < Math.min(at.bottom, view.bottom) && Math.min(r.bottom, view.bottom) > at.top;
    }).map((el) => el.textContent.trim());
    return { over, room: at.top - view.bottom, inside: at.bottom <= innerHeight, hit: document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2) === line };
  });
  expect(found.over).toEqual([]);
  expect(found.room).toBeGreaterThanOrEqual(0);
  expect(found.inside).toBe(true);
  expect(found.hit).toBe(true);
}

test('on Home: open a ticket, merge it, and open the next one', async ({ page }, testInfo) => {
  await page.goto('/#/demo/home');
  const you = page.locator('.tiles .you');
  // DEMO-12 stays open: review-panel.e2e.mjs reads its panel in the same demo.
  const mergeable = you.locator('li.verdict:visible').filter({ has: page.locator('button:enabled', { hasText: 'Approve and merge' }) }).filter({ hasNot: page.locator('a[href="#/demo/home/12"]') });
  await expect(mergeable.first()).toBeVisible();
  const url = await mergeable[testInfo.project.name === 'wide' ? 'first' : 'last']().locator('a').first().getAttribute('href');
  const row = you.locator('li.verdict').filter({ has: page.locator(`a[href="${url}"]`) });
  const link = row.locator('a').first();
  expect(url).toMatch(/^#\/demo\/home\/.+/);

  // Open it with the keyboard, close it with Escape: the same row has the keyboard again, with Home still underneath.
  await link.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#view .home')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator(`#view a[href="${url}"]`).first()).toBeFocused();

  await row.getByRole('button', { name: 'Approve and merge' }).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await panel.getByRole('button', { name: 'Merge now' }).click();

  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/#\/demo\/home$/);
  await expect(page.locator('#merged')).toBeVisible();
  await expect(page.locator('#merged')).toHaveText(/^DEMO-\d+ was merged$/);
  await expect(you.locator(`a[href="${url}"]`)).toHaveCount(0);
  const next = you.locator('.rows > li > a:focus');
  await expect(next).toBeFocused();
  const nextUrl = await next.getAttribute('href');

  // The sentence has room of its own: it lies over nothing, where you are and at the end of Home, and no control with the keyboard is under it.
  const size = page.viewportSize();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: size.height });
    await expectClear(page);
    await page.evaluate(() => (document.body.scrollTop = document.body.scrollHeight));
    await expectClear(page);
    const hidden = await page.evaluate(() => {
      const strip = document.getElementById('merged').getBoundingClientRect();
      return [...document.querySelectorAll('#view :is(a[href], button:enabled, summary)')].filter((el) => {
        el.focus();
        return document.activeElement === el && el.getBoundingClientRect().bottom > strip.top;
      }).map((el) => el.textContent.trim());
    });
    expect(hidden, `focused under the sentence at ${width}`).toEqual([]);
  }
  await page.setViewportSize(size);
  await you.locator(`.rows > li > a[href="${nextUrl}"]`).focus();

  await page.keyboard.press('Enter');
  if (nextUrl.startsWith('#/demo/home/')) {
    await expect(panel).toBeVisible();
    await expect(page.locator('#merged')).toBeHidden();
  }
});

test('a merge on a Board that is scrolled down leaves the whole page in view', async ({ page }) => {
  // The demo is shared, so this merge is answered here: the board's own page runs, and the demo merges nothing.
  await page.route('**/merge', (route) => route.fulfill({ json: { message: 'Merged.' } }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/#/demo/board');
  // A bundle says its verdict once, under its cards.
  const card = page.locator('#view a.card, #view a.bundle-foot').filter({ hasText: 'Would merge' }).first();
  await expect(card).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // With a click, as a user does: going there by the address would put the page back at the top.
  await card.click();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator('#panel').getByRole('button', { name: 'Approve and merge' }).click();
  await page.locator('#panel').getByRole('button', { name: 'Merge now' }).click();
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('#merged')).toBeVisible();

  const at = await page.evaluate(() => ({ window: window.scrollY, top: document.body.getBoundingClientRect().top, body: document.body.scrollTop }));
  expect(at.window).toBe(0);
  expect(at.top).toBe(0);
  expect(at.body).toBeGreaterThan(0);
  await expectClear(page);
});

test('on Home: answer two choices after each other, and the next thing that waits is right there', async ({ page }) => {
  // The demo is shared by both widths, so the answers are given here: the board's own page runs, and the demo keeps its choices.
  const answered = new Set();
  await page.route(/\/api\/projects\/demo\/choices\/(\d+)\/answer$/, (route) => {
    answered.add(Number(route.request().url().match(/choices\/(\d+)/)[1]));
    return route.fulfill({ json: { message: 'The lead gets it.' } });
  });
  await page.route(/\/api\/projects\/demo$/, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    for (const c of data.choices) if (answered.has(c.n)) c.answer = { n: 1, choice: c.options[0].text, own: '', at: new Date().toISOString(), status: 'new' };
    return route.fulfill({ response, json: data });
  });
  // Without the cards' fade, which lies over the page for a moment and makes the test scroll on its own before a click.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/demo/home');
  const you = page.locator('.tiles .you');
  const open = you.locator('.rows > li.choice');
  await expect(open).toHaveCount(2);
  const heading = you.locator('h2').first();
  for (const left of [1, 0]) {
    const option = open.first().locator('[data-answer-choice]').first();
    await option.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await option.click();
    await expect(open).toHaveCount(left);
    // The keyboard is on the row that took its place (its link, when it is a ticket or a chat), and its start is on the screen.
    const next = you.locator('.rows > li').first();
    await expect.poll(() => next.evaluate((li) => li.contains(document.activeElement))).toBe(true);
    const at = await next.evaluate((li) => ({ top: li.getBoundingClientRect().top, height: innerHeight }));
    expect(at.top).toBeGreaterThan(-1); // a fraction of a pixel is what scrolling to it leaves
    expect(at.top).toBeLessThan(at.height);
    // The page has not gone down to where the answer stands now: it is where it was, or higher.
    expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(before);
    expect(await heading.evaluate((h) => h.getBoundingClientRect().top)).toBeLessThan(at.height);
    await expect(page.locator('#said')).toHaveText('The lead gets it.');
  }
});

test('on Home: approve a brief in its fold, and stay with the line that says so', async ({ page }) => {
  // The demo is shared, so the data is shaped and the approval is given here: the brief has no open question left, and its row is under
  // "Waiting for you" (the tickets in review would push it under "and more").
  let approvedAt = null;
  await page.route(/\/api\/projects\/demo\/briefs\/returns\/approve$/, (route) => {
    approvedAt = new Date().toISOString();
    return route.fulfill({ json: { message: 'The lead gets your approval.' } });
  });
  await page.route(/\/api\/projects\/demo$/, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.cards = data.cards.filter((c) => c.column !== 'review');
    const brief = data.briefs.find((b) => b.slug === 'returns');
    brief.body = brief.body.replace(/## Open questions[\s\S]*?(?=\n## )/, '');
    Object.assign(brief, { answers: [], approval: approvedAt ? { at: approvedAt, status: 'new' } : null });
    // The server works out whose turn it is from the same data, so the card changes with it.
    const card = data.cards.find((c) => c.id === 'brief-returns');
    card.turn = approvedAt ? { who: 'lead', line: 'approved, the architect has not started', since: approvedAt } : { who: 'you', line: 'ready for your approval', since: null };
    return route.fulfill({ response, json: data });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/demo/home');
  const row = page.locator('.tiles .you .rows > li').filter({ has: page.locator('[data-item="brief-returns"]') });
  await expect(row).toHaveCount(1);
  await page.locator('#approve-returns').click();
  await page.locator('#approve-returns-yes').click();
  await expect(row).toHaveCount(0);
  const line = page.locator('#approve-returns-said');
  await expect(line).toBeFocused();
  await expect(line).toBeInViewport({ ratio: 1 });
});
