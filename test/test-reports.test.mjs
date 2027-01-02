// The report of the tester and `team.mjs check-test-report`. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { KIND_KEYS, TEST_KINDS } from '../public/kinds.js';
import { asksForTry, readTests, saveStart, testReportProblems, testsOfPage } from '../src/test-reports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const root = new URL('..', import.meta.url);
const template = JSON.parse(await readFile(new URL('team/templates/test-report.json', root), 'utf8'));

let base;
let folder;
before(async () => {
  base = await mkdtemp(join(tmpdir(), 'test-report-'));
  folder = join(base, '3');
  await mkdir(join(folder, 'sub'), { recursive: true });
  await mkdir(join(folder, 'dir.png'));
  for (const file of [join(folder, 'cart-390.png'), join(folder, 'sub', 'a.png'), join(folder, '..dots.png'), join(base, 'outside.png')]) await writeFile(file, 'png');
});
after(() => removeTempDir(base));

// The earlier report the template says something changed in.
const EARLIER = [{ brief: 'checkout', createdAt: '2026-12-01T10:00:00Z', try: [{ id: 'pay-an-order' }] }, { brief: null, createdAt: '2026-12-02T10:00:00Z', try: [{ id: 'search' }] }];
const problems = (report, over = {}) => testReportProblems(report, { boardPort: 4317, folder, earlier: EARLIER, ...over });
const changed = (change) => {
  const report = structuredClone(template);
  change(report, report.findings);
  return report;
};
/** Exactly one line, and it says this. */
const one = (change, pattern) => {
  const found = problems(changed(change));
  assert.equal(found.length, 1, `${pattern}: ${JSON.stringify(found)}`);
  assert.match(found[0], pattern);
};

test('the template has nothing wrong', () => {
  assert.deepEqual(problems(template), []);
});

test('something that is no report gets one line', () => {
  for (const x of [null, 3, 'x', []]) assert.deepEqual(problems(x), ['The report is not a JSON object']);
});

test('every field of the report that must be there gets its own line', () => {
  for (const key of ['commit', 'model', 'createdAt', 'url', 'browser', 'summary', 'note']) one((r) => delete r[key], new RegExp(`"${key}"`));
  for (const key of ['runs', 'checked']) one((r) => delete r[key], new RegExp(`"${key}" must be a list`));
  one((r) => delete r.findings, /"findings" must be a list/);
  one((r) => { r.summary = '  '; }, /"summary" is missing/);
});

test('a run needs its command and two counts, a checked line needs words', () => {
  one((r) => delete r.runs[0].command, /Run 1: "command"/);
  one((r) => { r.runs[1].passed = '7'; }, /Run 2: "passed"/);
  one((r) => { r.runs[1].failed = -1; }, /Run 2: "failed"/);
  one((r) => { r.runs[0] = null; }, /Run 1 is not an object/);
  one((r) => { r.checked = ['']; }, /"checked" line 1/);
  assert.deepEqual(problems(changed((r) => { r.runs = []; r.checked = []; r.findings.length = 0; })), []);
});

test('the commit is the full commit, the date is a date', () => {
  for (const commit of ['0123456', 'g'.repeat(40), 'a'.repeat(41)]) one((r) => { r.commit = commit; }, /"commit" must be a full commit/);
  for (const at of ['yesterday', '2026-03-05', '2026-03-05T10:00:00', 20260305]) one((r) => { r.createdAt = at; }, /"createdAt" must be a date and time with a time zone/);
  one((r) => { r.createdAt = new Date(Date.now() + 3_600_000).toISOString(); }, /"createdAt" is in the future/);
});

test('a report with a wrong date or one in the future is named as not readable, and a good older one stays the latest', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'test-report-dates-'));
  t.after(() => removeTempDir(dir));
  const dates = ['2026-03-05T10:00:00Z', 'yesterday', '2026-03-06', new Date(Date.now() + 3_600_000).toISOString(), new Date(Date.now() + 60_000).toISOString()];
  for (const [i, createdAt] of dates.entries()) await writeFile(join(dir, `${i + 1}.json`), JSON.stringify({ ...template, createdAt }));
  const { reports, problems: said, next } = await readTests(dir);
  // A clock that is a little ahead is let be.
  assert.deepEqual(reports.map((r) => r.n), [5, 1]);
  assert.equal(next, 6);
  assert.deepEqual(said.toSorted(), [
    'Test report 2.json is not readable: it has a "createdAt" that is not a date and time with a time zone',
    'Test report 3.json is not readable: it has a "createdAt" that is not a date and time with a time zone',
    'Test report 4.json is not readable: it has a "createdAt" in the future',
  ]);
});

test('a screenshot of a kind the board does not show is refused, and a report that has one says so at the point', async () => {
  await writeFile(join(folder, 'cart.gif'), 'gif');
  one((r, f) => { f[1].evidence = { screenshot: 'cart.gif' }; }, /Finding 2: a screenshot must be a \.png, \.jpg, \.jpeg or \.webp picture/);
  const shown = (screenshot) => testsOfPage({ project: { id: 'p' }, tests: { reports: [{ ...template, n: 3, findings: [{ ...template.findings[1], evidence: { screenshot } }] }], problems: [] } }).reports[0].findings[0];
  assert.deepEqual([shown('cart.gif').shot, shown('cart.gif').shotUnshown], [null, true]);
  assert.deepEqual([Boolean(shown('cart-390.png').shot), shown('cart-390.png').shotUnshown], [true, false]);
  assert.equal(shown(undefined).shotUnshown, false);
});

test('a report is about a brief or about what the user asked, not both and not neither', () => {
  one((r) => { r.asked = 'Test the cart.'; }, /both "brief" and "asked"/);
  one((r) => { r.brief = null; }, /"brief" or "asked"/);
  one((r) => { delete r.brief; delete r.asked; }, /"brief" or "asked"/);
  assert.deepEqual(problems(changed((r) => { r.brief = null; r.asked = 'Test the cart.'; })), []);
  one((r) => { r.brief = ''; }, /"brief" must be a text or null/);
  one((r) => { r.brief = null; r.asked = 5; }, /"asked" must be a text or null/);
});

test('only an address on this computer, and never the port of the real board', () => {
  for (const url of ['http://127.0.0.1:4317', 'http://localhost:4317/#/p', 'https://localhost:4317']) one((r) => { r.url = url; }, /port 4317 is the real board/);
  for (const url of ['http://127.0.0.1:4318', 'http://localhost:4400/x', 'http://127.0.0.1']) assert.deepEqual(problems(changed((r) => { r.url = url; })), [], url);
  for (const url of ['http://192.168.1.10:4400', 'http://example.com', 'http://0.0.0.0:4400', 'http://[::1]:4400', 'http://127.0.0.1.example.com:4400', 'http://127.0.0.1@example.com/', 'file:///tmp/x', 'ftp://127.0.0.1:4400', 'ws://localhost:4400', 'not an address']) {
    one((r) => { r.url = url; }, /"url" must be on this computer/);
  }
  // The port comes from the config, also when it is the one of the protocol.
  assert.match(problems(changed((r) => { r.url = 'http://127.0.0.1'; }), { boardPort: 80 })[0], /port 80 is the real board/);
  assert.deepEqual(problems(changed((r) => { r.url = 'http://127.0.0.1:4317'; }), { boardPort: 5000 }), []);
  assert.match(problems(changed((r) => { r.url = 'http://127.0.0.1:4317'; }), { boardPort: undefined })[0], /real board/);
});

test('a point has one of the three kinds, its words and a status', () => {
  assert.deepEqual(TEST_KINDS, { bug: 'Bug', improvement: 'Improvement', question: 'Question' });
  assert.deepEqual(KIND_KEYS, ['ticket', 'bug', 'test', 'duplicate', 'convention', 'security', 'docs', 'choice']);
  for (const kind of ['test', 'choice', 'toString', undefined]) one((r, f) => { f[2].kind = kind; }, /Finding 3: "kind" must be one of bug, improvement, question/);
  for (const key of ['title', 'plain', 'why']) one((r, f) => delete f[2][key], new RegExp(`Finding 3: "${key}" is missing`));
  one((r, f) => { f[2].status = 'done'; }, /Finding 3: "status"/);
  one((r, f) => { f[2] = 'x'; }, /Finding 3 is not an object/);
  one((r, f) => { f[3].title = f[2].title; }, /Two findings have the title/);
});

test('"plain" is short and has no code or new line', () => {
  one((r, f) => { f[2].plain = 'x'.repeat(301); }, /301 characters/);
  one((r, f) => { f[2].plain = 'The `id` is wrong.'; }, /no backtick and no new line/);
  one((r, f) => { f[2].plain = 'Two\nlines.'; }, /no backtick and no new line/);
  assert.deepEqual(problems(changed((r, f) => { f[2].plain = 'x'.repeat(300); })), []);
});

test('"sure", "seenTwice" and "evidence" belong to a bug only', () => {
  for (const at of [2, 3]) {
    for (const sure of [true, false]) one((r, f) => { f[at].sure = sure; }, /"sure" is only for a bug/);
    one((r, f) => { f[at].seenTwice = true; }, /"seenTwice" is only for a bug/);
    one((r, f) => { f[at].evidence = { error: 'x' }; }, /"evidence" is only for a bug/);
  }
  one((r, f) => delete f[0].sure, /Finding 1: "sure" must be true or false/);
});

test('a sure bug needs its source, its steps, what was expected and seen, twice, and the evidence', () => {
  const change = {
    source: (b) => delete b.source,
    steps: (b) => delete b.steps,
    expected: (b) => delete b.expected,
    seen: (b) => delete b.seen,
    seenTwice: (b) => { b.seenTwice = false; },
    evidence: (b) => delete b.evidence,
  };
  for (const [key, how] of Object.entries(change)) one((r, f) => how(f[0]), new RegExp(`Finding 1: .*sure bug.*"${key}"`));
  one((r, f) => { f[0].steps = []; }, /"steps"/);
  one((r, f) => { f[0].steps = ['']; }, /"steps"/);
  for (const evidence of [{}, { error: ' ' }, 'a screenshot', []]) one((r, f) => { f[0].evidence = evidence; }, /"evidence"/);
  assert.deepEqual(problems(changed((r, f) => { f[0].evidence = { test: 'e2e/gift-cards.e2e.mjs: keeps the orders' }; })), []);
  // A bug that is not sure needs none of it.
  assert.deepEqual(problems(changed((r, f) => { f[0] = { kind: 'bug', title: 'Maybe', plain: 'Plain.', why: 'Why.', sure: false, status: 'open' }; })), []);
});

test('a layout bug needs the width and a screenshot that is there, in the folder of the report', () => {
  for (const width of [undefined, 800, '390']) one((r, f) => { f[1].width = width; }, /Finding 2: "width" must be 1280 or 390/);
  one((r, f) => { f[0].width = 800; }, /Finding 1: "width" must be 1280 or 390/);
  assert.deepEqual(problems(changed((r, f) => { delete f[0].width; })), []);
  const shot = (name, pattern) => one((r, f) => { f[1].evidence = { screenshot: name }; }, pattern);
  for (const name of ['../outside.png', '..\\outside.png', 'sub/../../outside.png', 'sub/../cart-390.png', join(base, 'outside.png'), join(folder, 'cart-390.png'), 'C:\\shots\\a.png', '\\\\server\\a.png']) {
    shot(name, /inside the folder of the report/);
  }
  shot('gone.png', /is not in the folder of the report/);
  shot('dir.png', /is not in the folder of the report/);
  shot('.', /is not in the folder of the report/);
  for (const name of ['sub/a.png', './cart-390.png', '..dots.png']) assert.deepEqual(problems(changed((r, f) => { f[1].evidence = { screenshot: name }; })), [], name);
  // Also on a bug that is not sure.
  one((r, f) => { f[1].sure = false; f[1].evidence = { screenshot: 'gone.png' }; }, /is not in the folder/);
});

test('a screenshot that is a link to somewhere outside the folder is refused', async (t) => {
  try {
    await symlink(join(base, 'outside.png'), join(folder, 'link.png'));
  } catch {
    return t.skip('links are not allowed on this computer');
  }
  one((r, f) => { f[1].evidence = { screenshot: 'link.png' }; }, /inside the folder of the report/);
});

test('a project without screens sets both "url" and "browser" to null', () => {
  const without = (change = () => {}) => changed((r, f) => {
    r.url = null;
    r.browser = null;
    delete f[0].width;
    delete f[1].width;
    f[1].evidence = { error: 'x' };
    change(r, f);
  });
  assert.deepEqual(problems(without()), []);
  one((r) => { r.url = null; }, /"url" must be on this computer/);
  one((r) => { r.browser = null; }, /"browser" is missing/);
  for (const [key, pattern] of [['url', /"url" must be on this computer/], ['browser', /"browser" is missing/]]) {
    const report = without((r) => delete r[key]);
    assert.ok(problems(report).some((line) => pattern.test(line)), `${key}: ${JSON.stringify(problems(report))}`);
  }
  // Without screens there is no width and no screenshot, on any kind of point.
  const refused = (change, pattern) => {
    const found = problems(without(change));
    assert.equal(found.length, 1, `${pattern}: ${JSON.stringify(found)}`);
    assert.match(found[0], pattern);
  };
  for (const at of [0, 2, 3]) {
    for (const width of [390, 800]) refused((r, f) => { f[at].width = width; }, new RegExp(`Finding ${at + 1}: "width" .*without screens`));
  }
  for (const sure of [true, false]) {
    for (const screenshot of ['cart-390.png', 'gone.png']) {
      refused((r, f) => { f[1].sure = sure; f[1].evidence = { screenshot }; }, /Finding 2: .*screenshot.*without screens/);
    }
  }
});

test('a field that is filled in has the right form, also when the point is not a sure bug', () => {
  // A bug that is not sure, and an improvement.
  const both = (change, pattern) => {
    one((r, f) => { f[0].sure = false; change(f[0]); }, new RegExp(`Finding 1: ${pattern.source}`));
    one((r, f) => change(f[2]), new RegExp(`Finding 3: ${pattern.source}`));
  };
  for (const steps of ['Open it', 3, {}, [''], ['Open it', 2]]) both((f) => { f.steps = steps; }, /"steps" must be a list of texts/);
  for (const key of ['source', 'expected', 'seen']) {
    for (const value of [{ a: 1 }, ['x'], 5, false, ' ']) both((f) => { f[key] = value; }, new RegExp(`"${key}" must be a text`));
  }
  const bug = (evidence, pattern) => one((r, f) => { f[0].sure = false; f[0].evidence = evidence; }, pattern);
  for (const evidence of ['a.png', [], 5]) bug(evidence, /Finding 1: "evidence" must be an object/);
  bug({ log: 'x' }, /Finding 1: "evidence" has no field "log"/);
  for (const key of ['error', 'test', 'screenshot']) {
    for (const value of [{}, 5, ' ']) bug({ [key]: value }, new RegExp(`Finding 1: "evidence": "${key}" must be a text`));
  }
  for (const evidence of ['a.png', { log: 'x' }]) one((r, f) => { f[2].evidence = evidence; }, /Finding 3: "evidence" is only for a bug/);
  // A screenshot is looked up, also next to a field that is wrong.
  const found = problems(changed((r, f) => { f[0].sure = false; f[0].evidence = { log: 'x', screenshot: 'gone.png' }; }));
  assert.equal(found.length, 2, JSON.stringify(found));
  // Left out or null is fine for everything that is not a sure bug.
  const empty = { source: null, steps: null, expected: null, seen: null };
  assert.deepEqual(problems(changed((r, f) => {
    Object.assign(f[0], empty, { sure: false, evidence: { error: null, test: null, screenshot: null } });
    Object.assign(f[2], empty, { evidence: null, steps: [] });
  })), []);
});

test('a sure bug with a field in the wrong form gets one line for it', () => {
  for (const [key, value] of [['source', ['x']], ['steps', 'Open it'], ['expected', {}], ['seen', ' '], ['evidence', 'a.png']]) {
    one((r, f) => { f[0][key] = value; }, new RegExp(`Finding 1: "${key}" must be`));
  }
});

const try0 = (change) => (r) => change(r.try[0], r);
const copies = (r, n) => Array.from({ length: n }, (_, i) => ({ ...r.try[0], id: `thing-${i}` }));

test('a report about a brief has the things to try, none to five; without a brief they may be left out', () => {
  for (const drop of [(r) => delete r.try, (r) => { r.try = null; }]) assert.match(problems(changed(drop), { needsTry: true }).join(), /"try" is missing/);
  one((r) => { r.try = {}; }, /"try" must be a list/);
  one((r) => { r.try = ['x']; }, /Thing 1 of "try" is not an object/);
  one((r) => { r.try = copies(r, 6); }, /has 6 things; give at most five/);
  for (const n of [0, 1, 5]) assert.deepEqual(problems(changed((r) => { r.try = copies(r, n); })), [], String(n));
  assert.deepEqual(problems(changed((r) => { r.brief = null; r.asked = 'Test the cart.'; delete r.try; delete r.changed; }), { needsTry: true }), []);
  assert.deepEqual(problems(changed((r) => { r.brief = null; r.asked = 'The main routes.'; })), []);
  one((r) => { r.brief = null; r.asked = 'The main routes.'; r.try = copies(r, 6); }, /give at most five/);
});

test('a report of the old form is refused nowhere; only a caller that asks for "try" misses it', () => {
  const old = changed((r) => { delete r.try; delete r.changed; });
  for (const over of [{}, { needsTry: false }]) assert.deepEqual(problems(old, over), []);
  assert.match(problems(old, { needsTry: true }).join(), /^"try" is missing/);
  // A list that is there is checked all the same.
  assert.match(problems(changed(try0((t) => { t.password = 'x'; }))).join(), /has no field "password"/);
});

test('each thing to try has its fields and no other', () => {
  one(try0((t) => { t.password = 'x'; }), /Thing 1 of "try": it has no field "password"/);
  for (const id of [undefined, '', 'Order', 'a--b', '-a', 'a b', 'main/a', 'a'.repeat(61)]) one(try0((t) => { t.id = id; }), /"id" must be a short name/);
  one((r) => { r.try = [r.try[0], { ...r.try[0] }]; }, /Thing 2 of "try": the "id" "order-as-a-gift" is there twice/);
  for (const k of ['title', 'line', 'see']) one(try0((t) => delete t[k]), new RegExp(`Thing 1 of "try": "${k}" is missing`));
  for (const k of ['account', 'data']) {
    for (const value of [' ', 5, {}]) one(try0((t) => { t[k] = value; }), new RegExp(`"${k}" must be a text or null`));
    for (const value of [null, undefined]) assert.deepEqual(problems(changed(try0((t) => { t[k] = value; }))), []);
  }
  for (const steps of [undefined, [], ['a', ''], 'a', Array(9).fill('Click')]) one(try0((t) => { t.steps = steps; }), /one to eight texts/);
  assert.deepEqual(problems(changed(try0((t) => { t.steps = Array(8).fill('Click'); }))), []);
  for (const at of [null, undefined, '/', '/cart?gift=1#card']) assert.deepEqual(problems(changed(try0((t) => { t.at = at; }))), [], String(at));
  for (const at of ['cart', '//example.test/cart', '/\\example.test', '/a b', '/go?to=https://x', '', 5]) one(try0((t) => { t.at = at; }), /"at" must be a path/);
});

test('no text of a thing or of a change holds a web address', () => {
  const addresses = ['Open https://shop.invented.test', 'Open www.invented', 'Go to localhost:4400', 'Go to 127.0.0.1', 'Open shop.example.com/cart', 'Mail help@invented.nl', 'Open shop.example.be', 'Open shop.example.de/cart', 'Open shop.test', 'Open shop.cloud', 'Go to [::1]:3000'];
  for (const address of addresses) {
    for (const k of ['title', 'line', 'see', 'account', 'data']) one(try0((t) => { t[k] = address; }), /Thing 1 of "try": a text has a web address/);
    one(try0((t) => { t.steps = ['Open the cart', address]; }), /a text has a web address/);
    one((r) => { r.changed[0].what = address; }, /Change 1 of "changed": a text has a web address/);
  }
  assert.deepEqual(problems(changed(try0((t) => { t.line = 'You see the cart, e.g. with 2.5 kilos in cart.js.'; }))), []);
});

test('no text of a thing holds what looks like a password', () => {
  const line = /Thing 1 of "try": a text looks like it has a password/;
  one(try0((t) => { t.account = 'customer, password: invented'; }), line);
  one(try0((t) => { t.data = 'wachtwoord: invented'; }), line);
  for (const k of ['title', 'line', 'see']) one(try0((t) => { t[k] = 'Use Invented2026!'; }), line);
  one(try0((t) => { t.steps = ['Sign in with demo and wachtwoord Invented2026!']; }), line);
  // A product with a sign-in speaks of passwords.
  assert.deepEqual(problems(changed(try0((t) => { t.see = 'The page says: the password is too short.'; t.steps = ['Open /cart?page=2&sort=a1']; }))), []);
});

test('a change names a thing of an earlier report, its tickets and what is different', () => {
  for (const name of [undefined, 'pay-an-order', 'checkout/search', 'other/pay-an-order']) one((r) => { r.changed[0].name = name; }, /"name" must be the full name of a thing in an earlier report/);
  assert.deepEqual(problems(changed((r) => { r.changed[0].name = 'main/search'; })), []);
  assert.match(problems(template, { earlier: [] })[0], /earlier report/);
  for (const tickets of [undefined, [], 'D2XY-12', ['12'], ['D2XY-12', 'the gift ticket']]) one((r) => { r.changed[0].tickets = tickets; }, /"tickets" must list the keys/);
  one((r) => delete r.changed[0].what, /"what" is missing/);
  one((r) => { r.changed[0].where = 'x'; }, /it has no field "where"/);
  one((r) => { r.changed = 'x'; }, /"changed" must be a list/);
  one((r) => { r.changed = [null]; }, /Change 1 of "changed" is not an object/);
  for (const none of [[], null, undefined]) assert.deepEqual(problems(changed((r) => { r.changed = none; })), []);
  // A caller that did not read the earlier reports checks only the form of a name.
  assert.deepEqual(problems(changed((r) => { r.changed[0].name = 'other/anything'; }), { earlier: null }), []);
  for (const name of [undefined, 'anything', '/x', 'a/b/c', 'a/Not Ok']) assert.match(problems(changed((r) => { r.changed[0].name = name; }), { earlier: null }).join(), /full name/, String(name));
});

test('every mistake has its own line', () => {
  const found = problems(changed((r, f) => { delete r.summary; r.url = 'http://example.com'; delete f[0].source; delete f[0].seen; f[2].sure = true; }));
  assert.equal(found.length, 5, JSON.stringify(found));
});

test('`team.mjs check-test-report` reads the report of a project and says each mistake', async (t) => {
  const here = await mkdtemp(join(tmpdir(), 'test-report-cli-'));
  t.after(() => removeTempDir(here));
  for (const path of ['team.mjs', 'src', 'public', 'package.json']) await cp(new URL(path, root), join(here, path), { recursive: true });
  await writeFile(join(here, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'demo', code: 'D2XY', name: 'Demo' }] }));
  const tests = join(here, 'data', 'demo', 'tests');
  await mkdir(join(tests, '1'), { recursive: true });
  await writeFile(join(tests, '1', 'cart-390.png'), 'png');
  const check = (...args) => run(process.execPath, ['team.mjs', 'check-test-report', ...args], { cwd: here });
  const save = (n, report) => writeFile(join(tests, `${n}.json`), typeof report === 'string' ? report : JSON.stringify(report));

  // The report the template says something changed in.
  const before = { ...template, brief: 'checkout', createdAt: '2026-12-01T10:00:00Z', try: [{ ...template.try[0], id: 'pay-an-order' }], changed: [] };
  await save(8, before);
  await save(9, { ...before, brief: null, asked: 'The main routes.', try: [{ ...template.try[0], id: 'search' }] });
  await save(1, template);
  assert.equal((await check('D2XY', '1')).stdout.trim(), 'The test report is complete.');
  await save(1, { ...template, changed: [{ ...template.changed[0], name: 'checkout/never-was' }] });
  await assert.rejects(check('D2XY', '1'), (e) => /"name" must be the full name of a thing in an earlier report/.test(e.stderr));

  // A sure bug without evidence, on the port of this board's config, with its screenshot looked for in folder 2.
  await save(2, changed((r, f) => { r.url = 'http://127.0.0.1:4999'; delete f[0].evidence; }));
  await assert.rejects(check('demo', '2'), (e) => {
    assert.equal(e.code, 1);
    assert.match(e.stderr, /The test report is not right yet:\n/);
    assert.match(e.stderr, /^- "url": port 4999 is the real board/m);
    assert.match(e.stderr, /^- Finding 1: a sure bug needs "evidence"/m);
    assert.match(e.stderr, /^- Finding 2: the screenshot "cart-390.png" is not in the folder of the report/m);
    return true;
  });

  await save(3, '{ not json');
  await assert.rejects(check('demo', '3'), /test report 3 of Demo is not readable/);
  await assert.rejects(check('demo', '4'), /test report 4 of Demo is not readable/);
  for (const n of ['0', '../1', '1.5', 'x']) await assert.rejects(check('demo', n), /Use: node team\.mjs check-test-report/);
  await assert.rejects(check('demo'), /Use: node team\.mjs check-test-report/);
  await assert.rejects(check('nothing', '1'), /Unknown project/);
});

test('`check-test-report` asks for `try` only of a tester that was told to write it', async (t) => {
  const here = await mkdtemp(join(tmpdir(), 'test-report-try-'));
  t.after(() => removeTempDir(here));
  for (const path of ['team.mjs', 'src', 'public', 'package.json']) await cp(new URL(path, root), join(here, path), { recursive: true });
  await writeFile(join(here, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'demo', code: 'D2XY', name: 'Demo' }] }));
  const tests = join(here, 'data', 'demo', 'tests');
  await mkdir(tests, { recursive: true });
  const old = changed((r) => { delete r.try; delete r.changed; r.findings = []; });
  await writeFile(join(tests, '1.json'), JSON.stringify(old));
  const check = () => run(process.execPath, ['team.mjs', 'check-test-report', 'demo', '1'], { cwd: here });
  const passes = async () => assert.equal((await check()).stdout.trim(), 'The test report is complete.');

  await passes();
  await saveStart(join(tests, '1'), { commit: old.commit });
  await assert.rejects(check(), (e) => /"try" is missing/.test(e.stderr));
  // A note for another commit is of another start, and one that can't be read asks nothing.
  await saveStart(join(tests, '1'), { commit: 'f'.repeat(40) });
  await passes();
  await writeFile(join(tests, '1', 'started.json'), '{ half');
  await passes();
  // Nor does one that can't be opened: a folder in its place.
  await mkdir(join(tests, '3', 'started.json'), { recursive: true });
  assert.equal(await asksForTry(join(tests, '3'), old), false);
  // The number of a start is taken, also before there is a report.
  await saveStart(join(tests, '2'), { commit: old.commit });
  assert.equal((await readTests(tests)).next, 4);
});
