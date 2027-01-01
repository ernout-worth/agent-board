// Epic: Rustige schermen, één stijl
// The "Click through" lines of AB-140 to AB-147 and AB-189, wide and 390 wide (playwright.config.mjs). The demo stands
// still, but other tests merge and answer in it: nothing here counts on a number or on a ticket that still waits.
import { expect, test } from './test.mjs';

let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
});
test.afterEach(() => expect(errors).toEqual([]));

const views = (page) => page.getByRole('navigation', { name: 'Views' });
const tab = (page) => views(page).locator('[aria-current]');
const screens = (page, name) => page.getByRole('navigation', { name: `Screens of ${name}` });
const column = (page, name) => page.locator(`section.cell[aria-label="${name}"]`);
const block = (page, title) => page.locator('.home section', { has: page.getByRole('heading', { level: 2, name: title }) });

/** Home with every row of "Waiting for you" shown. Gives that block. */
async function waiting(page) {
  await page.goto('/#/demo/home');
  const you = page.locator('.t.you');
  await expect(you).toBeVisible();
  const more = page.locator('#waiting-more');
  if ((await more.count()) && (await more.getAttribute('aria-expanded')) === 'false') await more.click();
  return you;
}

/** The keys of the tickets in a list, sorted, each once. */
const keys = async (locator) => [...new Set((await locator.allTextContents()).map((t) => t.split(' · ')[0]))].sort();

test('on Board amber shows only in "Your review" and on what waits for you, and every mark has words, light and dark', async ({ page }) => {
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/#/demo/board');
    // Not the first cell as it comes: the lane of the epic with priority is on top, and may have nothing in this column.
    await expect(column(page, 'Your review').filter({ visible: true }).first()).toBeVisible();
    // Everything painted in one of the two ambers: its text, its ground or its border.
    const { amber, stray, silent } = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      const colours = ['--amber', '--amber-bg'].map((v) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color));
      probe.remove();
      const painted = [...document.querySelectorAll('#view *')].filter((el) => {
        const s = getComputedStyle(el);
        const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        return colours.includes(s.backgroundColor) || (text && colours.includes(s.color))
          || ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s[`border${side}Width`]) && colours.includes(s[`border${side}Color`]));
      });
      // Outside the two columns, amber says in words that it is about you.
      const mine = (el) => el.closest('section.cell[aria-label="Your review"], .head-review')
        || /your review|waits for you|open question|your approval/i.test(el.textContent);
      return {
        amber: painted.length,
        stray: painted.filter((el) => !mine(el)).map((el) => el.outerHTML.slice(0, 200)),
        silent: [...document.querySelectorAll('#view .tag')].filter((t) => !t.textContent.trim()).length,
      };
    });
    expect(amber).toBeGreaterThan(0);
    expect(stray, colorScheme).toEqual([]);
    expect(silent, colorScheme).toBe(0);
    // A brief with another agent is not yours: no amber on it.
    for (const name of ['Gift wrapping', 'Stock alerts']) await expect(column(page, 'Brief').locator('li, .card').filter({ hasText: name }).locator('.tag.waits')).toHaveCount(0);
  }
});

test('Design system shows its rules as cards in groups', async ({ page }) => {
  await page.goto('/#/demo/design');
  for (const group of ['Actions', 'Look', 'Other']) await expect(page.locator('#view').getByRole('heading', { level: 2, name: group })).toBeVisible();
});

test('Context and Board have a second row, and Tickets and Stories show the same tickets', async ({ page }) => {
  await page.goto('/#/demo/home');
  await views(page).getByRole('link', { name: 'Context' }).click();
  await expect(screens(page, 'Context').getByRole('link')).toHaveText([/^Specs/, /^ADR/, /^Design system/, /^Security/]);
  await views(page).getByRole('link', { name: 'Board' }).click();
  await expect(screens(page, 'Board').getByRole('link')).toHaveText([/^Tickets/, /^Stories/]);
  await expect(page.locator('.lines').first()).toBeVisible();
  const onBoard = (await keys(page.locator('#view .board a.card .key, #view .board .lines .key'))).filter((k) => /^DEMO-\d+$/.test(k));
  expect(onBoard.length).toBeGreaterThan(0);
  await screens(page, 'Board').getByRole('link', { name: 'Stories' }).click();
  await expect(page.locator('ul.stories').first()).toBeVisible();
  const onStories = (await page.locator('ul.stories > li').allTextContents()).join(' ').match(/DEMO-\d+/g);
  expect([...new Set(onStories)].sort()).toEqual(onBoard);
});

// A screen that changes glides to its new form, and a quick next click skips that. Skipped on purpose here, so it does not
// depend on speed.
test('a glide that is skipped is no error', async ({ page }) => {
  await page.addInitScript(() => {
    const glide = document.startViewTransition.bind(document);
    window.skipped = 0;
    document.startViewTransition = (draw) => {
      const transition = glide(draw);
      transition.skipTransition();
      window.skipped += 1;
      return transition;
    };
  });
  // The board glides only when the data changed since it was last read: here it differs every time.
  let reads = 0;
  await page.route(/\/api\/projects\/demo(\?refresh)?$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), read: ++reads } });
  });
  await page.goto('/#/demo/board');
  await expect(column(page, 'Ready').first()).toBeVisible();
  await page.locator('#refresh').click();
  await expect.poll(() => page.evaluate(() => window.skipped)).toBeGreaterThan(0);
});

test('an old address of one ADR opens that document, under Context', async ({ page }) => {
  await page.goto('/#/demo/adr/0001-use-email-for-sign-in.md');
  await expect(page.locator('#view')).toContainText('There is no separate user name to remember.');
  await expect(tab(page)).toHaveText('Context');
  await expect(screens(page, 'Context').locator('[aria-current="page"]')).toContainText('ADR');
});

test('the small project has fewer tabs, and its Context has no second row', async ({ page }) => {
  await page.goto('/#/planner/home');
  await expect(views(page).getByRole('link')).toHaveText(['Home', 'Context', 'Board', 'Tests', 'Team']);
  await views(page).getByRole('link', { name: 'Context' }).click();
  await expect(tab(page)).toHaveText('Context');
  await expect(page.locator('#subtabs')).toBeHidden();
});

test('a brief with the designer or the architect says so on its card, and is not under "Waiting for you"', async ({ page }) => {
  await page.goto('/#/demo/board');
  const brief = column(page, 'Brief');
  await expect(brief.getByText('With the designer')).toHaveCount(1);
  await expect(brief.getByText('With the architect')).toHaveCount(1);
  const you = await waiting(page);
  await expect(you.locator('a[href="#/demo/home/brief-gift-cards"]').first()).toBeVisible();
  await expect(you.locator('a[href="#/demo/home/brief-gift-wrapping"], a[href="#/demo/home/brief-stock-alerts"]')).toHaveCount(0);
});

test('the number in the bar is the number of rows Overview lists', async ({ page }) => {
  await page.goto('/#/overview');
  const demo = page.locator('#view h2', { hasText: /^Demo/ });
  await expect(demo).toContainText(/\d+ waiting/);
  const withWaiting = page.locator('#view section.t', { has: page.locator('h2', { hasText: /\d+ waiting/ }) });
  // The bar counts every project. Read again when another test changed one in between.
  await expect(async () => {
    const [all] = /\d+/.exec(await page.locator('#projects a').first().innerText());
    const counts = (await withWaiting.locator('h2').allInnerTexts()).map((t) => Number(/(\d+) waiting/.exec(t)[1]));
    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(Number(all));
    expect(await withWaiting.locator(':scope > ul.rows > li').count()).toBe(Number(all));
  }).toPass();
});

test('ADR and Design system start with two sentences and show cards with a mark', async ({ page }) => {
  for (const screen of ['adr', 'design']) {
    await page.goto(`/#/demo/${screen}`);
    const intro = page.locator('.screen-head p').first();
    await expect(intro).toBeVisible();
    expect((await intro.innerText()).match(/[.!?](\s|$)/g)).toHaveLength(2);
    const cards = page.locator('li.rule');
    await expect(cards.first()).toBeVisible();
    for (const card of await cards.all()) await expect(card.locator('.tag:not(.part)').first(), screen).toHaveText(/\S/);
  }
});

test('the decision whose change waits for your merge says "Waits for you"', async ({ page }) => {
  await page.goto('/#/demo/adr');
  await expect(page.locator('li.rule', { hasText: 'Delivery days come from one calendar' })).toContainText('Waits for you');
});

test('Home: what waits, then the epics, then the team with who has the turn on every row, and nothing there to press', async ({ page }) => {
  await page.goto('/#/demo/home');
  await expect(page.locator('.home h2').nth(2)).toContainText('With the team');
  await expect(page.locator('.home h2').nth(0)).toHaveText('Waiting for you');
  await expect(page.locator('.home h2').nth(1)).toHaveText('How far each epic is');
  const team = block(page, /^With the team/);
  const rows = team.locator('.rows > li');
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) await expect(row.locator('.tag.turn')).toHaveText(/^With (the designer|the architect|a coder|the reviewer|the security specialist|the lead)$/);
  for (const role of ['the designer', 'the architect', 'a coder', 'the reviewer']) await expect(team.locator('.tag.turn', { hasText: `With ${role}` }).first(), role).toBeVisible();
  await expect(team.locator('button, input, textarea')).toHaveCount(0);
});

test('the last line of Home leads to Specs, with "What it is" at the top and the story folded', async ({ page }) => {
  await page.goto('/#/demo/home');
  await page.locator('.home > p:last-child a').click();
  await expect(page).toHaveURL(/#\/demo\/specs$/);
  await expect(page.locator('.v-top')).toContainText('What it is');
  const story = page.locator('.v-top details');
  await expect(story).not.toHaveAttribute('open');
  await story.locator('summary', { hasText: 'The story' }).click();
  await expect(story).toHaveAttribute('open');
});

test('a brief that waits for you starts with "Now", and its link brings you to the questions under their own heading', async ({ page }) => {
  await page.goto('/#/demo/home/brief-returns');
  const panel = page.locator('dialog[open]');
  const now = panel.locator('.brief-now');
  await expect(now).toContainText(/Now\s*Your turn: \d+ questions? about the brief/);
  await now.getByRole('button', { name: 'To the questions' }).click();
  await expect(panel.locator('#panel-open-returns')).toBeFocused();
  await expect(panel.locator('#panel-open-returns')).toHaveText(/^Questions about this brief/);
});

test('a brief whose tickets are being made says nothing waits, how far they are, and that no question is open on the text', async ({ page }) => {
  await page.goto('/#/demo/home');
  const brief = page.locator('.home > details.doc', { has: page.locator('summary', { hasText: 'Brief: Newsletter' }) });
  await brief.locator(':scope > summary').click();
  await expect(brief.locator('.brief-now')).toContainText('Nothing waits for you. 1 of 2 tickets of its plan are done');
  await expect(brief.locator('section', { hasText: 'Questions about this brief' })).toContainText('None open. This is only about the text of the brief.');
});

/** Opens "How the work flows" at the foot of Home. */
async function picture(page, project = 'demo') {
  await page.goto(`/#/${project}/home`);
  const fold = page.locator('details.cy-fold');
  await expect(fold).toBeVisible();
  // The page remembers that it stood open.
  if ((await fold.getAttribute('open')) === null) await fold.locator('summary').click();
  await expect(fold.locator('.cy')).toBeVisible();
  return fold.locator('.cy');
}

test('the picture at the foot of Home opens, and every link in it goes to its tab', async ({ page }) => {
  const TABS = { feedback: 'Input', board: 'Board', tests: 'Tests & releases', releases: 'Tests & releases', designs: 'Designs', specs: 'Context' };
  const links = await (await picture(page)).locator('a').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  expect([...new Set(links)].sort()).toEqual(Object.keys(TABS).map((id) => `#/demo/${id}`).sort());
  for (let i = 0; i < links.length; i++) {
    await (await picture(page)).locator('a').nth(i).click();
    await expect(tab(page)).toHaveText(TABS[links[i].split('/').pop()]);
  }
});

test('"Reviews" in the picture opens Board on "Your review" only', async ({ page }) => {
  await (await picture(page)).getByRole('link', { name: 'Reviews' }).click();
  await expect(tab(page)).toHaveText('Board');
  await expect(page.locator('.filter-line')).toContainText('Only the column Your review');
});

test('the small project has a shorter cycle, with nothing empty in it', async ({ page }) => {
  const cycle = await picture(page, 'planner');
  // No Input, Releases or Designs: it has none of those screens. Every project has Tests.
  await expect(cycle.locator('a')).toHaveText(['Board', 'Tests', 'Context', 'Reviews']);
  for (const part of await cycle.locator('.cy-st').all()) await expect(part).toHaveText(/\S/);
  await expect(cycle.locator('.cy-a-input')).toHaveCount(0);
  await expect(cycle.locator('.cy-grp h4')).toHaveText(['Tests']);
});

test('"Needs you" shows the tickets that stand under "Waiting for you" on Home', async ({ page }) => {
  // Read together and again when they differ: another test may merge a ticket in between.
  await expect(async () => {
    const you = await waiting(page);
    // Not what is folded away as better merged later: Board does not count that either.
    const home = await keys(you.locator(':scope > ul.rows > li > a .key'));
    await page.goto('/#/demo/board');
    await page.getByRole('button', { name: /^Needs you/ }).click();
    await expect(page.getByRole('button', { name: /^Needs you/ })).toHaveAttribute('aria-pressed', 'true');
    const board = await keys(page.locator('#view a.card.slim .key, #view .lines a .key').filter({ hasText: /^DEMO-/ }));
    expect(board.length).toBeGreaterThan(0);
    expect(board).toEqual(home);
  }).toPass();
});

test('a column heading shows that column only, says so in one line, and the cross brings all back', async ({ page }) => {
  await page.goto('/#/demo/board');
  await page.locator('#column-ready').click();
  await expect(page.locator('.filter-line')).toContainText('Only the column Ready');
  await expect(column(page, 'Ready').first()).toBeVisible();
  await expect(page.locator('section.cell:not([aria-label="Ready"])')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show all columns' }).click();
  await expect(page.locator('.filter-line')).toHaveCount(0);
  await expect(column(page, 'Done').first()).toBeVisible();
});

test('Done lists the last two days, and the rest opens with a click', async ({ page }) => {
  await page.goto('/#/demo/board');
  await expect(page.locator('.head-done .hint')).toHaveText(/\d+ from the last 2 days are listed/);
  const older = column(page, 'Done').locator('details.more').first();
  const hidden = older.locator('li').first();
  await expect(older.locator('summary')).toHaveText(/\d+ older/);
  await expect(hidden).toBeHidden();
  await older.locator('summary').click();
  await expect(hidden).toBeVisible();
});

test('Board opens compact: every column has its number, and a ticket is one line, except in "Your review"', async ({ page }) => {
  await page.goto('/#/demo/board');
  await expect(page.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['brief', 'ready', 'building', 'prereview', 'review', 'done']) await expect(page.locator(`#column-${id} .count`)).toHaveText(/\d+/);
  for (const name of ['Ready', 'Building', 'Done']) {
    await expect(column(page, name).locator('.lines li').filter({ visible: true }).first()).toBeVisible();
    await expect(column(page, name).locator('a.card')).toHaveCount(0);
  }
  // There the verdict is what you came for: short cards.
  await expect(column(page, 'Your review').locator('a.card:not(.slim)')).toHaveCount(0);
});

test('a closed epic with a ticket in "Your review" still says on its heading that something waits', async ({ page }) => {
  await page.goto('/#/demo/board');
  const lane = page.locator('.lane').filter({ has: page.locator('section.cell[aria-label="Your review"] .card') }).first();
  await lane.locator(':scope > details > summary').click();
  await expect(lane.locator('section.cell').first()).toBeHidden();
  await expect(lane.locator('.keep')).toContainText('Waits for you');
});

test('"Cards" shows the full board, and is still chosen after a refresh', async ({ page }) => {
  await page.goto('/#/demo/board');
  const cards = page.getByRole('button', { name: 'Cards' });
  await cards.click();
  await expect(page.locator('.lines')).toHaveCount(0);
  await expect(column(page, 'Ready').locator('a.card').first()).toBeVisible();
  await page.reload();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lines')).toHaveCount(0);
});
