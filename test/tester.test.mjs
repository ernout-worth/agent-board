// The tester of the team: what it is told to test, and when a plan waits for it. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { buildBoard } from '../src/board.mjs';
import { startInstructions, statusText, testerWaiting } from '../src/team.mjs';
import { readTests } from '../src/test-reports.mjs';
import { issue, pull } from './demo.mjs';
import { fakeGh, OWNER, pull as ghPull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const project = { id: 'shop', name: 'Shop', repo: 'example/shop', dir: '/shop' };
const commit = 'c'.repeat(40);
const brief = { slug: 'gifts', name: 'Gift cards', status: 'approved', epic: 9, path: '/board/data/shop/briefs/gifts.md', dir: '/board/data/shop/briefs/gifts', body: '## Non-negotiables\n- No real money' };
const epic = issue(9, 'Epic: gifts', { labels: ['epic'], body: '## Tickets\n- [ ] #1\n- [ ] #2\n- [ ] #3' });
const closed = (n, title, over) => issue(n, title, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2027-03-05T10:00:00Z', ...over });
const merged = (n, at) => pull(10 + n, `S-${n}`, { closes: [n], state: 'MERGED', mergedAt: at });
const cardsOf = (issues, prs = []) => buildBoard({ repo: 'example/shop', issues: [epic, ...issues], prs, sessions: [], reports: {} }).cards;
const start = (over) => startInstructions({ role: 'tester', project, target: {}, settings, boardDir: '/board', commit, testNumber: 3, ...over });

test('with a brief the tester gets the tickets and their lines, the commit and the report number', () => {
  const cards = cardsOf([
    closed(1, 'S-1 · Buy a card', { body: 'Text\n\n## Click through\n- Buy a card of 10.\n\n## Done when\n- not this line' }),
    issue(2, 'S-2 · Use a card', { body: 'No heading' }),
    closed(3, 'S-3 · Dropped card', { stateReason: 'NOT_PLANNED' }),
  ]);
  const made = start({ target: { brief }, cards });
  const text = made.prompt;
  assert.equal(made.title, 'Test: Gift cards');
  assert.match(text, /team\/roles\/tester\.md/);
  assert.match(text, new RegExp(`default branch now: \`${commit}\``));
  assert.match(text, /S-1 · Buy a card: \S+\n  - Buy a card of 10\.\n- S-2 · Use a card \(not merged yet\)/);
  assert.doesNotMatch(text, /not this line|Dropped card/);
  assert.match(text, /data\/shop\/tests\/3\.json`/);
  assert.match(text, /data\/shop\/tests\/3\/`/);
  assert.match(text, /check-test-report shop 3/);
  assert.match(text, /port of your own: 4400/);
  assert.match(text, /Never open port 4317 \(the user's real board\), a test environment or production/);
  assert.match(text, /"brief" is "gifts" and "asked" is null/);
  assert.match(text, /handoffs\/test-gifts\.md/);
  assert.match(text, /- No real money/);
  assert.match(start({ target: { brief }, cards, boardPort: 4400 }).prompt, /your own: 4401[\s\S]+port 4400 or 4317/);
});

test('the tester is told what earlier reports had to try, by full name, title and path', () => {
  const report = (brief, n, things) => ({ brief, n, createdAt: '2027-01-01T10:00:00Z', try: things });
  const reports = [
    report('gifts', 3, [{ id: 'wrap', title: 'Wrap a gift', at: '/cart' }]),
    report('checkout', 2, [{ id: 'pay', title: 'Pay\nan order', at: null }]),
    report(null, 4, [{ id: 'search', title: 'Search', at: '/' }]),
    // An older report of the same brief no longer counts.
    report('gifts', 1, [{ id: 'gone', title: 'Gone', at: null }]),
  ];
  const told = (over, problems = []) => start({ target: { brief }, cards: [], tried: { reports, problems }, ...over }).prompt;
  const text = told();
  assert.match(text, /about this brief\. Is one still the same thing\? Keep its `id`:\n- gifts\/wrap: "Wrap a gift", \/cart\nOf other briefs\..*`changed`:\n- checkout\/pay: "Pay an order", no path\n- main\/search: "Search", \/\n/);
  assert.doesNotMatch(text, /gifts\/gone|No earlier report|can’t be read/);
  assert.match(start({ cards: [], tried: { reports, problems: [] } }).prompt, /Only when the user's words are about the main routes does the report have `try`[^\n]*Otherwise leave `try` out\./);
  assert.doesNotMatch(start({ cards: [], tried: { reports, problems: [] } }).prompt, /write them in `try`/);
  assert.match(start({ cards: [], tried: { reports, problems: [] } }).prompt, /about the main routes\. Is one[^\n]*\n- main\/search[^\n]*\nOf briefs:\n- gifts\/wrap[^\n]*\n- checkout\/pay/);
  assert.match(told({ tried: { reports: [], problems: [] } }), /write them in `try` of the report\.\nNo earlier report has things to try\./);
  assert.match(told({}, ['Test report 5.json is not readable: it holds nothing']), /can’t be read, so this list may miss things:\n- Test report 5\.json/);
});

test('without a brief the lead puts the words of the user in, and no tickets are named', () => {
  const made = start({ cards: cardsOf([closed(1, 'S-1 · Buy a card')]) });
  assert.equal(made.title, 'Test 3: Shop');
  assert.match(made.prompt, /in the user's words: "<the user's words>"\nIn the report: "asked" holds those words and "brief" is null/);
  assert.doesNotMatch(made.prompt, /S-1|## Click through|Brief:/);
  assert.match(made.prompt, /handoffs\/test-3\.md/);
});

test('the tester is refused without a repository, for a draft brief and for a ticket', () => {
  assert.throws(() => start({ project: { ...project, repo: undefined } }), /no repository/);
  assert.throws(() => start({ target: { brief: { ...brief, status: 'draft' } } }), /not approved/);
  assert.throws(() => start({ target: { card: cardsOf([closed(1, 'S-1 · Buy a card')])[0] } }), /with a brief, or with nothing/);
});

test('a plan with all tickets closed waits for the tester until there is a report from after the last merge', () => {
  const cards = cardsOf([closed(1, 'S-1 · One'), closed(2, 'S-2 · Two')], [merged(1, '2027-03-01T10:00:00Z'), merged(2, '2027-03-05T10:00:00Z')]);
  const waits = (reports, over = {}) => testerWaiting({ project: 'shop', cards, briefs: [brief], plans: [{ slug: 'gifts' }], tests: { reports, problems: [] }, ...over });
  const text = statusText({ name: 'Shop', cards, columns: [], tester: waits([]) });
  assert.match(text, /## For the tester\n- Plan Gift cards \(gifts\): all 2 tickets are closed .*node team\.mjs start tester shop gifts/);
  // A report from before the last merge, or about something else, does not count.
  assert.equal(waits([{ brief: 'gifts', createdAt: '2027-03-03T10:00:00Z' }, { brief: null, createdAt: '2027-03-09T10:00:00Z' }]).length, 1);
  const tested = waits([{ brief: 'gifts', createdAt: '2027-03-06T10:00:00Z' }]);
  assert.deepEqual(tested, []);
  assert.doesNotMatch(statusText({ name: 'Shop', cards, columns: [], tester: tested }), /For the tester/);
  // Not while a ticket is open, and not for a plan of which nothing was merged.
  assert.deepEqual(waits([], { cards: cardsOf([closed(1, 'S-1 · One'), issue(2, 'S-2 · Two')], [merged(1, '2027-03-01T10:00:00Z')]) }), []);
  assert.deepEqual(waits([], { cards: cardsOf([closed(1, 'S-1 · One')]) }), []);
});

test('a plan that was finished before the tester existed does not wait, one that finishes later does', () => {
  const at = (first, last) => testerWaiting({ project: 'shop', briefs: [brief], plans: [{ slug: 'gifts' }], cards: cardsOf([closed(1, 'S-1 · One', { closedAt: first }), closed(2, 'S-2 · Two', { closedAt: last })], [merged(1, first), merged(2, last)]) }).length;
  assert.equal(at('2026-11-01T10:00:00Z', '2026-12-28T10:00:00Z'), 0);
  assert.equal(at('2026-11-01T10:00:00Z', '2026-12-29T10:00:00Z'), 1);
});

test('the number is the first free one, and a report that can not be read is said', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tests-'));
  try {
    assert.deepEqual(await readTests(join(dir, 'none')), { next: 1, reports: [], problems: [] });
    await writeFile(join(dir, '1.json'), JSON.stringify({ brief: 'gifts', createdAt: '2026-03-06T10:00:00Z' }));
    await mkdir(join(dir, '2'));
    await writeFile(join(dir, '4.json'), '{ broken');
    const found = await readTests(dir);
    assert.equal(found.next, 3);
    assert.deepEqual(found.reports, [{ n: 1, brief: 'gifts', createdAt: '2026-03-06T10:00:00Z' }]);
    assert.match(testerWaiting({ project: 'shop', tests: found })[0], /Cannot tell for sure.*4\.json/);
  } finally {
    await removeTempDir(dir);
  }
});

// A report that is read from disk is not from the future: these dates are past, the merge after the tester came.
test('`status` and `start tester` from the command line', { skip: process.platform === 'win32' && 'the stand-in for gh is a script' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'team-tester-'));
  const gh = await fakeGh({
    isPrivate: false,
    head: commit,
    issues: [
      { ...epic, body: '## Tickets\n- [ ] #1', labels: { nodes: [{ name: 'epic' }] }, subIssues: { nodes: [] }, author: OWNER },
      { ...closed(1, 'S-1 · One', { body: '## Click through\n- Open the cart.' }), labels: { nodes: [] }, subIssues: { nodes: [] }, author: OWNER },
    ],
    prs: [{ ...ghPull(11), number: 11, title: 'S-1', url: 'u', state: 'MERGED', body: '', mergedAt: '2026-12-29T10:00:00Z', headRefName: 'b', headRefOid: 'a', closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'example/shop' } }] }, commits: { nodes: [] }, author: OWNER, isCrossRepository: false, headRepositoryOwner: OWNER }],
  });
  try {
    for (const f of ['team.mjs', 'src', 'public', 'team']) await cp(new URL(`../${f}`, import.meta.url), join(dir, f), { recursive: true, filter: (from) => !from.endsWith('my-rules.md') });
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'shop', name: 'Shop', code: 'S2AB', repo: 'example/shop', dir }] }));
    const data = join(dir, 'data', 'shop');
    for (const d of ['briefs', 'plans/gifts', 'tests', 'none']) await mkdir(join(data, d), { recursive: true });
    await writeFile(join(data, 'briefs', 'gifts.md'), '# Gift cards\n\nStatus: approved\nEpic: #9\n');
    await writeFile(join(data, 'plans', 'gifts', 'plan.md'), '# Plan\n');
    await writeFile(join(data, 'tests', '1.json'), JSON.stringify({ brief: 'gifts', createdAt: '2026-12-28T10:00:00Z', try: [{ id: 'buy', title: 'Buy a card', at: '/cart' }] }));
    const env = { ...process.env, PATH: gh.path, AGENT_BOARD_SESSIONS: join(data, 'none') };
    const run = (...args) => new Promise((resolve, reject) => execFile(process.execPath, ['team.mjs', ...args], { cwd: dir, env, timeout: 30_000 }, (e, out, err) => (e ? reject(new Error(err)) : resolve(out))));
    assert.match(await run('status', 'shop'), /## For the tester\n- Plan Gift cards \(gifts\)/);
    const { prompt } = JSON.parse(await run('start', 'tester', 'shop', 'gifts'));
    assert.match(prompt, new RegExp(commit));
    assert.match(prompt, /S-1 · One: \S+\n  - Open the cart\./);
    assert.match(prompt, /tests\/2\.json/);
    assert.match(prompt, /port 4999 or 4317/);
    assert.match(prompt, /\n- gifts\/buy: "Buy a card", \/cart\n/);
    // The start leaves the note that holds this report to `try`.
    assert.equal(JSON.parse(await readFile(join(data, 'tests', '2', 'started.json'), 'utf8')).commit, commit);
    // Off means off: no start, and nothing waits for him. On again, it is as before.
    const before = await readFile(join(dir, 'config.json'), 'utf8');
    assert.match(await run('role', 'shop', 'tester', 'off'), /The tester is off for Shop\./);
    assert.doesNotMatch(await run('setup', 'shop'), /Tester \(tester\): There/);
    assert.doesNotMatch(await run('status', 'shop'), /For the tester/);
    await assert.rejects(run('start', 'tester', 'shop', 'gifts'), /The tester is not on for Shop\. Turn it on first: node team\.mjs role shop tester on/);
    assert.match(await run('role', 'shop', 'tester', 'on'), /The tester is on for Shop\./);
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'config.json'), 'utf8')).projects, JSON.parse(before).projects);
    assert.match(await run('status', 'shop'), /## For the tester/);
    await writeFile(join(data, 'tests', '2.json'), JSON.stringify({ brief: 'gifts', createdAt: '2026-12-30T10:00:00Z' }));
    assert.doesNotMatch(await run('status', 'shop'), /For the tester/);
    const silent = await fakeGh({ isPrivate: false });
    env.PATH = silent.path;
    await assert.rejects(run('start', 'tester', 'shop'), /GitHub could not be read/);
    await removeTempDir(silent.bin);
  } finally {
    await removeTempDir(dir);
    await removeTempDir(gh.bin);
  }
});
