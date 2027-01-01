// The screen Tests (AB-68): the reports of the tester, the route that gives their screenshots and docs/testing.md. Invented data only.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readTests, testShot, testsOfPage } from '../src/test-reports.mjs';
import { board } from './board-on-fake.mjs';
import { removeTempDir } from './temp-dir.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { testsHtml } = await import('../public/tests.js');
const { tabsOf } = await import('../public/tabs.js');

const d = { id: 'p', name: 'Lemon Shop', repo: 'o/r', briefs: [{ slug: 'gifts', name: 'Gift wrapping' }] };
const ui = { ago: (at) => `ago(${at.slice(0, 10)})`, folds: {} };
const PNG = Buffer.from('invented picture');
const report = (over = {}) => ({ brief: 'gifts', createdAt: '2027-03-06T10:00:00Z', commit: 'a'.repeat(40), model: 'Sonnet', browser: 'Chrome', summary: 'Invented summary.', note: 'Invented: paying was not tried.', runs: [{ command: 'npm test', passed: 3, failed: 1 }], checked: ['Invented thing that works'], findings: [], ...over });
const finding = (kind, title, over = {}) => ({ kind, status: 'open', title, plain: 'Invented.', why: 'Invented.', ...over });
const POINTS = [finding('question', 'Q point'), finding('improvement', 'I point'), finding('bug', 'B point', { sure: false }), finding('bug', 'S point', { sure: true, steps: ['Invented step'], expected: 'E', seen: 'S', width: 390, evidence: { screenshot: 'shots/a b.png' } })];
const page = (reports, over = {}) => testsOfPage({ project: { id: 'p', repo: 'o/r' }, tests: { reports, problems: [] }, doc: { path: 'docs/testing.md', url: null, text: '# Testing\n\nInvented.\n\n## Screens\nHome, 390 wide.\n' }, there: true, ...over });
const html = (tests) => testsHtml({ ...d, tests }, ui);

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ab-tests-'));
  t.after(() => removeTempDir(dir));
  return dir;
}

test('the reports are read whole, newest first, and a broken one gives one line', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, '1.json'), JSON.stringify(report({ createdAt: '2026-03-09T10:00:00Z', summary: 'Newest.' })));
  await writeFile(join(dir, '2.json'), JSON.stringify(report({ createdAt: '2026-03-01T10:00:00Z', summary: 'Oldest.' })));
  await writeFile(join(dir, '3.json'), '{ broken');
  const found = await readTests(dir);
  assert.deepEqual(found.reports.map((r) => [r.n, r.summary]), [[1, 'Newest.'], [2, 'Oldest.']]);
  assert.equal(found.problems.length, 1);
  assert.match(found.problems[0], /3\.json/);
});

test('a report with `try` and `changed` looks like any other', () => {
  assert.equal(html(page([{ ...report(), n: 1, try: [{ title: 'Invented' }], changed: ['Invented'] }])), html(page([{ ...report(), n: 1 }])));
});

test('the latest report: runs, the points with the sure bug first, what worked and what was not tested', () => {
  assert.match(html(page([{ ...report(), n: 1 }])), /<h1>Tests<\/h1>/);
  const out = html(page([{ ...report({ findings: POINTS }), n: 2 }, { ...report({ createdAt: '2027-02-01T10:00:00Z', brief: null, asked: 'Invented question', findings: [] }), n: 1 }]));
  const at = (s) => (assert.ok(out.includes(s), s), out.indexOf(s));
  const order = ['What the tester saw', 'Tested ago(2027-03-06)', 'npm test', 'What didn’t', 'S point', 'B point', 'I point', 'Q point', 'What worked', 'Invented thing that works', '<h3>Not tested', 'paying was not tried', 'Older reports', 'Invented question', 'How Lemon Shop is tested'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(out, /<strong>1 failed<\/strong>/);
  assert.match(out, /Bug, sure[^]*On Input/);
  assert.equal(out.match(/On Input/g).length, 1, 'only the sure bug');
  assert.match(out, /href="#\/p\/home\/brief-gifts">Gift wrapping/);
  assert.match(out, /<img class="shot" src="\/tests\/p\/2\/shots\/a%20b\.png"/);
  assert.match(out, /<li>Invented step<\/li>/);
  // What a point is about is in the closed line; the steps are not.
  const closed = /<summary id="tests-2-0">[^]*?<\/summary>/.exec(out)[0];
  assert.match(closed, /S point[^]*<span class="line">Invented\.<\/span><span class="line muted">Invented\.<\/span>/);
  assert.doesNotMatch(closed, /Invented step/);
  assert.match(out, /<details data-fold-id="tests\/1">/, 'an older report is folded');
});

test('what the screen says when something is missing or not known', () => {
  const none = html(page([]));
  assert.match(none, /Not tested yet\./);
  assert.doesNotMatch(none, /could not read/);
  assert.match(html(page([], { doc: null, there: false })), /There is no docs\/testing\.md yet/);
  assert.match(html(page([], { doc: { path: 'docs/testing.md', text: '## Screens\nNone.\n' } })), /the tester only runs the tests/);
  assert.doesNotMatch(html(page([])), /only runs the tests/);
  assert.match(html(page([], { project: { id: 'p' } })), /This project has no repository yet\./);
  const unread = html(page([], { doc: null, there: null, error: 'Invented failure.' }));
  assert.match(unread, /could not read docs\/testing\.md, so it does not know whether there is one\. Invented failure\./);
  assert.doesNotMatch(unread, /There is no docs/);
  const broken = html(testsOfPage({ project: { id: 'p', repo: 'o/r' }, tests: { reports: [], problems: ['Invented.'] } }));
  assert.match(broken, /does not know whether this was tested/);
  assert.doesNotMatch(broken, /Not tested yet/);
});

test('a field in the wrong form is left out, and nothing of a report is markup', () => {
  const out = html(page([{ ...report({ summary: '<b>x</b>', runs: 'none', checked: [1, null], commit: '"><i>', findings: [null, finding('bug', '<img onerror=x>', { steps: 'no', evidence: { screenshot: 'x.svg' } })] }), n: 1 }]));
  assert.doesNotMatch(out, /<b>x|<img|<i>/);
  // Not "no points" or "nothing": the board does not know.
  assert.equal(out.match(/in a form the board can’t read/g).length, 3);
  assert.doesNotMatch(out, /No points|Nothing is listed|No command was run/);
});

test('a point with a screenshot the board does not show says so, and one with a picture does not', () => {
  const at = (screenshot) => html(page([{ ...report({ findings: [finding('bug', 'B', { sure: false, evidence: { screenshot } })] }), n: 1 }]));
  assert.match(at('shots/a.gif'), /<h4>Proof<\/h4><p class="muted">There is a screenshot of a kind the board doesn’t show\.<\/p>/);
  assert.doesNotMatch(at('shots/a.png'), /kind the board/);
});

test('every text of a report stays text', () => {
  const x = '"><img src=x onerror=1>';
  const point = finding('bug', x, { sure: true, plain: x, why: x, source: x, steps: [x], expected: x, seen: x, evidence: { error: x, test: x, screenshot: `${x}.png` } });
  const unsafe = (over) => report({ commit: x, model: x, browser: x, summary: x, note: x, runs: [{ command: x, passed: x, failed: x }], checked: [x], findings: [point], ...over });
  const out = html(page([{ ...unsafe({ brief: null, asked: x }), n: 3 }, { ...unsafe({ brief: x }), n: 2 }, { ...unsafe({ brief: null, asked: x }), n: 1 }]));
  assert.doesNotMatch(out, /<img src=x/);
});

test('a report with nothing in it says so, and an older one without a subject shows none', () => {
  const empty = { ...report({ brief: null, runs: [], checked: [] }), n: 1 };
  const out = html(page([{ ...report(), n: 2 }, empty]));
  for (const words of ['No command was run.', 'No points.', 'Nothing is listed.']) assert.ok(out.includes(words), words);
  assert.match(out, /<span>0 things worked · no points<\/span>/);
  assert.match(html(page([], { doc: null, there: null, error: 'Invented.' })), /<p class="notice" role="alert">/);
});

test('the screen is there for every project that the server answers for', () => {
  const tab = (x) => tabsOf(x).find((t) => t.screens.some((s) => s.id === 'tests'));
  assert.equal(tab({ tests: page([]) }).name, 'Tests');
  assert.equal(tab({ tests: page([]), releases: {} }).name, 'Tests & releases');
});

/** A GET with the path as written, so that `..` reaches the server. */
const get = (b, path, host) =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(b.base);
    const req = request({ hostname, port, path, headers: host ? { host } : {} }, (res) => {
      const parts = [];
      res.on('data', (x) => parts.push(x));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString() }));
    });
    req.on('error', reject);
    req.end();
  });

test('the route gives a picture from the folder of a report, and nothing from anywhere else', async (t) => {
  const b = await board(t, {
    prepare: async (dir) => {
      const tests = join(dir, 'data', 'p', 'tests');
      await mkdir(join(tests, '1', 'shots'), { recursive: true });
      await mkdir(join(tests, '2'));
      await mkdir(join(dir, 'data', 'q', 'tests', '1'), { recursive: true });
      await mkdir(join(dir, 'outside'));
      for (const file of [join(tests, '1', 'shots', 'a.png'), join(tests, '2', 'b.png'), join(tests, 'loose.png'), join(dir, 'data', 'q', 'tests', '1', 'q.png'), join(dir, 'outside', 'c.png')]) await writeFile(file, PNG);
      await writeFile(join(tests, '1', 'secret.txt'), 'Invented.');
      await writeFile(join(tests, '1.json'), JSON.stringify(report()));
      if (process.platform === 'win32') return;
      await symlink(join(dir, 'outside', 'c.png'), join(tests, '1', 'link.png'));
      await symlink(join(dir, 'outside'), join(tests, '1', 'linked'));
      await symlink(join(tests, '1', 'secret.txt'), join(tests, '1', 'text.png'));
      await symlink(join(tests, '1', 'shots', 'a.png'), join(tests, '1', 'named.txt'));
      await symlink(join(dir, 'outside'), join(tests, '3'));
    },
  });
  const ok = await get(b, '/tests/p/1/shots/a.png');
  assert.deepEqual([ok.status, ok.headers['content-type'], ok.body], [200, 'image/png', String(PNG)]);
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['content-security-policy'], "default-src 'none'");
  assert.equal((await get(b, '/tests/p/1/shots/a.png', 'elsewhere.example')).status, 403);
  for (const path of [
    '/tests/p/1/%2e%2e%2f2%2fb.png', '/tests/p/1/..%2floose.png', '/tests/p/1/..%5c2%5cb.png', '/tests/p/1/%2fetc%2fa.png',
    '/tests/p/2/shots/a.png', '/tests/q/1/q.png', '/tests/p/1/..%2f..%2f..%2fq%2ftests%2f1%2fq.png',
    '/tests/p/1/secret.txt', '/tests/p/1/link.png', '/tests/p/1/linked/c.png', '/tests/p/1/text.png', '/tests/p/3/c.png', '/tests/p/1/shots', '/tests/p/1/a%00.png', ...(process.platform === 'win32' ? [] : ['/tests/p/1/named.txt']),
  ]) assert.equal((await get(b, path)).status, 404, path);
});

test('the folder check is made by `testShot` itself', async (t) => {
  const dir = await folder(t);
  await mkdir(join(dir, '1'));
  await mkdir(join(dir, '2'));
  await writeFile(join(dir, '2', 'b.png'), PNG);
  assert.equal(testShot(dir, '1', '../2/b.png'), null);
  assert.deepEqual(testShot(dir, '2', 'b.png'), { root: join(dir, '2'), path: 'b.png' });
});

test('docs/testing.md comes from the default branch, and a failed reading is not "there is none"', async (t) => {
  const b = await board(t, { start: { testing: '# Testing\n\nInvented start.\n' } });
  const shown = (await b.get()).tests;
  assert.deepEqual([shown.there, shown.doc.text, shown.doc.url, shown.error], [true, '# Testing\n\nInvented start.\n', 'https://github.com/o/r/blob/main/docs/testing.md', null]);
  const without = await board(t);
  assert.deepEqual([(await without.get()).tests.there, (await without.get()).tests.doc], [false, null]);
  const down = await board(t, { start: { down: true } });
  const unread = (await down.get()).tests;
  assert.equal(unread.there, null);
  assert.ok(unread.error);
});

test('Tests says in one line why a project has no Releases, and nothing when it has it or the board does not know', () => {
  const doc = { path: 'docs/releases.md', url: 'https://github.com/o/r/blob/main/docs/releases.md' };
  const line = (releases) => /<p class="muted no-releases">(.*?)<\/p>/.exec(testsHtml({ ...d, releases, tests: page([]) }, ui))?.[1] ?? null;
  assert.equal(line({ doc, environments: [], none: true, error: null }), 'This project rolls nothing out, so there is no screen Releases. <a href="https://github.com/o/r/blob/main/docs/releases.md" target="_blank" rel="noopener">Open <code>docs/releases.md</code></a>');
  assert.equal(line(null), 'The board doesn’t know how this project is released. Ask the lead for <code>docs/releases.md</code>: then you see here which build holds which tickets.');
  assert.equal(line({ doc: null, environments: [], error: 'GitHub gave no answer.' }), null);
  assert.equal(line({ doc, environments: [{ name: 'shop' }], error: null }), null);
  // Under what the tester saw, and no word about a build where there is no Releases.
  const whole = testsHtml({ ...d, releases: null, tests: page([]) }, ui);
  assert.ok(whole.indexOf('What the tester saw') < whole.indexOf('no-releases'));
  assert.doesNotMatch(whole, /No test report/);
});
