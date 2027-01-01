// The screen Input: ideas, feedback and bug reports in one list, and the panel "Add". Every `gh` here is a stand-in with invented answers.
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { buildFeedback } from '../src/feedback.mjs';
import { ideaArgs } from '../src/github.mjs';
import { cleanIdea, partLine } from '../src/ideas.mjs';
import { partsOf } from '../public/parts.js';
import { addHtml, inputHtml, SHOWN } from '../public/input.js';
import { demoProject, issue } from './demo.mjs';
import { startServer } from './free-port.mjs';
import { callsIn } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const MAP = '# Parts\n\n## Shop\nSells.\n- place: middle, module\n\n## Checkout\nTakes the order.\n- place: middle, module\n';
const CLOSED = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-20T10:00:00Z' };
const report = (n, labels = [], over = {}) => issue(n, `Report ${n}`, { labels: ['feedback', ...labels], ...over });
const added = (n, labels = [], over = {}) => issue(n, `Added ${n}`, { labels: ['idea', ...labels], ...over });
const ISSUES = [
  report(1, ['kind:bug'], { body: '**Part:** Checkout\n**Page:** Order' }),
  report(2, ['kind:idea'], { body: 'This is a bug, a real bug!' }),
  report(3, ['status:accepted']),
  added(4, [], { body: '**Part:** Shop' }),
  added(5, ['kind:feedback']),
  added(6, ['kind:bug'], CLOSED),
  report(7, ['status:ticket']),
  added(8, [], { ...CLOSED, stateReason: 'NOT_PLANNED' }),
];
const CARDS = [{ number: 7, id: '7', key: 'FB-7', column: 'building' }];
const list = (issues = ISSUES) => buildFeedback({ issues, isPrivate: true, cards: CARDS });
const D = { name: 'Demo', repo: 'o/r', map: { text: MAP } };
const R = { project: 'demo', view: 'feedback' };
const ui = (more) => ({ href: (r) => `#/${r.view}/${r.item ?? ''}`, ic: () => '', ago: () => 'then', fb: {}, ...more });
const page = (more, f = list()) => inputHtml(D, R, f, null, { building: 'Building' }, ui(more));
/** The numbers of the rows of one group, in order. */
const rows = (html, group) => {
  const from = html.indexOf(`in-group in-${group}`);
  if (from < 0) return [];
  const rest = html.slice(from + 10);
  const end = rest.indexOf('class="in-group ');
  return [...rest.slice(0, end < 0 ? rest.length : end).matchAll(/<li class="in-row[^"]*" data-n="(\d+)"/g)].map((m) => Number(m[1]));
};
const row = (html, n) => html.split('<li class="in-row').find((s) => s.includes(`data-n="${n}"`)).split('</li>')[0];
const tagOf = (html, n) => /<span class="in-kind"><span class="tag">(\w+)</.exec(row(html, n))[1];

test('reports and ideas come out as one list: what has no stars newest first, then Done and Rejected, each with its kind', () => {
  assert.deepEqual(list().items.map((x) => [x.number, x.column, x.type]), [
    [7, 'progress', 'feedback'], [5, 'accepted', 'feedback'], [4, 'accepted', 'idea'], [3, 'accepted', 'feedback'], [2, 'new', 'feedback'], [1, 'new', 'bug'], [6, 'done', 'bug'], [8, 'rejected', 'idea'],
  ]);
  const html = page();
  assert.match(html, /<h1>Input<\/h1><p>Everything you and the users of Demo want from it/);
  assert.deepEqual(['unrated', 'rated', 'done', 'rejected'].map((g) => rows(html, g)), [[7, 5, 4, 3, 2, 1], [], [6], [8]]);
  assert.deepEqual([1, 2, 4, 5, 6].map((n) => tagOf(html, n)), ['Bug', 'Feedback', 'Idea', 'Feedback', 'Bug']);
  assert.match(row(html, 1), /From the app, page Order · then/);
  assert.match(row(html, 4), /Your idea · then/);
  assert.match(row(html, 5), /Your feedback · then/);
  // What became a ticket shows its key, a link to it, and the column it is in.
  assert.match(row(html, 7), /<a id="input-card-7" href="#\/board\/7">FB-7<\/a><span class="tag making">Building<\/span>/);
  assert.match(row(html, 1), /<span class="tag part">Checkout<\/span>/);
  assert.match(row(html, 3), /No part yet/);
});

test('the kind follows the labels only: a report without kind:bug is feedback, whatever its text says', () => {
  const one = (i) => list([i]).items[0].type;
  assert.equal(one(report(1, [], { title: 'Bug: crash', body: 'It is a bug.' })), 'feedback');
  assert.equal(one(report(1, ['kind:idea'])), 'feedback');
  assert.equal(one(report(1, ['kind:bug'])), 'bug');
  assert.equal(one(added(1, [], { title: 'A bug' })), 'idea');
  assert.equal(one(added(1, ['kind:bug'])), 'bug');
  assert.equal(one(added(1, ['kind:feedback'])), 'feedback');
});

test('Ideas, Feedback, Bugs and Part narrow the list, and the numbers in the bar stay those of the whole list', () => {
  const numbers = (html) => [...html.matchAll(/<li class="in-row[^"]*" data-n="(\d+)"/g)].map((m) => Number(m[1]));
  const bar = (html) => [...html.matchAll(/data-in-kind="(\w*)" aria-pressed="(\w+)">(\w+) <span class="count">(\d+)</g)].map((m) => `${m[3]} ${m[4]}${m[2] === 'true' ? '*' : ''}`);
  // What is done or rejected is not counted: it waits for nothing.
  assert.deepEqual(bar(page()), ['All 6*', 'Ideas 1', 'Feedback 4', 'Bugs 1']);
  assert.deepEqual(numbers(page({ kind: 'idea' })), [4, 8]);
  assert.deepEqual(numbers(page({ kind: 'bug' })), [1, 6]);
  assert.deepEqual(numbers(page({ kind: 'feedback' })), [7, 5, 3, 2]);
  assert.deepEqual(numbers(page({ part: 'm:Checkout' })), [1]);
  assert.deepEqual(numbers(page({ kind: 'idea', part: 'm:Shop' })), [4]);
  assert.deepEqual(bar(page({ kind: 'bug', part: 'm:Checkout' })), ['All 6', 'Ideas 1', 'Feedback 4', 'Bugs 1*']);
  assert.match(page({ kind: 'idea', part: 'm:Checkout' }), /No ideas for Checkout\. <button type="button" class="quiet" id="input-show-all" data-in-all>Show all 6</);
  // A map without modules shows nothing about parts.
  const bare = inputHtml({ name: 'Demo', repo: 'o/r' }, R, list(), null, {}, ui({ part: 'm:Shop' }));
  assert.doesNotMatch(bare, /part-filter|class="tag part"/);
  assert.equal(numbers(bare).length, 8);
});

test('a group shows its first rows and counts the rest', () => {
  const many = list(Array.from({ length: SHOWN + 3 }, (_, i) => report(100 + i)));
  assert.equal(rows(page({}, many), 'unrated').length, SHOWN);
  assert.match(page({}, many), /data-in-more="unrated">Show 3 more</);
  assert.equal(rows(page({ more: new Set(['unrated']) }, many), 'unrated').length, SHOWN + 3);
});

test('a very long line in a report does not hold up the board or the page', () => {
  const long = `a${'_'.repeat(60000)}a`;
  const from = Date.now();
  assert.equal(list([report(1, [], { body: `Page: ${long}` })]).items[0].page.length, 60);
  assert.deepEqual(partsOf(`Part: ${long}`, { parts: [] }).unknown, [long]);
  assert.ok(Date.now() - from < 3000, `${Date.now() - from} ms`);
});

/* ---------- the clicks: a page in which the listeners of the module can be reached ---------- */
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const on = {};
    elements.set(id, {
      id, on, value: '', textContent: '', innerHTML: '', open: false, dataset: {},
      addEventListener: (type, f) => (on[type] ??= []).push(f),
      focus() {}, setSelectionRange() {}, dispatchEvent() {}, querySelector: () => null, querySelectorAll: () => [],
      showModal() { this.open = true; }, close() { this.open = false; },
    });
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element };
const pageEvents = {};
globalThis.addEventListener = (type, f) => (pageEvents[type] = f);
globalThis.location = { hash: '#/demo/feedback' };
const { hooks, state } = await import('../public/shared.js');
const { drawAway, drawFeedback, inputShown } = await import('../public/feedback-tab.js');
Object.assign(hooks, { render() {}, load: async () => {} });

const fire = (id, type, target) => Promise.all((element(id).on[type] ?? []).map((f) => f({ target: { id: '', value: '', dataset: {}, closest: () => null, ...target }, preventDefault() {} })));
/** A click on an element that answers to this selector. */
const click = (id, selector, dataset = {}) => fire(id, 'click', { closest: (s) => (s === selector ? { dataset } : null) });
/** What the page sends, with the answer the server would give. */
async function sent(run, answer = { ok: true, message: 'Done.' }) {
  const was = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return { ok: answer.ok, text: async () => answer.message, json: async () => ({ message: answer.message }) };
  };
  try {
    await run();
  } finally {
    globalThis.fetch = was;
  }
  return calls;
}

test('every action of today is on its row and goes the same way', async () => {
  const html = page();
  assert.match(row(html, 1), /data-fb="accept" data-n="1">Accept<[\s\S]*data-fb="reject" data-n="1">Reject</);
  assert.match(row(html, 3), /data-fb="ticket" data-n="3">Make ticket<[\s\S]*data-fb="reject" data-n="3"/);
  assert.match(row(html, 4), /data-idea-ticket data-n="4">Make ticket</);
  assert.doesNotMatch(row(html, 7), /data-fb=|data-idea-ticket/);
  assert.match(page({ fb: { rejecting: 1, reason: 'Not "now"' } }), /data-fb-form="1">[\s\S]*value="Not &quot;now&quot;"[\s\S]*write no names/);

  state.data = { id: 'demo', feedback: list() };
  const form = { dataset: { fbForm: '1' }, elements: { reason: { value: 'Not now' } } };
  const calls = await sent(async () => {
    await click('view', '[data-fb]', { fb: 'accept', n: '1' });
    await click('view', '[data-fb]', { fb: 'ticket', n: '3' });
    await click('view', '[data-idea-ticket]', { n: '4' });
    await click('view', '[data-fb]', { fb: 'reject', n: '1' });
    await fire('view', 'submit', { closest: (s) => (s === '[data-fb-form]' ? form : null) });
  });
  assert.deepEqual(calls, [
    ['/api/projects/demo/feedback/1/accept', {}],
    ['/api/projects/demo/feedback/3/ticket', {}],
    ['/api/projects/demo/ideas/4/ticket', {}],
    ['/api/projects/demo/feedback/1/reject', { reason: 'Not now' }],
  ]);
});

test('the buttons of the bar, "Show more" and "Show all" change what the page draws', async () => {
  const d = { ...D, id: 'demo', columns: [], feedback: list([...Array.from({ length: SHOWN + 1 }, (_, i) => report(100 + i, ['kind:bug'])), added(4)]) };
  state.data = d;
  const drawn = () => drawFeedback(d, R);
  await click('view', '[data-in-kind]', { inKind: 'idea' });
  assert.match(drawn(), /data-in-kind="idea" aria-pressed="true"/);
  assert.deepEqual(rows(drawn(), 'unrated'), [4]);
  await click('view', '[data-in-all]');
  assert.match(drawn(), /data-in-kind="" aria-pressed="true"/);
  assert.equal(rows(drawn(), 'unrated').length, SHOWN);
  await click('view', '[data-in-more]', { inMore: 'unrated' });
  assert.equal(rows(drawn(), 'unrated').length, SHOWN + 2);
});

test('"Add" sends the kind, the text and the part that were chosen; a refusal keeps them, and Cancel keeps nothing', async () => {
  state.data = { id: 'demo', map: { text: MAP }, feedback: list() };
  const type = async () => {
    await click('view', '[data-in-add]');
    await fire('add', 'change', { name: 'kind', value: 'bug' });
    await fire('add', 'input', { id: 'add-text', value: 'The mail is late' });
    await fire('add', 'change', { id: 'add-part', value: 'Checkout' });
  };
  await type();
  assert.equal(element('add').open, true);
  assert.match(element('add').innerHTML, /<option>Checkout<\/option>/);
  const calls = await sent(() => fire('add', 'submit'), { ok: false, message: 'GitHub did not answer.' });
  assert.deepEqual(calls, [['/api/projects/demo/ideas', { kind: 'bug', text: 'The mail is late', part: 'Checkout', stars: 0 }]]);
  assert.equal(element('add').open, true);
  assert.match(element('add').innerHTML, /This was not added[\s\S]*GitHub did not answer\./);
  assert.match(element('add').innerHTML, />The mail is late<\/textarea>/);
  await sent(() => fire('add', 'submit'));
  assert.equal(element('add').open, false);
  await type();
  await click('add', '[data-add-close]');
  assert.equal(element('add').open, false);
  await click('view', '[data-in-add]');
  assert.match(element('add').innerHTML, /><\/textarea>/);
  assert.match(element('add').innerHTML, /id="add-kind-idea" value="idea" checked/);
  await fire('add', 'cancel');
  assert.equal(element('add').open, false);
});

test('going to another page closes the panel and keeps what is typed, until it has been added', async () => {
  state.data = { id: 'other', map: { text: MAP }, feedback: list() };
  await click('view', '[data-in-add]');
  await fire('add', 'input', { id: 'add-text', value: 'Half a thought' });
  pageEvents.hashchange();
  assert.equal(element('add').open, false);
  await click('view', '[data-in-add]');
  assert.match(element('add').innerHTML, />Half a thought<\/textarea>/);
  // Back in the browser while it is on its way: it is added all the same, and the draft is gone.
  await sent(async () => {
    const going = fire('add', 'submit');
    pageEvents.hashchange();
    await going;
  });
  await click('view', '[data-in-add]');
  assert.match(element('add').innerHTML, /><\/textarea>/);
  await fire('add', 'cancel');
});

test('an opened Done or Rejected stays open when the page is drawn again', async () => {
  const d = { ...D, id: 'folds', columns: [], feedback: list() };
  state.data = d;
  const open = (id) => new RegExp(`data-in-fold="${id}" open>`).test(drawFeedback(d, R));
  assert.equal(open('done'), false);
  await fire('view', 'toggle', { dataset: { inFold: 'done' }, open: true });
  assert.deepEqual([open('done'), open('rejected')], [true, false]);
  await fire('view', 'toggle', { dataset: { inFold: 'done' }, open: false });
  assert.equal(open('done'), false);
});

test('the panel keeps to the kind you chose, shows a failure after a second Escape, and what you added is in sight', async () => {
  const d = { ...D, id: 'more', columns: [], feedback: list(Array.from({ length: SHOWN + 1 }, (_, i) => added(100 + i))) };
  state.data = d;
  const focused = [];
  for (const k of ['idea', 'bug']) element(`add-kind-${k}`).focus = () => focused.push(k);
  await click('view', '[data-in-add]');
  await fire('add', 'change', { name: 'kind', value: 'bug' });
  pageEvents.hashchange();
  await click('view', '[data-in-add]');
  assert.deepEqual(focused, ['idea', 'bug']);
  await fire('add', 'input', { id: 'add-text', value: 'The mail is late' });
  await sent(async () => {
    const going = fire('add', 'submit');
    element('add').close();
    await going;
  }, { ok: false, message: 'GitHub did not answer.' });
  assert.equal(element('add').open, true);
  assert.equal(rows(drawFeedback(d, R), 'unrated').length, SHOWN);
  await sent(() => fire('add', 'submit'));
  assert.equal(rows(drawFeedback(d, R), 'unrated').length, SHOWN + 1);
});

test('"Show all" has no number when nothing is open', () => {
  assert.match(page({ kind: 'bug' }, list([added(1, [], CLOSED)])), /No bugs\. <button type="button" class="quiet" id="input-show-all" data-in-all>Show all</);
});

test('a click that is refused is said on its row, and above the list only when that row is not there', () => {
  const fb = { notice: 'GitHub did not answer.', at: 3 };
  const html = page({ fb });
  assert.match(row(html, 3), /<p class="notice" role="alert">GitHub did not answer\./);
  assert.equal(html.match(/GitHub did not answer\./g).length, 1);
  const hidden = page({ fb, kind: 'idea' });
  assert.equal(hidden.match(/GitHub did not answer\./g).length, 1);
  assert.doesNotMatch(row(hidden, 4), /did not answer/);
});

test('the name of a report is text on its row, not HTML', () => {
  const html = page({}, list([report(1, [], { title: '<img src=x onerror=alert(1)>' })]));
  assert.doesNotMatch(html, /<img/);
  assert.match(row(html, 1), /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('a filter that hides new reports says how many and which, with a button to show them', () => {
  assert.match(page({ kind: 'idea' }), /This filter hides 2 reports that wait for you:<\/strong> “Report 2”, “Report 1”\.\s*<button type="button" class="quiet" id="input-show-hidden" data-in-all>/);
  assert.match(page({ kind: 'bug' }), /hides 1 report that waits for you:<\/strong> “Report 2”\./);
  assert.doesNotMatch(page(), /This filter hides/);
  const many = list(Array.from({ length: 5 }, (_, i) => report(i + 1)));
  assert.match(page({ kind: 'idea' }, many), /“Report 3” and 2 more\./);
});

test('every link and button of a row has an id the page gives the keyboard back to', () => {
  const html = page({ fb: { rejecting: 1 } });
  const controls = [...html.matchAll(/<li class="in-row[\s\S]*?<\/li>/g)].flatMap((m) => m[0].match(/<(?:a|button) [^>]*>/g));
  assert.ok(controls.length > 10);
  for (const c of controls) assert.match(c, / id="input-/);
  assert.equal(new Set(controls.map((c) => / id="([^"]+)"/.exec(c)[1])).size, controls.length);
});

test('when no answer comes, the panel does not say it was not added', async () => {
  state.data = { id: 'quiet', map: { text: MAP }, feedback: list() };
  await click('view', '[data-in-add]');
  await fire('add', 'input', { id: 'add-text', value: 'Half a thought' });
  const was = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  try {
    await fire('add', 'submit');
  } finally {
    globalThis.fetch = was;
  }
  assert.match(element('add').innerHTML, /It is not known whether this was added\.[\s\S]*Look in the list before/);
  assert.doesNotMatch(element('add').innerHTML, /This was not added/);
  await sent(() => fire('add', 'submit'), { ok: false, message: 'GitHub said no.' });
  assert.match(element('add').innerHTML, /This was not added\.<\/strong> GitHub said no\./);
  await fire('add', 'cancel');
});

/* ---------- what goes to GitHub ---------- */

test('what the panel sends has the kind as a label and the module as a line; an empty text is refused; no HTML', () => {
  const args = (over) => ideaArgs({ repo: 'o/r', isPrivate: true, text: 'The mail is late', modules: ['Checkout'], ...over });
  const bug = args({ kind: 'bug', part: 'Checkout' });
  assert.deepEqual(bug.issue.slice(-4), ['--label', 'idea', '--label', 'kind:bug']);
  assert.equal(bug.issue[bug.issue.indexOf('--body') + 1], '**Part:** Checkout\n\nThe mail is late');
  assert.equal(bug.issue[bug.issue.indexOf('--title') + 1], 'The mail is late');
  assert.deepEqual(bug.kind.slice(0, 3), ['label', 'create', 'kind:bug']);
  assert.deepEqual(args({ kind: 'feedback' }).issue.slice(-2), ['--label', 'kind:feedback']);
  const plain = args({ kind: 'idea', part: '' });
  assert.equal(plain.kind, undefined);
  assert.deepEqual(plain.issue.slice(-2), ['--label', 'idea']);
  assert.equal(plain.issue[plain.issue.indexOf('--body') + 1], 'The mail is late');
  assert.throws(() => args({ text: '  ' }), /Type the idea first/);
  assert.throws(() => args({ kind: 'epic' }), /Choose what it is/);
  assert.throws(() => args({ part: 'Nowhere' }), /not on the map/);
  assert.throws(() => partLine('Checkout\n## x', ['Checkout']), /not on the map/);
  assert.equal(cleanIdea('<img src=x> and </p> and <!-- hidden --> but a < b'), '‹img src=x> and ‹/p> and ‹!-- hidden --> but a < b');
  assert.doesNotMatch(addHtml({ kind: 'idea', text: '</textarea><script>', part: '' }, ['<b>']), /<script>|<b>/);
});

/** A `gh` that logs every call and answers with a repository without issues; `isPrivate` is what it says about it. */
async function fakeGh(isPrivate) {
  const bin = await mkdtemp(join(tmpdir(), 'input-gh-'));
  const log = join(bin, 'calls.log');
  const nothing = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const api = JSON.stringify({ data: { repository: { isPrivate, issues: nothing, pullRequests: nothing } } });
  await writeFile(join(bin, 'package.json'), '{"type":"commonjs"}');
  await writeFile(join(bin, 'gh'), `#!${process.execPath}
const a = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
// There is no docs/map.md on the invented GitHub, so the draft on this computer is the map.
if (a.join(' ').includes('contents/docs/')) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
if (a[0] === 'api') console.log(${JSON.stringify(api)});
else if (a[0] === 'label') console.log('ok');
else if (a[0] === 'issue' && a[1] === 'create') console.log('https://example.test/o/r/issues/7');
else process.exit(1);
`);
  await chmod(join(bin, 'gh'), 0o755);
  return { bin, calls: () => callsIn(log) };
}

/** A copy of the board's code with its own data and a draft map, so nothing of the real board is touched. */
async function board(isPrivate, run) {
  const dir = await mkdtemp(join(tmpdir(), 'board-input-'));
  for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(root, n), join(dir, n), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'o/r' }] }));
  await mkdir(join(dir, 'data', 'demo'), { recursive: true });
  await writeFile(join(dir, 'data', 'demo', 'map.md'), MAP);
  const fake = await fakeGh(isPrivate);
  const { server, port } = await startServer({ cwd: dir, env: { ...process.env, PATH: `${fake.bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') } });
  const at = `http://localhost:${port}`;
  const add = (body) => fetch(`${at}/api/projects/demo/ideas`, { method: 'POST', headers: { 'content-type': 'application/json', origin: at }, body: JSON.stringify(body) });
  try {
    await run({ add, read: async () => (await fetch(`${at}/api/projects/demo`)).json(), writes: async () => (await fake.calls()).filter((a) => a[0] !== 'api') });
  } finally {
    server.kill();
    await removeTempDir(dir);
    await removeTempDir(fake.bin);
  }
}

test('the server writes the kind and the module it was sent, and refuses a module that is not on the map', async () => {
  await board(true, async ({ add, writes }) => {
    const refused = await add({ kind: 'bug', text: 'The mail is late', part: 'Nowhere' });
    assert.equal(refused.status, 409);
    assert.match(await refused.text(), /not on the map/);
    assert.equal((await add({ kind: 'epic', text: 'x' })).status, 409);
    assert.deepEqual(await writes(), []);
    const res = await add({ kind: 'bug', text: 'The mail is <b>late</b>', part: 'Checkout' });
    assert.equal(res.status, 200, await res.clone().text());
    const create = (await writes()).find((a) => a[0] === 'issue');
    assert.equal(create[create.indexOf('--body') + 1], '**Part:** Checkout\n\nThe mail is ‹b>late‹/b>');
    assert.deepEqual(create.slice(-4), ['--label', 'idea', '--label', 'kind:bug']);
    // GitHub refuses an issue with a label the repository does not have, so both are made first.
    const order = (await writes()).map((a) => `${a[0]} ${a[0] === 'label' ? a[2] : a[1]}`);
    assert.deepEqual(order, ['label idea', 'label kind:bug', 'issue create']);
  });
});

test('a project with a public repository has no Input, and the server refuses a new item for it', async () => {
  await board(false, async ({ add, read, writes }) => {
    assert.equal((await read()).feedback, null);
    const res = await add({ kind: 'bug', text: 'The mail is late' });
    assert.equal(res.status, 409);
    assert.match(await res.text(), /not private/);
    assert.deepEqual(await writes(), []);
  });
});

test('the demo has every kind that can be in a group, and the small project has no list of its own to add to', () => {
  const d = demoProject();
  const { issues, isPrivate } = d.github();
  const f = buildFeedback({ issues, isPrivate });
  const kinds = (column) => [...new Set(f.items.filter((x) => x.column === column).map((x) => x.type))].sort();
  // Nothing you add yourself is new: there is nothing to accept.
  assert.deepEqual(kinds('new'), ['bug', 'feedback']);
  for (const column of ['accepted', 'done', 'rejected']) assert.deepEqual(kinds(column), ['bug', 'feedback', 'idea'], column);
  d.addIdea('Offer a gift card', 'bug', 'Checkout');
  const made = buildFeedback({ issues: d.github().issues, isPrivate: true }).items.find((x) => x.name === 'Offer a gift card');
  assert.deepEqual([made.type, made.body], ['bug', '**Part:** Checkout\n\nOffer a gift card']);
  const planner = d.other('planner').github();
  assert.equal(buildFeedback({ issues: planner.issues, isPrivate: planner.isPrivate }), null);
});

/* ---------- your stars ---------- */
test('the order is what has no stars, newest first, then three, two and one; with the same stars your old order, then the newest', () => {
  const day = (d) => ({ createdAt: `2026-12-${String(d).padStart(2, '0')}T00:00:00Z` });
  const issues = [
    report(1, ['stars:2'], day(1)), report(2, [], day(2)), report(3, ['stars:3'], day(3)), added(4, ['stars:1'], day(4)), added(5, [], day(5)),
    report(6, ['status:accepted', 'stars:2'], day(6)), report(7, ['status:accepted', 'stars:2'], day(7)), report(8, ['status:accepted', 'stars:2'], day(8)),
    report(9, ['stars:3'], { ...day(9), ...CLOSED }),
  ];
  const f = buildFeedback({ issues, isPrivate: true, order: [7, 6] });
  assert.deepEqual(f.items.map((x) => x.number), [5, 2, 3, 7, 6, 8, 1, 4, 9]);
  const html = page({}, f);
  assert.deepEqual(rows(html, 'unrated'), [5, 2]);
  assert.deepEqual(rows(html, 'rated'), [3, 7, 6, 8, 1, 4]);
  assert.match(html, /aria-label="New, no stars yet"[\s\S]*aria-label="By your stars"/);
});

test('a row has three star buttons with a name; a new report with stars still has Accept; what is done only shows them', () => {
  const f = list([report(1, ['stars:2']), report(2, ['stars:1'], CLOSED)]);
  const one = row(page({}, f), 1);
  assert.match(one, /role="group" aria-label="Stars for Report 1"/);
  assert.deepEqual([...one.matchAll(/data-star="(\d)" data-n="1" aria-label="([^"]+)" aria-pressed="(\w+)"><span aria-hidden="true">(.)</g)].map((m) => m.slice(1)), [['1', '1 star', 'false', '★'], ['2', '2 stars', 'true', '★'], ['3', '3 stars', 'false', '☆']]);
  assert.match(one, /data-fb="accept" data-n="1">Accept</);
  assert.match(one, /^ to-accept/);
  const done = row(page({}, f), 2);
  assert.match(done, /role="img" aria-label="1 of 3 stars"/);
  assert.doesNotMatch(done, /data-star/);
  assert.match(page({ fb: { busy: true } }, f), /data-star="1" data-n="1"[^>]* disabled/);
});

test('a click on a star sends that number, and on the number it has it sends none', async () => {
  state.data = { id: 'demo', feedback: list([report(1, ['stars:2'])]) };
  const calls = await sent(async () => {
    await click('view', '[data-star]', { star: '3', n: '1' });
    await click('view', '[data-star]', { star: '2', n: '1' });
  });
  assert.deepEqual(calls, [['/api/projects/demo/feedback/1/stars', { stars: 3 }], ['/api/projects/demo/feedback/1/stars', { stars: 0 }]]);
});

test('stars that were not saved: the row says so, shows the stars it had and offers to try again', async () => {
  const d = { ...D, id: 'unsaved', columns: [], feedback: list([report(1, ['stars:1']), report(2)]) };
  state.data = d;
  await click('view', '[data-fb]', { fb: 'reject', n: '2' });
  await sent(() => click('view', '[data-star]', { star: '3', n: '1' }), { ok: false, message: 'GitHub did not answer.' });
  const one = row(drawFeedback(d, R), 1);
  assert.match(one, /role="alert">The stars were not saved: GitHub did not answer\. <button [^>]*data-star-again="3" data-n="1">Try again</);
  assert.match(one, /aria-label="1 star" aria-pressed="true"/);
  // A rejection that is being typed on another row stays.
  assert.match(drawFeedback(d, R), /data-fb-form="2"/);
  const calls = await sent(() => click('view', '[data-star-again]', { starAgain: '3', n: '1' }));
  assert.deepEqual(calls, [['/api/projects/unsaved/feedback/1/stars', { stars: 3 }]]);
  assert.doesNotMatch(drawFeedback(d, R), /stars were not saved/);
  // Also after stars that were saved.
  assert.match(drawFeedback(d, R), /data-fb-form="2"/);
  await click('view', '[data-fb]', { fb: 'cancel', n: '2' });
});

test('an open item says only what went wrong on itself, with a "Try again" for itself', () => {
  const f = list([added(4), added(5)]);
  const open = (n, fb) => inputHtml(D, R, f, n, {}, ui({ fb }));
  const fb = { notice: 'The stars were not saved.', at: 5, retry: 3 };
  assert.match(open('5', fb), /data-star-again="3" data-n="5"/);
  assert.doesNotMatch(open('4', fb), /were not saved|data-star-again/);
});

test('stars that were not saved are not said in another project, where "Try again" would write', async () => {
  const d = { ...D, id: 'first', columns: [], feedback: list([report(1)]) };
  state.data = d;
  await sent(() => click('view', '[data-star]', { star: '3', n: '1' }), { ok: false, message: 'GitHub did not answer.' });
  assert.match(drawFeedback(d, R), /data-star-again/);
  assert.doesNotMatch(drawFeedback({ ...d, id: 'second' }, R), /were not saved|data-star-again/);
  // A click that went through takes it away again.
  await sent(() => click('view', '[data-star]', { star: '1', n: '1' }));
});

test('after a save the keyboard goes to the star, but not away from what you went on to', async () => {
  state.data = { id: 'focus', columns: [], feedback: list([report(1)]) };
  let focused = 0;
  const view = element('view');
  const find = view.querySelector;
  view.querySelector = (s) => (s === '#input-star-2-1' ? { focus: () => focused++ } : null);
  const give = () => sent(() => click('view', '[data-star]', { star: '2', n: '1' }));
  try {
    await give();
    assert.equal(focused, 1);
    globalThis.document.activeElement = { id: 'fb-reason' };
    await give();
    assert.equal(focused, 1);
  } finally {
    view.querySelector = find;
    delete globalThis.document.activeElement;
  }
});

test('the panel "Add" asks how much you want it, sends the stars, and a second click takes them away', async () => {
  state.data = { id: 'starred', map: { text: MAP }, feedback: list() };
  await click('view', '[data-in-add]');
  assert.match(element('add').innerHTML, /How much do you want it\?[\s\S]*Without stars it stands on top, under “New, no stars yet”/);
  await click('add', '[data-add-star]', { addStar: '2' });
  assert.match(element('add').innerHTML, /id="add-star-2" data-add-star="2" aria-label="2 stars" aria-pressed="true"/);
  await click('add', '[data-add-star]', { addStar: '2' });
  assert.doesNotMatch(element('add').innerHTML, /aria-pressed="true"/);
  await click('add', '[data-add-star]', { addStar: '3' });
  await fire('add', 'input', { id: 'add-text', value: 'A gift card' });
  const calls = await sent(() => fire('add', 'submit'));
  assert.equal(calls[0][1].stars, 3);
});

/** "Add to the list" of project `id`, with the answer held back until `answer` is called. */
async function addLater(id, text) {
  state.data = { id, map: { text: MAP }, feedback: list() };
  await click('view', '[data-in-add]');
  await fire('add', 'input', { id: 'add-text', value: text });
  const was = globalThis.fetch;
  let reply;
  globalThis.fetch = () => new Promise((resolve, reject) => (reply = { resolve, reject }));
  const going = fire('add', 'submit');
  globalThis.fetch = was;
  return async (answer) => {
    if (answer) reply.resolve({ ok: false, text: async () => answer });
    else reply.reject(new TypeError('lost'));
    await going;
  };
}
/** Another address, as a click on a link leaves it. */
const goTo = (hash) => {
  globalThis.location.hash = hash;
  pageEvents.hashchange();
};

test('"Add to the list" that fails after you left the page says so where you are, and Input opens the text again', async () => {
  state.projects = [{ id: 'left', name: 'Left' }, { id: 'away', name: 'Away' }];
  try {
    const answer = await addLater('left', 'The <mail> is late');
    goTo('#/away/feedback');
    state.data = { id: 'away', map: { text: MAP }, feedback: list() };
    assert.equal(element('add-failed').innerHTML, '');
    await answer('GitHub did not answer.');
    assert.equal(element('add').open, false);
    assert.match(element('add-failed').innerHTML, /role="alert">“The &lt;mail&gt; is late” was not added to Left\. GitHub did not answer\. <a href="#\/left\/feedback">Open it on Input<\/a>/);
    // Input of another project stays as it is.
    inputShown('away');
    assert.equal(element('add').open, false);
    // Back on its own Input, by a link: the panel opens, and the word about the address that follows leaves it open.
    goTo('#/left/home');
    globalThis.location.hash = '#/left/feedback';
    state.data = { id: 'left', map: { text: MAP }, feedback: list() };
    const focused = [];
    element('add-text').focus = () => focused.push('text');
    inputShown('left');
    pageEvents.hashchange();
    assert.equal(element('add').open, true);
    assert.match(element('add').innerHTML, />The &lt;mail&gt; is late<\/textarea>[\s\S]*This was not added[\s\S]*GitHub did not answer\./);
    assert.ok(focused.length);
    assert.equal(element('add-failed').innerHTML, '');
    // Going on from there closes it, and it does not open by itself a second time.
    goTo('#/left/home');
    assert.equal(element('add').open, false);
    inputShown('left');
    assert.equal(element('add').open, false);
    await click('view', '[data-in-add]');
    await fire('add', 'cancel');
  } finally {
    state.projects = [];
    goTo('#/demo/feedback');
  }
});

test('a lost reply after you left says that nobody knows, and you find the panel open when you are already back', async () => {
  state.projects = [{ id: 'gone', name: 'Gone' }];
  try {
    const answer = await addLater('gone', `${'x'.repeat(70)}`);
    goTo('#/gone/home');
    await answer();
    assert.match(element('add-failed').innerHTML, new RegExp(`It is not known whether “x{60}…” was added to Gone\\. The board’s server did not answer\\.`));
    // Another window is open: the panel waits.
    element('panel').open = true;
    goTo('#/gone/feedback');
    inputShown('gone');
    assert.equal(element('add').open, false);
    element('panel').open = false;
    inputShown('gone');
    assert.equal(element('add').open, true);
    await fire('add', 'cancel');
    assert.equal(element('add-failed').innerHTML, '');

    // Back on Input before the answer is there.
    const late = await addLater('gone', 'Slow one');
    goTo('#/gone/home');
    goTo('#/gone/feedback');
    await late('GitHub did not answer.');
    assert.equal(element('add').open, true);
    await fire('add', 'cancel');
  } finally {
    state.projects = [];
    goTo('#/demo/feedback');
  }
});

test('a click that failed, and a rejection that is typed, stay with their own project', async () => {
  const d = (id) => ({ ...D, id, columns: [], feedback: list([report(1)]) });
  const drawn = (id) => drawFeedback(d(id), R);
  state.data = d('shop');
  await sent(() => click('view', '[data-fb]', { fb: 'accept', n: '1' }), { ok: false, message: 'GitHub did not answer.' });
  assert.match(drawn('shop'), /role="alert">GitHub did not answer\./);
  assert.doesNotMatch(drawn('farm'), /did not answer/);
  // A click in another project takes nothing away here.
  state.data = d('farm');
  await click('view', '[data-fb]', { fb: 'reject', n: '1' });
  await fire('view', 'input', { id: 'fb-reason', value: 'Not for the farm' });
  assert.match(drawn('shop'), /role="alert">GitHub did not answer\./);
  assert.doesNotMatch(drawn('shop'), /data-fb-form|Not for the farm/);
  assert.match(drawn('farm'), /value="Not for the farm"/);
});

test('an answer that comes when you are on another project leaves the keyboard there', async () => {
  state.data = { id: 'slow', columns: [], feedback: list([report(1)]) };
  const view = element('view');
  const find = view.querySelector;
  const asked = [];
  view.querySelector = (s) => (asked.push(s), null);
  try {
    await sent(async () => {
      const going = click('view', '[data-fb]', { fb: 'accept', n: '1' });
      asked.length = 0;
      state.data = { id: 'elsewhere', columns: [], feedback: list([report(1)]) };
      await going;
    }, { ok: false, message: 'GitHub did not answer.' });
    assert.deepEqual(asked, []);
  } finally {
    view.querySelector = find;
  }
});

test('"Show more" on Input puts the keyboard on the first of the rows that came', async () => {
  state.data = { ...D, id: 'keys', columns: [], feedback: list(Array.from({ length: SHOWN + 2 }, (_, i) => report(100 + i))) };
  const view = element('view');
  const all = view.querySelectorAll;
  let focused = null;
  view.querySelectorAll = (s) => (s === '.in-unrated .in-name' ? Array.from({ length: SHOWN + 2 }, (_, i) => ({ focus: () => (focused = i) })) : []);
  try {
    await click('view', '[data-in-more]', { inMore: 'unrated' });
    assert.equal(focused, SHOWN);
  } finally {
    view.querySelectorAll = all;
  }
});

test('a click that fails is still said when you pressed Reject or Cancel elsewhere while it was on its way', async () => {
  for (const [id, then, form] of [['meanwhile', 'reject', /data-fb-form="2"/], ['cancelled', 'cancel', /data-fb="accept"/]]) {
    state.data = { ...D, id, columns: [], feedback: list([report(1), report(2)]) };
    await sent(async () => {
      const going = click('view', '[data-fb]', { fb: 'accept', n: '1' });
      await click('view', '[data-fb]', { fb: then, n: '2' });
      await going;
    }, { ok: false, message: 'GitHub did not answer.' });
    const html = drawFeedback(state.data, R);
    assert.match(row(html, 1), /role="alert">GitHub did not answer\./, then);
    assert.match(html, form);
    assert.equal(html.match(/GitHub did not answer\./g).length, 1, then);
  }
});

test('the line about a failed add is written once, and goes when its project leaves the board', async () => {
  state.projects = [{ id: 'once', name: 'Once' }, { id: 'other', name: 'Other' }];
  try {
    const answer = await addLater('once', 'Twice heard');
    goTo('#/other/home');
    await answer('GitHub did not answer.');
    const line = element('add-failed');
    assert.match(line.innerHTML, /was not added to Once/);
    let written = 0;
    let html = line.innerHTML;
    Object.defineProperty(line, 'innerHTML', { configurable: true, get: () => html, set: (v) => { written++; html = v; } });
    state.data = { id: 'other', map: { text: MAP }, feedback: list() };
    await click('view', '[data-in-add]');
    await fire('add', 'cancel');
    drawAway();
    assert.equal(written, 0);
    state.projects = [{ id: 'other', name: 'Other' }];
    drawAway();
    assert.equal(html, '');
    Object.defineProperty(line, 'innerHTML', { configurable: true, writable: true, value: html });
  } finally {
    state.projects = [];
    goTo('#/demo/feedback');
  }
});

test('every point from a test stands under one of the three filters, and their numbers together are that of "All"', () => {
  const point = (id, type) => ({ id, type, name: `Point ${id}`, column: 'new', createdAt: '2026-12-20T10:00:00Z', point: { report: 1, steps: [] } });
  const f = { ...list(), items: [...list().items, point('t1', 'bug'), point('t2', 'improvement'), point('t3', 'question')] };
  const html = (kind) => page({ kind, more: new Set(), unfolded: new Set() }, f);
  const counts = Object.fromEntries([...html('').matchAll(/data-in-kind="(\w*)" aria-pressed="\w+">\w+ <span class="count">(\d+)</g)].map((m) => [m[1] || 'all', Number(m[2])]));
  assert.equal(counts.idea + counts.feedback + counts.bug, counts.all);
  // Each filter shows what it counts: the rows that still wait, and not those under Done and Rejected.
  const open = (kind) => [...html(kind).split('<details')[0].matchAll(/<li class="in-row[^"]*" data-n="(\w+)"/g)].map((m) => m[1]);
  for (const kind of ['idea', 'feedback', 'bug']) assert.equal(open(kind).length, counts[kind], kind);
  assert.equal(open('').length, counts.all);
  // The point stands under its filter and keeps the tester's own word.
  for (const [id, kind, word] of [['t1', 'bug', 'Bug'], ['t2', 'idea', 'Improvement'], ['t3', 'feedback', 'Question']]) {
    assert.ok(open(kind).includes(id), `${word} under ${kind}`);
    assert.equal(tagOf(html(kind), id), word);
  }
  // The line about what a filter hides goes by the same rule: it names the points that stand under the other two.
  for (const [kind, hidden] of [['bug', ['t2', 't3']], ['idea', ['t1', 't3']], ['feedback', ['t1', 't2']]]) {
    const line = /<p class="hides">[\s\S]*?<\/p>/.exec(page({ kind }, { ...f, items: f.items.filter((x) => x.point) }))[0];
    assert.deepEqual([...line.matchAll(/“Point (\w+)”/g)].map((m) => m[1]), hidden, kind);
  }
});

test('Tests names the model of a report as the board does, and says nothing for a report without one', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  globalThis.document ??= { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
  const { testsHtml } = await import('../public/tests.js');
  const { testsOfPage } = await import('../src/test-reports.mjs');
  const facts = (model) => {
    const report = { asked: 'Invented.', createdAt: '2027-03-06T10:00:00Z', commit: 'a'.repeat(40), model, browser: 'Chrome', summary: 'Invented.', note: '', runs: [], checked: [], findings: [] };
    const tests = testsOfPage({ project: { id: 'p', repo: 'o/r' }, tests: { reports: [report], problems: [] }, doc: null, there: true });
    return testsHtml({ id: 'p', name: 'Demo', repo: 'o/r', briefs: [], tests }, { ago: () => 'then', folds: {} });
  };
  assert.match(facts('claude-sonnet-5-6'), /<\/a> · Sonnet 5\.6 · Chrome/);
  assert.doesNotMatch(facts('claude-sonnet-5-6'), /claude-/);
  // A name that is no code stays as it was written.
  assert.match(facts('Sonnet'), /<\/a> · Sonnet · Chrome/);
  assert.match(facts('claude-3-5-sonnet-20241022'), /<\/a> · claude-3-5-sonnet-20241022 · Chrome/);
  assert.match(facts(undefined), /<\/a> · Chrome/);
  assert.doesNotMatch(facts(undefined), /Unknown model/);
});
