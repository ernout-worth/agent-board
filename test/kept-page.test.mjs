// The page keeps what it showed of a project (AB-265), but nothing from before a click that writes in it. The page itself
// (public/app.js) with a made-up browser: two invented projects, and a server that answers when the test says so.
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('after a click that writes, what was kept of the project from before it is not shown again', async (t) => {
  const listeners = {};
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, close() {} });
    return elements.get(id);
  };
  const projects = [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }];
  const read = (id) => ({ id, name: id, repo: 'o/r', cards: [], briefs: [], chats: [], choices: [], epics: [], docs: [], plans: [], columns: [], requests: [] });
  /** Answers to these addresses wait until they are let go. */
  const held = new Map();
  const hold = (url) => {
    let release;
    held.set(url, new Promise((done) => (release = done)));
    return async () => {
      held.delete(url);
      release();
      await settle();
    };
  };
  const settle = () => new Promise((done) => setImmediate(done));
  const fake = {
    location: { hash: '#/a/board' },
    document: { hidden: false, activeElement: null, getElementById: element, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    addEventListener: (type, f) => (listeners[type] = f),
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: true }),
    setInterval: () => 0,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: async (url) => {
      await held.get(url);
      const id = /projects\/(\w+)/.exec(url)?.[1];
      const body = id ? read(id) : url === '/api/projects' ? projects : { projects: [] };
      return { ok: true, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
    },
  };
  const before = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [k, d] of Object.entries(before)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
  });
  await import('../public/app.js');
  const { hooks } = await import('../public/shared.js');
  const go = async (hash) => {
    location.hash = hash;
    listeners.hashchange();
    await settle();
  };
  const beingRead = '<p class="empty">Reading the board…</p>';
  /** Whether going to a project shows something of it before the server answers. */
  const atOnce = async (id) => {
    const release = hold(`/api/projects/${id}`);
    await go(`#/${id}/board`);
    const shown = element('view').innerHTML !== beingRead;
    await release();
    return shown;
  };
  /** A click that writes in project a, still on its way. */
  const click = () => {
    const release = hold('/api/projects/a/prs/1/fix');
    const sent = fetch('/api/projects/a/prs/1/fix', { method: 'POST' });
    return async () => {
      await release();
      await sent;
    };
  };

  await go('#/b/board');
  assert.equal(await atOnce('a'), true);

  // Left before the answer, and back before it.
  let answered = click();
  await go('#/b/board');
  assert.equal(await atOnce('a'), false, 'from before the click');
  await answered();

  // Read once more while the click is on its way: that is not kept either.
  answered = click();
  await hooks.load();
  await go('#/b/board');
  assert.equal(await atOnce('a'), false, 'read while the click was on its way');
  await answered();

  // Left for the overview, and back after the answer: the page still held the project from before it.
  answered = click();
  await go('#/overview');
  await answered();
  assert.equal(await atOnce('a'), false, 'still held by the page');

  // With no click on its way it is kept again.
  await go('#/b/board');
  assert.equal(await atOnce('a'), true);
});
