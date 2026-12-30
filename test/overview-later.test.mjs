// On Overview the line about what is better merged later stays as the user left it when the page reads again (AB-206).
// The page itself (public/app.js) with a made-up browser. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const listeners = {};
const onDocument = {};
const stored = new Map();
const focused = [];
const elements = new Map();
/** The closed line of a project, with just what place.js asks of it. */
const summary = (project) => ({ tagName: 'SUMMARY', parentElement: { dataset: { foldProject: project } }, dataset: {}, getAttribute: () => null, closest: () => null, matches: () => true, focus: () => focused.push(project) });
const element = (id) => {
  if (!elements.has(id)) {
    elements.set(id, {
      innerHTML: '', on: {}, addEventListener(type, f) { (this.on[type] ??= []).push(f); }, setAttribute() {}, close() {},
      querySelector: () => null, querySelectorAll: (s) => (id === 'view' && s.includes('summary') ? [summary('two'), summary('one')] : []),
    });
  }
  return elements.get(id);
};
let minutes = 5;
const card = () => ({ id: 'issue-1', number: 1, key: 'AB-1', name: `Thing ${minutes}`, column: 'review', movedAt: new Date(Date.now() - minutes * 60_000).toISOString(), waitsOn: [], sessions: [], pr: { number: 51, state: 'OPEN' }, advisedWait: { id: 'issue-2', ref: 'AB-2', name: 'Other', reason: 'Same list.' } });
const overview = () => ({ projects: ['one', 'two'].map((id) => ({ id, name: id, cards: [card()], briefs: [], chats: [], choices: [] })) });
const fake = {
  location: { hash: '#/overview' },
  document: { hidden: false, activeElement: null, getElementById: element, addEventListener: (type, f) => (onDocument[type] = f), querySelector: () => null, querySelectorAll: () => [] },
  addEventListener: (type, f) => (listeners[type] = f),
  localStorage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
  matchMedia: () => ({ matches: true }),
  setInterval: () => 0,
  ResizeObserver: class { observe() {} disconnect() {} },
  fetch: async (url) => {
    const body = url === '/api/projects' ? [{ id: 'one', name: 'one' }, { id: 'two', name: 'two' }] : overview();
    return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
  },
};
for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
await import('../public/app.js');

const settle = () => new Promise((done) => setTimeout(done, 10));
const line = (id) => new RegExp(`<details class="later" data-fold-id="overview/later" data-fold-project="${id}"( open)?>`).exec(element('view').innerHTML);
const readAgain = async () => {
  minutes += 1;
  // As when the user comes back to the page: it reads again.
  onDocument.visibilitychange();
  await settle();
};
const toggle = (project, open) => {
  for (const f of element('view').on.toggle) f({ target: { dataset: { foldId: 'overview/later', foldProject: project }, open, defaultOpen: !open } });
};

test('a line that was opened on Overview stays open over a new reading, per project, and keeps the keyboard', async () => {
  await settle();
  assert.equal(line('one')[1], undefined, 'closed until the user opens it');
  toggle('one', true);
  fake.document.activeElement = summary('one');
  await readAgain();
  assert.equal(line('one')[1], ' open');
  assert.equal(line('two')[1], undefined, 'the other project keeps its own');
  assert.deepEqual(focused, ['one']);
  fake.document.activeElement = null;
  toggle('one', false);
  await readAgain();
  assert.equal(line('one')[1], undefined);
});
