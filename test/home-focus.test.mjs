// The keyboard keeps its place on Home when the page draws itself again (AB-207). The board's own page code (app.js) draws, from an
// invented project, into just enough of a page to know which control has the focus. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issue, pull } from './demo.mjs';

/* ---------- just enough of a page: the HTML of #view as a tree, with the few selectors the page asks for ---------- */
// What stands above the screen, and what the page was scrolled to.
let above = () => false;
const scrolled = [];
const VOID = ['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'path', 'circle', 'rect', 'line'];
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

class Node {
  constructor(tag, attrs = {}, parent = null) {
    Object.assign(this, { tag, attrs, parentElement: parent, nodes: [] });
  }
  get tagName() { return this.tag.toUpperCase(); }
  get id() { return this.attrs.id ?? ''; }
  get className() { return this.attrs.class ?? ''; }
  get classList() { return { contains: (c) => this.className.split(/\s+/).includes(c), toggle() {} }; }
  get dataset() { return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase()), v])); }
  get disabled() { return 'disabled' in this.attrs; }
  get children() { return this.nodes.filter((n) => n instanceof Node); }
  get textContent() { return this.nodes.map((n) => (n instanceof Node ? n.textContent : n)).join(''); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  getBoundingClientRect() { return { left: 0, right: 0, top: above(this) ? -200 : 100, height: 20 }; }
  scrollIntoView() { scrolled.push(this.id || this.textContent); }
  contains(x) { return x === this || this.all().includes(x); }
  matches(selector) { return selector.split(',').some((s) => matchesChain(this, s.trim().split(/\s+/), null)); }
  closest(selector) { return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null); }
  querySelectorAll(selector) {
    return this.all().filter((n) => selector.split(',').some((s) => matchesChain(n, s.trim().split(/\s+/), this)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() {
    // As a browser: only a control, or what has a tabindex, takes the focus.
    if (!this.disabled && (['a', 'button', 'textarea', 'summary'].includes(this.tag) || this.tabIndex === -1)) document.activeElement = this;
  }
}

/** `parts` is a selector split on spaces, read from the right: `>` asks for the parent, `:scope` is the node that was asked. */
function matchesChain(node, parts, scope) {
  if (!matchesOne(node, parts.at(-1), scope)) return false;
  if (parts.length === 1) return true;
  if (parts.at(-2) === '>') return Boolean(node.parentElement) && matchesChain(node.parentElement, parts.slice(0, -2), scope);
  for (let up = node.parentElement; up; up = up.parentElement) if (matchesChain(up, parts.slice(0, -1), scope)) return true;
  return false;
}
function matchesOne(node, part, scope) {
  if (part === ':scope') return node === scope;
  const simple = part.match(/^[\w-]+|[.#][\w-]+|\[[^\]]+\]|:[\w-]+(\([^)]*\))?/g);
  assert.equal(simple.join(''), part, `the test's page does not know the selector ${part}`);
  return simple.every((s) => {
    if (s[0] === '.') return node.classList.contains(s.slice(1));
    if (s[0] === '#') return node.id === s.slice(1);
    if (s[0] === ':') throw new Error(`the test's page does not know ${s}`);
    if (s[0] !== '[') return node.tag === s;
    const [, name, value] = /^\[([\w-]+)(?:="(.*)")?\]$/.exec(s);
    return name in node.attrs && (value === undefined || node.attrs[name] === value);
  });
}

function parse(html, root) {
  root.nodes = [];
  let at = root;
  for (const [, comment, close, tag, attrs, selfClosed, text] of html.matchAll(/(<!--[\s\S]*?-->)|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=/>]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    if (comment) continue;
    if (text) at.nodes.push(unescape(text));
    else if (close) {
      while (at !== root && at.tag !== close) at = at.parentElement;
      if (at !== root) at = at.parentElement;
    } else {
      const found = Object.fromEntries([...attrs.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)].map((m) => [m[1], unescape(m[2] ?? '')]));
      const node = new Node(tag, found, at);
      at.nodes.push(node);
      if (!selfClosed && !VOID.includes(tag)) at = node;
    }
  }
}

const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = new Node('div', { id });
    const listeners = {};
    Object.assign(at, { open: false, hidden: false, value: '', listeners, addEventListener: (type, fn) => (listeners[type] ??= []).push(fn), showModal() {}, close() {}, click() {}, style: {} });
    let html = '';
    Object.defineProperty(at, 'innerHTML', {
      get: () => html,
      set: (next) => {
        html = next;
        // What had the focus is gone with the old page, as in a browser.
        if (document.activeElement && at.contains(document.activeElement)) document.activeElement = null;
        parse(next, at);
      },
    });
    Object.defineProperty(at, 'textContent', { value: '', writable: true });
    elements.set(id, at);
  }
  return elements.get(id);
};
// An element of the drawn page first, then one of the frame around it.
const byId = (id) => elements.get('view')?.all().find((n) => n.id === id) ?? element(id);
globalThis.document = { getElementById: byId, addEventListener() {}, querySelector: () => null, querySelectorAll: (s) => elements.get('view')?.querySelectorAll(s) ?? [], activeElement: null, hidden: false, title: '' };
globalThis.location = { hash: '#/demo/home' };
globalThis.history = { pushState() {}, replaceState() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.matchMedia = () => ({ matches: true });
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.addEventListener = () => {};
globalThis.innerHeight = 800;

/* ---------- an invented project ---------- */
const { buildBoard } = await import('../src/board.mjs');

const sha = 'a'.repeat(40);
const ticket = (n, waitsFor = []) => issue(n, `AB-${n} · Thing ${n}`, { body: waitsFor.length ? `**Depends on:** ${waitsFor.map((x) => `#${x}`).join(', ')}` : '' });

/** `reviewed`: the tickets with a review, so they wait for the user, in this order. `over` adds to the project. */
function project(reviewed, over = {}, more = []) {
  const prs = reviewed.map((n) => pull(100 + n, `Pull ${n}`, { closes: [n], headSha: sha }));
  const reports = Object.fromEntries(prs.map((p, i) => [p.number, { pr: p.number, headSha: sha, createdAt: `2026-01-${String(i + 2).padStart(2, '0')}T00:00:00Z`, summary: 'S', wouldMerge: true, findings: [] }]));
  const board = buildBoard({ repo: 'example/demo', issues: [...reviewed.map((n) => ticket(n)), ...more], prs, sessions: [], reports });
  return { id: 'demo', name: 'Demo', repo: 'example/demo', ...board, epics: [], briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [], ...over };
}
const choice = (n, over = {}) => ({ n, item: `Which colour, number ${n}?`, q: `Which colour, number ${n}?`, options: [{ text: 'Green' }, { text: 'Blue' }], at: '2026-01-06T00:00:00Z', ...over });

let answer = project([1, 2, 3, 4, 5, 6]);
globalThis.fetch = async (url) => ({ ok: true, text: async () => JSON.stringify(answer), json: async () => (url === '/api/projects' ? [{ id: 'demo', name: 'Demo' }] : answer) });
globalThis.setInterval = () => 0; // the page looks again every few seconds; the test draws itself
await import('../public/app.js');
const { hooks } = await import('../public/shared.js');

const view = element('view');
/** New data from the server, and the page draws itself again. */
let drawn = 0;
async function redraw(next) {
  // Something on Home always changes, as the times on a real board do.
  answer = { ...next, name: `Demo ${++drawn}` };
  await hooks.load();
}
const you = () => view.querySelector('section.you');
const rows = () => you().querySelector('ul.rows').children;
const titleOf = (row) => row.querySelector('a[href]');
const mergeOf = (row) => row.querySelector('[data-home-merge]');
const focused = () => document.activeElement;
/** Which control has the focus, in words: the ticket of its row, then what it is. */
function where() {
  const el = focused();
  if (!el) return 'nowhere';
  if (el.tag === 'h2') return `heading ${el.textContent}`;
  if (el.id === 'waiting-more') return el.textContent;
  const row = el.closest('.rows > li, .parts > li');
  return `${/Thing \d+|number \d+|All tickets/.exec(row.textContent)?.[0]}: ${el === row ? 'row' : el.textContent}`;
}
const click = (selector, data) => {
  const target = { closest: (s) => (s === selector ? { dataset: data } : null) };
  for (const listen of view.listeners.click) listen({ target, preventDefault() {} });
};
const toggle = () => click('[data-waiting-more]', { waitingMore: view.querySelector('#waiting-more').dataset.waitingMore });
async function start(next) {
  document.activeElement = null;
  await redraw(next);
}

test('the focus is on the same control after Home is drawn again', async () => {
  await start(project([1, 2, 3, 4, 5, 6]));
  const controls = {
    'the link of a row': () => titleOf(rows()[1]),
    'a button to merge': () => mergeOf(rows()[1]),
    '"Choose what to fix", which goes where the title goes': () => rows()[1].querySelector('[data-want]'),
    '"Show n more"': () => view.querySelector('#waiting-more'),
  };
  for (const [name, control] of Object.entries(controls)) {
    control().focus();
    const before = where();
    const old = focused();
    await redraw(project([1, 2, 3, 4, 5, 6]));
    assert.notEqual(focused(), old, `${name}: the page was drawn again`);
    assert.equal(where(), before, name);
  }
});

test('"Show fewer" keeps the focus too', async () => {
  await start(project([1, 2, 3, 4, 5, 6]));
  toggle();
  view.querySelector('#waiting-more').focus();
  await redraw(project([1, 2, 3, 4, 5, 6, 7]));
  assert.equal(where(), 'Show fewer');
  toggle();
});

test('the focus follows its row when rows come above it or leave', async () => {
  await start(project([1, 2, 3, 4]));
  mergeOf(rows()[2]).focus();
  assert.equal(where(), 'Thing 3: Approve and merge');
  await redraw(project([2, 3, 4]));
  assert.equal(where(), 'Thing 3: Approve and merge');
  await redraw(project([7, 2, 3, 4], { choices: [choice(1)] }));
  assert.equal(where(), 'Thing 3: Approve and merge');
});

test('when the row is gone the focus goes to the row that took its place, and otherwise to the heading of the list', async () => {
  await start(project([1, 2, 3]));
  mergeOf(rows()[1]).focus();
  await redraw(project([1, 3]));
  assert.equal(where(), 'Thing 3: AB-3 Thing 3', 'the row that took its place, on its link: a second Enter merges nothing');
  await redraw(project([1]));
  assert.equal(where(), 'heading Waiting for you');
  await redraw(project([1]));
  assert.equal(where(), 'heading Waiting for you', 'the heading keeps it too');
  titleOf(rows()[0]).focus();
  await redraw(project([]));
  assert.equal(where(), 'heading Nothing is waiting for you');
});

test('a control that is gone from a row that stays gives the focus to the row', async () => {
  await start(project([1, 2]));
  mergeOf(rows()[1]).focus();
  const blocked = project([1, 2]);
  blocked.cards.find((c) => c.number === 2).mergeBlocks = ['A check fails.'];
  await redraw(blocked);
  assert.equal(where(), 'Thing 2: AB-2 Thing 2');
});

test('a choice keeps the focus on its answer and on its row, and a row that takes the place of another is not answered by a second Enter', async () => {
  await start(project([1], { choices: [choice(1), choice(2)] }));
  const blue = () => rows()[1].querySelectorAll('[data-answer-choice]')[1];
  blue().focus();
  await redraw(project([1], { choices: [choice(1), choice(2)] }));
  assert.equal(where(), 'number 2: Blue');
  await redraw(project([1], { choices: [choice(2)] }));
  assert.equal(where(), 'number 2: Blue');
  await redraw(project([1], { choices: [choice(3)] }));
  assert.equal(where(), 'number 3: row');
  await redraw(project([1], { choices: [choice(3)] }));
  assert.equal(where(), 'number 3: row', 'the row itself keeps it too');
});

test('a list that is gone leaves the focus on the heading of "Waiting for you"', async () => {
  await start(project([1], {}, [ticket(9)]));
  const next = () => view.querySelectorAll('section.t').find((s) => s.querySelector('h2').textContent === 'Good to start next');
  titleOf(next().querySelector('ul.rows').children[0]).focus();
  await redraw(project([1], {}, [ticket(9)]));
  assert.equal(where(), 'Thing 9: AB-9 Thing 9');
  await redraw(project([1]));
  assert.equal(where(), 'heading Waiting for you');
});

test('the row of a part keeps the focus', async () => {
  await start(project([1]));
  view.querySelector('ul.parts').querySelector('a').focus();
  await redraw(project([1, 2]));
  assert.match(where(), /^All tickets: /);
});

test('with a choice above the list, opening it puts the focus on the first row that was hidden', async () => {
  await start(project([1, 2, 3, 4, 5, 6], { choices: [choice(1)] }));
  assert.equal(rows().length, 5, 'the choice and four tickets');
  view.querySelector('#waiting-more').focus();
  toggle();
  assert.equal(where(), 'Thing 5: AB-5 Thing 5');
  toggle();
  assert.equal(where(), 'Show 2 more');
});

test('a refused answer goes back to its button: the locked buttons of the send are left alone', async () => {
  await start(project([1], { choices: [choice(1)] }));
  const real = globalThis.fetch;
  let refuse;
  globalThis.fetch = (url, options) => (options?.method === 'POST' ? new Promise((resolve) => (refuse = () => resolve({ ok: false, text: async () => 'Not now.' }))) : real(url));
  const blue = rows()[0].querySelectorAll('[data-answer-choice]')[1];
  blue.focus();
  for (const listen of view.listeners.click) listen({ target: blue, preventDefault() {} });
  assert.equal(where(), 'nowhere', 'not on the row, or brief-view.js takes the keyboard to be elsewhere');
  refuse();
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  globalThis.fetch = real;
  assert.match(where(), /: Blue$/);
});

/** Runs `act` with everything that `is` picks above the screen, and gives what the page was scrolled to. */
async function scrolledWith(is, act) {
  above = is;
  scrolled.length = 0;
  await act();
  above = () => false;
  return [...scrolled];
}

test('"Show fewer" brings its button into view, and a redraw does not move the page', async () => {
  await start(project([1, 2, 3, 4, 5, 6]));
  toggle();
  view.querySelector('#waiting-more').focus();
  const up = (n) => n.id === 'waiting-more';
  assert.deepEqual(await scrolledWith(up, () => redraw(project([1, 2, 3, 4, 5, 6]))), []);
  assert.deepEqual(await scrolledWith(up, toggle), ['waiting-more']);
  assert.equal(where(), 'Show 2 more');
});

test('a heading the keyboard moves to is brought into view, once', async () => {
  const up = (n) => n.tag === 'h2';
  await start(project([1]));
  titleOf(rows()[0]).focus();
  assert.deepEqual(await scrolledWith(up, () => redraw(project([]))), ['Nothing is waiting for you']);
  assert.equal(where(), 'heading Nothing is waiting for you');
  assert.deepEqual(await scrolledWith(up, () => redraw(project([]))), [], 'it was there already');
  await start(project([1]));
  titleOf(rows()[0]).focus();
  assert.deepEqual(await scrolledWith(() => false, () => redraw(project([]))), [], 'in view already');
});

test('the focus stays in "With the team" while the number behind its heading changes', async () => {
  const drafts = (...numbers) => {
    const board = buildBoard({ repo: 'example/demo', issues: numbers.map((n) => ticket(n)), prs: numbers.map((n) => pull(200 + n, `Pull ${n}`, { closes: [n], isDraft: true })), sessions: [], reports: {} });
    return { ...project([]), ...board };
  };
  const team = () => view.querySelector('section.team');
  await start(drafts(1, 2));
  const link = () => team().querySelector('ul.rows').querySelector('a[href]');
  link().focus();
  const name = link().textContent;
  await redraw(drafts(1, 2, 3));
  assert.equal(focused()?.textContent, name);
  team().querySelector('h2').tabIndex = -1;
  team().querySelector('h2').focus();
  await redraw(drafts(1, 2));
  assert.equal(focused(), team().querySelector('h2'));
});
