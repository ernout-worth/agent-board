// What the two files with the tests of Specs share. They go by what someone reads: roles, names and text.
import { readFileSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';

/** Every test ends with no error in the console, and with a browser that only asked this computer, on the demo's port. */
export const test = base.extend({
  quiet: [async ({ page, baseURL }, use) => {
    const errors = [];
    const elsewhere = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => !r.url().startsWith('data:') && new URL(r.url()).origin !== new URL(baseURL).origin && elsewhere.push(r.url()));
    await use();
    expect(errors, 'errors in the console').toEqual([]);
    expect(elsewhere, 'requests to somewhere else').toEqual([]);
  }, { auto: true }],
});

export const narrow = (page) => page.viewportSize().width <= 760;
export const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export const VIEWS = ['What is it made of?', 'What happens when?', 'What goes in and out?', 'Where does it run?', 'Where is the work?'];
export const [MADE, WHEN, IO, RUNS, WORK] = VIEWS;

/** The chosen view, under the switch. */
export const view = (page, name) => page.getByRole('region', { name, exact: true });
export const drawing = (page) => page.getByRole('group', { name: /^Drawing of / });
/** A block, or the name of a frame, in the drawing or the narrow list. */
export const block = (page, name) => drawing(page).getByRole('button', { name: new RegExp(`^${name}\\s*,`) });
/** The name of the part in the middle. */
export const middle = (page) => page.getByRole('region', { name: /^(What|Where) / }).getByRole('heading', { level: 2 });

const switchButton = (page, name) => page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name, exact: true });

/** The switch is buttons when there is room and a list when there is none. */
export async function choose(page, name) {
  if (narrow(page)) await page.getByRole('combobox', { name: 'View', exact: true }).selectOption({ label: name });
  else await switchButton(page, name).click();
  await expect(view(page, name)).toBeVisible();
}

/** Tab, and nothing else, until the keyboard is on `target`: what cannot be reached fails here. */
export async function tabTo(page, target) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 250; i++) {
    if (await target.evaluate((e) => e === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reaches ${target}`);
}

export async function enterOn(page, target) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** The view switch with only the keyboard. */
export async function keyboardView(page, name) {
  if (narrow(page)) {
    const list = page.getByRole('combobox', { name: 'View', exact: true });
    await tabTo(page, list);
    await list.selectOption({ label: name });
  } else await enterOn(page, switchButton(page, name));
  await expect(view(page, name)).toBeVisible();
}

/** Where every block stands in the drawing or the narrow list, as someone sees it. */
export const layout = (page) => drawing(page).getByRole('button').evaluateAll((all) => {
  const from = all[0].closest('[role="group"]').getBoundingClientRect();
  return all.map((e) => {
    const box = e.getBoundingClientRect();
    return `${e.querySelector('strong').textContent} ${Math.round(box.x - from.x)},${Math.round(box.y - from.y)}`;
  });
});

/**
 * Every block where it stood. Narrow, the thicker border of a mark is made up for in half pixels, which this screen
 * rounds: there a few pixels add up down the list. A line of text that wraps another way is far more than that.
 */
export async function stillThere(page, stood, message) {
  const at = (lines) => lines.map((line) => /^(.*) (-?\d+),(-?\d+)$/.exec(line).slice(1));
  const [now, then] = [at(await layout(page)), at(stood)];
  expect(now.map((a) => a[0]), message).toEqual(then.map((a) => a[0]));
  const room = narrow(page) ? 4 : 1;
  now.forEach(([name, x, y], i) => expect(Math.max(Math.abs(x - then[i][1]), Math.abs(y - then[i][2])), `${name} moved`).toBeLessThanOrEqual(room));
}

export const readMap = (name) => readFileSync(new URL(`../test/${name}`, import.meta.url), 'utf8');

/**
 * The demo's project with another map. `change(text)` is asked on every read, so a test can change the map while the
 * page is open, and then call `newData`.
 */
export const withMap = (page, change) => page.route('**/api/projects/demo', async (route) => {
  const response = await route.fetch();
  const data = await response.json();
  await route.fulfill({ response, json: { ...data, map: { ...data.map, text: change(data.map.text) } } });
});

export const newData = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** How far the colour of a text stands from what is behind it, as WCAG counts it. */
export const contrast = (locator) => locator.evaluate((element) => {
  const channels = (colour) => (colour.match(/[\d.]+/g) ?? []).map(Number);
  const light = (colour) => {
    const [r, g, b] = channels(colour).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let at = element;
  while (at.parentElement && (channels(getComputedStyle(at).backgroundColor)[3] ?? 1) === 0) at = at.parentElement;
  const [a, b] = [light(getComputedStyle(element).color), light(getComputedStyle(at).backgroundColor)];
  return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), behind: b };
});
