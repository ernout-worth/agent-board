// Epic: Hoe draait het team
// The tab Team in the demo, wide and 390 wide (AB-135): what the epic's "Click through" lines ask and team.e2e.mjs and
// team-numbers.e2e.mjs do not walk through yet. Opening agents and tickets, Per plan and the line of Home stand there.
import { expect, test } from './test.mjs';

const press = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press('Enter');
};

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Whatever a test below does, the console stays free of errors.
let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
});
test.afterEach(() => expect(errors).toEqual([]));

test('every screen of Team, with all its rows open, has no error and nothing falls off sideways', async ({ page }) => {
  const screens = [['demo/team', 'Now'], ['lantern/team', 'What goes wrong'], ['library/team', 'Nothing to show yet'],
    ['lantern/plans', 'Order mails'], ['lantern/plans?plan=shop-on-a-phone', 'Shop on a phone'],
    ['lantern/home', 'Work waits longer than before'], ['demo/home', 'Waiting for you']];
  for (const [at, says] of screens) {
    await page.goto(`/#/${at}`);
    await expect(page.locator('#view').getByText(says).first(), at).toBeVisible();
    // With the keyboard, one row after the other. A row in a row shows once the outer one is open.
    const folds = page.locator('#view details:not([open]) > summary:visible');
    for (let i = 0; i < 40 && (await folds.count()); i++) await press(page, folds.first());
    await expect(folds, at).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(await sideways(page), at).toBe(0);
  }
});

test('"Now" says who is at work, who waits and who is quiet', async ({ page }) => {
  await page.goto('/#/demo/team');
  await expect(page.locator('#view')).toContainText('4 agents at work, 1 waits to test, 1 waits for you, 4 are quiet');
  const agent = (name) => page.getByRole('listitem').filter({ hasText: name }).last();
  await expect(agent('Planning the next release with the lead')).toContainText('Lead Waits for you');
  await expect(agent('DEMO-2 · Sign-in page')).toContainText('Coder At work');
  await expect(agent('Review of PR #431')).toContainText('Reviewer Quiet');
});

test('each line of "Next to the 14 days before" goes to its block', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const lines = page.getByRole('link', { name: /^(Waiting|Merge conflicts|Repair rounds|Findings in reviews|Bugs found) / });
  const blocks = [['Waiting', '#team-waiting', 'What work waits on'], ['Merge conflicts', '#team-conflicts', 'Merge conflicts'],
    ['Repair rounds', '#team-rounds', 'Repair rounds'], ['Findings in reviews', '#team-findings', 'Findings in reviews'],
    ['Bugs found', '#team-bugs', 'Bugs found']];
  await expect(lines).toHaveCount(blocks.length);
  for (const [name, block, says] of blocks) {
    await press(page, lines.filter({ hasText: name }));
    await expect(page.locator(block)).toBeFocused();
    await expect(page.locator(block)).toBeInViewport();
    await expect(page.locator(block)).toContainText(says);
    await expect(page).toHaveURL(/#\/lantern\/team$/);
  }
});

test('the numbers of the 14 days say what the click-through reads', async ({ page }) => {
  await page.goto('/#/lantern/team');
  const view = page.locator('#view');
  await expect(view).toContainText('Work waits longer than before, most of all for you. More tickets had a merge conflict. Fewer tickets had to go back to the coder.');
  await expect(view).toContainText('3 tickets went back to the coder after a review. 1 ticket had no review and is not counted. Before: 10 of 19.');
  // Where the tokens go: which step took the most, and the lead apart.
  await expect(view).toContainText('Per step: building takes the most');
  await expect(view).toContainText('Not under a step');
  // Waiting on you: the longest first.
  const you = page.getByRole('group').filter({ hasText: /^You 36 days/ });
  await press(page, you.locator('summary'));
  const days = (await you.getByRole('listitem').allInnerTexts()).map((text) => Number(/(\d+) days?/.exec(text)?.[1]));
  expect(days).toEqual([3, 3, 3, 3, 3]);
  await expect(you).toContainText('And 16 tickets that waited between 4 hours and 2 days');
  // Each bug: when it was found and by whom.
  const bugs = page.getByRole('group').filter({ hasText: /^Bugs found/ });
  await press(page, bugs.locator('summary'));
  await expect(bugs.getByRole('listitem')).toHaveText([/reported \d+ \w+, by you$/, /found \d+ \w+, by the tester$/, /reported \d+ \w+$/]);
});

test('where there is too little to say, Team says so and why', async ({ page }) => {
  await page.goto('/#/demo/team');
  const view = page.locator('#view');
  await expect(view).toContainText('Too few tickets to say if it goes better or worse.');
  await expect(view).toContainText('From 10 finished tickets in both periods, the board compares them.');
  await expect(view).toContainText(/Not measured\s+The board keeps these times, and no finished ticket of these 14 days was followed from Ready on\./);
});
