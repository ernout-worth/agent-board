// You stay where you are when the page is drawn again (AB-251). The screens come from the table of tabs, so a new
// screen is walked by itself. Both widths: playwright.config.mjs runs this file wide and at 390.
import { expect, test } from '@playwright/test';
import { TABS } from '../public/tabs.js';

const SCREENS = TABS.flatMap((tab) => tab.screens);

/** Screens of the table that no project has yet: the server gives nothing for them. */
const NOT_GIVEN = ['tests'];

/** The demo project that has this screen. */
async function projectWith(request, screen) {
  for (const { id } of await (await request.get('/api/projects')).json()) {
    if (screen.has(await (await request.get(`/api/projects/${id}`)).json())) return id;
  }
  throw new Error(`no project of the demo has the screen ${screen.id}: give one of them something for it (test/demo.mjs)`);
}

/** The screen is drawn and nothing of it is still on its way. */
async function open(page, address) {
  await page.goto(address);
  await expect(page.locator('#view > *').first()).toBeVisible();
  await expect(page.locator('#view > .empty', { hasText: 'Reading the board' })).toHaveCount(0);
  // The overview is read after the project, and its number draws the page once more.
  await expect(page.locator('#projects .bar-count')).toBeVisible();
}

/** Draws the screen again, although nothing changed. */
const redraw = (page) => page.evaluate(async () => (await import('/shared.js')).hooks.redraw());

const state = (page) => page.evaluate(() => {
  const el = document.activeElement;
  // The control by its opening tag: what stands in a field is in `value`.
  return { control: el.cloneNode(false).outerHTML, caret: el.selectionStart == null ? null : [el.selectionStart, el.selectionEnd], value: el.value, y: scrollY, old: Boolean(el.old) };
});

/** Draws again, and everything is as it was, on a control that is new. */
async function staysThrough(page) {
  await page.evaluate(() => (document.activeElement.old = true));
  const before = await state(page);
  expect(before.old).toBe(true);
  await redraw(page);
  expect(await state(page)).toEqual({ ...before, old: false });
}

const scrollToTop = (page) => page.evaluate(() => scrollTo(0, 0));

for (const screen of [...SCREENS, { id: 'overview' }]) {
  test(`${screen.id}: a redraw keeps the scroll place, the control and the half typed text`, async ({ page, request }) => {
    test.skip(NOT_GIVEN.includes(screen.id), 'no project has this screen yet');
    await open(page, screen.id === 'overview' ? '/#/overview' : `/#/${await projectWith(request, screen)}/${screen.id}`);
    // The last control of the screen that can be seen: far down, so there is something to scroll away from.
    const control = page.locator('#view :is(a[href], button:enabled, summary):visible').last();
    await control.evaluate((el) => el.focus({ preventScroll: true }));
    await expect(control).toBeFocused();
    await scrollToTop(page);
    await staysThrough(page);
    await page.evaluate(() => scrollTo(0, 200));
    await staysThrough(page);

    const field = page.locator('#view :is(textarea, input[type="text"], input[type="search"], input:not([type])):visible').first();
    if (!(await field.count())) return;
    await field.fill('Half an answer');
    await field.evaluate((el) => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(4, 8);
    });
    await scrollToTop(page);
    await staysThrough(page);
  });
}

test('the panel of a ticket keeps its scroll place and the control when it is drawn again', async ({ page }) => {
  await open(page, '/#/demo/board');
  await page.locator('#view a.card').first().click();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  const control = panel.locator(':is(a[href], button:enabled, summary):visible').last();
  await control.evaluate((el) => el.focus({ preventScroll: true }));
  await panel.evaluate((el) => (el.scrollTop = 60));
  const at = () => panel.evaluate((el) => ({ top: el.scrollTop, control: document.activeElement.outerHTML }));
  const before = await at();
  // Other data for this ticket, so the panel is written again.
  await page.evaluate(async () => {
    const { hooks, state: s } = await import('/shared.js');
    const card = s.data.cards.find((c) => c.id === location.hash.split('/').pop());
    card.name += ' again';
    document.activeElement.old = true;
    hooks.render();
  });
  await expect(panel.locator('#panel-title')).toContainText(' again');
  expect(await at()).toEqual(before);
});

test('Back after a merge brings you to the row you opened', async ({ page }) => {
  // The demo is shared, so this merge is answered here and the row stays.
  await page.route('**/merge', (route) => route.fulfill({ json: { message: 'Merged.' } }));
  await open(page, '/#/demo/home');
  const button = page.locator('.tiles .you button[data-home-merge]:enabled:visible').last();
  const url = await button.locator('xpath=ancestor::li[1]').locator('a').first().getAttribute('href');
  await button.click();
  await page.locator('#panel').getByRole('button', { name: 'Merge now' }).click();
  await expect(page.locator('#panel')).toBeHidden();
  await scrollToTop(page);
  await page.evaluate(() => (document.body.scrollTop = 0));
  await page.locator('#tabs a').first().focus();
  await page.goBack();
  const row = page.locator(`.tiles .you li:has(> a[href="${url}"])`);
  await expect(row.locator(':focus')).toHaveCount(1);
  await expect(row).toBeInViewport();
});

test('"Show all parts" under the drawing leaves the page where it is', async ({ page }) => {
  await open(page, '/#/demo/specs?view=io&part=checkout');
  const button = page.locator('.part-on button');
  await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  await button.click();
  await expect(page.locator('.part-on')).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test('half an answer does not pull the page back while you read something else', async ({ page }) => {
  for (const address of ['/#/demo/specs?view=io', '/#/demo/home']) {
    await open(page, address);
    const field = page.locator('#view textarea:visible').last();
    await expect(field).toBeVisible();
    await field.fill('Half an answer');
    await scrollToTop(page);
    await redraw(page);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Half an answer');
  }
});

test('another screen does not take the keyboard to a heading of its own', async ({ page }) => {
  await open(page, '/#/demo/home');
  await page.locator('.tiles .you .rows > li > a:visible').first().evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => (location.hash = '#/demo/stories'));
  await expect(page.locator('#view .home')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement.tagName)).toBe('BODY');
});

test('a row of tabs that is written again keeps the keyboard', async ({ page }) => {
  await open(page, '/#/demo/home');
  const last = page.locator('#projects a').last();
  const href = await last.getAttribute('href');
  await last.focus();
  await page.evaluate(async () => {
    const { hooks, state: s } = await import('/shared.js');
    s.projects[0].name += ' again';
    hooks.render();
  });
  await expect(page.locator('#projects')).toContainText(' again');
  await expect(page.locator(`#projects a[href="${href}"]`)).toBeFocused();
});

test('a link that leaves with its design gives the keyboard to the title of the design that opens', async ({ page }) => {
  await open(page, '/#/demo/designs');
  // A design that says what it replaces, where the one it replaces says nothing of the kind.
  const addresses = await page.locator('#view a[id^="design-row-"]').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  const link = page.locator('#design-replaces');
  for (const address of addresses) {
    await page.goto(`/${address}`);
    await expect(page.locator('#design-title')).toBeVisible();
    if (await link.isVisible()) break;
  }
  const title = await link.textContent();
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#design-title')).toHaveText(title);
  await expect(link).toHaveCount(0);
  await expect(page.locator('#design-title')).toBeFocused();
});

test('another ticket in the panel starts at its top', async ({ page }) => {
  await open(page, '/#/demo/board');
  const addresses = await page.locator('#view a.card').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  const panel = page.locator('#panel');
  const show = async (address) => {
    await page.evaluate((hash) => (location.hash = hash), address);
    await expect(panel).toBeVisible();
    return panel.evaluate((el) => el.scrollHeight - el.clientHeight);
  };
  await page.setViewportSize({ width: page.viewportSize().width, height: 300 });
  expect(await show(addresses[0])).toBeGreaterThan(40);
  await panel.evaluate((el) => (el.scrollTop = 40));
  const title = await panel.locator('#panel-title').textContent();
  expect(await show(addresses[1])).toBeGreaterThan(40);
  await expect(panel.locator('#panel-title')).not.toHaveText(title);
  expect(await panel.evaluate((el) => el.scrollTop)).toBe(0);
});
