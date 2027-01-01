// A page that is still open goes along when the board gets a new version (AB-201). Every file and answer here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { boardVersion, markOf } from '../src/version.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

/* ---------- the mark of the code on disk ---------- */
const folders = [];
after(() => Promise.all(folders.map((f) => removeTempDir(f))));
async function put(root, file, text) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text);
}
async function board() {
  const root = await mkdtemp(join(tmpdir(), 'version-'));
  folders.push(root);
  for (const file of ['server.mjs', 'src/a.mjs', 'public/app.js', 'public/fonts/f.woff2', 'data/x.json', 'config.json']) await put(root, file, `${file} 1`);
  return root;
}

test('the mark changes with every file of the code, and stays when nothing does', async () => {
  const root = await board();
  let mark = await markOf(root);
  assert.match(mark, /^[0-9a-f]{12}$/);
  assert.equal(await markOf(root), mark);
  for (const file of ['server.mjs', 'src/a.mjs', 'public/app.js', 'public/fonts/f.woff2', 'public/new.js']) {
    await put(root, file, `${file} 2`);
    const next = await markOf(root);
    assert.notEqual(next, mark, file);
    mark = next;
  }
});

test('data/, config.json and hidden files are not part of the code', async () => {
  const root = await board();
  const mark = await markOf(root);
  for (const file of ['data/x.json', 'data/new.json', 'config.json', 'public/.DS_Store', 'src/.a.mjs.swp']) await put(root, file, 'changed');
  assert.equal(await markOf(root), mark);
});

test('the answers carry the mark of the start, and say restart once the disk differs, looked at once a minute', async () => {
  const root = await board();
  let now = 0;
  const headers = await boardVersion(root, { now: () => now });
  const start = await markOf(root);
  assert.deepEqual(await headers(), { 'x-board-version': start });
  await put(root, 'public/app.js', 'new');
  now = 59_999;
  assert.deepEqual(await headers(), { 'x-board-version': start }, 'not looked at again yet');
  now = 60_000;
  const restart = { 'x-board-version': start, 'x-board-restart': '1' };
  // Two answers at once: the second waits for the look of the first.
  assert.deepEqual(await Promise.all([headers(), headers()]), [restart, restart]);
  await put(root, 'public/app.js', 'public/app.js 1');
  now = 120_000;
  assert.deepEqual(await headers(), { 'x-board-version': start }, 'the files are back');
});

test('a file that cannot be read gives no mark, and then nothing is said', async () => {
  const root = await board();
  let now = 0;
  const headers = await boardVersion(root, { now: () => now });
  await unlink(join(root, 'server.mjs'));
  assert.equal(await markOf(root), null);
  now = 60_000;
  assert.equal((await headers())['x-board-restart'], undefined);
  assert.deepEqual(await (await boardVersion(root))(), {}, 'none at the start either');
});

test('the server sends the mark with what the page asks for, and adds no address', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { port } = await startServer({ args: ['server.mjs', '--demo'], cwd: root });
  const mark = await markOf(root);
  for (const path of ['/api/projects', '/api/projects/demo', '/api/overview']) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.equal(res.headers.get('x-board-version'), mark, path);
    assert.equal(res.headers.get('x-board-restart'), null, path);
  }
  // The files of the page are never taken from the browser's copy, or an old page passes for a new one.
  for (const path of ['/', '/app.js', '/version.js', '/style.css']) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
  }
});

/* ---------- the page ---------- */
// A page in which every module's own listeners can be reached, to type, tick and click in it.
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const on = {};
    elements.set(id, {
      id, on, value: '', textContent: '', innerHTML: '', open: false, dataset: {},
      addEventListener: (type, f) => (on[type] ??= []).push(f),
      focus() {}, setSelectionRange() {}, querySelector: () => null, querySelectorAll: () => [],
      showModal() { this.open = true; }, close() { this.open = false; },
    });
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element };
globalThis.location = { hash: '#/demo/board' };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const { hooks, somethingToLose, state } = await import('../public/shared.js');
const { watchVersion, versionLine, keepPlaceFor, backToPlace, tabStore } = await import('../public/version.js');
const { askFix, askMerge } = await import('../public/ticket.js');
const { answerClick } = await import('../public/brief-view.js');
await import('../public/board.js');
await import('../public/designs.js');
await import('../public/docs-tab.js');
await import('../public/feedback-tab.js');
await import('../public/request-tab.js');
await import('../public/setup.js');
Object.assign(hooks, { render() {}, load: async () => {} });

/** An answer of the board with these headers. */
const answer = (mark, restart) => ({ headers: new Headers({ ...(mark && { 'x-board-version': mark }), ...(restart && { 'x-board-restart': '1' }) }) });
function page({ stored = new Map(), lose, now } = {}) {
  const seen = { reloads: 0, shown: [], next: null };
  const ask = watchVersion({
    fetch: async () => seen.next,
    reload: () => (seen.reloads += 1),
    store: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
    show: (which) => seen.shown.push(which),
    ...(lose && { lose }),
    ...(now && { now }),
  });
  seen.read = async (next, options) => {
    seen.next = next;
    return ask('/api/projects/demo', options);
  };
  return seen;
}

test('another mark loads the page again, once', async () => {
  const p = page();
  await p.read(answer('a'));
  await p.read(answer('a'));
  assert.equal(p.reloads, 0);
  await p.read(answer('b'));
  await p.read(answer('b'));
  await p.read(answer('c'));
  assert.equal(p.reloads, 1);
});

test('a page that was already loaded for a mark does not load itself for it again', async () => {
  const stored = new Map();
  const first = page({ stored });
  await first.read(answer('a'));
  await first.read(answer('b'));
  const second = page({ stored });
  await second.read(answer('a'));
  await second.read(answer('b'));
  assert.equal(second.reloads, 0);
  assert.equal(second.shown.at(-1), 'new');
});

test('an answer without a mark does nothing', async () => {
  const p = page();
  await p.read(answer());
  await p.read(answer('a'));
  await p.read(answer());
  assert.deepEqual(p.shown, [null]);
  assert.equal(p.reloads, 0);
});

test('files that differ from what the server started with give the line about the restart, and no loading', async () => {
  const p = page();
  await p.read(answer('a', true));
  assert.deepEqual(p.shown, ['restart']);
  // Also when the server was restarted and changed again meanwhile.
  await p.read(answer('b', true));
  assert.equal(p.shown.at(-1), 'restart');
  assert.equal(p.reloads, 0);
});

/** An event of a module's own listeners, on `id`. */
const fire = (id, type, target) => {
  for (const f of element(id).on[type]) f({ target: { id: '', value: '', dataset: {}, matches: () => false, closest: () => null, ...target }, preventDefault() {} });
};
const card = { id: '9', name: 'Nine', column: 'review', pr: { number: 9 }, report: { headSha: 'x', findings: [] } };
const tick = (checked, dataset = { pick: '0' }) => fire('panel', 'input', { dataset, checked });
const openAdd = () => fire('view', 'click', { closest: (s) => (s === '[data-in-add]' ? {} : null) });
const answerField = (value) => fire('view', 'input', { value, matches: (s) => s === 'textarea', closest: (s) => (s === '.qa[data-q]' ? { dataset: { to: 'demo/briefs/b', q: 'Q?' } } : null) });
const approving = (step) => answerClick({ target: { closest: (s) => (s.startsWith('[data-approve') ? { dataset: { [step]: '' }, closest: () => ({ dataset: { to: 'demo/briefs/b', scope: '' } }) } : null) } });
const request = (kind) => fire('view', 'click', { closest: (s) => (s === '[data-req]' ? { dataset: { req: kind, path: 'docs/a.md' } } : null) });
const switchAsk = (dataset) => fire('view', 'click', { closest: (s) => (s.startsWith('[data-switch') ? { dataset } : null) });

beforeEach(() => {
  state.data = { id: 'demo', cards: [card], columns: [], designs: [], briefs: [], auto: { merge: { on: false } } };
});

/** Each thing the page holds that a reload would lose, and how it is let go. */
const HELD = {
  'the question before a merge': [() => askMerge(card), () => askFix(card)],
  'a changed tick': [() => (askFix(card), tick(true)), () => askFix({ ...card, id: '10', pr: { number: 10 } })],
  'a changed tick of a security point': [() => (askFix(card), tick(true, { pickSecurity: '0' })), () => askFix({ ...card, id: '10', pr: { number: 10 } })],
  'a changed tick of the conflict': [() => (askFix(card), tick(false, { pickConflict: '' })), () => askFix({ ...card, id: '10', pr: { number: 10 } })],
  'a typed note': [() => (askFix(card), fire('panel', 'input', { id: 'fix-note', value: 'note' })), () => fire('panel', 'input', { id: 'fix-note', value: ' ' })],
  'a typed answer': [() => answerField('yes'), () => answerField('')],
  'the question before a brief is approved': [() => approving('approveAsk'), () => approving('approveNo')],
  'the question before auto-merge goes wider': [() => switchAsk({ merge: 'ordinary' }), () => switchAsk({ mergeNo: '' })],
  'the question before auto-fix goes on': [() => ((state.data.auto.fix = { on: false }), switchAsk({ switch: 'fix' })), () => switchAsk({ autoNo: 'fix' })],
  'a text typed in the panel "Add"': [() => (openAdd(), fire('add', 'input', { id: 'add-text', value: 'idea' })), () => fire('add', 'cancel', {})],
  'a typed reason': [() => fire('view', 'input', { id: 'fb-reason', value: 'why' }), () => fire('view', 'input', { id: 'fb-reason', value: '' })],
  'a typed request for a change': [() => (request('change'), fire('view', 'input', { id: 'req-text', value: 'other' })), () => request('cancel')],
  'a search for a document': [() => fire('view', 'input', { id: 'doc-q', value: 'word' }), () => fire('view', 'input', { id: 'doc-q', value: '' })],
  'a search for a design': [() => fire('view', 'input', { id: 'design-find', value: 'word' }), () => fire('view', 'input', { id: 'design-find', value: '' })],
  'the window of the projects': [() => (element('setup').open = true), () => (element('setup').open = false)],
};

test('with something to lose the line with "Load it" shows instead of loading', async () => {
  for (const [what, [hold, letGo]] of Object.entries(HELD)) {
    assert.equal(somethingToLose(), false, `nothing held before ${what}`);
    hold();
    const p = page();
    await p.read(answer('a'));
    await p.read(answer('b'));
    assert.deepEqual([p.reloads, p.shown.at(-1)], [0, 'new'], what);
    letGo();
    await p.read(answer('b'));
    assert.equal(p.reloads, 1, `loaded once ${what} is gone`);
  }
});

test('a request that is on its way holds the loading, and its own answer is not looked at', async () => {
  let done;
  let time = 0;
  const seen = [];
  let next = answer('a');
  const ask = watchVersion({ fetch: (url, options) => (options ? new Promise((resolve) => (done = resolve)) : Promise.resolve(next)), reload: () => seen.push('reload'), store: { getItem: () => null, setItem() {} }, show: (w) => seen.push(w), lose: () => false, now: () => time });
  await ask('/api/projects');
  const sent = ask('/api/projects/demo/ideas', { method: 'POST' });
  next = answer('b');
  await ask('/api/projects');
  assert.deepEqual(seen, [null, 'new']);
  done(answer('z'));
  await sent;
  assert.deepEqual(seen, [null, 'new'], 'what was sent says nothing about the version');
  // The screen reads again right away: what came of the click stays for a minute.
  time = 59_999;
  await ask('/api/projects');
  assert.equal(seen.at(-1), 'new');
  time = 60_000;
  await ask('/api/projects');
  assert.equal(seen.at(-1), 'reload');
});

test('a request that fails is no longer on its way', async () => {
  let time = 0;
  const p = page({ lose: () => false, now: () => time });
  await p.read(answer('a'));
  await assert.rejects(p.read(Promise.reject(new TypeError('gone')), { method: 'POST' }));
  time = 60_000;
  await p.read(answer('b'));
  assert.equal(p.reloads, 1);
});

test('the line is written only when it changes, and its button loads the page', () => {
  let writes = 0;
  let loads = 0;
  const box = { on: null, addEventListener: (type, f) => (box.on = f), set innerHTML(x) { writes += 1; this.html = x; } };
  const show = versionLine(box, () => (loads += 1));
  show(null);
  show('new');
  show('new');
  assert.equal(writes, 1);
  assert.match(box.html, /The board has a new version.*>Load it</);
  box.on({ target: { closest: () => ({}) } });
  box.on({ target: { closest: () => null } });
  assert.equal(loads, 1);
  show('restart');
  assert.match(box.html, /The board was updated, but still runs the old version\. Ask the lead to restart it\./);
  show(null);
  assert.equal(box.html, '');
});

function win({ hash = '#/demo/home', stored = new Map() } = {}) {
  const fold = { dataset: { key: 'minor' }, open: true };
  const field = { id: 'fix-note', focused: false, focus: () => (field.focused = true) };
  const panel = { id: 'panel', scrollTop: 120, scrollLeft: 0, querySelectorAll: () => [fold] };
  const list = { className: 'design-list', scrollTop: 300, scrollLeft: 0 };
  const w = {
    fold, field, panel, list,
    location: { hash }, history: { scrollRestoration: 'auto' },
    sessionStorage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: (k) => stored.delete(k) },
    document: { activeElement: field, documentElement: { scrollTop: 640 }, body: { scrollTop: 0, querySelectorAll: (s) => (s === '*' ? [panel, list] : s === '.design-list' ? [list] : []) }, getElementById: (id) => (id === 'panel' ? panel : id === 'fix-note' ? field : null) },
  };
  return w;
}

test('after loading again you are at the same place: how far down, in the panel, its folds and the keyboard', () => {
  const stored = new Map();
  keepPlaceFor(win({ stored }));
  const next = win({ stored });
  Object.assign(next.panel, { scrollTop: 0 });
  next.fold.open = false;
  next.list.scrollTop = 0;
  next.document.documentElement.scrollTop = 0;
  backToPlace(next);
  assert.deepEqual([next.document.documentElement.scrollTop, next.panel.scrollTop, next.list.scrollTop, next.fold.open, next.field.focused], [640, 120, 300, true, true]);
  const later = win({ stored });
  later.document.documentElement.scrollTop = 0;
  backToPlace(later);
  assert.equal(later.document.documentElement.scrollTop, 0, 'only once');
});

test('while the sentence about a merge shows, the place is how far the body is scrolled', () => {
  const stored = new Map();
  const merged = win({ stored });
  merged.document.documentElement.scrollTop = 0;
  merged.document.body.scrollTop = 480;
  keepPlaceFor(merged);
  const next = win({ stored });
  next.document.documentElement.scrollTop = 0;
  backToPlace(next);
  assert.equal(next.document.body.scrollTop, 480);
});

test('a browser that keeps nothing still starts, and only says there is a new version', async () => {
  const blocked = win();
  Object.defineProperty(blocked, 'sessionStorage', { get: () => { throw new DOMException('no', 'SecurityError'); } });
  assert.equal(tabStore(blocked), null);
  keepPlaceFor(blocked);
  backToPlace(blocked);
  const seen = [];
  let next = answer('a');
  const ask = watchVersion({ fetch: async () => next, reload: () => seen.push('reload'), store: null, show: (w) => seen.push(w), lose: () => false });
  await ask('/api/projects');
  next = answer('b');
  await ask('/api/projects');
  assert.deepEqual(seen, [null, 'new']);
});

test('a place kept by the page from before an update is left alone', () => {
  const stored = new Map([['board-version-place', JSON.stringify({ hash: '#/demo/home', y: 1, folds: [] })]]);
  backToPlace(win({ stored }));
  assert.equal(stored.size, 0);
});

test('at another address the kept place is dropped', () => {
  const stored = new Map();
  keepPlaceFor(win({ stored }));
  const other = win({ stored, hash: '#/demo/board' });
  other.document.documentElement.scrollTop = 0;
  backToPlace(other);
  assert.equal(other.document.documentElement.scrollTop, 0);
  assert.equal(stored.size, 0);
});
