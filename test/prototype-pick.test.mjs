// Leaving a story of a prototype out, and the strip and question to ask a plan for stories. Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import './no-github.mjs';
import { askedHtml, askHtml, notAskedHtml, stripHtml } from '../public/prototype-pick.js';
import { bringBack, dropAsk, leaveOut, makeAsk, readAsks } from '../src/prototype-asks.mjs';
import { decisionsFile, readDecisions, withoutLeftOut, withChoices } from '../src/prototype-decisions.mjs';
import { prototypeView, storiesDir } from '../src/prototype.mjs';
import { Refused } from '../src/requests.mjs';
import { removeTempDir } from './temp-dir.mjs';

const template = JSON.parse(await readFile(new URL('../team/templates/prototype-stories.json', import.meta.url), 'utf8'));
const project = { id: 'demo', name: 'Demo', repo: 'example/demo', prototype: 'prototype' };
const NOW = new Date('2026-01-02T03:04:05Z');

const story = (id, more = {}) => ({ id, title: `Invented story ${id}`, does: [`Does a thing of ${id}.`], where: `Screen of ${id}`, files: [], part: null, product: { state: 'none', tickets: [], where: '', note: '' }, gone: false, ...more });
const version = (stories) => ({ ...structuredClone(template), commit: 'a'.repeat(40), epics: [{ name: 'Orders', about: 'Invented.', stories }] });
const usual = () => version([story('P1'), story('P2'), story('P3', { gone: true }), story('P4', { product: { state: 'all', tickets: [], where: 'Seen.', note: '' } })]);
const ticket = (number, body, more = {}) => ({ number, title: `T-${number} · Invented`, body, state: 'OPEN', stateReason: null, labels: [], ...more });

const roots = [];
after(() => Promise.all(roots.map(removeTempDir)));

async function board() {
  const root = await mkdtemp(join(tmpdir(), 'pick-'));
  roots.push(root);
  await mkdir(storiesDir(root, 'demo'), { recursive: true });
  await writeFile(join(storiesDir(root, 'demo'), '1.json'), JSON.stringify(usual()));
  return root;
}
const tickets = (issues = [], stillWork = []) => async () => ({ issues, stillWork });
const down = async () => { throw Object.assign(new Error('gh'), { stderr: 'no network' }); };
const leave = (root, id, more = {}) => leaveOut(root, project, id, { tickets: tickets(), now: NOW, ...more });
const choose = (root, ids, more = {}) => makeAsk(root, project, ids, { tickets: tickets(), ...more });
const leftOut = async (root) => (await readDecisions(root, 'demo')).leftOut;
const refused = (sentence) => (e) => e instanceof Refused && sentence.test(e.message);

test('a story is left out with the moment, and brought back, also when GitHub is away', async () => {
  const root = await board();
  assert.equal(await leave(root, 'p1'), 'P1');
  assert.deepEqual(await leftOut(root), { P1: NOW.toISOString() });
  await leave(root, 'P2');
  // A new version of the stories changes nothing.
  await writeFile(join(storiesDir(root, 'demo'), '2.json'), '{');
  assert.equal(await bringBack(root, project, 'p1'), 'P1');
  assert.deepEqual(await leftOut(root), { P2: NOW.toISOString() });
  await assert.rejects(bringBack(root, project, 'P1'), refused(/Story P1 was not left out\./));
});

test('what can\'t be left out is refused with a sentence, and nothing is saved', async () => {
  const root = await board();
  const cases = [
    ['P9', {}, /There is no story P9\./],
    ['P3', {}, /P3 is not in the prototype any more\./],
    ['P4', {}, /P4 is built already\./],
    ['P1', { tickets: tickets([ticket(7, '**Prototype:** P1')]) }, /P1 is on the board already\./],
    ['P1', { tickets: tickets([ticket(7, '**Prototype:** P1', { state: 'CLOSED', stateReason: 'COMPLETED' })]) }, /P1 is built already\./],
  ];
  for (const [id, more, sentence] of cases) await assert.rejects(leave(root, id, more), refused(sentence), String(sentence));
  await assert.rejects(leave(root, 'P1', { tickets: down }), /GitHub can't be read.*Nothing was left out\./);
  await assert.rejects(leave(root, 'P1', { version: 0 }), /newer version/);
  await assert.rejects(leave(root, 'ten'), /"TEN" is not the number of a story/);
  await assert.rejects(leaveOut(root, { ...project, prototype: undefined }, 'P1', { tickets: tickets() }), /Demo has no prototype\./);
  assert.deepEqual(await leftOut(root), {});
  await leave(root, 'P1');
  await assert.rejects(leave(root, 'P1'), refused(/P1 is left out already\./));
});

test('a story in a choice that waits can\'t be left out, one given free can', async () => {
  const root = await board();
  await choose(root, ['P1', 'P2']);
  await assert.rejects(leave(root, 'P1'), refused(/P1 is in choice 1, so it can't be left out\./));
  await dropAsk(root, 'demo', 1, ['P1']);
  assert.equal(await leave(root, 'P1'), 'P1');
});

test('a story that was left out gets no choice until it is brought back', async () => {
  const root = await board();
  await leave(root, 'P1');
  await assert.rejects(choose(root, ['P2', 'P1']), refused(/P1 was left out\. Bring it back first\./));
  assert.deepEqual(await readAsks(root, 'demo'), []);
  await bringBack(root, project, 'P1');
  assert.equal((await choose(root, ['P1'])).n, 1);
});

test('asking a plan and leaving out at the same moment never both take a story', async () => {
  for (let i = 0; i < 5; i++) {
    const root = await board();
    const done = await Promise.allSettled([choose(root, ['P1']), leave(root, 'P1')]);
    assert.deepEqual(done.map((d) => d.status).sort(), ['fulfilled', 'rejected']);
  }
});

test('two stories left out at the same moment are both left out', async () => {
  const root = await board();
  await Promise.all([leave(root, 'P1'), leave(root, 'P2')]);
  assert.deepEqual(Object.keys(await leftOut(root)).sort(), ['P1', 'P2']);
  assert.deepEqual(await readdir(dirname(decisionsFile(root, 'demo'))).then((n) => n.filter((f) => !['stories', 'asks'].includes(f))), ['decisions.json']);
});

test('decisions that can\'t be read are named, stop a click and stay as they are', async () => {
  const root = await board();
  for (const text of ['{', '{"leftOut":{"one":"x"}}', '{"leftOut":[]}']) {
    await mkdir(dirname(decisionsFile(root, 'demo')), { recursive: true });
    await writeFile(decisionsFile(root, 'demo'), text);
    const unread = [];
    assert.equal(await readDecisions(root, 'demo', unread), null);
    assert.match(unread[0], /decisions\.json of the prototype .*so no story counts as left out or as kept as it is\./);
    for (const click of [() => leave(root, 'P1'), () => bringBack(root, project, 'P1'), () => choose(root, ['P1'])]) {
      await assert.rejects(click(), (e) => e instanceof Refused && /decisions about the prototype can't be read/.test(e.message));
    }
    assert.equal(await readFile(decisionsFile(root, 'demo'), 'utf8'), text);
  }
});

test('12 of 30 with 5 left out is 12 of 25, and a story a ticket names counts again', () => {
  const stories = Array.from({ length: 30 }, (_, i) => story(`P${i + 1}`, i < 12 ? { product: { state: 'all', tickets: [], where: 'Seen.', note: '' } } : {}));
  const found = { read: { n: 1, stories: version(stories), note: null } };
  const out = Object.fromEntries(['P13', 'P14', 'P15', 'P16', 'P17', 'P1'].map((id) => [id, NOW.toISOString()]));
  const view = withoutLeftOut(prototypeView(found), out);
  // P1 is built, so it is not left out.
  assert.deepEqual([view.built, view.total, view.leftOut], [12, 25, 5]);
  assert.equal(Math.floor((view.built * 100) / view.total), 48);
  const [epic] = view.epics;
  assert.deepEqual([epic.built, epic.total, epic.stories.length], [12, 25, 25]);
  assert.deepEqual(epic.leftOut.map((s) => [s.id, s.at]), ['P13', 'P14', 'P15', 'P16', 'P17'].map((id) => [id, NOW.toISOString()]));

  const named = withoutLeftOut(prototypeView(found, { issues: [ticket(7, '**Prototype:** P13')] }), out);
  assert.deepEqual([named.total, named.leftOut], [26, 4]);
  // GitHub not read: still no number, and the left out stay where they are.
  const unread = withoutLeftOut(prototypeView(found, { unread: true }), out);
  assert.deepEqual([unread.built, unread.epics[0].built, unread.leftOut], [null, null, 6]);
  assert.equal(withoutLeftOut(null, out), null);
});

const ticked = (n, epic = 'Orders', from = 1) => Array.from({ length: n }, (_, i) => ({ id: `P${from + i}`, title: `Invented story P${from + i}`, epic }));

test('the strip says how many stories in which epics, and is not there with nothing ticked', () => {
  assert.equal(stripHtml([]), '');
  assert.match(stripHtml(ticked(1)), /<strong>1 story ticked<\/strong> <span class="muted">in Orders<\/span>[\s\S]*>Make a plan for 1 story<\/button>[\s\S]*Untick all/);
  const three = [...ticked(2, 'Orders'), ...ticked(2, 'Gifts', 3), ...ticked(1, 'Returns', 5)];
  assert.match(stripHtml(three), /5 stories ticked[\s\S]*in Orders, Gifts and Returns[\s\S]*Make a plan for 5 stories/);
});

test('the question names the stories per epic, and says when it may come in parts or waits for Play', () => {
  const one = askHtml(ticked(3));
  assert.match(one, /Make a plan for these 3 stories\?[\s\S]*<h3>Orders<\/h3>[\s\S]*P1<\/span> Invented story P1[\s\S]*You read that plan and say yes to it first[\s\S]*nothing is built, and there is no ticket[\s\S]*>Yes, make the plan<[\s\S]*>Cancel</);
  assert.doesNotMatch(one, /in parts|on pause/);
  assert.match(askHtml(ticked(1)), /Make a plan for this story\?/);
  assert.match(askHtml([...ticked(1), ...ticked(1, 'Gifts', 2)]), /<h3>Orders<\/h3><ul><li>[^\n]*?<\/ul><\/div><div><h3>Gifts<\/h3>[\s\S]*They come from 2 epics, so the architect may propose to do it in parts\./);
  assert.doesNotMatch(askHtml(ticked(10)), /in parts/);
  assert.match(askHtml(ticked(11)), />There are more than 10, so the architect may propose/);
  assert.match(askHtml([...ticked(10), ...ticked(1, 'Gifts', 11)]), /They come from 2 epics and there are more than 10, so/);
  assert.match(askHtml(ticked(1), { paused: true }), /on pause, so the architect starts after Play\./);
  assert.match(askHtml(ticked(1), { busy: true }), /data-pt-yes disabled>Asking…<[\s\S]*data-pt-no disabled>/);
});

test('titles, epics and reasons are text, never markup', () => {
  const hostile = [{ id: 'P1', title: '<img src=x>', epic: '<b>Orders</b>' }];
  for (const html of [stripHtml(hostile), askHtml(hostile), notAskedHtml('<i>no</i>'), askedHtml(1, '"><script>')]) assert.doesNotMatch(html, /<img|<b>|<i>|<script/);
});

test('after the yes it says where the plan stands, after a no why and what is still ticked', () => {
  assert.match(askedHtml(5, '#/demo/board'), /Asked\. The architect writes a plan for 5 stories\.[\s\S]*asks for your yes in the chat[\s\S]*href="#\/demo\/board">Board, under Brief[\s\S]*Tell the lead which stories to take out/);
  assert.match(notAskedHtml('Story P13 is on the board already.', { ticked: 4, dropped: true }), /No plan was asked\.<\/strong> Story P13 is on the board already\.<\/p><p>The other 4 stories are still ticked\./);
  assert.match(notAskedHtml('It could not be saved.', { ticked: 1 }), /Your 1 story is still ticked\./);
  assert.doesNotMatch(notAskedHtml('It could not be saved.'), /ticked/);
});

test('the view gets "in a plan" for a story that waits in a choice, and only for that', () => {
  const s = (id, state = 'todo') => ({ id, state });
  const epics = [{ name: 'Orders', stories: [s('P1'), s('P2'), s('P3', 'board'), s('P4')], built: 0, total: 4 }];
  const asks = [
    { n: 1, status: 'taken', at: 'a', stories: ['P1', 'P2', 'P3'], free: ['P2'] },
    { n: 2, status: 'dropped', at: 'b', droppedAt: '2026-03-01T00:00:00Z', stories: ['P4'], free: ['P4'] },
  ];
  const done = withChoices({ epics }, { asks, now: Date.parse('2026-03-02T00:00:00Z') });
  assert.deepEqual(done.epics[0].stories.map((x) => [x.id, x.state, x.plan?.n]), [['P1', 'plan', 1], ['P2', 'todo', undefined], ['P3', 'board', undefined], ['P4', 'todo', undefined]]);
  assert.deepEqual(done.back, [{ ids: ['P4'], at: '2026-03-01T00:00:00Z' }]);
});

test('that stories are back is said for a week, and not for one that is chosen again or left out', () => {
  const epics = [{ name: 'Orders', stories: [{ id: 'P1', state: 'todo' }, { id: 'P2', state: 'todo' }], built: 0, total: 2 }];
  const dropped = { n: 1, status: 'dropped', droppedAt: '2026-03-01T00:00:00Z', stories: ['P1', 'P2'], free: ['P1', 'P2'] };
  const at = (now, more = {}) => withChoices({ epics }, { asks: [dropped], now: Date.parse(now), ...more });
  assert.deepEqual(at('2026-03-07T00:00:00Z').back.map((b) => b.ids), [['P1', 'P2']]);
  assert.deepEqual(at('2026-03-09T00:00:00Z').back, []);
  assert.deepEqual(at('2026-03-02T00:00:00Z', { leftOut: { P2: 'x' } }).back.map((b) => b.ids), [['P1']]);
  assert.deepEqual(at('2026-03-02T00:00:00Z', { asks: [dropped, { n: 2, status: 'new', at: 'c', stories: ['P1', 'P2'], free: [] }] }).back, []);
  assert.equal(withChoices({ note: 'x' }).note, 'x');
});

test('the view says that the stories are being updated, also when there are none, and no longer once that is done', () => {
  const running = { n: 1, kind: 'update', status: 'taken', at: 'a', stories: [], free: [], done: false };
  assert.deepEqual(withChoices({ epics: null }, { asks: [running] }).updating, { at: 'a' });
  assert.deepEqual(withChoices({ epics: [] }, { asks: [running] }).updating, { at: 'a' });
  for (const over of [{ done: true }, { status: 'dropped' }]) assert.equal(withChoices({ epics: [] }, { asks: [{ ...running, ...over }] }).updating, undefined);
});
