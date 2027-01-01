// Pause and play (AB-236): the module, the route, what stops on the server and in the commands, and what the page draws.
// Everything here is invented and runs in a temporary folder: no test writes in the board's own data/.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, open, readdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { overviewHtml } from '../public/overview.js';
import { pauseButtonHtml, pauseLineHtml, signHtml, standsText } from '../public/pause.js';
import { applyAutoFix, HELD } from '../src/auto-fix.mjs';
import { createSwitches } from '../src/auto.mjs';
import { createPauses, readPause } from '../src/pause.mjs';
import { runWatch, spawnWatch } from './ports.mjs';
import { statusText } from '../src/team.mjs';
import { board, later, sleep } from './board-on-fake.mjs';
import { checks, issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';
import './no-github.mjs';

const run = promisify(execFile);
const SHA = '5'.repeat(40);
const posix = process.platform !== 'win32';
/** Only there can a folder be made so that nothing can be written in it. */
const canLock = { skip: !posix || process.getuid() === 0 };

async function inFolder(t) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-pause-'));
  t.after(() => removeTempDir(root));
  return root;
}
const dirOf = (root, id = 'shop') => join(root, 'data', id, 'auto-merge');
const fileOf = (root, id) => join(dirOf(root, id), 'pause.json');
const put = async (root, value, id) => {
  await mkdir(dirOf(root, id), { recursive: true });
  await writeFile(fileOf(root, id), typeof value === 'string' ? value : JSON.stringify(value));
};
const saved = async (root, id) => JSON.parse(await readFile(fileOf(root, id), 'utf8'));
/** A clock that moves a minute each time it is asked. */
const clock = () => {
  let minute = 0;
  return () => new Date(Date.UTC(2030, 0, 1, 12, minute++));
};

test('no file plays, and pause and play are kept over a restart', async (t) => {
  const root = await inFolder(t);
  const first = createPauses({ root, now: clock() });
  assert.deepEqual(await first.look('shop'), { paused: false, since: null, changedAt: null, notice: null });
  assert.equal((await readPause(root, 'shop')).paused, false);
  assert.equal(await first.set('shop', true), 'On pause.');
  assert.deepEqual(await saved(root, 'shop'), { paused: true, changedAt: '2030-01-01T12:00:00.000Z' });
  // A second click keeps the time since when.
  await first.set('shop', true);
  const second = createPauses({ root, now: clock() });
  assert.deepEqual(await second.look('shop'), { paused: true, since: '2030-01-01T12:00:00.000Z', changedAt: '2030-01-01T12:00:00.000Z', notice: null });
  assert.equal(await second.set('shop', false), 'Playing again.');
  const third = createPauses({ root });
  assert.deepEqual([(await third.look('shop')).paused, (await readPause(root, 'shop')).paused], [false, false]);
  await assert.rejects(third.set('shop', 'yes'), /"paused": true or "paused": false/);
  assert.equal((await third.look('shop')).paused, false);
});

test('a broken file, a folder in its place, a changed file and a removed file each give "on pause" with a sentence of their own', async (t) => {
  const root = await inFolder(t);
  const notices = [];
  for (const [id, make] of [['broken', () => put(root, '{ half', 'broken')], ['wrong', () => put(root, { paused: 'no' }, 'wrong')], ['folder', () => mkdir(fileOf(root, 'folder'), { recursive: true })]]) {
    await make();
    const view = await createPauses({ root }).look(id);
    assert.equal(view.paused, true, id);
    notices.push(view.notice.replace(id, 'x'));
    const read = await readPause(root, id);
    assert.deepEqual([read.paused, read.since], [true, null], id);
  }
  if (posix) {
    await mkdir(dirOf(root, 'link'), { recursive: true });
    await symlink(join(root, 'nothing'), fileOf(root, 'link'));
    assert.equal((await createPauses({ root }).look('link')).paused, true, 'a link to nothing is not "no file"');
  }
  for (const [id, change] of [['changed', () => put(root, { paused: false, changedAt: later(9) }, 'changed')], ['removed', () => unlink(fileOf(root, 'removed'))]]) {
    const pauses = createPauses({ root });
    await pauses.set(id, true);
    await pauses.set(id, false);
    assert.equal((await pauses.look(id)).paused, false, id);
    await change();
    const view = await pauses.look(id);
    assert.equal(view.paused, true, id);
    notices.push(view.notice.replace(id, 'x'));
    assert.equal((await saved(root, id)).paused, true, `${id}: saved again`);
    // The next look takes its own save for what it is.
    assert.equal((await pauses.look(id)).notice, view.notice);
    await pauses.set(id, false);
    assert.deepEqual([(await pauses.look(id)).paused, (await pauses.look(id)).notice], [false, null]);
  }
  assert.equal(new Set(notices).size, 5, notices.join('\n'));
  for (const [i, words] of [/not valid JSON/, /does not say "paused"/, /EISDIR/, /changed outside the board/, /removed outside the board/].entries()) assert.match(notices[i], words);
});

test('a Play that itself finds the file changed outside the board is refused once', async (t) => {
  const root = await inFolder(t);
  const pauses = createPauses({ root });
  await pauses.set('shop', true);
  await put(root, { paused: false, changedAt: later(9) });
  await assert.rejects(pauses.set('shop', false), /was changed outside the board, so the project is on pause\. Press Play again/);
  assert.deepEqual([(await pauses.look('shop')).paused, (await saved(root, 'shop')).paused], [true, true]);
  assert.equal(await pauses.set('shop', false), 'Playing again.');
});

test('a pause that can’t be saved counts at once and is saved later, and a Play that can’t be saved leaves the project on pause', canLock, async (t) => {
  const root = await inFolder(t);
  await mkdir(dirOf(root), { recursive: true });
  const pauses = createPauses({ root });
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(pauses.set('shop', true), /On pause\. The board waits, but the team can’t see that yet: the pause could not be saved \(EACCES\)\. If the board starts again before it is saved, the pause may be gone\./);
    const view = await pauses.look('shop');
    assert.deepEqual([view.paused, /EACCES/.test(view.notice)], [true, true]);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  assert.deepEqual([(await pauses.look('shop')).notice, (await saved(root, 'shop')).paused], [null, true]);
  await chmod(dirOf(root), 0o500);
  try {
    await assert.rejects(pauses.set('shop', false), /stays on pause: Play could not be saved \(EACCES\)/);
    const view = await pauses.look('shop');
    assert.deepEqual([view.paused, /EACCES/.test(view.notice)], [true, true]);
  } finally {
    await chmod(dirOf(root), 0o700);
  }
  assert.equal((await pauses.look('shop')).paused, true);
  assert.equal((await readPause(root, 'shop')).paused, true);
});

test('the switches and switch.json are the same before and after Pause and Play', async (t) => {
  const root = await inFolder(t);
  const switches = createSwitches({ root, built: { fix: true, merge: true } });
  await switches.set('shop', 'fix', true);
  const before = [await switches.look('shop'), await readFile(join(dirOf(root), 'switch.json'), 'utf8')];
  const pauses = createPauses({ root });
  await pauses.set('shop', true);
  await pauses.set('shop', false);
  assert.deepEqual([await switches.look('shop'), await readFile(join(dirOf(root), 'switch.json'), 'utf8')], before);
});

test('what runs only while a project plays does not run on pause, and a click waits for it', async (t) => {
  const pauses = createPauses({ root: await inFolder(t) });
  const order = [];
  const work = pauses.whilePlaying('shop', async () => {
    await sleep(100);
    order.push('saved');
    return 7;
  });
  await pauses.set('shop', true).then(() => order.push('paused'));
  assert.deepEqual([await work, order], [{ value: 7 }, ['saved', 'paused']]);
  assert.deepEqual(await pauses.whilePlaying('shop', () => assert.fail('it ran on pause')), { held: true });
});

/* ---------- auto-fix, without a server ---------- */
const report = (findings) => ({ pr: 5, headSha: SHA, createdAt: later(), summary: 'Invented.', findings });
const important = { title: 'Invented important', severity: 'important', plain: 'Invented.', comment: 'Invented.', status: 'open' };
const cardOf = (over = {}) => ({ column: 'review', pr: { number: 5, headSha: SHA, state: 'OPEN' }, report: report([important]), reportCurrent: true, ...over });

test('on pause a card that would go back stays with the reason, and no lead is missed until ten minutes after Play', () => {
  const held = cardOf();
  const send = applyAutoFix([held], { on: true, pause: { paused: true, changedAt: later() } });
  assert.deepEqual([send.size, held.column, held.autoHeld, held.goesBack], [0, 'review', HELD.paused, undefined]);
  assert.equal(applyAutoFix([cardOf()], { on: true, pause: { paused: false, changedAt: later() } }).size, 1);

  const asked = { by: 'board', status: 'new', headSha: SHA, requestedAt: later(), pr: 5 };
  const noLead = (pause, now) => {
    const card = cardOf({ column: 'building', fix: asked });
    applyAutoFix([card], { pause, now: Date.parse(now), code: 'P1AB' });
    return Boolean(card.noLead);
  };
  assert.equal(noLead({}, later(601)), true);
  assert.equal(noLead({ paused: true, changedAt: later(60) }, later(6000)), false);
  assert.equal(noLead({ paused: false, changedAt: later(3000) }, later(3599)), false);
  assert.equal(noLead({ paused: false, changedAt: later(3000) }, later(3600)), true);
});

/* ---------- the server, against the fake GitHub ---------- */
const start = { issues: [issue(1)], prs: [pull(5, { commits: checks('SUCCESS'), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] };

async function running(t, { files = {}, ...more } = {}) {
  const b = await board(t, { start, refreshSeconds: 1, ...more });
  const data = join(b.dir, 'data', 'p');
  for (const [path, value] of Object.entries({ 'reviews/5.json': report([important]), ...files })) {
    await mkdir(join(data, path, '..'), { recursive: true });
    await writeFile(join(data, path), typeof value === 'string' ? value : JSON.stringify(value));
  }
  const read = (path) => readFile(join(data, path), 'utf8').then(JSON.parse, (e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  const card = async () => (await b.get()).cards.find((c) => c.pr?.number === 5);
  return {
    ...b, data, read, card,
    fix: () => read('fixes/5.json'),
    made: async () => (await readdir(join(data, 'auto-merge')).catch(() => [])).filter((f) => f.startsWith('fix-')),
    pause: async (paused) => assert.equal((await b.post('pause', { paused })).status, 200),
    on: async () => assert.equal((await b.post('auto-fix', { on: true })).status, 200),
    team: (...args) => run(process.execPath, ['team.mjs', ...args], { cwd: b.dir, env: b.env, timeout: 30_000 }),
  };
}
async function until(look, what) {
  for (let i = 0; i < 200; i++) {
    const value = await look();
    if (value) return value;
    await sleep(50);
  }
  return assert.fail(`never: ${what}`);
}
/** Long enough for the timer to have looked twice. */
const twoRounds = () => sleep(2500);

/** A request as another site, or a form, would send it. */
const send = (b, headers, body) => new Promise((resolve, reject) => {
  const req = request(`${b.base}/api/projects/p/pause`, { method: 'POST', headers }, (res) => {
    res.resume();
    res.on('end', () => resolve(res.statusCode));
  });
  req.on('error', reject);
  req.end(body);
});

test('the route takes only the page’s own true or false, and works while GitHub fails', async (t) => {
  const b = await running(t);
  await b.fake.set({ down: true });
  const json = { 'content-type': 'application/json', origin: b.base };
  const body = '{"paused":true}';
  assert.equal(await send(b, { ...json, origin: 'http://example.test' }, body), 403);
  assert.equal(await send(b, { 'content-type': 'application/json' }, body), 403);
  assert.equal(await send(b, { ...json, 'content-type': 'text/plain' }, body), 403);
  assert.equal(await send(b, { ...json, host: 'example.test' }, body), 403);
  for (const bad of ['{"paused":"true"}', '{"paused":1}', '{}']) assert.equal(await send(b, json, bad), 409, bad);
  assert.equal(await b.read('auto-merge/pause.json'), null);
  await b.pause(true);
  assert.equal((await b.read('auto-merge/pause.json')).paused, true);
  assert.deepEqual([(await b.get()).pause.paused, (await (await fetch(`${b.base}/api/overview`)).json()).projects[0].pause.paused], [true, true]);
  await b.pause(false);
  assert.equal((await b.read('auto-merge/pause.json')).paused, false);
});

test('on pause auto-fix asks nothing, and after Play exactly once', async (t) => {
  const b = await running(t);
  await b.pause(true);
  await b.on();
  await twoRounds();
  const held = await b.card();
  assert.deepEqual([await b.made(), await b.fix(), held.column, held.autoHeld], [[], null, 'review', HELD.paused]);
  await b.pause(false);
  await until(b.fix, 'a request');
  await twoRounds();
  assert.deepEqual(await b.made(), ['fix-5-1.json']);
});

test('a fix you ask during the pause is the only request there is', async (t) => {
  const b = await running(t);
  await b.pause(true);
  await b.on();
  const shown = await b.card();
  assert.equal((await b.post('prs/5/fix', { headSha: SHA, report: shown.reportSeen, securityReport: shown.securitySeen, findings: [0], note: 'Please' })).status, 200);
  await b.pause(false);
  await twoRounds();
  assert.deepEqual([await b.made(), (await b.fix()).by], [[], undefined]);
});

// The server waits in its reading of a pipe, after it looked at the pause, so the click comes between the look and the save.
test('a pause that comes after the board looked, and before it saves, stops the request', { skip: !posix }, async (t) => {
  const b = await running(t);
  await b.card();
  const pipe = join(b.data, 'own-tickets', '99-abc.json');
  await mkdir(join(b.data, 'own-tickets'), { recursive: true });
  const makePipe = () => run('mkfifo', [pipe]);
  const feed = async (writer) => {
    await writer.writeFile('{}');
    await writer.close();
  };
  await makePipe();
  await b.fake.set({ slowPull: 2000 });
  await b.on();
  // The timer's own look: it finds something to send.
  const first = await open(pipe, 'w');
  await unlink(pipe);
  await makePipe();
  await feed(first);
  // The look for the one pull request has read the pause by the time it opens the pipe.
  const second = await open(pipe, 'w');
  await unlink(pipe);
  await b.pause(true);
  await feed(second);
  await twoRounds();
  assert.deepEqual([await b.made(), await b.fix()], [[], null]);
  await b.pause(false);
  await until(b.fix, 'a request after Play');
});

test('the button still merges on pause', async (t) => {
  const b = await running(t, { files: { 'reviews/5.json': report([]) } });
  await b.pause(true);
  const shown = await b.card();
  const merged = await b.post('prs/5/merge', { headSha: SHA, report: shown.reportSeen, securityReport: shown.securitySeen });
  assert.equal(merged.status, 200, merged.text);
  assert.ok((await b.fake.calls()).some((c) => c.a.includes('merge')), 'GitHub was asked to merge');
});

test('`start` refuses every role on pause and when the file can’t be read, and works after Play', async (t) => {
  const b = await running(t);
  await b.pause(true);
  const jobs = [['architect'], ['designer'], ['coder', '#1'], ['reviewer', 'pr-5'], ['security'], ['scrum'], ['tester'], ['architect', 'request', '1'], ['architect', 'lookback'], ['architect', 'prototype-stories'], ['coder', '#1', '--hard']];
  const refused = async (what) => {
    for (const [role, ...rest] of jobs) {
      await assert.rejects(b.team('start', role, 'p', ...rest), (e) => {
        assert.match(e.stderr, what, `${role} ${rest.join(' ')}`);
        return true;
      });
    }
  };
  await refused(/Invented is on pause since \d\d:\d\d, so nothing starts\. Only the user can press Play, on the board\./);
  const status = (await b.team('status', 'p')).stdout;
  assert.match(status, /^On pause since \d\d:\d\d: start nothing and send nothing on\./);
  const opened = (await b.team('open', 'p')).stdout;
  assert.match(opened, /^On pause since \d\d:\d\d: start nothing and send nothing on\./);
  assert.equal(opened.match(/start nothing and send nothing on/g).length, 1, opened);
  await writeFile(join(b.data, 'auto-merge', 'pause.json'), '{ half');
  await refused(/Invented is on pause, so nothing starts\. Only the user can press Play, on the board\. The board can’t read/);
  // The board reads the change first, so this Play is not the one that finds it.
  await b.get();
  await b.pause(false);
  assert.ok((await b.team('start', 'scrum', 'p')).stdout.length);
});

test('`status` says "Can start after Play" on pause', () => {
  const card = { id: '1', key: 'AB-1', name: 'Thing', column: 'ready', waitsOn: [], unblocks: [], sessions: [] };
  const columns = [{ id: 'ready', title: 'Ready' }];
  const text = (pause) => statusText({ name: 'P', columns, cards: [card], pause });
  assert.match(text({ paused: true, since: later() }), /## Can start after Play\n- AB-1/);
  assert.match(text({ paused: false }), /## Can start now\n- AB-1/);
});

test('`watch` hands out nothing of a project on pause, goes on for another, and after Play gives each kept request once', async (t) => {
  const b = await running(t, { files: { 'briefs/shop.md': '# Shop\nStatus: draft\n', 'briefs/cart.md': '# Cart\nStatus: draft\n' } });
  const config = JSON.parse(await readFile(join(b.dir, 'config.json'), 'utf8'));
  config.projects.push({ id: 'q', name: 'Other', code: 'Q1CD' });
  await writeFile(join(b.dir, 'config.json'), JSON.stringify(config));
  await b.pause(true);
  // What the user chooses during the pause: a fix, an answer, an approval and a choice.
  const shown = await b.card();
  assert.equal((await b.post('prs/5/fix', { headSha: SHA, report: shown.reportSeen, securityReport: shown.securitySeen, findings: [0], note: 'Please' })).status, 200);
  const write = async (project, path, value) => {
    const file = join(b.dir, 'data', project, path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
  };
  await write('p', 'answers/shop/1.json', { n: 1, question: 'Which colour?', choice: 'Green', status: 'new', at: later() });
  await write('p', 'answers/cart/approve.json', { at: later(), status: 'new' });
  await write('p', 'choices/1.json', { n: 1, at: later(), status: 'open', item: 'Which way?', q: 'Which way?', options: [{ text: 'A' }, { text: 'B' }] });
  await write('p', 'choice-answers/1/1.json', { n: 1, question: 'Which way?', choice: 'A', status: 'new', at: later() });

  const watch = spawnWatch([], { cwd: b.dir, env: b.env });
  t.after(() => watch.kill());
  let out = '';
  let err = '';
  watch.stdout.on('data', (c) => (out += c));
  watch.stderr.on('data', (c) => (err += c));
  const ended = new Promise((resolve) => watch.on('exit', resolve));
  await sleep(5000);
  assert.equal(out, '');
  assert.equal(watch.exitCode, null, 'it keeps running');
  assert.equal(err.match(/Invented is on pause since/g).length, 1, err);
  await write('q', 'briefs/other.md', '# Other\nStatus: draft\n');
  await write('q', 'answers/other/1.json', { n: 1, question: 'Which size?', choice: 'Small', status: 'new', at: later() });
  assert.equal(await ended, 0, err);
  const theirs = JSON.parse(out);
  assert.equal(theirs.length, 1);
  assert.match(JSON.stringify(theirs), /Which size/);

  await rm(join(b.dir, 'data', 'q'), { recursive: true });
  await b.pause(false);
  const given = JSON.parse((await runWatch([], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout);
  // Play itself goes first, then each thing that was kept.
  assert.deepEqual([given.length, given[0].kind], [5, 'play'], JSON.stringify(given, null, 2));
  for (const words of [/Which colour/, /The user approved the brief/, /what to fix in PR #5/, /answered choice 1/]) assert.equal(given.filter((x) => words.test(JSON.stringify(x))).length, 1, `${words}: ${JSON.stringify(given, null, 2)}`);
});

test('a click on Pause while `watch` is reading GitHub holds back what it found', async (t) => {
  const b = await running(t, { files: { 'fixes/5.json': { pr: 5, headSha: SHA, status: 'new', kind: 'reviewed', requestedAt: later() } } });
  await b.fake.set({ slow: 3000 });
  const before = (await b.fake.calls()).length;
  const watch = spawnWatch(['p'], { cwd: b.dir, env: b.env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  await until(async () => (await b.fake.calls()).slice(before).length, 'watch reads GitHub');
  await b.pause(true);
  await sleep(6000);
  assert.deepEqual([out, watch.exitCode], ['', null]);
});

test('a click on Pause while `watch` is still reading a later project holds back the earlier one too', async (t) => {
  const b = await running(t, { files: { 'briefs/shop.md': '# Shop\nStatus: draft\n', 'answers/shop/1.json': { n: 1, question: 'Which colour?', choice: 'Green', status: 'new', at: later() } } });
  const config = JSON.parse(await readFile(join(b.dir, 'config.json'), 'utf8'));
  config.projects.push({ id: 'q', name: 'Other', code: 'Q1CD', repo: 'o/r' });
  await writeFile(join(b.dir, 'config.json'), JSON.stringify(config));
  await mkdir(join(b.dir, 'data', 'q', 'fixes'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'q', 'fixes', '5.json'), JSON.stringify({ pr: 5, headSha: SHA, status: 'new', kind: 'reviewed', requestedAt: later() }));
  await b.fake.set({ slow: 3000 });
  const before = (await b.fake.calls()).length;
  const watch = spawnWatch([], { cwd: b.dir, env: b.env });
  t.after(() => watch.kill());
  let out = '';
  watch.stdout.on('data', (c) => (out += c));
  const ended = new Promise((resolve) => watch.on('exit', resolve));
  // GitHub is asked for the second project only, so the first one is read by now.
  await until(async () => (await b.fake.calls()).slice(before).length, 'watch reads GitHub');
  await b.pause(true);
  assert.equal(await ended, 0);
  assert.match(out, /pulls?\/5|PR #5/);
  assert.doesNotMatch(out, /Which colour/);
});

/* ---------- the page ---------- */
const PAUSED = { paused: true, since: '2030-01-01T12:00:00.000Z', changedAt: '2030-01-01T12:00:00.000Z', notice: null };
const PLAYS = { paused: false, since: null, changedAt: null, notice: null };
const autoOf = (fix, merge) => ({ fix: { on: fix }, merge: { on: merge } });

test('the line says since when, what it means, what waits too and a problem of the file', () => {
  const line = pauseLineHtml({ pause: PAUSED, auto: autoOf(false, false) });
  assert.match(line, /class="tag later">On pause since .*<\/span> Nothing new starts\. What an agent is doing now it finishes\. What you choose is kept until Play, and you can still merge\.<\/p>$/);
  assert.doesNotMatch(line, /waits too|amber|tag waits/);
  assert.match(pauseLineHtml({ pause: PAUSED, auto: autoOf(true, false) }), /Auto-fix waits too\./);
  assert.match(pauseLineHtml({ pause: PAUSED, auto: autoOf(true, true) }), /Auto-fix and auto-merge wait too\./);
  assert.match(pauseLineHtml({ pause: { ...PAUSED, notice: 'A <problem>.' }, auto: autoOf(false, false) }), /A &lt;problem&gt;\./);
  assert.equal(pauseLineHtml({ pause: PLAYS }), '');
  assert.match(pauseButtonHtml({ id: 'a', name: 'Shop', pause: PAUSED }), /data-paused="false">Play<span class="visually-hidden"> Shop<\/span>/);
  assert.match(pauseButtonHtml({ id: 'a', name: 'Shop', pause: PLAYS }), /data-paused="true">Pause</);
});

/** The sign as its title says it, and the shapes it is drawn with. */
const SHAPES = { bars: 'M6.5 4.5h4v15h-4z', spanner: 'M10 1V6.5h4V1', triangle: 'M6 3.5l14 8.5-14 8.5z', open: 'M6.5 4l12.5 8-12.5 8z' };
const signOf = (html) => ({ words: /title="([^"]*)"/.exec(html)?.[1] ?? '', shapes: Object.keys(SHAPES).filter((k) => html.includes(SHAPES[k])), green: (html.match(/<svg class="go"/g) ?? []).length, ring: html.includes('class="signs work"') });
const sign = (pause, auto, atWork = 0) => signOf(signHtml({ pause, auto, atWork }));

test('each way a project stands has its own sign and words, and on pause there are only the bars', () => {
  const rows = [
    [PAUSED, autoOf(false, false), ['bars'], 0, 'On pause.'],
    [PAUSED, autoOf(true, false), ['bars'], 0, 'On pause, auto-fix waits.'],
    [PAUSED, autoOf(false, true), ['bars'], 0, 'On pause, auto-merge waits.'],
    [PAUSED, autoOf(true, true), ['bars'], 0, 'On pause, auto-fix and auto-merge wait.'],
    [PLAYS, autoOf(true, false), ['spanner'], 1, 'Auto-fix is on.'],
    [PLAYS, autoOf(false, true), ['triangle'], 1, 'Auto-merge is on.'],
    [PLAYS, autoOf(true, true), ['spanner', 'triangle'], 2, 'Auto-fix and auto-merge are on.'],
    [PLAYS, autoOf(false, false), ['open'], 0, 'Playing, auto-fix and auto-merge are off.'],
  ];
  for (const [pause, auto, shapes, green, words] of rows) {
    assert.deepEqual(sign(pause, auto), { words, shapes, green, ring: false }, words);
    assert.deepEqual(sign(pause, auto, 3), { words: `${words} 3 at work.`, shapes, green, ring: true }, words);
  }
  assert.match(signHtml({ pause: PLAYS, auto: autoOf(true, false) }), /^<span class="signs" title="Auto-fix is on\."><svg [^>]*aria-hidden="true">.*<\/svg><span class="visually-hidden"> Auto-fix is on\.<\/span><\/span>$/);
});

test('a pause or switches that are not known give no sign, and someone at work still the ring', () => {
  const unknown = [undefined, { pause: PLAYS }, { auto: autoOf(true, true) }, { pause: PAUSED, auto: { ...autoOf(false, false), unread: true } }, { pause: PLAYS, auto: { ...autoOf(false, false), unread: true } }];
  for (const p of unknown) {
    // The room stays, so no name moves when something becomes known.
    assert.equal(signHtml(p), '<span class="signs"></span>', JSON.stringify(p));
    if (p) assert.deepEqual(signOf(signHtml({ ...p, atWork: 2 })), { words: '2 at work.', shapes: [], green: 0, ring: true });
  }
});

test('switches that the board could not read are marked, and others are not', async (t) => {
  const root = await inFolder(t);
  const switches = createSwitches({ root, atStart: ['shop', 'bad'] });
  await mkdir(dirOf(root, 'bad'), { recursive: true });
  await writeFile(join(dirOf(root, 'bad'), 'switch.json'), 'half a');
  assert.equal((await switches.look('bad')).unread, true);
  assert.equal('unread' in (await switches.look('shop')), false);
});

test('each project gets its own number, in its data and in the overview, with nothing of a session', async (t) => {
  const b = await board(t, {
    prepare: async (dir) => {
      const folder = (id) => join(dir, 'data', id);
      const project = (id, code) => ({ id, name: id, code, dir: folder(id) });
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [project('p', 'P1AB'), project('q', 'Q2CD')] }));
      const session = (id, where, more) => writeFile(join(dir, 'sessions', `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, title: `Invented title ${id}`, cwd: folder(where), lastActivityAt: Date.now(), ...more }));
      await mkdir(folder('p'), { recursive: true });
      await mkdir(folder('q'), { recursive: true });
      await session('lead', 'p');
      await session('coder', 'p');
      await session('done', 'p', { isArchived: true });
      await session('silent', 'p', { lastActivityAt: Date.now() - 3 * 3600e3 });
      await session('other', 'q');
    },
  });
  const read = async (path) => (await fetch(`${b.base}${path}`)).text();
  const [p, q, over] = [await read('/api/projects/p'), await read('/api/projects/q'), await read('/api/overview')];
  assert.deepEqual([JSON.parse(p).atWork, JSON.parse(q).atWork], [2, 1]);
  // The same number as the tab Team, which lists them.
  for (const [text, ids] of [[p, ['local_coder', 'local_lead']], [q, ['local_other']]]) assert.deepEqual(JSON.parse(text).team.agents.map((a) => a.id).sort(), ids);
  assert.deepEqual(JSON.parse(over).projects.map((x) => [x.id, x.atWork]), [['p', 2], ['q', 1]]);
  assert.doesNotMatch(over, /Invented title|local_/);
});

test('on pause the page never says that nobody is at work while Team shows someone in one long step', async (t) => {
  const b = await board(t, {
    prepare: async (dir) => {
      const cwd = join(dir, 'data', 'p');
      await mkdir(cwd, { recursive: true });
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'p', name: 'p', code: 'P1AB', dir: cwd }] }));
      const at = Date.now() - 40 * 60_000;
      await writeFile(join(dir, 'sessions', 'local_long.json'), JSON.stringify({ sessionId: 'local_long', title: 'Invented long step', cwd, lastActivityAt: at, turnOpenAt: at }));
    },
  });
  assert.equal((await b.post('pause', { paused: true })).status, 200);
  const { pause, atWork } = await b.get();
  assert.deepEqual([pause.paused, atWork, pause.stands.kind, pause.stands.at.map((s) => s.title)], [true, 1, 'work', ['Invented long step']]);
  // `status` goes by the rule of the pause itself, which counts nobody after half an hour of silence.
  const status = (await run(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout;
  assert.match(status, new RegExp(standsText({ kind: 'still' })));
  assert.doesNotMatch(status, /Invented long step/);
});

test('Overview has the button and the mark for a project with work, one without and one that can’t be read', () => {
  const part = (id, pause, over = {}) => ({ id, name: id, briefs: [], cards: [], chats: [], choices: [], auto: autoOf(false, false), pause, ...over });
  const html = overviewHtml({ projects: [part('work', PAUSED, { specQuestions: 1 }), part('quiet', PLAYS), part('bad', PAUSED, { error: 'Gone.' })] });
  const both = overviewHtml({ projects: [part('a', PAUSED, { auto: autoOf(true, true), atWork: 1 }), part('b', PLAYS, { auto: autoOf(true, false), atWork: 3 }), part('c', { ...PAUSED, stands: { kind: 'work', at: [{}, {}] } }, { atWork: 2 })] });
  assert.match(both, />a<\/a> <span class="tag making">1 at work<\/span> <span class="tag later">On pause since [^<]*<\/span> <span class="muted">Auto-fix and auto-merge wait<\/span>/);
  assert.match(both, />b<\/a> <span class="tag"><span class="signs"><svg.*?<\/svg><\/span>Auto-fix on<\/span> <span class="tag making">3 at work<\/span>/);
  assert.doesNotMatch(both, /Auto-fix on<\/span>[^]*data-pause="a"|2 at work/);
  assert.match(both, /2 finishing/);
  const at = (id) => html.match(new RegExp(`<a href="#/${id}/home">${id}</a>.*?data-pause="${id}".*?</button>`, 's'))?.[0];
  assert.match(at('work'), /On pause since[\s\S]*>Play</);
  assert.match(html, /<li><a href="#\/quiet\/home">quiet<\/a> <button[^>]*>Pause</);
  assert.match(at('bad'), /On pause since[\s\S]*>Play</);
  const broken = { ...PAUSED, notice: 'It <broke>.' };
  const said = overviewHtml({ projects: [part('work', broken, { specQuestions: 1 }), part('quiet', broken), part('bad', broken, { error: 'Gone.' })] });
  assert.equal(said.match(/It &lt;broke&gt;\./g).length, 3, said);
});

// The page itself (public/app.js) with a made-up browser.
test('each name has its sign, and the button and the line are there on every tab of the open project', async (t) => {
  const listeners = {};
  let pauseOfB = PLAYS;
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, close() {} });
    return elements.get(id);
  };
  const read = (id, pause) => ({ id, name: id, repo: 'o/r', pause, auto: autoOf(false, false), docs: [], cards: [], briefs: [], chats: [], choices: [], epics: [], plans: [], columns: [], requests: [] });
  const fake = {
    location: { hash: '#/a/home' },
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
      const body = url === '/api/projects' ? [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }] : url === '/api/projects/a' ? read('a', PAUSED) : url === '/api/projects/b' ? read('b', pauseOfB) : { projects: [] };
      return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
    },
  };
  const before = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [k, d] of Object.entries(before)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
  });
  const clicks = [];
  fake.document.addEventListener = (type, fn) => type === 'click' && clicks.push(fn);
  const posted = [];
  const answer = fake.fetch;
  fake.fetch = async (url, options) => {
    if (options?.method !== 'POST') return answer(url);
    posted.push(url);
    return new Promise(() => {});
  };
  globalThis.fetch = fake.fetch;
  // A fresh copy of the module, so it listens to this document.
  await import('../public/pause.js?clicks');
  const press = (id) => clicks.forEach((fn) => fn({ target: { closest: () => ({ dataset: { pause: id, paused: 'true' } }) } }));
  press('a');
  press('a');
  press('b');
  assert.deepEqual(posted, ['/api/projects/a/pause', '/api/projects/b/pause'], 'once per project, and one does not hold up another');
  globalThis.fetch = answer;
  await import('../public/app.js');
  const go = async (hash) => {
    location.hash = hash;
    listeners.hashchange();
    await sleep(50);
  };
  for (const tab of ['home', 'board']) {
    await go(`#/a/${tab}`);
    assert.match(element('projects').innerHTML, /<a [^>]*aria-current="page">a<span class="signs" title="On pause\.">.*?<\/span><\/a><a [^>]*>b<span class="signs">/, tab);
    assert.match(element('pause-slot').innerHTML, /data-pause="a" data-paused="false">Play<span class="visually-hidden"> a<\/span>/, tab);
    assert.match(element('paused').innerHTML, /On pause since/, tab);
  }
  await go('#/b/board');
  assert.match(element('projects').innerHTML, /<a [^>]*aria-current="page">b<span class="signs" title="Playing, auto-fix and auto-merge are off\.">/);
  // The bar holds links only: a click on a sign opens the project.
  assert.doesNotMatch(element('projects').innerHTML, /<button/);
  assert.match(element('pause-slot').innerHTML, /data-pause="b" data-paused="true">Pause</);
  assert.equal(element('paused').innerHTML, '');

  // Pause on Overview, then open the project: it is read again, without waiting for the next poll.
  const reading = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (options?.method !== 'POST') return reading(url);
    pauseOfB = PAUSED;
    return { ok: true, json: async () => ({ message: 'b is on pause.' }) };
  };
  await go('#/overview');
  await import('../public/pause.js?overview');
  press('b');
  await sleep(50);
  await go('#/b/board');
  assert.match(element('projects').innerHTML, />b<span class="signs" title="On pause\.">/);
  assert.match(element('pause-slot').innerHTML, /data-pause="b" data-paused="false">Play</);
  assert.match(element('paused').innerHTML, /On pause since/);
});
