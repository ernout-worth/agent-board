// Where the user tries, and what the lead put ready there (AB-262). Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { KEPT_MAX, newestThings, NO_FILL, readReady, readyFrom, saveReady, toPutReady, tryPlaceOf } from '../src/try-ready.mjs';
import { removeTempDir } from './temp-dir.mjs';

const doc = (...lines) => ['# Testing', '', '## Try it yourself', ...lines, '', '## Never', '- where: production'].join('\n');
const env = { where: 'sandbox', fill: 'npm run fill' };
const here = { where: 'this computer', start: 'npm run demo', address: 'http://127.0.0.1:4400' };

test('the place is an environment or this computer, and no heading says nothing', () => {
  assert.deepEqual(tryPlaceOf(doc('- where: sandbox', '- fill: `npm run fill`')), env);
  // Without a command the result says so, for the lead to propose a ticket.
  assert.deepEqual(tryPlaceOf(doc('- where: sandbox')), { where: 'sandbox', fill: null, note: NO_FILL });
  assert.match(NO_FILL, /no command yet.*propose a ticket/);
  assert.deepEqual(tryPlaceOf(doc('- where: This computer', '- start: npm run demo', '- address: http://127.0.0.1:4400')), here);
  assert.deepEqual(tryPlaceOf(doc('- where: this computer', '- start: npm run demo', '- address: http://localhost:4400')).address, 'http://localhost:4400');
  for (const text of [null, '', '# Testing\n\n## Start\n- where: sandbox', '## Try it yourself too\n- where: sandbox', '### Try it yourself\n- where: sandbox']) assert.equal(tryPlaceOf(text), null, String(text));
  // A heading in a piece of code or in a comment is not the heading.
  for (const fence of ['```', '~~~']) assert.equal(tryPlaceOf(`${fence}\n## Try it yourself\n- where: sandbox\n${fence}\n`), null);
  assert.equal(tryPlaceOf('<!--\n## Try it yourself\n- where: sandbox\n-->'), null);
  assert.equal(tryPlaceOf(doc('```', '- where: sandbox', '```', '- where: staging')).where, 'staging');
});

test('what is wrong with the place is said', () => {
  const wrong = (text, pattern) => assert.match(tryPlaceOf(text).wrong ?? '', pattern, text);
  wrong(doc(), /needs "- where:"/);
  wrong(doc('- where:'), /needs "- where:"/);
  wrong(doc('- where: sandbox', '- where: staging'), /says "- where:" twice/);
  wrong(doc('- where: sandbox', '- start: npm run demo'), /keep one of the two/);
  wrong(doc('- where: sandbox', '- address: http://127.0.0.1:4400'), /keep one of the two/);
  wrong(doc('- where: this computer', '- start: x', '- address: http://127.0.0.1:1', '- fill: y'), /keep one of the two/);
  wrong(doc('- where: this computer', '- start: x'), /needs "- start:" and "- address:"/);
  wrong(doc('- where: this computer', '- address: http://127.0.0.1:1'), /needs "- start:" and "- address:"/);
  for (const address of ['http://192.168.1.10:4400', 'https://shop.example.com', 'http://127.0.0.1.example.com', 'ftp://127.0.0.1', '127.0.0.1:4400']) wrong(doc('- where: this computer', '- start: x', `- address: ${address}`), /not on this computer/);
});

const template = await readFile(new URL('../team/templates/try-ready.json', import.meta.url), 'utf8');
const thing = (id) => ({ id, title: id });
const report = (brief, at, ids, more = {}) => ({ brief, createdAt: at, try: ids?.map(thing), ...more });
const reports = [
  report('gift', '2030-01-03T00:00:00Z', ['wrap', 'card']),
  report(null, '2030-01-02T00:00:00Z', undefined),
  report(null, '2030-01-01T00:00:00Z', ['search']),
  report('gift', '2030-01-01T00:00:00Z', ['gone']),
  report('empty', '2030-01-01T00:00:00Z', []),
];

test('the newest report about a brief counts, and for the main routes the newest one that has them', () => {
  assert.deepEqual([...newestThings(reports)].map(([brief, list]) => [brief, list.map((t) => t.id)]), [['gift', ['wrap', 'card']], ['main', ['search']], ['empty', []]]);
});

const ready = (things) => JSON.stringify({ things });
const made = (text, over = {}) => readyFrom(text, { brief: 'gift', reports, place: env, now: new Date('2030-02-01T00:00:00Z'), ...over });
const yes = { id: 'wrap', ready: true, account: 'customer@example.test', keptIn: 'the password manager', data: '5 things' };
const no = { id: 'card', ready: false, waitsFor: 'a command', ticket: 'D2XY-12' };

test('the template says what "keptIn" is', () => {
  assert.match(JSON.parse(template).things[0].keptIn, /the name of the place, never the password itself/);
});

test('ready, and not ready with and without a ticket', () => {
  assert.deepEqual(made(ready([yes, no])), { at: '2030-02-01T00:00:00.000Z', where: 'sandbox', brief: 'gift', things: [yes, no] });
  assert.deepEqual(made(ready([{ id: 'wrap', ready: true }, { id: 'card', ready: false, waitsFor: 'a command' }])).things, [{ id: 'wrap', ready: true, account: null, keptIn: null, data: null }, { id: 'card', ready: false, waitsFor: 'a command', ticket: null }]);
  assert.equal(made(ready([{ id: 'search', ready: true }]), { brief: 'main' }).brief, 'main');
  assert.equal(made(template, { brief: 'gift', reports: [report('gift', '2030-01-01T00:00:00Z', ['order-as-a-gift', 'pay-with-a-gift-card'])] }).things.length, 2);
});

test('every refusal, and no message holds anything of what was given', () => {
  const secret = 'Zq9-very-private';
  const refused = (text, pattern, over) => assert.throws(() => made(text, over), (e) => {
    assert.match(e.message, pattern);
    assert.ok(!e.message.includes(secret.slice(0, 3)), e.message);
    return true;
  });
  refused(ready([{ ...yes, password: secret }]), /a field the command doesn't know/);
  refused(ready([{ ...yes, [secret]: 'x' }]), /a field the command doesn't know/);
  refused(ready([{ ...no, account: secret }]), /a field the command doesn't know/);
  refused(ready([{ ...yes, waitsFor: secret }]), /a field the command doesn't know/);
  refused(JSON.stringify({ things: [yes], password: secret }), /nothing else/);
  refused(`{ "things": [ ${secret}`, /not valid JSON/);
  refused(JSON.stringify(secret), /Give an object/);
  refused(ready([]), /Give an object/);
  refused(ready([secret]), /is not an object/);
  refused(ready([{ ...yes, id: secret }]), /Thing 1: "id" is not a thing in the newest report/);
  refused(ready([{ ...yes, id: 'gone' }]), /not a thing in the newest report/);
  refused(ready([{ ...yes, ready: secret }]), /"ready" must be true or false/);
  refused(ready([{ ...yes, keptIn: null }]), /an account needs "keptIn".*never the password itself/);
  refused(ready([{ ...yes, keptIn: secret.padEnd(KEPT_MAX + 1, 'x') }]), /"keptIn" is longer than 120 characters.*never the password itself/);
  assert.equal(made(ready([{ ...yes, keptIn: 'x'.repeat(KEPT_MAX) }])).things[0].keptIn.length, KEPT_MAX);
  refused(ready([{ ...yes, account: null }]), /"keptIn" needs an account/);
  refused(ready([{ ...yes, data: 5 }]), /"data" must be a text or null/);
  refused(ready([{ id: 'card', ready: false }]), /"waitsFor" is missing/);
  refused(ready([{ ...no, ticket: secret }]), /"ticket" must be the key/);
  refused(ready([yes, yes]), /in the list twice/);
  refused(ready([yes, { ...no, password: secret }]), /Thing 2: has a field/);
  refused(ready([yes]), /nothing has to be put ready/, { place: here });
  refused(ready([yes]), /does not say where the user tries/, { place: null });
  refused(ready([yes]), /keep one/, { place: { wrong: 'keep one' } });
  refused(ready([yes]), /no test report with things to try/, { brief: secret });
});

test('a second time replaces what was there, and a broken file gives one line and holds nothing back', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'try-ready-'));
  t.after(() => removeTempDir(root));
  assert.deepEqual(await readReady(root, 'p'), { ready: {}, unread: [] });
  await saveReady(root, 'p', made(ready([yes, no])));
  await saveReady(root, 'p', made(ready([yes])));
  await mkdir(join(root, 'data', 'p', 'ready'), { recursive: true });
  await writeFile(join(root, 'data', 'p', 'ready', 'half.json'), '{ "keptIn": Invented-pass-7 }');
  await writeFile(join(root, 'data', 'p', 'ready', 'other.json'), JSON.stringify({ brief: 'gift', things: [] }));
  const found = await readReady(root, 'p');
  assert.deepEqual(Object.keys(found.ready), ['gift']);
  assert.deepEqual(found.ready.gift.things, [yes]);
  assert.equal(found.unread.length, 2);
  assert.match(found.unread[0], /data\/p\/ready\/half\.json/);
  // A damaged file shows no piece of what is in it.
  assert.doesNotMatch(found.unread.join(), /Invented|pass-7|keptIn/);
});

test('what still has nothing noted: nothing, all, a newer report, and this computer', () => {
  const at = { reports, place: env };
  assert.deepEqual(toPutReady({ ...at, ready: {} }), [{ brief: 'gift', names: ['gift/wrap', 'gift/card'] }, { brief: 'main', names: ['main/search'] }]);
  const all = { gift: made(ready([yes, no])), main: made(ready([{ id: 'search', ready: true }]), { brief: 'main' }) };
  assert.deepEqual(toPutReady({ ...at, ready: all }), []);
  const newer = [report('gift', '2030-03-01T00:00:00Z', ['wrap', 'card', 'ribbon']), ...reports];
  assert.deepEqual(toPutReady({ reports: newer, place: env, ready: all }), [{ brief: 'gift', names: ['gift/ribbon'] }]);
  for (const place of [here, null, { wrong: 'x' }]) assert.deepEqual(toPutReady({ reports, ready: {}, place }), []);
});
