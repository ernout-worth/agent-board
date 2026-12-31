// The points that stand on Input from a test report (AB-69). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { inputHtml } from '../public/input.js';
import { tabsOf } from '../public/tabs.js';
import { buildFeedback } from '../src/feedback.mjs';
import { testsOfPage } from '../src/test-reports.mjs';
import { askRecord, dropRecord, markPoints, MAX_REASON, pickRecords, readTestPoints, testPoints, withPoints } from '../src/test-points.mjs';
import { board } from './board-on-fake.mjs';
import { issue } from './demo.mjs';
import { issue as fakeIssue } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const finding = (title, more = {}) => ({
  kind: 'bug', sure: true, status: 'open', title, plain: `${title}.`, why: 'Invented.', source: 'The brief.', steps: ['Open the shop', 'Open the cart'],
  expected: 'It works.', seen: 'It does not.', width: 390, ...more,
});
/** Reports as the board hands them over: what `testsOfPage` makes of the files. */
const pageReports = (...reports) => testsOfPage({ project: { id: 'shop' }, tests: { reports, problems: [] } }).reports;
const reports = () => pageReports(
  { n: 2, createdAt: '2026-05-04T12:00:00Z', brief: 'Vouchers', findings: [finding('The voucher is not taken off')] },
  {
    n: 1,
    createdAt: '2026-05-03T12:00:00Z',
    brief: 'Gift-Cards',
    findings: [
      finding('The pay button is cut off'),
      finding('The total jumps', { sure: false }),
      finding('A larger button', { kind: 'improvement' }),
      finding('Should an empty cart show more?', { kind: 'question', sure: undefined }),
    ],
  },
);
const briefs = [{ slug: 'gift-cards', epic: 12 }, { slug: 'vouchers', epic: 13 }];
const epics = [{ number: 12, name: 'Gift cards', url: 'https://example.test/12', state: 'OPEN' }, { number: 13, name: 'Vouchers', url: 'https://example.test/13', state: 'CLOSED' }];
const titles = (points) => points.map((p) => p.title);
const record = (report, title, more = {}) => ({ report, title, status: 'dropped', reason: '', at: '2026-05-05T12:00:00.000Z', ...more });

test('the sure bugs of two reports stand on Input, each under its epic or under none', () => {
  const { points, dropped, problems } = testPoints({ reports: reports(), briefs, epics });
  assert.deepEqual(titles(points), ['The pay button is cut off', 'The voucher is not taken off']);
  assert.deepEqual(points.map((p) => p.epic), [{ number: 12, name: 'Gift cards', url: 'https://example.test/12' }, null], 'a closed epic is no epic');
  assert.deepEqual(dropped, []);
  assert.deepEqual(problems, []);
});

test('a sure bug that its report calls solved is not on Input, and can’t be dropped', () => {
  const solved = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One', { status: 'resolved' }), finding('', { status: 'resolved' }), finding('Two')] });
  const { points, problems } = testPoints({ reports: solved });
  assert.deepEqual(titles(points), ['Two']);
  assert.deepEqual(problems, [], 'nothing is left to do with a solved bug, so no line about it');
  assert.throws(() => drop({ reports: solved, title: 'One' }), /This point is not on Input\./);
});

test('a point holds what the opened point shows, and says where it comes from', () => {
  const [point] = testPoints({ reports: reports(), briefs, epics }).points;
  assert.deepEqual({ ...point, epic: null }, {
    id: point.id, from: 'test', kind: 'bug', report: 1, title: 'The pay button is cut off', at: '2026-05-03T12:00:00Z', epic: null, plain: 'The pay button is cut off.',
    source: 'The brief.', steps: ['Open the shop', 'Open the cart'], expected: 'It works.', seen: 'It does not.', width: 390, asked: false,
  });
});

test('a report without a brief, or with a brief without an epic, gives points under no epic', () => {
  const two = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', asked: 'the cart', findings: [finding('One')] }, { n: 2, createdAt: '2026-05-04T12:00:00Z', brief: 'unknown', findings: [finding('Two')] });
  assert.deepEqual(testPoints({ reports: two, briefs, epics }).points.map((p) => p.epic), [null, null]);
});

test('a dropped point is not on Input, and the same title of another report stays', () => {
  const same = pageReports(...[1, 2].map((n) => ({ n, createdAt: '2026-05-03T12:00:00Z', findings: [finding('The pay button is cut off ')] })));
  const saved = [record(1, ' The pay button is cut off', { reason: 'Meant so' })];
  const { points, dropped } = testPoints({ reports: same, saved });
  assert.deepEqual(points.map((p) => p.report), [2]);
  assert.deepEqual(dropped, saved, 'Tests says why it was dropped');
});

test('a dropped point hides only itself, not another one of its report', () => {
  const two = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One'), finding('Two')] });
  assert.deepEqual(titles(testPoints({ reports: two, saved: [record(1, 'One')] }).points), ['Two']);
});

test('a saved file that says something else than dropped hides nothing', () => {
  // Room for what is noted with a point later, such as the number of its issue. A point of the user has no report.
  const saved = [record(1, 'The pay button is cut off', { status: 'asked', issue: 7 }), { title: 'The pay button is cut off', status: 'dropped' }];
  assert.equal(testPoints({ reports: reports(), saved }).points.length, 2);
});

test('a title that stands twice in one report is one point', () => {
  const twice = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('One'), finding('One ')] });
  assert.deepEqual(titles(testPoints({ reports: twice }).points), ['One']);
});

test('what keeps a bug off Input gets a line, and the rest stands', () => {
  const broken = pageReports(
    { n: 1, createdAt: '2026-05-03T12:00:00Z', findings: 'none' },
    { n: 2, createdAt: '2026-05-04T12:00:00Z', findings: [finding('  '), finding('Two')] },
  );
  const { points, problems } = testPoints({ reports: broken });
  assert.deepEqual(titles(points), ['Two']);
  assert.deepEqual(problems, ['The findings of test report 1 can’t be read, so none of its bugs is on Input.', 'Test report 2 has a sure bug without a title, so it is not on Input.']);
});

/** The folder data/shop/test-points/ with these files. */
async function folder(t, files) {
  const base = await mkdtemp(join(tmpdir(), 'test-points-'));
  t.after(() => removeTempDir(base));
  const dir = join(base, 'data', 'shop', 'test-points');
  await mkdir(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}

test('a broken file gives one line and hides no other one', async (t) => {
  const kept = record(2, 'The voucher is not taken off', { issue: 7 });
  const dir = await folder(t, { '1.json': '{', '2.json': JSON.stringify(kept) });
  const { saved, problems } = await readTestPoints(dir);
  assert.deepEqual(saved, [kept], 'a file keeps every field it has');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^The board can’t read data\/shop\/test-points\/1\.json \(it is not valid JSON: .*\), so a point you dropped or made a ticket of can be on Input again\.$/);
  assert.deepEqual(titles(testPoints({ reports: reports(), saved }).points), ['The pay button is cut off']);
});

test('a file without a title, a status or a right report number gets its line', async (t) => {
  const files = [{ report: 1, status: 'dropped' }, { report: 1, title: 'One' }, { report: '1', title: 'One', status: 'dropped' }, null];
  const dir = await folder(t, Object.fromEntries(files.map((value, i) => [`${i + 1}.json`, JSON.stringify(value)])));
  const { saved, problems } = await readTestPoints(dir);
  assert.deepEqual(saved, []);
  assert.equal(problems.length, 4);
  assert.match(problems[2], /3\.json \(it has a "report" that is no number of a test report\)/);
});

test('a point that does not come from a report is read without a complaint', async (t) => {
  const own = { title: 'The list of vouchers', status: 'open' };
  assert.deepEqual(await readTestPoints(await folder(t, { '1.json': JSON.stringify(own) })), { saved: [own], files: [{ n: 1, record: own }], problems: [] });
});

test('no folder is no point saved, and a folder that can’t be opened says so', async (t) => {
  const dir = await folder(t, {});
  assert.deepEqual(await readTestPoints(join(dir, 'none')), { saved: [], files: [], problems: [] });
  await writeFile(join(dir, 'file'), '');
  const { problems } = await readTestPoints(join(dir, 'file'));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /can’t read the folder .*test-points \(ENOTDIR\)/);
});

const drop = (more) => dropRecord({ reports: reports(), saved: [], report: 1, title: 'The pay button is cut off', now: new Date('2026-05-05T12:00:00Z'), ...more });

test('a good click on Drop gives the file to save', () => {
  assert.deepEqual(drop({ title: ' The pay button is cut off ', reason: '  Meant so  ' }), record(1, 'The pay button is cut off', { reason: 'Meant so' }));
  assert.equal(drop().reason, '', 'the reason may be left empty');
  assert.equal(drop({ reason: 'x'.repeat(MAX_REASON) }).reason.length, MAX_REASON);
});

test('Drop is refused for a point that is not on Input', () => {
  const not = /This point is not on Input\./;
  for (const more of [{ title: 'No such point' }, { report: 2 }, { report: '1' }, { title: 'The total jumps' }, { title: 'A larger button' }, { title: undefined }]) assert.throws(() => drop(more), not, JSON.stringify(more));
});

test('Drop is refused for a point that is gone already', () => {
  assert.throws(() => drop({ saved: [record(1, 'The pay button is cut off')] }), /This point was dropped already\./);
});

test('Drop is refused for a reason that is too long or no text', () => {
  assert.throws(() => drop({ reason: 'x'.repeat(MAX_REASON + 1) }), /Keep the reason under 300 characters\. It is 301 now\./);
  assert.throws(() => drop({ reason: 5 }), /Give the reason as text\./);
});

const own = (more = {}) => buildFeedback({ issues: [issue(4, 'An idea of my own', { labels: ['idea'], createdAt: '2026-05-03T18:00:00Z', ...more })], isPrivate: true });
const points = () => testPoints({ reports: reports(), briefs, epics }).points;

test('a repository that is not private gets Input only with a test report, and nothing on it can go to GitHub', () => {
  assert.equal(withPoints(null, [], false), null, 'without a report there is no Input');
  assert.deepEqual(withPoints(null, [], true), { items: [], local: true });
  const input = withPoints(null, points(), true);
  assert.equal(input.local, true);
  assert.deepEqual(input.items.map((x) => [x.name, x.type, x.stars, x.number]), [['The voucher is not taken off', 'bug', 0, null], ['The pay button is cut off', 'bug', 0, null]]);
  assert.deepEqual(tabsOf({ feedback: input }).map((t) => t.name), ['Home', 'Context', 'Board', 'Input', 'Team']);
  assert.ok(!tabsOf({ feedback: withPoints(null, [], false) }).some((t) => t.name === 'Input'));
});

test('a private repository keeps its rows, and the points stand among the new ones, the newest first', () => {
  const starred = issue(5, 'Starred', { labels: ['idea', 'stars:2'], createdAt: '2026-05-06T10:00:00Z' });
  const feedback = buildFeedback({ issues: [issue(4, 'Mine', { labels: ['idea'], createdAt: '2026-05-03T18:00:00Z' }), starred], isPrivate: true });
  const input = withPoints(feedback, points(), true);
  assert.equal(input.local, undefined);
  assert.deepEqual(input.items.map((x) => x.name), ['The voucher is not taken off', 'Mine', 'The pay button is cut off', 'Starred']);
});

const R = { project: 'shop', view: 'feedback' };
const ui = (more) => ({ href: (r) => `#/${r.project}/${r.view}/${r.item ?? ''}`, ic: () => '', ago: () => 'then', fb: {}, ...more });
const page = (input, item = null, more) => inputHtml({ name: 'Shop', repo: 'o/r' }, R, input, item, {}, ui(more));
const rowOf = (html, name) => html.split('<li class="in-row').find((s) => s.includes(name)).split('</li>')[0];

test('a point shows its kind in words, "From a test" and Drop, without stars; an idea of your own shows no such mark', () => {
  const input = withPoints(own(), points(), true);
  const row = rowOf(page(input), 'The pay button is cut off');
  assert.match(row, /<span class="tag">Bug<\/span>/);
  assert.match(row, /href="#\/shop\/tests\/" data-want-spot="report-1" data-open-fold="tests\/1">From a test<\/a> · epic Gift cards · then/);
  assert.match(row, /data-fb="drop" data-n="test-1-[0-9a-f]{10}">Drop<span class="visually-hidden"> The pay button is cut off<\/span>/);
  assert.doesNotMatch(row, /data-star/);
  assert.match(row, /data-fb="point-ticket"/);
  assert.doesNotMatch(rowOf(page(input), 'An idea of my own'), /From a test|data-fb="drop"|<span class="tag">Bug</);
  assert.match(page(input), /id="input-add"/);
});

test('Input of a repository that is not private has no "Add" and says where its points come from', () => {
  const html = page(withPoints(null, points(), true));
  assert.doesNotMatch(html, /data-in-add|data-star|label feedback or idea|in-done|in-rejected/);
  assert.match(html, /Source: the tester’s reports on this computer\./);
  assert.match(page(withPoints(null, [], true)), /No point from a test is waiting\./);
});

test('an opened point shows what the tester wrote, and no screenshot and no issue', () => {
  const input = withPoints(null, points(), true);
  const html = page(input, input.items[1].id);
  for (const word of ['The pay button is cut off.', 'Open the cart', 'Should have happened', 'It works.', 'Happened', 'It does not.', 'The brief.', '390 wide', 'From a test', 'Gift cards (#12)']) assert.ok(html.includes(word), word);
  assert.doesNotMatch(html, /<img|on GitHub<\/a>|data-star/);
});

test('the form of Drop keeps what you typed, and says that nothing goes to GitHub', () => {
  const input = withPoints(null, points(), true);
  const id = input.items[0].id;
  const html = page(input, null, { fb: { rejecting: id, reason: 'Meant "so"', error: 'It was not dropped.' } });
  assert.match(html, new RegExp(`data-drop-form="${id}"`));
  assert.match(html, /value="Meant &quot;so&quot;"/);
  assert.match(html, /Nothing goes to GitHub\.[\s\S]*It was not dropped\./);
});

test('Tests says of each sure bug whether it is on Input, dropped with its reason, or solved', async () => {
  const element = () => ({ addEventListener() {}, classList: { toggle() {} }, querySelector: () => null, querySelectorAll: () => [] });
  globalThis.document = { getElementById: element };
  globalThis.location = { hash: '' };
  const { testsHtml } = await import('../public/tests.js');
  const tests = testsOfPage({ project: { id: 'shop' }, tests: { problems: [], reports: [{ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('Stays'), finding('Gone'), finding('Solved', { status: 'resolved' })] }] } });
  const marked = markPoints(tests, testPoints({ reports: tests.reports, saved: [record(1, 'Gone', { reason: 'Meant so' })] }));
  const html = testsHtml({ id: 'shop', name: 'Shop', tests: marked }, { ago: () => 'then', folds: {} });
  const of = (title) => html.split('<li><details class="finding"').find((s) => s.includes(`<span>${title}</span>`)).split('</details>')[0];
  assert.match(of('Stays'), /<span class="tag">On Input<\/span>[\s\S]*href="#\/shop\/feedback\/test-1-[0-9a-f]{10}">Open it on Input</);
  assert.match(of('Gone'), /<span class="tag">Dropped<\/span>[\s\S]*Dropped: Meant so/);
  assert.doesNotMatch(of('Gone'), /On Input|Open it on Input/);
  assert.match(of('Solved'), /<span class="tag">Resolved<\/span>/);
  assert.doesNotMatch(of('Solved'), /On Input|Dropped/);
});

/** The board with a repository that is not private and one test report. */
const publicBoard = (t) => board(t, {
  start: { isPrivate: false },
  prepare: async (dir) => {
    await mkdir(join(dir, 'data', 'p', 'tests'), { recursive: true });
    await writeFile(join(dir, 'data', 'p', 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-03T12:00:00Z', findings: [finding('The cart forgets'), finding('The total jumps', { sure: false })] }));
  },
});

test('the click on Drop saves the file on this computer, and nothing is asked of or sent to GitHub', async (t) => {
  const b = await publicBoard(t);
  const before = await b.get();
  assert.deepEqual([before.feedback.local, before.feedback.items.map((x) => x.name)], [true, ['The cart forgets']]);
  const calls = (await b.fake.calls()).length;
  const answer = await b.post('tests/1/drop', { title: 'The cart forgets', reason: 'Meant so' });
  assert.equal(answer.status, 200, answer.text);
  assert.equal((await b.fake.calls()).length, calls, 'the click asks GitHub nothing');
  const dir = join(b.dir, 'data', 'p', 'test-points');
  assert.deepEqual(await readdir(dir), ['1.json']);
  const { at, ...saved } = JSON.parse(await readFile(join(dir, '1.json'), 'utf8'));
  assert.deepEqual(saved, { report: 1, title: 'The cart forgets', status: 'dropped', reason: 'Meant so' });
  const after = await b.get();
  assert.deepEqual(after.feedback.items, []);
  assert.equal(after.tests.reports[0].findings[0].dropped, 'Meant so');
  assert.ok((await b.fake.calls()).every((c) => !c.a.join(' ').includes('The cart forgets') && c.a[0] !== 'issue'), 'nothing of the point reaches GitHub');
  const again = await b.post('tests/1/drop', { title: 'The cart forgets' });
  assert.deepEqual([again.status, again.text], [409, 'This point was dropped already. Read the page again.']);
});

test('the route of Drop refuses what is not on Input, another host name and another page', async (t) => {
  const b = await publicBoard(t);
  for (const [report, title] of [[1, 'The total jumps'], [2, 'The cart forgets']]) assert.equal((await b.post(`tests/${report}/drop`, { title })).status, 409, title);
  const url = `${b.base}/api/projects/p/tests/1/drop`;
  const body = JSON.stringify({ title: 'The cart forgets' });
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://example.test' }, body })).status, 403);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain', origin: b.base }, body })).status, 403);
  const elsewhere = await new Promise((resolve, reject) => request(url, { method: 'POST', headers: { host: 'example.test', origin: b.base, 'content-type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end(body));
  assert.equal(elsewhere, 403);
  await assert.rejects(readdir(join(b.dir, 'data', 'p', 'test-points')), /ENOENT/);
});

/** Just enough of the page to send a click on Drop: the listeners of the tab, and what it sends. */
const elements = new Map(); // the tab's listeners are added once, so every test gets the same page
async function inputPage(input) {
  const element = (id) => elements.get(id) ?? elements.set(id, {
    id, on: {}, value: '', textContent: '', innerHTML: '', open: false, dataset: {}, focus() {}, setSelectionRange() {}, dispatchEvent() {},
    addEventListener(type, f) { (this.on[type] ??= []).push(f); }, classList: { toggle() {} }, querySelector: () => null, querySelectorAll: () => [],
  }).get(id);
  globalThis.document = { getElementById: element };
  globalThis.addEventListener = () => {};
  globalThis.location = { hash: '#/shop/feedback' };
  const { hooks, state } = await import('../public/shared.js');
  const { drawFeedback } = await import('../public/feedback-tab.js');
  Object.assign(hooks, { render() {}, load: async () => {} });
  state.data = { id: 'shop', name: 'Shop', feedback: input, columns: [] };
  const fire = (type, target) => Promise.all(element('view').on[type].map((f) => f({ target: { id: '', dataset: {}, closest: () => null, ...target }, preventDefault() {} })));
  return { draw: () => drawFeedback(state.data, R), fire };
}

test('"Make ticket" sends the report and the title, and no line says the point was dropped', async (t) => {
  const input = withPoints(null, points(), true);
  const [first] = input.items;
  const p = await inputPage({ ...input, items: [...input.items] });
  const sent = [];
  const was = globalThis.fetch;
  t.after(() => { globalThis.fetch = was; });
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: true, json: async () => ({ message: 'The lead is writing the ticket.' }) });
  const view = elements.get('view');
  const none = view.querySelector;
  t.after(() => { view.querySelector = none; });
  let focused = false;
  view.querySelector = (s) => (s === `#input-asked-${first.id}` ? { focus: () => { focused = true; } } : null);
  await p.fire('click', { closest: (s) => (s === '[data-fb]' ? { dataset: { fb: 'point-ticket', n: first.id } } : null) });
  assert.ok(focused, 'the keyboard stays on the row');
  assert.deepEqual(sent, [['/api/projects/shop/tests/2/ticket', { title: 'The voucher is not taken off' }]]);
  assert.doesNotMatch(p.draw(), /Dropped “/);
});

test('Drop opens its form, Cancel closes it, and "Drop it" sends the report, the title and the reason', async (t) => {
  const input = withPoints(null, points(), true);
  const [first] = input.items;
  const p = await inputPage(input);
  const click = (fb) => p.fire('click', { closest: (s) => (s === '[data-fb]' ? { dataset: { fb, n: first.id } } : null) });
  await click('drop');
  assert.match(p.draw(), new RegExp(`data-drop-form="${first.id}"`));
  await click('keep');
  assert.doesNotMatch(p.draw(), /data-drop-form/);
  await click('drop');
  const sent = [];
  const was = globalThis.fetch;
  t.after(() => { globalThis.fetch = was; });
  const form = { dataset: { dropForm: first.id }, elements: { reason: { value: 'Meant so' } } };
  const submit = () => p.fire('submit', { closest: (s) => (s === '[data-drop-form]' ? form : null) });
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: false, text: async () => 'This point is not on Input. Read the page again.' });
  await submit();
  assert.deepEqual(sent, [['/api/projects/shop/tests/2/drop', { title: 'The voucher is not taken off', reason: 'Meant so' }]]);
  assert.match(p.draw(), /data-drop-form[\s\S]*value="Meant so"[\s\S]*This point is not on Input\./, 'a click that fails says so, and keeps what you typed');
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ message: 'Dropped.' }) });
  await submit();
  assert.match(p.draw(), /Dropped “The voucher is not taken off”\. Tests says so\./);
  assert.doesNotMatch(p.draw(), /data-drop-form/);
});

test('a refused Drop of a point that is gone by then says so above the list, and so does a form whose point left', async (t) => {
  const input = withPoints(null, points(), true);
  const [first] = input.items;
  const p = await inputPage({ ...input, items: [...input.items] });
  const form = { dataset: { dropForm: first.id }, elements: { reason: { value: '' } } };
  const submit = () => p.fire('submit', { closest: (s) => (s === '[data-drop-form]' ? form : null) });
  const click = () => p.fire('click', { closest: (s) => (s === '[data-fb]' ? { dataset: { fb: 'drop', n: first.id } } : null) });
  const was = globalThis.fetch;
  t.after(() => { globalThis.fetch = was; });
  const { state } = await import('../public/shared.js');
  await click();
  globalThis.fetch = async () => {
    state.data.feedback.items.shift();
    return { ok: false, text: async () => 'This point was dropped already. Read the page again.' };
  };
  await submit();
  assert.match(p.draw(), /role="alert">This point was dropped already\./);
  assert.doesNotMatch(p.draw(), /data-drop-form/);
  // Gone before the click was sent: nothing is asked of the server.
  globalThis.fetch = async () => assert.fail('nothing to send');
  await submit();
  assert.match(p.draw(), /role="alert">This point is not on Input any more, so nothing was dropped\./);
});

test('on the board a point stands under the epic of its brief, and a report it can’t read gets a line', async (t) => {
  const b = await board(t, {
    start: { issues: [fakeIssue(12, { title: 'Carts', labels: { nodes: [{ name: 'epic' }] } })] },
    prepare: async (dir) => {
      const data = join(dir, 'data', 'p');
      for (const folder of ['tests', 'briefs']) await mkdir(join(data, folder), { recursive: true });
      await writeFile(join(data, 'briefs', 'carts.md'), '# Carts\nStatus: approved\nEpic: #12\n');
      await writeFile(join(data, 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-03T12:00:00Z', brief: 'carts', findings: [finding('The cart forgets')] }));
      await writeFile(join(data, 'tests', '2.json'), JSON.stringify({ createdAt: '2026-05-04T12:00:00Z', findings: 'none' }));
    },
  });
  const answer = await b.get();
  const point = answer.feedback.items.find((x) => x.name === 'The cart forgets');
  assert.equal(point.epic?.number, 12, JSON.stringify(answer.feedback.items));
  assert.ok(answer.notices.includes('The findings of test report 2 can’t be read, so none of its bugs is on Input.'), answer.notices.join('\n'));
});

/** Reports newest first, as the page has them: the latest one holds what can still be picked. */
const latestReports = () => pageReports(
  { n: 2, createdAt: '2026-05-04T12:00:00Z', findings: [finding('A larger button', { kind: 'improvement' }), finding('Should the cart keep longer?', { kind: 'question', sure: undefined }), finding('The total jumps', { sure: false }), finding('The voucher is not taken off'), finding('Solved since', { kind: 'improvement', status: 'resolved' })] },
  { n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('A wider field', { kind: 'improvement' })] },
);
const pick = (more) => pickRecords({ reports: latestReports(), saved: [], report: 2, titles: ['A larger button'], now: new Date('2026-05-05T12:00:00Z'), ...more });
const picked = (title, more = {}) => ({ report: 2, title, kind: 'improvement', status: 'picked', at: '2026-05-05T12:00:00.000Z', ...more });

test('a click on "Send to Input" gives one file for each ticked point, with its own kind', () => {
  const records = pick({ titles: [' A larger button', 'The total jumps', 'Should the cart keep longer?', 'A larger button'] });
  assert.deepEqual(records, [picked('A larger button'), picked('The total jumps', { kind: 'bug' }), picked('Should the cart keep longer?', { kind: 'question' })]);
});

test('"Send to Input" is refused whole for an older report, an empty list and a point that can’t be picked', () => {
  const not = /This point can’t be sent to Input\./;
  assert.throws(() => pick({ report: 1, titles: ['A wider field'] }), /This is not the latest test report any more\./);
  for (const titles of [[], undefined, 'A larger button', [''], [5]]) assert.throws(() => pick({ titles }), /Tick a point first\./, JSON.stringify(titles));
  for (const title of ['No such point', 'A wider field', 'Solved since']) assert.throws(() => pick({ titles: ['A larger button', title] }), not, title);
  assert.throws(() => pick({ titles: ['The voucher is not taken off'] }), /This point is on Input already\./);
  assert.throws(() => pick({ saved: [picked('A larger button')] }), /This point is on Input already\./);
  const gone = { dropped: /dropped already/, posted: /has a ticket already/, asked: /The lead is writing/ };
  for (const [status, why] of Object.entries(gone)) assert.throws(() => pick({ saved: [picked('A larger button'), picked('A larger button', { status })] }), why, status);
});

test('a picked point stands on Input with its own kind, and after Drop no more', () => {
  const saved = pick({ titles: ['A larger button'] });
  const input = withPoints(null, testPoints({ reports: latestReports(), saved }).points, true);
  const row = rowOf(page(input), 'A larger button');
  assert.match(row, /<span class="tag">Improvement<\/span>[\s\S]*From a test[\s\S]*data-fb="drop"/);
  const dropped = dropRecord({ reports: latestReports(), saved, report: 2, title: 'A larger button' });
  assert.deepEqual(testPoints({ reports: latestReports(), saved: [...saved, dropped] }).points.map((p) => p.title), ['The voucher is not taken off']);
});

test('a picked point gets a ticket as a sure bug does, and keeps its kind', () => {
  const saved = pick({ titles: ['A larger button'] });
  const asked = askRecord({ reports: latestReports(), saved, report: 2, title: 'A larger button' });
  assert.deepEqual([asked.kind, asked.status], ['improvement', 'asked']);
  assert.equal(testPoints({ reports: latestReports(), saved: [...saved, asked] }).points.find((p) => p.title === 'A larger button').asked, true);
  const posted = { ...asked, status: 'posted', issue: 7 };
  assert.ok(!testPoints({ reports: latestReports(), saved: [...saved, posted] }).points.some((p) => p.title === 'A larger button'));
  const marked = markPoints({ reports: latestReports() }, testPoints({ reports: latestReports(), saved: [...saved, posted] }));
  assert.equal(marked.reports[0].findings[0].ticket.number, 7);
});

test('a picked point of an older report stays, a solved one leaves, and one that is gone gets a line', () => {
  const older = [picked('A wider field', { report: 1 })];
  assert.ok(testPoints({ reports: latestReports(), saved: older }).points.some((p) => p.title === 'A wider field'));
  const solved = testPoints({ reports: latestReports(), saved: [picked('Solved since')] });
  assert.deepEqual([solved.points.length, solved.problems], [1, []]);
  const lost = testPoints({ reports: latestReports(), saved: [picked('Renamed'), picked('Older', { report: 9 })] });
  assert.deepEqual(lost.problems, ['The point “Renamed” you sent to Input is not in test report 2 any more, so it is not on Input.', 'The point “Older” you sent to Input is not in test report 9 any more, so it is not on Input.']);
});

test('Tests has a tick only for a point of the latest report that can still be picked, and says why the button is off', async () => {
  const element = () => ({ addEventListener() {}, classList: { toggle() {} }, querySelector: () => null, querySelectorAll: () => [] });
  globalThis.document ??= { getElementById: element };
  globalThis.location ??= { hash: '' };
  const { testsHtml } = await import('../public/tests.js');
  const reports = latestReports();
  const saved = [picked('Should the cart keep longer?', { kind: 'question' })];
  const tests = markPoints({ reports }, testPoints({ reports, saved }));
  const html = (pick) => testsHtml({ id: 'shop', name: 'Shop', tests }, { ago: () => 'then', folds: {}, pick: { picked: new Set(), ...pick } });
  const ticks = [...html().matchAll(/data-test-pick="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(ticks, ['The total jumps', 'A larger button'], 'no sure bug, solved point, picked point or point of an older report');
  assert.match(html(), /<button type="button" id="tests-send" disabled aria-describedby="tests-send-why">Send to Input<\/button> <span class="muted" id="tests-send-why">Tick a point first\.<\/span>/);
  assert.match(html({ picked: new Set(['A larger button']) }), /<button type="button" id="tests-send">Send to Input<\/button>/);
  assert.match(html({ picked: new Set(['A larger button']) }), /data-test-pick="A larger button"[^>]* checked/);
  const sending = html({ picked: new Set(['A larger button']), busy: true });
  assert.match(sending, /id="tests-send" disabled[\s\S]*Sending…/);
  const of = sending.split('<li').find((s) => s.includes('Should the cart keep longer?'));
  assert.match(of, /On Input[\s\S]*Open it on Input/);
});

test('the title on the button of Drop stays plain text', () => {
  const tricky = pageReports({ n: 1, createdAt: '2026-05-03T12:00:00Z', findings: [finding('<img src=x onerror=alert(1)> "quoted"')] });
  const html = page(withPoints(null, testPoints({ reports: tricky }).points, true));
  assert.match(html, /Drop<span class="visually-hidden"> &lt;img src=x onerror=alert\(1\)&gt; &quot;quoted&quot;<\/span>/);
  assert.doesNotMatch(html, /<img/);
});

/** The board with a public repository and a report with two points to pick. */
const pickBoard = (t) => board(t, {
  start: { isPrivate: false },
  prepare: async (dir) => {
    await mkdir(join(dir, 'data', 'p', 'tests'), { recursive: true });
    await writeFile(join(dir, 'data', 'p', 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-03T12:00:00Z', findings: [finding('A larger button', { kind: 'improvement' }), finding('The total jumps', { sure: false }), finding('The cart forgets')] }));
  },
});

test('the click on "Send to Input" writes one file per point, and nothing is asked of or sent to GitHub', async (t) => {
  const b = await pickBoard(t);
  await b.get();
  const calls = (await b.fake.calls()).length;
  const titles = ['A larger button', 'The total jumps'];
  const answer = await b.post('tests/1/ideas', { titles });
  assert.equal(answer.status, 200, answer.text);
  assert.match(answer.text, /Sent to Input: 2 points\./);
  assert.equal((await b.fake.calls()).length, calls, 'the click asks GitHub nothing');
  const dir = join(b.dir, 'data', 'p', 'test-points');
  assert.deepEqual((await readdir(dir)).sort(), ['1.json', '2.json']);
  assert.equal(JSON.parse(await readFile(join(dir, '2.json'), 'utf8')).status, 'picked');
  const after = await b.get();
  assert.deepEqual(after.feedback.items.map((x) => [x.name, x.type]).sort(), [['A larger button', 'improvement'], ['The cart forgets', 'bug'], ['The total jumps', 'bug']]);
  const again = await b.post('tests/1/ideas', { titles });
  assert.deepEqual([again.status, again.text], [409, 'This point is on Input already. Read the page again.']);
});

test('the route of "Send to Input" refuses another host name and another page', async (t) => {
  const b = await pickBoard(t);
  const url = `${b.base}/api/projects/p/tests/1/ideas`;
  const body = JSON.stringify({ titles: ['A larger button'] });
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://example.test' }, body })).status, 403);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain', origin: b.base }, body })).status, 403);
  const elsewhere = await new Promise((resolve, reject) => request(url, { method: 'POST', headers: { host: 'example.test', origin: b.base, 'content-type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end(body));
  assert.equal(elsewhere, 403);
  await assert.rejects(readdir(join(b.dir, 'data', 'p', 'test-points')), /ENOENT/);
});

test('two clicks on a point at the same moment save it once', async (t) => {
  const b = await pickBoard(t);
  await b.get();
  const answers = await Promise.all([1, 2].map(() => b.post('tests/1/drop', { title: 'The cart forgets' })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409], answers.map((a) => a.text).join(' '));
  assert.match(answers.find((a) => a.status === 409).text, /Your other point is still being saved\./);
  assert.deepEqual(await readdir(join(b.dir, 'data', 'p', 'test-points')), ['1.json']);
});

/** Just enough of the page to tick a point on Tests and send it. */
async function testsPage(t, reports) {
  await inputPage(withPoints(null, [], true)); // the same page as that of the other tab, with its elements
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const view = elements.get('view');
  const { hooks, state } = await import('../public/shared.js');
  const { drawTests } = await import('../public/tests-tab.js');
  const data = (list) => ({ id: 'shop', name: 'Shop', tests: { reports: list } });
  state.data = data(reports);
  let drawn = '';
  Object.assign(hooks, { render: () => { drawn = drawTests(state.data); }, load: async () => {} });
  hooks.render();
  const was = globalThis.fetch;
  t.after(() => { globalThis.fetch = was; });
  const fire = (type, target) => Promise.all(view.on[type].map((f) => f({ target: { id: '', dataset: {}, closest: () => null, ...target }, preventDefault() {} })));
  return {
    drawn: () => drawn,
    tick: (title, checked = true) => fire('change', { dataset: { testPick: title }, checked }),
    send: () => fire('click', { closest: (s) => (s === '#tests-send' ? {} : null) }),
    /** What the next read of the board brings. */
    reads: (list) => { hooks.load = async () => { state.data = data(list); hooks.render(); }; },
  };
}

test('"Send to Input" sends the report and the ticked titles, and says how many went', async (t) => {
  const p = await testsPage(t, latestReports());
  const sent = [];
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: true, json: async () => ({ message: 'Sent to Input: 1 point.' }) });
  await p.tick('A larger button');
  await p.tick('The total jumps');
  await p.tick('The total jumps', false);
  await p.send();
  assert.deepEqual(sent, [['/api/projects/shop/tests/2/ideas', { titles: ['A larger button'] }]]);
  assert.match(p.drawn(), /id="tests-sent" tabindex="-1">Sent to Input: 1 point\./);
  assert.doesNotMatch(p.drawn(), / checked/);
});

test('a refusal is still said when a newer report came in meanwhile', async (t) => {
  const older = latestReports();
  const newer = pageReports({ n: 3, createdAt: '2026-05-06T12:00:00Z', findings: [finding('Another one', { kind: 'improvement' })] }, { n: 2, createdAt: '2026-05-04T12:00:00Z', findings: [] });
  const p = await testsPage(t, older);
  await p.tick('A larger button');
  p.reads(newer);
  globalThis.fetch = async () => ({ ok: false, text: async () => 'This is not the latest test report any more. Read the page again.' });
  await p.send();
  assert.match(p.drawn(), /data-test-pick="Another one"/);
  assert.match(p.drawn(), /role="alert">This is not the latest test report any more\./);
});

test('of two points with one title, the one that is not solved is picked', () => {
  const reports = pageReports({ n: 2, createdAt: '2026-05-04T12:00:00Z', findings: [finding('Same', { kind: 'improvement', status: 'resolved' }), finding('Same', { kind: 'question', sure: undefined })] });
  const saved = pickRecords({ reports, saved: [], report: 2, titles: ['Same'] });
  assert.equal(saved[0].kind, 'question');
  assert.deepEqual(testPoints({ reports, saved }).points.map((p) => [p.title, p.kind]), [['Same', 'question']]);
});

test('"Send to Input" takes as much text as the other buttons', async (t) => {
  const many = Array.from({ length: 80 }, (_, i) => finding(`Invented point ${i} ${'long '.repeat(30)}`.trim(), { kind: 'improvement' }));
  const b = await board(t, {
    start: { isPrivate: false },
    prepare: async (dir) => {
      await mkdir(join(dir, 'data', 'p', 'tests'), { recursive: true });
      await writeFile(join(dir, 'data', 'p', 'tests', '1.json'), JSON.stringify({ createdAt: '2026-05-03T12:00:00Z', findings: many }));
    },
  });
  await b.get();
  const titles = many.map((f) => f.title);
  assert.ok(JSON.stringify({ titles }).length > 12_000);
  const answer = await b.post('tests/1/ideas', { titles });
  assert.equal(answer.status, 200, answer.text);
});
