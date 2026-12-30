// What a project has set up, folded at the foot of Home (AB-213). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { waitingOf } from '../public/decision.js';
import { STANDINGS } from '../src/setup-points.mjs';
import { waitingPart } from '../src/overview.mjs';
import { board } from './board-on-fake.mjs';
import { startServer } from './free-port.mjs';

const folds = {};
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
globalThis.localStorage = { getItem: () => JSON.stringify(folds), setItem() {} };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { homeHtml } = await import('../public/home.js');
const { setupHtml } = await import('../public/setup-view.js');

const point = (id, state, over = {}) => ({ id, name: `Name of ${id}`, gives: `What ${id} gives.`, moment: 'repository', state, ...over });
const project = (points, over = {}) => ({
  id: 'shop', name: 'Shop', code: 'S0HP', repo: 'example/shop', setup: { points, count: { there: 1, of: points.length, unknown: points.filter((p) => p.state === 'unknown').length } },
  cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [], reviewStats: { prs: [] }, readme: null, ...over,
});
/** The row of one point, as its mark and the lines under its name. */
const row = (html, name) => {
  const li = html.split('<li>').find((x) => x.includes(`<strong>${name}</strong>`)).split('</li>')[0];
  return { mark: /<span class="tag (\w+)">(?:<span aria-hidden="true">.<\/span> )?([^<]*)</.exec(li)?.slice(1), lines: [...li.matchAll(/<p(?: class="muted")?>([^<]*)<\/p>/g)].map((m) => m[1]) };
};

test('every row of the table has its mark and its line', () => {
  const d = project([
    point('designs', 'there', { note: 'Its note.' }), point('security', 'there'), point('language', 'agreed'), point('tester', 'agreed'), point('prototype', 'later'),
    point('environments', 'not-yet', { moment: 'finished' }), point('brief', 'not-yet', { moment: 'start' }), point('repo', 'not-yet'), point('modules', 'not-set-up', { note: 'Not shown.' }), point('other', 'unknown', { note: 'GitHub could not be read.' }),
  ]);
  const html = setupHtml(d);
  const expected = {
    designs: ['holds', 'Set up', 'Its note.'], security: ['holds', 'On'], language: ['later', 'Agreed, not there yet', 'The lead arranges it.'], tester: ['later', 'Agreed, not there yet', 'The lead arranges it.'], prototype: ['later', 'Later'],
    environments: ['later', 'Comes later', 'Before the first rollout'], brief: ['later', 'Comes later', 'Once the first brief is approved'], repo: ['later', 'Comes later', 'Once there is a repository'], modules: ['later', 'Not set up'], other: ['later', 'Not known now', 'GitHub could not be read.'],
  };
  for (const [id, [cls, words, next]] of Object.entries(expected)) assert.deepEqual(row(html, `Name of ${id}`), { mark: [cls, words], lines: [`What ${id} gives.`, ...(next ? [next] : [])] }, id);
  // A role without a repository waits for one; another point is for the lead either way.
  const without = setupHtml(project([point('tester', 'agreed'), point('security', 'agreed'), point('language', 'agreed')], { repo: null }));
  assert.equal(row(without, 'Name of tester').lines[1], 'It goes on once the repository is there.');
  assert.equal(row(without, 'Name of security').lines[1], 'It goes on once the repository is there.');
  assert.equal(row(without, 'Name of language').lines[1], 'The lead arranges it.');
});

test('what is not needed stands in its own fold, with the pointer and the line for the lead under the rows', () => {
  const html = setupHtml(project([point('designs', 'there'), point('prototype', 'not-needed'), point('security', 'impossible', { note: 'The repository is not private.' })]), { 'home/setup-off': true });
  assert.match(html, /<details class="setup-off" data-fold-id="home\/setup-off" open><summary>Not needed: 2<\/summary><ul><li><strong>Name of prototype<\/strong><\/li><li><strong>Name of security<\/strong> <span class="muted">The repository is not private\.<\/span><\/li><\/ul><\/details>/);
  assert.equal(html.split('<ul class="rows">')[1].split('</ul>')[0].includes('Name of security'), false);
  assert.match(html, /Fixing and merging by itself: the board has a switch for each, above “Your review” on <a href="#\/shop\/board">Board<\/a>\./);
  assert.match(html, /The lead goes through it with you\.<\/p><div class="say"><pre><code>\/team S0HP set up<\/code><\/pre><button[^>]*data-copy="\/team S0HP set up"/);
  assert.doesNotMatch(setupHtml(project([point('designs', 'there')])), /Not needed:/);
});

test('the closed line counts, names what is not set up, and says what is not known', () => {
  const summary = (points, count) => /<summary>(.*?)<\/summary>/.exec(setupHtml(project(points, { setup: { points, count } })))[1];
  assert.equal(summary([point('designs', 'there')], { there: 4, of: 6, unknown: 0 }), 'Set up: 4 of 6');
  assert.equal(summary([point('environments', 'not-set-up'), point('language', 'not-set-up')], { there: 3, of: 6, unknown: 0 }), 'Set up: 3 of 6 <span class="muted">Not set up: Name of environments, Name of language</span>');
  assert.equal(summary([point('designs', 'unknown')], { there: 3, of: 6, unknown: 1 }), 'Set up: 3 of 6, 1 not known now');
});

test('text from the project is made safe', () => {
  const evil = '<img src=x onerror=1>';
  const html = setupHtml(project([point('designs', 'not-set-up', { name: evil, gives: evil }), point('other', 'unknown', { note: evil }), point('security', 'impossible', { name: evil, note: evil })], { code: evil }));
  assert.doesNotMatch(html, /<img/);
  assert.equal(setupHtml({ ...project([]), setup: undefined }), '');
});

test('nothing of the list waits for the user, on Home or on Overview', () => {
  const d = project(Object.keys(STANDINGS).map((state) => point(state, state)));
  assert.doesNotMatch(setupHtml(d), /class="tag waits"/);
  const { setup, ...without } = d;
  assert.ok(setup);
  assert.deepEqual(waitingOf(d), waitingOf(without));
  assert.deepEqual(waitingPart(d), waitingPart(without));
});

test('the line is closed at first, below the briefs and plans and right above how the work flows, and stays as you left it', () => {
  const brief = { slug: 'returns', name: 'Returns', status: 'approved', body: '## What it is\n\n- A thing.\n', files: [], answers: [], approval: null };
  const running = project([point('designs', 'there')], { briefs: [brief], plans: [{ slug: 'returns', tickets: 2, body: 'A plan.' }] });
  const fresh = project([point('designs', 'there')], { steps: [{ id: 'brief', now: 'the brief', text: 'Write it.', short: 'Brief', current: true, done: false }] });
  for (const d of [running, fresh]) {
    const html = homeHtml(d, { project: 'shop', view: 'home' });
    const at = html.indexOf('<details class="doc setup" data-fold-id="home/setup"><summary>');
    assert.ok(at > 0, 'closed: no "open" on the fold');
    for (const fold of d === running ? ['home/brief-returns', 'home/plan-returns', 'home/reviews'] : []) {
      const found = html.indexOf(`data-fold-id="${fold}"`);
      assert.ok(found > 0 && found < at, fold);
    }
    const flow = html.indexOf('<details class="cy-fold"');
    assert.ok(at < flow);
    assert.equal(html.slice(at, flow).split('<details').length, 2, 'nothing else stands between them');
  }
  folds['home/setup'] = true;
  assert.match(homeHtml(running, { project: 'shop', view: 'home' }), /data-fold-id="home\/setup" open>/);
  delete folds['home/setup'];
});

const states = (d) => Object.fromEntries(d.setup.points.map((p) => [p.id, p.state]));

test('the page gets the points the command gives, also when GitHub could not be read', async (t) => {
  const b = await board(t, { start: { conventions: '# Conventions\n\n## This project\n- Language: English.\n' } });
  await mkdir(join(b.dir, 'data', 'p', 'designs', 'start'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'designs', 'start', 'start.html'), '<!doctype html><title>Start</title>');
  const command = async () => (await promisify(execFile)(process.execPath, ['team.mjs', 'setup', 'p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout;
  const same = async (d) => {
    const said = await command();
    for (const p of d.setup.points) assert.ok(said.includes(`${p.name} (${p.id}): ${STANDINGS[p.state]}\n`), `${p.id} ${p.state}\n${said}`);
  };
  const read = await b.get();
  assert.equal(states(read).language, 'there');
  assert.equal(states(read).designs, 'there');
  assert.deepEqual(Object.keys(read.setup.points[0]).filter((k) => !['id', 'name', 'gives', 'moment', 'state', 'note'].includes(k)), [], 'the questions of the lead stay with the command');
  await same(read);
  const down = await board(t, { start: { down: true } });
  const d = await down.get();
  assert.equal(d.setup.points.length, read.setup.points.length);
  assert.equal(states(d).language, 'unknown');
  assert.match(d.setup.points.find((p) => p.id === 'language').note, /^GitHub could not be read/);
  assert.equal(d.setup.count.unknown, d.setup.points.filter((p) => p.state === 'unknown').length);
});

test('a settings file that can’t be read leaves the fold out and says so, and the rest of the page stays', async (t) => {
  const b = await board(t);
  assert.ok((await b.get()).setup);
  await writeFile(join(b.dir, 'team', 'settings.json'), '{ half');
  const d = await b.get();
  assert.equal(d.setup, null);
  assert.ok(d.columns.length);
  assert.ok(d.notices.some((n) => n.startsWith('The board could not read team/settings.json')), d.notices.join('\n'));
});

test('the demo shows the shop with every answer, one project with nothing and one GitHub does not answer for', async (t) => {
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_DEMO_PROJECTS: '' } });
  t.after(() => server.kill());
  const get = async (id) => (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json();
  const shop = states(await get('demo'));
  assert.deepEqual(shop, { security: 'there', tester: 'not-needed', language: 'not-set-up', designs: 'there', prototype: 'agreed', modules: 'later', environments: 'there' });
  const planner = await get('planner');
  assert.equal(planner.setup.count.there, 0);
  assert.equal(states(planner).environments, 'not-yet');
  assert.equal(states(await get('library')).environments, 'not-yet');
  assert.equal(states(await get('orchard')).language, 'unknown');
});
