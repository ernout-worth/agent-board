// The open questions of the specs as one row under "Waiting for you": the count, the row, the overview and `status`. Invented maps only.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { specQuestionsOf, waitingOf } from '../public/decision.js';
import { countOf, overviewHtml } from '../public/overview.js';
import { goToSpot, spot, wantSpot } from '../public/shared.js';
import { specsHtml } from '../public/specs.js';
import { waitListHtml } from '../public/waiting.js';
import { waitingPart } from '../src/overview.mjs';
import { writeRequest } from '../src/requests.mjs';
import { statusText } from '../src/team.mjs';
import { demoProject } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const MAP = '# Parts\n\n## Shop\nSells.\n- place: middle\n\n# Open questions\n- Shop: How long may a return take?\n  - Recommendation: 30 days.\n  - 14 days.\n- Shop: Which colour is the button?\n  - Blue.\n  - Green.\n- Shop: Which countries?\n- Shop: Not written down yet [gap]\n';
const RETURN = 'Shop: How long may a return take?';
const map = { text: MAP, url: null, base: null, draft: false };
const answer = (state, over = {}) => ({ n: 1, kind: 'answer', tab: 'specs', question: RETURN, state, at: new Date().toISOString(), text: '30 days.', ...over });
const project = (over = {}) => ({ id: 'demo', cards: [], briefs: [], chats: [], choices: [], map, requests: [], ...over });

test('a question with options counts, one without does not, and one with an answer on its way does not', () => {
  assert.equal(specQuestionsOf(project()), 2);
  for (const state of ['new', 'taken', 'pr']) assert.equal(specQuestionsOf(project({ requests: [answer(state)] })), 1, state);
  // A pull request that was closed without a merge: the question is still in the map, so it counts again.
  assert.equal(specQuestionsOf(project({ requests: [answer('closed')] })), 2);
});

test('no map, a map that cannot be read and a draft that cannot be answered count nothing', () => {
  for (const m of [null, { ...map, text: 'not a map' }, { ...map, draft: true }]) assert.equal(specQuestionsOf(project({ map: m })), 0);
});

test('"Waiting for you" has one row for the specs, at the end, and none when there is nothing to choose', () => {
  const chats = [{ id: 'local_c', title: 'A chat', line: 'Which?', link: 'claude://x', lastActivityAt: Date.now() }];
  const all = waitingOf(project({ chats }));
  assert.deepEqual(all.map((x) => Object.keys(x)[0]), ['chat', 'specs']);
  assert.deepEqual(waitingOf(project()), [{ specs: 2 }]);
  assert.deepEqual(waitingOf(project({ map: null })), []);
  assert.deepEqual(waitingOf(project({ map: { ...map, text: '# Parts\n' } })), []);
});

test('the overview gets the number, not the map, and counts the row as one', () => {
  const part = waitingPart(project({ name: 'Demo' }));
  assert.equal(part.specQuestions, 2);
  assert.equal(part.map, undefined);
  assert.equal(countOf(part), 1);
  assert.equal(countOf(waitingPart(project({ map: null }))), 0);
  const html = overviewHtml({ projects: [part] });
  assert.match(html, /1 waiting for you/);
  assert.match(html, /Specs: 2 open questions/);
  assert.doesNotMatch(html, /Nothing is waiting/);
});

test('the row names the number and links to the Specs tab of its project, also when the list is cut off', () => {
  const row = (n) => waitListHtml({ id: 'demo' }, [{ specs: n }]);
  assert.match(row(1), /<a href="#\/demo\/specs" data-want-spot="still-open">Specs: 1 open question<\/a>/);
  assert.match(row(2), />Specs: 2 open questions</);
  const card = (i) => ({ card: { id: `${i}`, name: `T${i}`, column: 'review' } });
  const cut = waitListHtml({ id: 'demo', briefs: [], cards: [] }, [card(1), card(2), { specs: 2 }], { max: 1 });
  assert.match(cut, /T1.*Specs: 2 open questions.*Show 1 more/s);
});

test('the link lands on "Still open": the heading takes the keyboard once the tab is drawn', () => {
  const ui = { ic: () => '', href: () => '#', say: () => '', folds: {}, requests: [] };
  assert.match(specsHtml({ name: 'Demo', map, epics: [] }, { project: 'demo' }, null, ui), /<h2 id="still-open" tabindex="-1">/);
  const event = (over = {}) => ({ target: { closest: () => ({ dataset: { wantSpot: 'still-open' }, hash: '#/demo/specs' }) }, ...over });
  globalThis.location = { hash: '#/demo/specs' };
  const seen = [];
  const heading = { focus: () => seen.push('focus'), scrollIntoView: () => seen.push('scroll') };
  wantSpot(event({ metaKey: true }));
  assert.equal(spot.id, null);
  wantSpot(event());
  goToSpot(() => null);
  assert.equal(spot.id, 'still-open');
  goToSpot((id) => (id === 'still-open' ? heading : null));
  goToSpot(() => heading);
  assert.deepEqual(seen, ['focus', 'scroll']);
  delete globalThis.location;
});

// The page itself (public/app.js) with a made-up browser: two projects, and a server that answers when the test says so.
test('a click that is left before the page is read lapses, and one that is waited for still lands', async (t) => {
  const seen = [];
  const listeners = {};
  const elements = new Map();
  // "Still open" is there only while the Specs tab is drawn.
  const element = (id) => {
    if (id === 'still-open') return elements.get('view').innerHTML.includes('id="still-open"') ? { focus: () => seen.push(location.hash), scrollIntoView() {} } : null;
    if (!elements.has(id)) elements.set(id, { innerHTML: '', on: {}, addEventListener(type, f) { (this.on[type] ??= []).push(f); }, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, close() {} });
    return elements.get(id);
  };
  const projects = [{ id: 'demo', name: 'Demo' }, { id: 'other', name: 'Other' }];
  const read = (id) => ({ id, name: id, repo: 'o/r', cards: [], briefs: [], chats: [], choices: [], epics: [], docs: [], plans: [], columns: [], requests: [], map });
  const held = new Map();
  const fake = {
    location: { hash: '#/demo/home' },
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
      const id = /projects\/(\w+)/.exec(url)?.[1];
      if (id && held.has(id)) await held.get(id).promise;
      const body = id ? read(id) : url === '/api/projects' ? projects : { projects: [] };
      return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
    },
  };
  const before = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [k, d] of Object.entries(before)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
  });
  const settle = () => new Promise((done) => setImmediate(done));
  const go = async (hash) => {
    location.hash = hash;
    listeners.hashchange();
    await settle();
  };
  const click = (hash) => {
    const link = { dataset: { wantSpot: 'still-open' }, hash };
    for (const f of element('view').on.click) f({ target: { closest: (s) => (s === '[data-want-spot]' ? link : null) } });
  };
  const hold = (id) => {
    // As a project this page never showed: of one it did show it has the page at once (AB-265).
    state.pages.delete(id);
    let release;
    const promise = new Promise((done) => (release = done));
    held.set(id, { promise });
    return async () => {
      held.delete(id);
      release();
      await settle();
    };
  };
  await import('../public/app.js');
  const { state } = await import('../public/shared.js');

  // Click and wait: the page is read after the click and the heading gets the keyboard.
  await go('#/other/home');
  let release = hold('demo');
  click('#/demo/specs');
  await go('#/demo/specs');
  assert.deepEqual(seen, []);
  await release();
  assert.deepEqual(seen, ['#/demo/specs']);

  // A project the page showed before is there at once, so the click lands without waiting for the server.
  await go('#/other/home');
  held.set('demo', { promise: new Promise(() => {}) });
  seen.length = 0;
  click('#/demo/specs');
  await go('#/demo/specs');
  assert.deepEqual(seen, ['#/demo/specs']);
  held.delete('demo');

  // Click, leave for another project before the page is read, and open Specs later: no jump, there or here.
  // Once to a project that is read at once, once to the overview and once to a project that is still being read.
  // Then Specs is opened straight away, or after Specs of the other project.
  const paths = ['#/other/home', '#/overview', '#/other/board'].flatMap((away) => [[away], [away, '#/other/specs']]);
  for (const [away, ...between] of paths) {
    await go('#/other/home');
    release = hold('demo');
    const releaseOther = away === '#/other/board' ? (await go('#/demo/home'), hold('other')) : null;
    seen.length = 0;
    click('#/demo/specs');
    await go('#/demo/specs');
    await go(away);
    await releaseOther?.();
    await release();
    for (const hash of [...between, '#/demo/specs']) await go(hash);
    assert.deepEqual(seen, [], [away, ...between].join(' then '));
  }
});

test('status names the open questions under "Waiting for the user"', () => {
  const at = { name: 'Demo', cards: [], columns: [] };
  assert.match(statusText({ ...at, specQuestions: 1 }), /## Waiting for the user\n- Specs: 1 open question, answered on the Specs tab/);
  assert.match(statusText({ ...at, specQuestions: 2 }), /Specs: 2 open questions/);
  assert.doesNotMatch(statusText(at), /Specs:/);
});

test('node team.mjs status counts the map on GitHub, without the question that has an answer on its way', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-specs-'));
  try {
    const here = fileURLToPath(new URL('..', import.meta.url));
    for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', repo: 'o/r' }] }));
    // A GitHub CLI that only knows an empty repository with this map.
    const bin = join(root, 'bin');
    await mkdir(bin);
    const page = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
    const repo = JSON.stringify({ data: { repository: { isPrivate: true, issues: page, pullRequests: page } } });
    const file = JSON.stringify({ url: 'https://example.test/map', content: Buffer.from(MAP).toString('base64'), version: 'v1' });
    await writeFile(join(bin, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ');\nif (a.includes('contents/docs/map.md')) console.log(${JSON.stringify(file)});\nelse if (a.startsWith('api graphql')) console.log(${JSON.stringify(repo)});\nelse process.exit(1);\n`);
    await chmod(join(bin, 'gh'), 0o755);
    await writeRequest(root, 'demo', { ...answer('new'), status: 'new', state: undefined });
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(root, 'no-sessions') };
    const { stdout } = await promisify(execFile)('node', ['team.mjs', 'status', 'demo'], { cwd: root, env });
    assert.match(stdout, /Specs: 1 open question, answered/);
  } finally {
    await removeTempDir(root);
  }
});

test('the demo has two questions to choose from: a third is being answered and one has no options', () => {
  const demo = demoProject();
  const d = { map: { ...demo.github().map, draft: false }, requests: demo.requests().map((r) => ({ ...r, state: r.status })) };
  assert.equal(specQuestionsOf(d), 2);
});
