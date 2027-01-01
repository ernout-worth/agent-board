// The table of tabs (AB-141): which tabs a project has, what stands in each, and that every old address still opens its screen. Invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectTabs, route, state, viewsOf } from '../public/shared.js';
import { releasesOf } from '../src/releases.mjs';
import { withSwitches } from '../src/release-switches.mjs';
import { withNone } from '../src/releases-none.mjs';
import { hasReleases, TABS, tabRows, tabsOf } from '../public/tabs.js';

const DOCS = ['adr', 'design', 'security'].map((id) => ({ id, name: id, docs: id === 'security' ? [{}] : [{}, {}] }));
const all = { id: 'p', docs: DOCS, feedback: {}, releases: {}, tests: {}, designs: [{}] };
const bare = { id: 'p', docs: [], feedback: null, releases: null };
const shape = (tabs) => tabs.map((t) => [t.name, t.screens.map((s) => s.id)]);
const hrefOf = (view) => `#/p/${view}`;
/** The words of the link that is marked as current in a row, and how it is marked. */
const marked = (row) => [...row.matchAll(/aria-current="(\w+)">([^<]*)/g)].map((m) => [m[2].trim(), m[1]]);

test('a project with everything has the seven tabs in order, each with its screens', () => {
  assert.deepEqual(shape(tabsOf(all)), [
    ['Home', ['home']],
    ['Context', ['specs', 'adr', 'design', 'security']],
    ['Board', ['board', 'stories']],
    ['Input', ['feedback']],
    ['Designs', ['designs']],
    ['Tests & releases', ['tests', 'releases']],
    ['Team', ['team', 'plans']],
  ]);
});

test('without documents, feedback, designs and releases there are four tabs, and Context has no second row', () => {
  assert.deepEqual(shape(tabsOf(bare)), [['Home', ['home']], ['Context', ['specs']], ['Board', ['board', 'stories']], ['Team', ['team', 'plans']]]);
  assert.deepEqual(shape(tabsOf(undefined)), shape(tabsOf(bare)));
  assert.equal(tabRows(tabsOf(bare), 'specs', hrefOf).second, '');
});

test('the tab before Team has the name of its one screen, and both names with two', () => {
  const last = (d) => tabsOf(d).at(-2);
  assert.equal(last({ ...bare, releases: {} }).name, 'Releases');
  assert.equal(last({ ...bare, tests: {} }).name, 'Tests');
  assert.equal(tabRows(tabsOf({ ...bare, releases: {} }), 'releases', hrefOf).second, '');
  const both = last({ ...bare, releases: {}, tests: {} });
  assert.equal(both.name, 'Tests & releases');
  assert.deepEqual(both.screens.map((s) => s.name), ['Tests', 'Releases']);
});

test('the second row names its tab, counts the documents of ADR and Design system, and links each screen', () => {
  const rows = tabRows(tabsOf(all), 'adr', hrefOf);
  assert.equal(rows.label, 'Screens of Context');
  assert.match(rows.second, /^<a href="#\/p\/specs">Specs<\/a><a href="#\/p\/adr" aria-current="page">ADR /);
  assert.match(rows.second, />ADR <span class="count">2<\/span><\/a>/);
  assert.match(rows.second, />Design system <span class="count">2<\/span><\/a>/);
  assert.match(rows.second, />Security<\/a>/);
  assert.match(rows.first, /<a href="#\/p\/specs" aria-current="true">Context<\/a>/);
  assert.match(rows.first, /<a href="#\/p\/tests">Tests &amp; releases<\/a>/);
});

test('every old address opens the same screen, with its tab marked as current', () => {
  state.projects = [{ id: 'p' }];
  state.data = { ...all, tests: undefined };
  const old = [
    ['adr/0001-use-email.md', 'adr', 'Context'],
    ['specs/board', 'specs', 'Context'],
    ['design', 'design', 'Context'],
    ['security', 'security', 'Context'],
    ['feedback', 'feedback', 'Input'],
    ['stories', 'stories', 'Board'],
    ['releases', 'releases', 'Releases'],
  ];
  for (const [address, view, tab] of old) {
    globalThis.location = { hash: `#/p/${address}` };
    const r = route();
    assert.equal(r.view, view, address);
    assert.equal(r.item, address.split('/')[1] ?? null, address);
    assert.deepEqual(marked(tabRows(tabsOf(state.data), r.view, hrefOf).first).map(([name]) => name), [tab], address);
  }
  state.data = bare;
  for (const address of ['adr/0001-use-email.md', 'security', 'feedback', 'releases', 'tests', 'nothing']) {
    globalThis.location = { hash: `#/p/${address}` };
    assert.equal(route().view, 'home', address);
  }
  assert.deepEqual(viewsOf('p').map(([v]) => v), ['home', 'specs', 'board', 'stories', 'team', 'plans']);
});

test('the link to the page you are on is "page", the tab of another of its screens is "true"', () => {
  assert.deepEqual(marked(tabRows(tabsOf(all), 'stories', hrefOf).first), [['Board', 'true']]);
  assert.deepEqual(marked(tabRows(tabsOf(all), 'stories', hrefOf).second), [['Stories', 'page']]);
  assert.deepEqual(marked(tabRows(tabsOf(all), 'board', hrefOf).first), [['Board', 'page']]);
});

test('a tab added after Designs and one at the end keep their place', () => {
  const tab = (name, id) => ({ name, screens: [{ id, name, has: () => true }] });
  const at = TABS.findIndex((t) => t.name === 'Designs');
  const table = [...TABS.slice(0, at + 1), tab('Sketches', 'sketches'), ...TABS.slice(at + 1), tab('Costs', 'costs')];
  assert.deepEqual(tabsOf(all, table).map((t) => t.name), ['Home', 'Context', 'Board', 'Input', 'Designs', 'Sketches', 'Tests & releases', 'Team', 'Costs']);
});

test('with the data of another project still in the page, only the screens every project has are given', () => {
  state.data = all;
  assert.deepEqual(shape(projectTabs('q')), shape(tabsOf(bare)));
  assert.deepEqual(viewsOf('q').map(([v]) => v), ['home', 'specs', 'board', 'stories', 'team', 'plans']);
});

// The page itself (public/app.js) with a made-up browser: the second project is never answered, so the data of the first stays.
test('the page shows no tabs of the project you left while the next one is read', async (t) => {
  state.data = null;
  const listeners = {};
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, close() {} });
    return elements.get(id);
  };
  const projects = [{ id: 'p', name: 'P' }, { id: 'q', name: 'Q' }];
  const read = { ...all, name: 'P', repo: 'o/r', cards: [], briefs: [], chats: [], choices: [], epics: [], plans: [], columns: [], requests: [], tests: undefined };
  const fake = {
    location: { hash: '#/p/home' },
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
      if (url.startsWith('/api/projects/q')) await new Promise(() => {});
      const body = url === '/api/projects' ? projects : url.startsWith('/api/projects/p') ? read : { projects: [] };
      return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
    },
  };
  const before = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [k, d] of Object.entries(before)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
  });
  await import('../public/app.js');
  const tabs = () => [...element('tabs').innerHTML.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
  assert.deepEqual(tabs(), ['Home', 'Context', 'Board', 'Input', 'Designs', 'Releases', 'Team']);
  location.hash = '#/q/home';
  listeners.hashchange();
  assert.deepEqual(tabs(), ['Home', 'Context', 'Board', 'Team']);
  assert.equal(element('subtabs').innerHTML, '');
});

/** What the server sends for a releases document with this under "Environments". */
const sent = (under) => asSent(`# Releases\n\n## Environments\n${under}\n\n## When we roll out\nOn a working day.\n`);
const asSent = (text) => withNone(releasesOf({ doc: { path: 'docs/releases.md', url: 'https://github.com/example/shop/blob/main/docs/releases.md', text }, repo: 'example/shop' }));

test('only a clear "None." takes Releases away; without the document there is none either', () => {
  const has = (releases) => hasReleases({ releases });
  assert.equal(has(null), false, 'no document');
  assert.equal(has(sent('None.')), false);
  assert.equal(has(sent('<!-- The board reads this list. -->\nNone.')), false);
  assert.equal(has(sent('- `None.`')), false);
  assert.equal(has(sent('None.\nIt only runs on your own computer.')), false);
  assert.equal(has(sent('- `shop`: what the customers see\n  - path: `shop/`')), true, 'one environment');
  assert.equal(has(sent('None.\n- `shop`: what the customers see')), true, '"None." with an environment under it');
  assert.equal(has(sent('- the old box in the corner\n  - path: `box/`')), true, 'an environment the board can’t read');
  assert.equal(has(sent('None.\n- the old box in the corner')), true, 'something more in the list');
  assert.equal(has(sent('We copy it to a server by hand.')), true, 'other words');
  assert.equal(has(sent('None. Except the old box.')), true);
  assert.equal(has(sent('')), true, 'an empty list');
  assert.equal(has(asSent('# Releases\n\nNone.\n')), true, 'no heading');
  assert.equal(has(asSent('## Environments\nNone.\n\n## Environments\n- `shop`: x\n')), true, 'an environment under a second heading');
  assert.equal(has(asSent('```\n## Environments\nNone.\n```\n\n## Environments\nWe copy it by hand.\n')), true, 'an example in a code block says nothing');
  assert.equal(has(asSent('```\n## Environments\nNone.\n')), true, 'a code block that is never closed');
  const doc = { path: 'docs/releases.md', url: null };
  assert.equal(has(withNone({ doc: { ...doc, text: null }, environments: [] })), true, 'too large, or not text');
  assert.equal(has(withNone({ doc: null, environments: [], error: 'GitHub gave no answer.' })), true);
  assert.equal(has(withNone({ doc: { ...doc, text: '## Environments\nNone.\n' }, environments: [], error: 'GitHub gave no answer.' })), true);
});

test('with "None." Releases stays while it still says that a switch was turned off', () => {
  const view = (why) => ({ built: true, environments: { shop: { on: false, at: '07:00', why } }, says: null, failed: null });
  const after = (why) => withNone(withSwitches(releasesOf({ doc: { path: 'docs/releases.md', url: null, text: '## Environments\nNone.\n' }, repo: 'example/shop' }), view(why)));
  assert.equal(hasReleases({ releases: after('gone') }), true);
  // After "OK" the notice is gone, and so is the screen.
  assert.equal(hasReleases({ releases: after(undefined) }), false);
});

test('a project that rolls nothing out has only Tests, and an address of its Releases opens it', () => {
  const none = { ...bare, tests: {}, releases: sent('None.') };
  assert.deepEqual(tabsOf(none).at(-2), { name: 'Tests', screens: [{ id: 'tests', name: 'Tests', count: undefined }] });
  state.projects = [{ id: 'p' }];
  const at = (data) => {
    state.data = data;
    globalThis.location = { hash: '#/p/releases' };
    return route().view;
  };
  assert.equal(at(none), 'tests');
  assert.equal(at({ ...none, releases: null }), 'tests');
  assert.equal(at({ ...none, releases: sent('- `shop`: x') }), 'releases');
  // Before the project is read there is no telling yet.
  assert.equal(at(null), 'home');
  // Without the screen Tests the old address goes where an unknown one goes.
  assert.equal(at({ ...none, tests: undefined }), 'home');
  state.data = null;
});
