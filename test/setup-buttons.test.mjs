// The buttons of "Set up" at the foot of Home (AB-214): a role on or off, "later", "not needed" and "put back". Invented data only.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { saveProjects, turnRole } from '../src/setup.mjs';
import { board } from './board-on-fake.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const OTHER = { id: 'q', name: 'Other', code: 'Q2AB', repo: 'o/q', roles: ['security'] };
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const config = async (b) => (await json(join(b.dir, 'config.json'))).projects;
const project = async (b) => (await config(b)).find((p) => p.id === 'p');
/** The saved answers of a project: { point: answer }. */
async function answers(b, id = 'p') {
  const dir = join(b.dir, 'data', id, 'setup');
  const names = await readdir(dir).catch(() => []);
  return Object.fromEntries(await Promise.all(names.map(async (n) => [n.replace('.json', ''), (await json(join(dir, n))).answer])));
}
/** A board with a second project, and `over` on the first. */
const two = (t, { over = {}, start } = {}) =>
  board(t, {
    start,
    prepare: async (dir) => {
      const file = join(dir, 'config.json');
      const all = await json(file);
      all.projects = [{ ...all.projects[0], ...over }, OTHER];
      await writeFile(file, JSON.stringify(all));
    },
  });
const click = async (b, point, does) => b.post(`setup/${point}`, { do: does });
const said = (r) => JSON.parse(r.text).message;
const states = async (b) => Object.fromEntries((await b.get()).setup.points.map((p) => [p.id, p.state]));

test('each value does what it says, and leaves the other points and projects as they were', async (t) => {
  const b = await two(t);
  await b.get();
  const before = await config(b);
  const others = () => Promise.all([config(b).then((l) => l.find((p) => p.id === 'q')), answers(b, 'q')]);
  const untouched = await others();

  assert.equal(said(await click(b, 'language', 'later')), 'Language: later.');
  assert.deepEqual(await answers(b), { language: 'later' });
  assert.equal((await states(b)).language, 'later');
  assert.equal(said(await click(b, 'language', 'no')), 'Language: not needed.');
  assert.equal((await states(b)).language, 'not-needed');
  assert.equal(said(await click(b, 'language', 'open')), 'Language is put back.');
  assert.deepEqual(await answers(b), {});
  assert.deepEqual(await config(b), before, 'an answer changes no project');

  assert.equal(said(await click(b, 'security', 'on')), 'Security specialist is on for Invented.');
  assert.deepEqual((await project(b)).roles, ['security']);
  assert.deepEqual(await answers(b), { security: 'yes' });
  assert.equal((await states(b)).security, 'there');
  assert.equal(said(await click(b, 'security', 'off')), 'Security specialist is off for Invented.');
  assert.equal((await project(b)).roles, undefined);
  assert.deepEqual(await answers(b), { security: 'no' });
  assert.equal((await states(b)).security, 'not-needed');

  await click(b, 'tester', 'off');
  assert.deepEqual((await project(b)).rolesOff, ['tester']);
  assert.deepEqual(await answers(b), { security: 'no', tester: 'no' });
  await click(b, 'tester', 'on');
  assert.equal((await project(b)).rolesOff, undefined);
  assert.equal((await answers(b)).tester, 'yes');

  assert.deepEqual(await others(), untouched);
  // Nothing starts and nothing is written to GitHub: every call to it only reads.
  const calls = (await b.fake.calls()).map((c) => c.a.join(' '));
  assert.ok(calls.every((c) => !/\bmutation\b|-X (POST|PATCH|PUT|DELETE)|issue (create|edit)|pr (create|merge)/.test(c)), calls.join('\n'));
});

/** A request with a host name of our own, which `fetch` does not allow. */
const withHost = (b, host, path, body) =>
  new Promise((resolve, reject) => {
    const req = request(`${b.base}${path}`, { method: 'POST', headers: { host, origin: `http://${host}`, 'content-type': 'application/json' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

test('a request from elsewhere, an unknown point and an unknown value are refused, and nothing changes', async (t) => {
  const b = await two(t);
  await b.get();
  const before = [await config(b), await answers(b)];
  const url = `${b.base}/api/projects/p/setup/security`;
  for (const headers of [{}, { origin: 'https://elsewhere.example' }]) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"do":"on"}' });
    assert.equal(res.status, 403, JSON.stringify(headers));
  }
  assert.equal((await fetch(url, { method: 'POST', headers: { origin: b.base }, body: '{"do":"on"}' })).status, 403, 'not JSON');
  assert.equal(await withHost(b, 'elsewhere.example', '/api/projects/p/setup/security', { do: 'on' }), 403);
  for (const [point, does, sentence] of [
    ['coder', 'on', 'That is no point of the list. Reload the page.'],
    ['lead', 'off', 'That is no point of the list. Reload the page.'],
    ['security', 'start', 'Choose on, off, later, no or open.'],
    ['security', 'toString', 'Choose on, off, later, no or open.'],
    ['security', ['on'], 'Choose on, off, later, no or open.'],
    ['language', 'on', 'Language is not a role, so it can’t be turned on or off.'],
    ['designs', 'off', 'Designs is not a role, so it can’t be turned on or off.'],
  ]) {
    assert.deepEqual(await click(b, point, does), { status: 409, text: sentence }, `${point} ${does}`);
  }
  assert.deepEqual([await config(b), await answers(b)], before);
});

test('the security specialist is refused when GitHub says public, says nothing or does not answer', async (t) => {
  const refusal = 'The repository of Invented is not private, or GitHub did not say so. The security only works for a private repository.';
  for (const isPrivate of [false, null]) {
    const b = await two(t, { start: { isPrivate } });
    await b.get();
    const before = await readFile(join(b.dir, 'config.json'), 'utf8');
    assert.deepEqual(await click(b, 'security', 'on'), { status: 409, text: refusal }, String(isPrivate));
    assert.equal(await readFile(join(b.dir, 'config.json'), 'utf8'), before);
    assert.deepEqual(await answers(b), {});
  }
  // Private a moment ago, and no answer now: what was read before is not enough.
  const b = await two(t);
  await b.get();
  const before = await readFile(join(b.dir, 'config.json'), 'utf8');
  await b.fake.set({ down: true });
  const r = await click(b, 'security', 'on');
  assert.equal(r.status, 409);
  assert.match(r.text, /^Nothing changed\. /);
  assert.equal(await readFile(join(b.dir, 'config.json'), 'utf8'), before);
  assert.deepEqual(await answers(b), {});
  // Public since the last reading: asked again, and refused.
  await b.fake.set({ down: false, isPrivate: false });
  assert.deepEqual(await click(b, 'security', 'on'), { status: 409, text: refusal });
  // What needs no GitHub goes on while it does not answer.
  await b.fake.set({ down: true });
  assert.equal((await click(b, 'tester', 'off')).status, 200);
});

test('`node team.mjs role … off` and the button give the same project and the same answer', async (t) => {
  for (const role of ['tester', 'security']) {
    const [byClick, byCommand] = [await two(t, { over: { roles: ['security'] } }), await two(t, { over: { roles: ['security'] } })];
    for (const b of [byClick, byCommand]) {
      await mkdir(join(b.dir, 'data', 'p', 'setup'), { recursive: true });
      await writeFile(join(b.dir, 'data', 'p', 'setup', `${role}.json`), JSON.stringify({ answer: 'later', moment: 'start' }));
    }
    await byClick.get();
    assert.equal((await click(byClick, role, 'off')).status, 200);
    await promisify(execFile)(process.execPath, ['team.mjs', 'role', 'p', role, 'off'], { cwd: byCommand.dir, env: byCommand.env, timeout: 30_000 });
    assert.deepEqual(await project(byClick), await project(byCommand), role);
    const saved = (b) => json(join(b.dir, 'data', 'p', 'setup', `${role}.json`)).then(({ at, ...rest }) => rest);
    assert.deepEqual(await saved(byClick), await saved(byCommand), role);
    assert.deepEqual(await saved(byClick), { answer: 'no', moment: 'start' }, role);
  }
});

test('without a repository "Turn on" saves yes for the security specialist, and the tester goes on at once', async (t) => {
  const b = await two(t, { over: { repo: undefined, rolesOff: ['tester'] } });
  assert.equal(said(await click(b, 'security', 'on')), 'Security specialist goes on once the repository of Invented is there.');
  assert.equal((await project(b)).roles, undefined);
  assert.deepEqual(await answers(b), { security: 'yes' });
  assert.equal((await states(b)).security, 'agreed');
  assert.equal((await click(b, 'tester', 'on')).status, 200);
  assert.equal((await project(b)).rolesOff, undefined);
});

test('the demo keeps what is clicked in memory', async (t) => {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  // Only where the demo's answers would go: a board that runs in this folder writes elsewhere in data/.
  const data = () => readdir(join(cwd, 'data', 'demo', 'setup')).catch(() => []);
  const before = await data();
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd, env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1', AGENT_BOARD_DEMO_PROJECTS: '' } });
  t.after(() => server.kill());
  const base = `http://127.0.0.1:${port}`;
  const post = async (point, does) => (await fetch(`${base}/api/projects/demo/setup/${point}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ do: does }) })).status;
  const point = async (id) => (await (await fetch(`${base}/api/projects/demo`)).json()).setup.points.find((p) => p.id === id);
  const now = async (id) => (({ state, answer }) => [state, answer])(await point(id));
  assert.equal(await post('language', 'no'), 200);
  assert.deepEqual(await now('language'), ['not-needed', 'no']);
  assert.equal(await post('language', 'open'), 200);
  assert.deepEqual(await now('language'), ['not-set-up', undefined]);
  assert.equal(await post('security', 'off'), 200);
  assert.deepEqual(await now('security'), ['not-needed', 'no']);
  assert.equal(await post('security', 'on'), 200);
  assert.deepEqual(await now('security'), ['there', 'yes']);
  assert.deepEqual(await data(), before);
});

test('a document that says None is marked so for the page, and an answer is taken back without it', async (t) => {
  const b = await two(t, { start: { conventions: '# Conventions\n\n## This project\n- Modules: None.\n' } });
  const modules = async () => (await b.get()).setup.points.find((p) => p.id === 'modules');
  assert.deepEqual([(await modules()).state, (await modules()).none, (await modules()).answer], ['not-needed', true, undefined]);
});

/** A folder with a config.json of its own, for `turnRole` without a server. */
async function folder(t, list) {
  const root = await mkdtemp(join(tmpdir(), 'ab-turn-'));
  t.after(() => removeTempDir(root));
  const file = join(root, 'config.json');
  await writeFile(file, JSON.stringify({ projects: list }));
  return { root, file, list: async () => (await json(file)).projects };
}
const MINE = { id: 'p', name: 'Invented', code: 'P2AB', repo: 'o/p' };
const SETTINGS = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const turn = (root, over = {}) => turnRole({ root, project: MINE, role: 'security', state: 'on', settings: SETTINGS, isPrivate: true, ...over });

test('a project that changed or was removed while GitHub was asked is not written over', async (t) => {
  const changed = await folder(t, [{ ...MINE, designs: 'elsewhere' }]);
  await turn(changed.root);
  assert.deepEqual((await changed.list())[0], { ...MINE, designs: 'elsewhere', roles: ['security'] });

  const swapped = await folder(t, [{ ...MINE, repo: 'o/public' }]);
  await assert.rejects(turn(swapped.root), /is not private/);
  assert.deepEqual(await swapped.list(), [{ ...MINE, repo: 'o/public' }]);

  const removed = await folder(t, [OTHER]);
  await assert.rejects(turn(removed.root), /is not on the board any more/);
  assert.deepEqual(await removed.list(), [OTHER]);
  assert.deepEqual(await readdir(removed.root), ['config.json'], 'and no answer is saved');
});

test('changes of the list at the same moment are all kept, and a removed project stays away', async (t) => {
  const b = await folder(t, [MINE, OTHER, { id: 'gone', name: 'Gone', code: 'G2AB' }]);
  const off = (id, role) => turn(b.root, { project: { ...MINE, id }, role, state: 'off' });
  await Promise.all([off('p', 'tester'), saveProjects(b.file, (list) => list.filter((p) => p.id !== 'gone')), off('q', 'tester'), off('q', 'security')]);
  assert.deepEqual((await b.list()).map((p) => [p.id, p.rolesOff, p.roles]), [['p', ['tester'], undefined], ['q', ['tester'], undefined]]);
  // One that fails does not hold up the next.
  await assert.rejects(turn(b.root, { project: { ...MINE, id: 'gone' } }));
  await off('p', 'security');
});

test('"Later" keeps the moment the project has come to, so it comes back after it', async (t) => {
  const moment = async (b) => (await json(join(b.dir, 'data', 'p', 'setup', 'language.json'))).moment;
  const there = await two(t);
  await there.get();
  await click(there, 'language', 'later');
  assert.equal(await moment(there), 'repository');
  const not = await two(t, { over: { repo: undefined } });
  await click(not, 'language', 'later');
  assert.equal(await moment(not), null);
});

const saved = (b, point) => json(join(b.dir, 'data', 'p', 'setup', `${point}.json`));

test('a role turned on or off with the button counts as an answer at the moment the project has come to', async (t) => {
  const b = await two(t);
  await b.get();
  await click(b, 'tester', 'off');
  assert.equal((await saved(b, 'tester')).moment, 'repository');
  await click(b, 'tester', 'on');
  assert.equal((await saved(b, 'tester')).moment, 'repository');
  // Without a repository, with an approved brief: the start of the project, which is what counts for later questions.
  const early = await two(t, { over: { repo: undefined, rolesOff: ['tester'] } });
  await mkdir(join(early.dir, 'data', 'p', 'briefs'), { recursive: true });
  await writeFile(join(early.dir, 'data', 'p', 'briefs', 'p.md'), '# Invented\n\nStatus: approved\n\n## Why\nBecause\n');
  await click(early, 'security', 'on');
  assert.equal((await saved(early, 'security')).moment, 'start');
});

test('"Later" and "Not needed" on a role that was turned on elsewhere are refused, and nothing changes', async (t) => {
  const b = await two(t, { over: { roles: ['security'] } });
  await b.get();
  for (const [point, name] of [['security', 'security specialist'], ['tester', 'tester']]) {
    for (const does of ['later', 'no']) {
      const r = await click(b, point, does);
      assert.equal(r.status, 409, `${point} ${does}`);
      assert.equal(r.text, `Nothing changed: the ${name} was turned on in the meantime. Choose “Turn off” if it is not needed.`);
    }
  }
  assert.deepEqual(await answers(b), {});
  assert.equal((await states(b)).security, 'there');
  // A point that is no role is answered as before, also when it is there by now.
  const drawn = await two(t, { over: { designs: 'designs' }, start: {} });
  await mkdir(join(drawn.dir, 'designs'), { recursive: true });
  await writeFile(join(drawn.dir, 'designs', 'home.html'), '<!doctype html><title>Home</title>');
  await writeFile(join(drawn.dir, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'p', name: 'Invented', code: 'P1AB', repo: 'o/r', dir: drawn.dir, designs: 'designs' }] }));
  assert.equal((await states(drawn)).designs, 'there');
  assert.equal((await click(drawn, 'designs', 'later')).status, 200);
  // "Put back" takes only an answer away, and a role that is agreed and not on yet can still be put aside.
  assert.equal((await click(b, 'security', 'open')).status, 200);
  const early = await two(t, { over: { repo: undefined } });
  await click(early, 'security', 'on');
  assert.equal((await click(early, 'security', 'no')).status, 200);
});
