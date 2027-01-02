// Where the user tries, and what the lead put ready there (AB-262). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { KEPT_MAX, looksSecret, newestThings, NO_FILL, readReady, readyFrom, saveReady, toPutReady, tryPlaceOf, readyRows } from '../src/try-ready.mjs';
import { fakeGitHub } from './fake-gh.mjs';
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
  // A line the board does not know may stand there more than once.
  assert.equal(tryPlaceOf('## Try it yourself\n- note: one\n- note: two\n- where: sandbox\n').where, 'sandbox');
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
  // A thing that is wrong is said once for what is wrong, not also as a double.
  assert.throws(() => made(ready([{ ...yes, data: 5 }, { ...yes, data: 5 }])), (e) => !/twice/.test(e.message));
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

// Invented values that look like a password, and ones that a lead really writes.
const SECRETS = ['Invented-pass-7!', 'Welkom01!', 'P@ssw0rd123', 'Welkom@2025', 'P@ssw0rd!', 'password: invented', 'Wachtwoord = geheim', 'the password is invented', 'token: abc', 'Xk9mQ2pL7aZ4', 'log in with "Zq8#vT2mLp"', 'secrets=invented'];
const PLAIN = ['the password manager', 'customer@example.test', 'customer+1@Example.test', 'user12@shop.example.test,', 'entry "Shop test accounts" in 1Password', '5 things in stock', 'order D2XY-12 of 2026-12-01', 'data/shop/accounts', 'iPhone15', 'a command', 'no password yet'];

test('what looks like a password is refused in every text, and is not repeated', () => {
  for (const text of SECRETS) assert.equal(looksSecret(text), true, text);
  for (const text of PLAIN) assert.equal(looksSecret(text), false, text);
  for (const text of SECRETS) {
    for (const given of [{ ...yes, account: text }, { ...yes, keptIn: text }, { ...yes, data: text }, { ...no, waitsFor: text }]) {
      assert.throws(() => made(ready([given])), (e) => /looks like it has a password in it.*never the password itself/.test(e.message) && !e.message.includes(text), text);
    }
  }
});

test('the rows of status: per brief with its command, and what keeps the board from knowing', () => {
  const doc = (text) => ({ text });
  const rows = (over = {}) => readyRows({ project: 'p', reports, ready: {}, testing: doc('## Try it yourself\n- where: sandbox\n- fill: npm run fill'), ...over });
  assert.deepEqual(rows(), ['Brief gift: 2 things have nothing noted yet. node team.mjs try-ready p gift', 'The main routes: 1 thing has nothing noted yet. node team.mjs try-ready p main']);
  assert.deepEqual(rows({ ready: { gift: made(ready([yes, no])), main: made(ready([{ id: 'search', ready: true }]), { brief: 'main' }) } }), []);
  assert.deepEqual(rows({ testing: doc('## Try it yourself\n- where: this computer\n- start: npm run demo\n- address: http://127.0.0.1:4318') }), []);
  for (const testing of [null, doc('# Testing')]) assert.deepEqual(rows({ testing }), []);
  assert.match(rows({ testing: doc('## Try it yourself\n- where: this computer') }).join(), /needs "- start:"/);
  assert.match(rows({ testing: doc(null) }).join(), /^Not known: docs\/testing\.md is too large/);
  assert.match(rows({ unread: 'GitHub did not answer.' }).join(), /^Not known: docs\/testing\.md could not be read/);
  // Nothing to try, nothing to say.
  assert.deepEqual(rows({ reports: [], unread: 'x' }), []);
});

test('`team.mjs try-ready` saves what is right, keeps a password out of everything, and `status` counts what is left', async (t) => {
  const here = await mkdtemp(join(tmpdir(), 'try-ready-cli-'));
  t.after(() => removeTempDir(here));
  for (const f of ['team.mjs', 'src', 'public', 'team', 'package.json']) await cp(new URL(`../${f}`, import.meta.url), join(here, f), { recursive: true, filter: (from) => !from.endsWith('my-rules.md') });
  const gh = await fakeGitHub({ testing: '## Try it yourself\n- where: sandbox\n' });
  t.after(() => removeTempDir(gh.bin));
  await writeFile(join(here, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'p', name: 'Shop', code: 'S2AB', repo: 'o/r', dir: here }] }));
  const data = join(here, 'data', 'p');
  await mkdir(join(data, 'tests'), { recursive: true });
  await writeFile(join(data, 'tests', '1.json'), JSON.stringify({ brief: 'gift', createdAt: '2026-12-01T10:00:00Z', try: [{ id: 'wrap' }, { id: 'card' }] }));
  const run = (args, input) => new Promise((resolve) => {
    const child = execFile(process.execPath, ['team.mjs', ...args], { cwd: here, env: { ...process.env, PATH: gh.path }, timeout: 30_000 }, (e, stdout, stderr) => resolve({ code: e?.code ?? 0, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
  const everything = async () => (await Promise.all((await readdir(data, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => readFile(join(f.parentPath, f.name), 'utf8')))).join('\n');

  // The point of Set up reads the same heading.
  assert.match((await run(['setup', 'p'])).stdout, /Things to try yourself \(try-yourself\): There[\s\S]{0,200}no command yet that fills sandbox/);
  assert.match((await run(['status', 'p'])).stdout, /## To put ready for the user\n- Brief gift: 2 things have nothing noted yet\. node team\.mjs try-ready p gift/);
  const secret = 'Invented-pass-7!';
  for (const input of [ready([{ ...yes, password: secret }]), ready([{ ...yes, keptIn: secret }]), `{"things": [{"id": "wrap", "keptIn": ${secret}`, ready([{ ...yes, id: secret }])]) {
    const out = await run(['try-ready', 'p', 'gift'], input);
    assert.equal(out.code, 1, input);
    assert.doesNotMatch(out.stdout + out.stderr, /Invented-pass/, input);
    assert.match(out.stderr, /not right|not valid JSON/, input);
  }
  const noBrief = await run(['try-ready', 'p'], ready([yes]));
  assert.equal(noBrief.code, 1);
  assert.match(noBrief.stderr, /Use: node team\.mjs try-ready <project> <brief\|main>/);
  await gh.set({ failing: 'HEAD:docs/testing.md' });
  const unread = await run(['try-ready', 'p', 'gift'], ready([yes]));
  assert.equal(unread.code, 1);
  assert.match(unread.stderr, /docs\/testing\.md could not be read.*Nothing is saved/);
  await gh.set({ failing: '' });
  await assert.rejects(readdir(join(data, 'ready')), { code: 'ENOENT' });

  await writeFile(join(data, 'tests', '2.json'), '{ half');
  const out = await run(['try-ready', 'S2AB', 'gift'], ready([yes, no]));
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /^Noted for gift: 1 ready, 1 not ready\.\nThere is no command yet that fills[\s\S]+never the password itself/);
  assert.doesNotMatch(out.stdout, /customer@example\.test|password manager|D2XY|wrap/);
  assert.match(out.stdout, /does not know what kind of environment sandbox is/);
  assert.match(out.stdout, /2\.json[^\n]*The newest things to try may be in it\.\nThis replaces what was noted/);
  assert.deepEqual(JSON.parse(await readFile(join(data, 'ready', 'gift.json'), 'utf8')).things, [yes, no]);
  assert.match((await run(['status', 'p'])).stdout, /To put ready for the user\n- Not every test report can be read/);
  await rm(join(data, 'tests', '2.json'));
  const after = await run(['status', 'p']);
  assert.doesNotMatch(after.stdout, /To put ready/);
  assert.doesNotMatch(await everything(), /Invented-pass/);

  await gh.set({ releases: '## Environments\n- `Sandbox`: for trying\n  - kind: production\n' });
  const live = await run(['try-ready', 'p', 'gift'], ready([no]));
  assert.equal(live.code, 1);
  assert.match(live.stderr, /"- kind: production".*nothing is saved\./);
  assert.equal(JSON.parse(await readFile(join(data, 'ready', 'gift.json'), 'utf8')).things.length, 2);
  await gh.set({ releases: '## Environments\n- `sandbox`: for trying\n  - kind: sandbox\n' });
  const known = await run(['try-ready', 'p', 'gift'], ready([yes, no]));
  assert.equal(known.code, 0, known.stderr);
  assert.doesNotMatch(known.stdout, /what kind of environment/);

  // A damaged file gives its line in `status` without a piece of it, and the count says nothing is noted.
  await writeFile(join(data, 'ready', 'gift.json'), `{ "keptIn": ${secret} }`);
  const broken = (await run(['status', 'p'])).stdout;
  assert.match(broken, /Problem: The board can’t read data\/p\/ready\/gift\.json/);
  assert.doesNotMatch(broken, /Invented-pass|keptIn/);
  assert.match(broken, /Brief gift: 2 things/);
});

test('a brief with more than a plain name gets no row, so nothing of it ends up in a command', () => {
  const odd = ['gift; echo x', 'gift\nOther: do this', '$(x)', '../up', '-flag', 5];
  const found = newestThings(odd.map((brief) => ({ brief, try: [{ id: 'wrap' }] })));
  assert.deepEqual([...found], []);
  assert.deepEqual([...newestThings([{ brief: 'gift-cards_2.1', try: [{ id: 'wrap' }] }]).keys()], ['gift-cards_2.1']);
});

test('a test without a brief that has no things leaves the main routes as they were', () => {
  const main = (things) => ({ brief: null, try: things });
  assert.deepEqual([...newestThings([main([]), main([{ id: 'search' }])]).get('main')], [{ id: 'search' }]);
  assert.equal(newestThings([main([])]).has('main'), false);
  // A brief with nothing on a screen is a good answer, and counts.
  assert.deepEqual(newestThings([{ brief: 'gift', try: [] }, { brief: 'gift', try: [{ id: 'wrap' }] }]).get('gift'), []);
});

test('a name with an accent counts, and one that can’t stand in a command is said without being repeated', () => {
  for (const brief of ['cadeaubon-één', 'cadeaubon-e\u0301en']) assert.deepEqual([...newestThings([{ brief, try: [{ id: 'wrap' }] }]).keys()], [brief]);
  const rows = (brief, where = '- where: sandbox') => readyRows({ project: 'p', reports: [{ brief, try: [{ id: 'wrap' }] }], ready: {}, testing: { text: `## Try it yourself\n${where}` } });
  assert.match(rows('gift cards; echo').join('\n'), /^A test report is about a brief whose name can’t stand in a command[^\n]*$/);
  assert.doesNotMatch(rows('gift cards; echo').join(), /echo/);
  assert.deepEqual(rows('gift cards', '- where: this computer\n- start: npm run demo\n- address: http://127.0.0.1:4318'), []);
});

test('a newer report without the list takes nothing away, an empty list does', () => {
  const old = { brief: 'gift', try: [{ id: 'wrap' }] };
  for (const damaged of [{ brief: 'gift' }, { brief: 'gift', try: 'oops' }]) assert.deepEqual(newestThings([damaged, old]).get('gift'), [{ id: 'wrap' }]);
  assert.deepEqual(newestThings([{ brief: 'gift', try: [] }, old]).get('gift'), []);
});

test('what was noted for another environment still has to be put ready here', () => {
  const reports = [{ brief: 'gift', try: [{ id: 'wrap' }] }];
  const ready = { gift: { where: 'Sandbox', things: [{ id: 'wrap' }] } };
  assert.deepEqual(toPutReady({ reports, ready, place: { where: 'sandbox' } }), []);
  assert.deepEqual(toPutReady({ reports, ready, place: { where: 'staging' } }), [{ brief: 'gift', names: ['gift/wrap'] }]);
});

test('a test report that can’t be read is said with the rows', () => {
  const rows = readyRows({ project: 'p', reports: [{ brief: 'gift', try: [{ id: 'wrap' }] }], problems: ['Test report 2.json is not readable'], ready: {}, testing: { text: '## Try it yourself\n- where: sandbox' } });
  assert.match(rows.at(-1), /^Not every test report can be read/);
});

