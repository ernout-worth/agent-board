// A test may end while a handler of `page.route` is still busy (AB-328). The answers here are held back on purpose until
// the test is done. Without what e2e/test.mjs does then, the test that comes next fails with what the handler threw.
import { expect, test } from './test.mjs';

const later = (ms) => new Promise((done) => setTimeout(done, ms));

const HELD = {
  'its answer is read': async (route, ended) => {
    const response = await route.fetch();
    await ended;
    await response.json();
    await route.fulfill({ response });
  },
  'the server is asked': async (route, ended) => {
    await ended;
    await route.fulfill({ response: await route.fetch() });
  },
};

for (const [when, held] of Object.entries(HELD)) {
  test(`a test that is done before ${when} does not fail`, async ({ page }) => {
    let asked;
    const there = new Promise((done) => (asked = done));
    await page.route('**/api/projects/demo', (route) => {
      asked();
      // Done a moment after the test: its page is closed by then.
      return held(route, new Promise((ended) => page.once('close', () => ended())).then(() => later(50)));
    });
    await page.goto('/#/demo/tests');
    await there;
  });

  // What the handler above throws shows up in whatever runs next.
  test(`and the test after the one before ${when} does not fail either`, async () => {
    await later(500);
  });
}

// The page gets its answer all the same, so only the mistake itself can fail this test.
test('a handler that makes a mistake while the test runs still fails it', async ({ page }) => {
  test.fail();
  await page.route('**/api/projects/demo', async (route) => {
    await route.continue();
    throw new Error('A mistake on purpose.');
  });
  await page.goto('/#/demo/tests');
  await expect(page.getByRole('heading', { name: 'What the tester saw' })).toBeVisible();
});
