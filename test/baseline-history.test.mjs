import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseBaselines } from '../public/baselines.js';
import { limitLow, readBaselineTexts, readBaselineVersions } from '../src/github.mjs';
import { board, sleep } from './board-on-fake.mjs';
import { fakeGitHub as fakeGh } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';
import { baselineHistory, changesOf, historyFile, KINDS, kindOf, LOOKS_BACK, NOT_READ, olderThan, summaryOf, trendsOf, versionOf } from '../src/baseline-history.mjs';

const folders = [];
after(() => Promise.all(folders.map(removeTempDir)));
const folder = async () => {
  folders.push(await mkdtemp(join(tmpdir(), 'ab-308-')));
  return folders.at(-1);
};

// An invented comparison. `items` is { code: outcome }; an outcome with more behind it is written as it stands.
const link = 'https://example.org/x';
const itemLine = (code, said, name = `Item ${code}`) => `- ${code} [${name}](${link}): ${said === 'arranged elsewhere' ? 'arranged elsewhere. The hosting party.' : said === 'does not apply' ? 'does not apply. Not in this product' : said}`;
const listOf = ({ name = 'OWASP Top 10', edition = '2025', date, items = {}, lines = [], head = [] }) => [
  `## [${name}](${link}), edition ${edition}`, ...(date ? [`Compared: ${date}, by the security specialist.`] : []), ...head,
  ...Object.entries(items).map(([code, said]) => itemLine(code, said)), ...lines,
].join('\n');
const fileOf = (...lists) => ['# Security baselines', '', ...lists.flatMap((l) => [typeof l === 'string' ? l : listOf(l), ''])].join('\n');
const one = (date, items, more = {}) => fileOf({ date, items, ...more });

/** The trend of the first baseline of `texts[0]`, with the others as its older versions, newest first. */
const trendOf = (texts, options) => trendsOf(parseBaselines(texts[0]), texts.slice(1).map((t) => (typeof t === 'string' ? { lists: summaryOf(parseBaselines(t)) } : t)), options)[0];

const NEW = 'not looked at';
const ELSE = 'arranged elsewhere';
const NA = 'does not apply';
const OUTCOMES = ['gap', 'partly', 'covered', NEW, NA, ELSE, null];

test('every outcome to every other counts as the ticket says', () => {
  const F = 'forward';
  const B = 'back';
  const K = 'known';
  const M = 'moved';
  const O = 'other';
  const U = 'unknown';
  // Rows are "from", columns "to", both in the order of OUTCOMES.
  const table = [
    [null, F, F, O, O, M, U],
    [B, null, F, O, O, M, U],
    [B, B, null, O, O, M, U],
    [K, K, K, null, K, M, U],
    [O, O, O, O, null, M, U],
    [O, O, O, O, O, null, U],
    [U, U, U, U, U, U, U],
  ];
  OUTCOMES.forEach((from, i) => OUTCOMES.forEach((to, j) => assert.equal(kindOf(from, to), table[i][j], `${from} -> ${to}`)));
});

const summary = (items, unread = 0) => ({ unread, items: new Map(Object.entries(items)) });

test('an item that is new or gone is another change, and one that can’t be read is not known', () => {
  const got = changesOf(summary({ A01: 'gap', A02: null }), summary({ A03: 'covered', A02: 'gap' }));
  assert.deepEqual(got.items.map((x) => [x.code, x.kind, x.from, x.to]), [
    ['A01', 'other', null, 'gap'], ['A03', 'other', 'covered', null], ['A02', 'unknown', 'gap', null],
  ]);
  assert.deepEqual(got.counts, { back: 0, forward: 0, known: 0, moved: 0, other: 2, unknown: 1 });
  // With a line that was not understood, an item that is there on one side only may be in that line.
  assert.equal(changesOf(summary({ A01: 'gap' }), summary({}, 1)).items[0].kind, 'unknown');
  assert.equal(changesOf(summary({}, 1), summary({ A01: 'gap' })).items[0].kind, 'unknown');
  assert.equal(changesOf(summary({ A01: 'gap' }, 1), summary({ A01: 'gap' })).counts.unknown, 1);
  assert.equal(changesOf(summary({ A01: null }), summary({})).items[0].kind, 'unknown');
});

test('what went back stands first', () => {
  const got = changesOf(
    summary({ A01: 'covered', A02: 'gap', A03: 'gap', A04: ELSE, A05: NEW, A06: null }),
    summary({ A01: 'gap', A02: 'covered', A03: NEW, A04: 'gap', A05: 'covered', A06: 'gap' }),
  );
  assert.deepEqual(got.items.map((x) => x.kind), KINDS);
});

test('a code that is there twice has no outcome to compare', () => {
  const [list] = summaryOf(parseBaselines(one('2026-05-04', {}, { lines: [itemLine('A01', 'gap'), itemLine('A01', 'covered')] })));
  assert.equal(list.items.get('A01'), null);
});

test('a version that keeps the date is no new comparison: a typing error, or one item checked again', () => {
  const trend = trendOf([
    one('2026-08-28', { A01: 'covered', A02: 'covered' }),
    one('2026-08-28', { A01: 'covered', A02: 'gap' }),
    one('2026-05-04', { A01: 'gap', A02: 'gap' }),
  ]);
  assert.equal(trend.since, '2026-05-04');
  assert.equal(trend.counts.forward, 2, 'what was checked on its own since then counts in this trend');
});

test('the next comparison starts from the last version before it, so nothing counts twice', () => {
  const trend = trendOf([
    one('2026-12-12', { A01: 'covered', A02: 'covered' }),
    one('2026-08-28', { A01: 'covered', A02: 'gap' }),
    one('2026-08-28', { A01: 'gap', A02: 'gap' }),
    one('2026-05-04', { A01: 'gap', A02: 'covered' }),
    one('2026-05-04', { A01: 'gap', A02: 'partly' }),
    one('2026-02-12', { A01: 'gap', A02: 'gap' }),
  ]);
  assert.deepEqual([trend.since, trend.counts.forward, trend.counts.back], ['2026-08-28', 1, 0]);
  const none = { back: 0, forward: 0, known: 0, moved: 0, other: 0, unknown: 0 };
  assert.deepEqual(trend.before, [
    // August against the last version of May: A01 went forward, A02 went back.
    { date: '2026-08-28', counts: { ...none, forward: 1, back: 1 } },
    { date: '2026-05-04', counts: { ...none, forward: 1 } },
    { date: '2026-02-12', first: true },
  ]);
});

test('the comparisons before stand one behind the other, also with one version each', () => {
  const trend = trendOf([one('2026-08-28', { A01: 'covered' }), one('2026-05-04', { A01: 'partly' }), one('2026-02-12', { A01: 'gap' })]);
  assert.deepEqual(trend.before.map((b) => [b.date, b.counts?.forward, b.first]), [['2026-05-04', 1, undefined], ['2026-02-12', undefined, true]]);
});

test('each baseline has a comparison before of its own, also when one has another date', () => {
  const asvs = (date, outcome) => ({ name: 'OWASP ASVS', edition: '2025', date, items: { V1: outcome } });
  const top = (date, outcome) => ({ date, items: { A01: outcome } });
  const texts = [
    fileOf(top('2026-08-28', 'covered'), asvs('2026-06-01', 'gap')),
    fileOf(top('2026-05-04', 'gap'), asvs('2026-06-01', 'gap')),
    fileOf(top('2026-05-04', 'gap'), asvs('2026-02-12', 'covered')),
  ];
  const trends = trendsOf(parseBaselines(texts[0]), texts.slice(1).map((t) => ({ lists: summaryOf(parseBaselines(t)) })));
  assert.deepEqual(trends.map((t) => [t.since, t.counts.forward, t.counts.back]), [['2026-05-04', 1, 0], ['2026-02-12', 0, 1]]);
});

test('two editions are never set against each other', () => {
  const trend = trendOf([
    one('2026-12-12', { A01: 'covered' }),
    one('2026-05-04', { A01: 'gap' }, { edition: '2021' }),
  ]);
  assert.deepEqual(trend, { state: 'once' });
});

test('a replaced edition keeps its last trend', () => {
  const old = (date, outcome) => ({ edition: '2021', date, items: { A01: outcome } });
  const fresh = { edition: '2025', date: '2026-12-12', head: ['Replaces: edition 2021.'], items: { A01: 'gap' } };
  const texts = [fileOf(fresh, old('2026-10-03', 'covered')), fileOf(old('2026-06-14', 'gap'))];
  const trends = trendsOf(parseBaselines(texts[0]), [{ lists: summaryOf(parseBaselines(texts[1])) }]);
  assert.deepEqual(trends[0], { state: 'once' });
  assert.deepEqual([trends[1].since, trends[1].counts.forward], ['2026-06-14', 1]);
});

test('a date that goes back and the same date twice are passed over', () => {
  const trend = trendOf([
    one('2026-06-01', { A01: 'covered' }),
    one('2026-06-01', { A01: 'covered' }),
    one('2026-07-01', { A01: 'partly' }),
    one('2026-03-01', { A01: 'gap' }),
  ]);
  assert.equal(trend.since, '2026-03-01');
});

test('compared once, and compared again without a difference', () => {
  assert.deepEqual(trendOf([one('2026-06-01', { A01: 'gap' })]), { state: 'once' });
  assert.deepEqual(trendOf([one('2026-06-01', { A01: 'gap' }), one('2026-03-01', { A01: 'gap' })]), { state: 'same', since: '2026-03-01', before: [{ date: '2026-03-01', first: true }] });
});

test('a version that can’t be read is not known, also when an older one can be read', () => {
  const now = one('2026-06-01', { A01: 'covered' });
  const old = one('2026-03-01', { A01: 'gap' });
  const unknown = (version) => trendOf([now, version, old]);
  assert.deepEqual(unknown({ why: 'An older version is not text.' }), { state: 'unknown', why: 'An older version is not text.' });
  assert.deepEqual(unknown({ reading: true }), { state: 'reading' });
  // A version of which the date can't be read may be the comparison before.
  assert.equal(unknown(one(null, { A01: 'partly' }, { head: ['Compared: in May'] })).state, 'unknown');
  assert.equal(unknown(one('2026-05-01', {}, { lines: ['- not an item'] })).state, 'unknown');
  assert.equal(unknown(fileOf({ date: '2026-05-01', items: { A01: 'gap' } }, { date: '2026-05-01', items: { A01: 'gap' } })).state, 'unknown');
  // A heading that is not understood may be this baseline.
  assert.equal(unknown(one('2026-05-01', { A01: 'partly' }).replace('edition 2025', 'editon 2025')).state, 'unknown');
  // One in which this baseline is not there, or not compared yet, has no comparison to give.
  assert.equal(unknown(fileOf({ name: 'OWASP ASVS', date: '2026-05-01', items: { V1: 'gap' } })).since, '2026-03-01');
  assert.equal(unknown(one(null, {}, { head: ['Not compared yet.'] })).since, '2026-03-01');
});

test('a comparison before the one before that can’t be counted ends the list and says why', () => {
  const texts = [one('2026-08-28', { A01: 'covered' }), one('2026-05-04', { A01: 'gap' })];
  assert.deepEqual(trendOf([...texts, { why: 'An older version is not text.' }]).before, [{ date: '2026-05-04', why: 'An older version is not text.' }]);
  assert.deepEqual(trendOf([...texts, { reading: true }]).before, [{ date: '2026-05-04', reading: true }]);
  assert.deepEqual(trendOf(texts, { more: true }).before, [{ date: '2026-05-04', why: LOOKS_BACK }]);
});

test('there is no first comparison while there is more, or when a version can’t be read', () => {
  const texts = [one('2026-08-28', { A01: 'covered' }), one('2026-05-04', { A01: 'gap' })];
  for (const got of [trendOf(texts, { more: true }), trendOf([...texts, { why: 'An older version is not text.' }]), trendOf([...texts, { reading: true }])]) {
    assert.equal(got.before.some((b) => b.first), false);
  }
  assert.equal(trendOf(texts).before[0].first, true);
});

test('no comparison before in what was read while there is more', () => {
  const texts = [one('2026-06-01', { A01: 'gap' }), one('2026-06-01', { A01: 'gap' })];
  assert.deepEqual(trendOf(texts, { more: true }), { state: 'unknown', why: LOOKS_BACK });
});

test('a baseline that was never compared has no line, and one without a known date or there twice is not known', () => {
  assert.equal(trendOf([one(null, {}, { head: ['Not compared yet.'] })]), null);
  assert.equal(trendOf([one(null, {}, { head: ['Not compared: the shop has no such thing.'] })]), null);
  assert.equal(trendOf([one(null, { A01: 'gap' }, { head: ['Compared: in May'] })]).state, 'unknown');
  const twice = { date: '2026-06-01', items: { A01: 'gap' } };
  assert.equal(trendOf([fileOf(twice, twice)]).state, 'unknown');
});

test('the words of a change are those of the newest file, with the gap or the place', () => {
  const now = fileOf({ date: '2026-06-01', items: { A01: 'gap', A02: ELSE, A03: 'partly' } }, '## Gaps\n- Nobody is warned. Items: A01, A03. Follow-up: no risk yet');
  const before = one('2026-03-01', { A01: 'covered', A02: 'gap', A03: 'covered', A04: 'gap' });
  assert.deepEqual(trendOf([now, before]).items, [
    { kind: 'back', code: 'A01', from: 'covered', to: 'gap', name: 'Item A01', url: link, gaps: ['Nobody is warned.'] },
    { kind: 'back', code: 'A03', from: 'covered', to: 'partly', name: 'Item A03', url: link },
    { kind: 'moved', code: 'A02', from: 'gap', to: ELSE, name: 'Item A02', url: link, where: 'The hosting party' },
    { kind: 'other', code: 'A04', from: 'gap', to: null, name: null, url: null },
  ]);
});

test('the versions before one', () => {
  assert.deepEqual(olderThan(['c', 'b', 'a'], 'b'), ['a']);
  assert.equal(olderThan(['b'], 'c'), null);
});

// A GitHub that counts the questions and gives only what was asked.
function fakeGitHub(versions, texts) {
  const github = {
    versions,
    texts,
    more: false,
    asked: [],
    down: null,
    readVersions: async (repo, account) => {
      github.asked.push(['list', repo, account]);
      if (github.down) throw new Error(github.down);
      return { versions: [...github.versions], more: github.more };
    },
    readTexts: async (repo, blobs) => {
      github.asked.push(['texts', repo, blobs]);
      if (github.down) throw new Error(github.down);
      return blobs.filter((b) => github.texts[b] !== undefined).map((oid) => {
        const t = github.texts[oid];
        return typeof t === 'string' ? { oid, byteSize: t.length, isBinary: false, isTruncated: false, text: t } : { oid, byteSize: 10, isBinary: false, isTruncated: false, text: null, ...t };
      });
    },
  };
  return github;
}

const project = { id: 'shop', repo: 'example/shop', account: 'someone' };
/** 25 versions, newest first: v25 and on down to v1, each a comparison of its own month. */
const months = (n) => {
  const ids = Array.from({ length: n }, (_, i) => `v${n - i}`);
  const date = (v) => `20${String(20 + Math.floor((v - 1) / 12))}-${String(((v - 1) % 12) + 1).padStart(2, '0')}-01`;
  return { ids, texts: Object.fromEntries(ids.map((id) => [id, one(date(Number(id.slice(1))), { A01: Number(id.slice(1)) % 2 ? 'gap' : 'covered' })])) };
};

async function setUp(github, { root, clock = { at: 0 } } = {}) {
  root ??= await folder();
  const history = baselineHistory({ fileOf: (id) => historyFile(root, id), readVersions: github.readVersions, readTexts: github.readTexts, now: () => clock.at });
  const file = () => ({ version: github.versions[0], text: github.texts[github.versions[0]] });
  const look = (extra = {}, on = project) => history.look(on, { isPrivate: true, security: true, file: file(), ...extra });
  const through = async (extra, on) => {
    await look(extra, on);
    await history.settled();
    return look(extra, on);
  };
  return { history, look, through, root, clock, kept: async () => JSON.parse(await readFile(historyFile(root, 'shop'), 'utf8')) };
}

test('the first time one list and the older texts in tens; then nothing, also after a restart; a new version one list and one text', async () => {
  const { ids, texts } = months(25);
  const github = fakeGitHub(ids, texts);
  const board = await setUp(github);
  assert.deepEqual(await board.look(), { version: 'v25', lists: [{ state: 'reading' }] });
  await board.history.settled();
  assert.deepEqual(github.asked.map((q) => q[0]), ['list', 'texts', 'texts', 'texts']);
  assert.deepEqual(github.asked[0], ['list', 'example/shop', 'someone']);
  assert.deepEqual(github.asked.slice(1).map((q) => q[2].length), [10, 10, 4]);
  assert.deepEqual(github.asked.slice(1).flatMap((q) => q[2]), ids.slice(1), 'the newest text is there already');
  const got = (await board.look()).lists[0];
  assert.deepEqual([got.state, got.since, got.before.length], ['changed', '2021-12-01', 24]);

  github.asked.length = 0;
  await board.through();
  await board.through({ refresh: true });
  const again = await setUp(github, { root: board.root });
  assert.equal((await again.look()).lists[0].since, '2021-12-01');
  await again.history.settled();
  assert.deepEqual(github.asked, []);

  github.versions = ['v26', ...ids];
  github.texts.v26 = one('2030-01-01', { A01: 'partly' });
  assert.equal((await again.through()).lists[0].since, '2022-01-01');
  assert.deepEqual(github.asked.map((q) => [q[0], q[2]]), [['list', 'someone'], ['texts', ['v25']]]);

  github.asked.length = 0;
  await again.through({}, { ...project, repo: 'example/other' });
  assert.deepEqual(github.asked.map((q) => q[0]), ['list', 'texts', 'texts', 'texts']);
  assert.equal(github.asked.slice(1).flatMap((q) => q[2]).length, 25);
  assert.equal((await again.kept()).repo, 'example/other');
});

const two = () => fakeGitHub(['v2', 'v1'], { v2: one('2026-06-01', { A01: 'covered' }), v1: one('2026-03-01', { A01: 'gap' }) });

test('nothing is asked and nothing is written for a repository that is not private, or without the specialist', async () => {
  const github = two();
  const board = await setUp(github);
  for (const extra of [{ isPrivate: false }, { isPrivate: undefined }, { isPrivate: null }, { isPrivate: 'true' }, { security: false }, { security: undefined }, { file: null }, { file: { version: 'v2', text: null } }]) {
    assert.equal(await board.look(extra), null, JSON.stringify(extra));
  }
  assert.equal(await board.look({}, { ...project, repo: undefined }), null);
  await board.history.settled();
  assert.deepEqual(github.asked, []);
  await assert.rejects(board.kept(), { code: 'ENOENT' });
});

test('after a failure it waits 1, 10 and then 60 minutes, and Refresh asks at once', async () => {
  const github = two();
  github.down = 'no network';
  const board = await setUp(github);
  const lists = async (extra) => (await board.look(extra)).lists[0];
  const asks = async (minutes, extra) => {
    board.clock.at += minutes * 60_000;
    github.asked.length = 0;
    await board.look(extra);
    await board.history.settled();
    return github.asked.length;
  };
  assert.equal(await asks(0), 1);
  assert.deepEqual(await lists(), { state: 'unknown', why: NOT_READ });
  for (const wait of [1, 10, 60, 60]) {
    assert.equal(await asks(wait - 0.001), 0, `before ${wait}`);
    assert.equal(await asks(0.001), 1, `after ${wait}`);
  }
  assert.equal(await asks(0, { refresh: true }), 1);
  // A new version of the file is not held back by the failures of the one before.
  github.versions = ['v3', 'v2', 'v1'];
  github.texts.v3 = one('2026-09-01', { A01: 'covered' });
  assert.equal(await asks(0), 1);
  github.down = null;
  assert.equal(await asks(1), 2);
  assert.equal((await lists()).since, '2026-06-01');
});

test('the page is there while GitHub has not answered', async () => {
  const github = two();
  let answer;
  github.readVersions = () => new Promise((resolve) => (answer = resolve));
  const board = await setUp(github);
  assert.deepEqual((await board.look()).lists, [{ state: 'reading' }]);
  assert.deepEqual((await board.look({ refresh: true })).lists, [{ state: 'reading' }]);
  answer({ versions: ['v2', 'v1'], more: false });
  await board.history.settled();
  assert.equal((await board.look()).lists[0].since, '2026-03-01');
});

test('a version that is too large, cut off or not text is kept as that, and never asked again', async () => {
  for (const [bad, why] of [[{ isTruncated: true, text: 'cut' }, 'too large to read'], [{ byteSize: 200_001, text: 'long' }, 'too large to read'], [{ isBinary: true }, 'not text'], [{}, 'not text']]) {
    const github = fakeGitHub(['v3', 'v2', 'v1'], { v3: one('2026-06-01', { A01: 'covered' }), v2: bad, v1: one('2026-03-01', { A01: 'gap' }) });
    const board = await setUp(github);
    assert.deepEqual((await board.through()).lists, [{ state: 'unknown', why: `An older version is ${why}.` }]);
    assert.deepEqual((await board.kept()).texts.v2, { why: `is ${why}` });
    github.asked.length = 0;
    await board.through({ refresh: true });
    assert.deepEqual(github.asked, []);
  }
});

test('a text GitHub does not give is not known, is not kept, and is asked again', async () => {
  const github = two();
  github.texts = { v2: github.texts.v2 };
  const board = await setUp(github);
  assert.deepEqual((await board.through()).lists, [{ state: 'unknown', why: NOT_READ }]);
  assert.deepEqual((await board.kept()).texts, {});
  github.asked.length = 0;
  await board.through({ refresh: true });
  assert.equal(github.asked[0][0], 'texts', 'the list is kept');
});

test('a list without the newest version is behind, so nothing is compared with it', async () => {
  const github = two();
  github.readVersions = async () => ({ versions: ['v1'], more: false });
  const board = await setUp(github);
  assert.deepEqual((await board.through()).lists, [{ state: 'unknown', why: NOT_READ }]);
});

test('a commit that took the file away is no version, and a file that came back is compared', async () => {
  const github = two();
  github.versions = ['v2', null, 'v1'];
  assert.equal((await (await setUp(github)).through()).lists[0].since, '2026-03-01');
  // Back to an earlier text: the same blob id is the newest and an older one.
  const back = two();
  back.versions = ['v2', 'v1', 'v2'];
  const board = await setUp(back);
  assert.equal((await board.through()).lists[0].since, '2026-03-01');
  assert.deepEqual(back.asked.slice(1).map((q) => q[2]), [['v1']]);
});

test('50 versions without a comparison before, while there are more', async () => {
  const github = fakeGitHub(['v2', 'v1'], { v2: one('2026-06-01', { A01: 'gap' }), v1: one('2026-06-01', { A01: 'gap' }) });
  github.more = true;
  assert.deepEqual((await (await setUp(github)).through()).lists, [{ state: 'unknown', why: LOOKS_BACK }]);
});

test('a broken baselines.json is read as not there, and is written again', async () => {
  const good = { form: 1, repo: project.repo, seen: 'v2', versions: ['v2', 'v1'], more: false, texts: { v1: { text: one('2026-01-01', { A01: 'gap' }) } } };
  const broken = ['{', 'null', '[]', ...[{ form: 0 }, { repo: 1 }, { repo: 'example/other' }, { seen: null }, { versions: 'v2' }, { versions: [1] }, { seen: 'v9' }, { more: 'no' }, { texts: null }, { texts: { v1: {} } }].map((x) => JSON.stringify({ ...good, ...x }))];
  for (const written of broken) {
    const root = await folder();
    await mkdir(dirname(historyFile(root, 'shop')), { recursive: true });
    await writeFile(historyFile(root, 'shop'), written);
    const github = two();
    const board = await setUp(github, { root });
    assert.equal((await board.through()).lists[0].since, '2026-03-01', written);
    assert.equal((await board.kept()).seen, 'v2');
    assert.equal(github.asked.length, 2);
  }
});

test('a disk that refuses the file does not undo what was read', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const root = await folder();
  await writeFile(join(root, 'data'), 'a file where the folder has to come');
  const board = await setUp(two(), { root });
  assert.equal((await board.through()).lists[0].since, '2026-03-01');
  assert.match(said.mock.calls[0].arguments[0], /could not keep/);
});

test('what was read for another repository meanwhile is not saved over the new one', async () => {
  const github = two();
  const real = github.readVersions;
  let release;
  github.readVersions = async (repo, account) => {
    if (repo === project.repo) await new Promise((resolve) => (release = resolve));
    return real(repo, account);
  };
  const board = await setUp(github);
  await board.look();
  await board.look({}, { ...project, repo: 'example/other' });
  // First the new repository is saved whole, and only then the old reading comes back.
  const saved = () => board.kept().then((k) => k.repo === 'example/other' && Boolean(k.texts.v1), () => false);
  while (!release || !(await saved())) await new Promise((resolve) => setImmediate(resolve));
  release();
  await board.history.settled();
  assert.equal((await board.kept()).repo, 'example/other');
});

test('no text of an older version goes to the page or a log', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const secret = 'Zebrafinch';
  const older = fileOf({ date: '2026-03-01', items: {}, lines: [itemLine('A01', `partly. \`src/${secret}.mjs\``, `${secret} name`), itemLine('A09', 'gap', `${secret} gone`)] }, `## Gaps\n- ${secret} gap. Items: A09. Follow-up: no risk yet`, `## [${secret}](${link}), edition 1\n${itemLine('B1', 'gap', secret)}`);
  const github = fakeGitHub(['v3', 'v2', 'v1'], { v3: one('2026-06-01', { A01: 'covered' }), v2: older, v1: older.replace('2026-03-01', '2026-01-01') });
  const board = await setUp(github);
  const got = await board.through();
  assert.equal(got.lists[0].state, 'changed');
  assert.doesNotMatch(JSON.stringify(got), new RegExp(secret));
  // A failure can quote what GitHub answered.
  github.down = `Unexpected token in "${secret}"`;
  github.versions = ['v4', ...github.versions];
  github.texts.v4 = one('2026-09-01', { A01: 'covered' });
  assert.doesNotMatch(JSON.stringify(await board.through()), new RegExp(secret));
  assert.equal(said.mock.callCount(), 0);
});

test('a fault of the board itself is logged by its kind only, and waits like a failure', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const github = two();
  github.readVersions = async () => ({ get versions() {
    throw new TypeError('Zebrafinch');
  } });
  const board = await setUp(github);
  assert.deepEqual((await board.through()).lists, [{ state: 'unknown', why: NOT_READ }]);
  assert.deepEqual(said.mock.calls.map((c) => c.arguments.join(' ')), ['The board could not read the older versions of shop: TypeError.']);
});

test('a version whose heading is broken is not known, and is never skipped for an older one', () => {
  const now = one('2026-05-04', { A01: 'covered' });
  const older = one('2026-01-12', { A01: 'gap' });
  const against = (broken) => trendsOf(parseBaselines(now), [versionOf(broken), versionOf(older)])[0];
  const between = one('2026-03-01', { A01: 'partly' });
  assert.equal(against(between).since, '2026-03-01');
  // Without the space it is no heading, and with other words neither: the whole list is in lines that are not understood.
  assert.equal(against(between.replace('## [', '##[')).state, 'unknown');
  assert.equal(against(between.replace('## [OWASP Top 10](https://example.org/x), edition 2025', 'Some words')).state, 'unknown');
  // Also next to a list that reads well.
  const beside = `${fileOf({ name: 'OWASP API Security Top 10', edition: '2023', date: '2026-03-01', items: { API1: 'gap' } })}\n##[OWASP Top 10](https://example.org/x), edition 2025\nCompared: 2026-03-01, by the security specialist.\n`;
  assert.equal(against(beside).state, 'unknown');
  // A file without this baseline and without such a line is only one where it was not there yet.
  assert.equal(against('# Security baselines\n\nNone.\n').since, '2026-01-12');
  assert.equal(against(fileOf({ name: 'OWASP API Security Top 10', edition: '2023', date: '2026-03-01', items: { API1: 'gap' }, lines: ['a stray line'] })).since, '2026-01-12');
});

test('a first version with none before it is kept too, so a restart asks nothing', async () => {
  const github = fakeGitHub(['v1'], { v1: one('2026-06-01', { A01: 'covered' }) });
  const board = await setUp(github);
  await board.through();
  github.asked.length = 0;
  const again = await setUp(github, { root: board.root });
  assert.equal((await again.look()).lists[0].state, 'once');
  await again.history.settled();
  assert.deepEqual(github.asked, []);
});

test('a file that was put back to an earlier text is read against what stands before it', async () => {
  const github = fakeGitHub(['v3', 'v2', 'v3', 'v1'], {
    v3: one('2026-06-01', { A01: 'covered' }), v2: one('2026-06-01', { A01: 'partly' }), v1: one('2026-03-01', { A01: 'gap' }),
  });
  const [list] = (await (await setUp(github)).through()).lists;
  assert.deepEqual([list.state, list.since], ['changed', '2026-03-01']);
});

// The same through the board's own server and the two questions to GitHub, with a stand-in as the only `gh`.

const OLDER = one('2026-01-12', { A01: 'gap' }).replace('Item A01', 'Wording of an older text');
const onFake = (more = {}) => ({ roles: ['security'], start: { baselines: one('2026-05-04', { A01: 'covered' }), baselinesBefore: [OLDER], ...more } });

test('both questions note what GitHub says is left of the limit', async (t) => {
  const fake = await fakeGh(onFake({ remaining: 100 }).start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
  });
  for (const [account, question] of [['for-the-list', (a) => readBaselineVersions('o/r', a)], ['for-the-texts', (a) => readBaselineTexts('o/r', ['old0'], a)]]) {
    assert.equal(limitLow(account), false);
    await question(account);
    assert.equal(limitLow(account), true, account);
  }
});

/** The first baseline's trend, read through the two real questions from a stand-in with these older versions. */
async function throughQuestions(t, baselinesBefore) {
  const fake = await fakeGh(onFake({ baselinesBefore }).start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
  });
  const root = await folder();
  const history = baselineHistory({ fileOf: (id) => historyFile(root, id), readVersions: readBaselineVersions, readTexts: readBaselineTexts });
  const look = () => history.look({ id: 'p', repo: 'o/r' }, { isPrivate: true, security: true, file: { version: 'b1', text: onFake().start.baselines } });
  await look();
  await history.settled();
  return (await look()).lists[0];
}

for (const [what, blob, why] of [
  ['cut off', { text: OLDER, isTruncated: true }, /too large/],
  ['too large', { text: OLDER, byteSize: 10_000_000 }, /too large/],
  ['binary', { text: OLDER, isBinary: true }, /not text/],
  ['without a text', { text: null }, /not text/],
]) {
  test(`an older text that GitHub gives as ${what} is not known`, async (t) => {
    const list = await throughQuestions(t, [blob, OLDER]);
    assert.equal(list.state, 'unknown');
    assert.match(list.why, why);
  });
}

test('with more than 50 versions and no comparison before in them, the board says how far it looks', async (t) => {
  const same = one('2026-05-04', { A01: 'covered' });
  const list = await throughQuestions(t, [...Array.from({ length: 54 }, () => same), OLDER]);
  assert.deepEqual([list.state, list.why], ['unknown', LOOKS_BACK]);
});

const questions = async (fake) => {
  const all = (await fake.calls()).map((c) => c.a.join(' '));
  return { versions: all.filter((a) => a.includes('history(first:50')).length, texts: all.filter((a) => a.includes('object(oid:')).length };
};
/** The page, once nothing is being read any more. */
async function settledPage(get) {
  for (let i = 0; i < 200; i++) {
    const page = await get();
    if (page.baselines.trends?.lists[0]?.state !== 'reading') return page;
    await sleep(25);
  }
  throw new Error('The older versions were never read.');
}
const keptIn = (dir) => readFile(historyFile(dir, 'p'), 'utf8');
/** The kept file once it holds `wanted`, or as it is after some seconds: the page has what was read before it is on disk. */
async function keptWith(dir, wanted) {
  let kept = '';
  for (let i = 0; i < 200 && !wanted.test(kept); i++) {
    if (i) await sleep(25);
    kept = await keptIn(dir).catch((e) => (e.code === 'ENOENT' ? '' : Promise.reject(e)));
  }
  return kept;
}

test('the server gives the page the trend and no text of an older version, and asks once', async (t) => {
  const { fake, dir, get } = await board(t, onFake());
  const page = await settledPage(get);
  const [list] = page.baselines.trends.lists;
  assert.equal(page.baselines.trends.version, page.baselines.version);
  assert.deepEqual([list.state, list.since, list.counts.forward], ['changed', '2026-01-12', 1]);
  assert.ok(!JSON.stringify(page).includes('Wording of an older text'));
  // Kept on this computer, so the next look and the next start ask nothing.
  assert.match(await keptWith(dir, /Wording of an older text/), /Wording of an older text/);
  await get();
  assert.deepEqual(await questions(fake), { versions: 1, texts: 1 });
});

for (const [who, more, roles] of [['a public repository', { isPrivate: false }, ['security']], ['a project without the security specialist', {}, []]]) {
  test(`for ${who} the server asks no older version and keeps none`, async (t) => {
    const { fake, dir, get } = await board(t, { ...onFake(more), roles });
    await get();
    const page = await get('?refresh=1');
    assert.equal(page.baselines.trends, undefined);
    assert.deepEqual(await questions(fake), { versions: 0, texts: 0 });
    await assert.rejects(keptIn(dir), { code: 'ENOENT' });
  });
}

test('a failure is shown as not known and asked again at Refresh', async (t) => {
  const { fake, get } = await board(t, onFake({ failing: 'history(first:50' }));
  const page = await settledPage(get);
  assert.deepEqual([page.baselines.trends.lists[0].state, page.baselines.trends.lists[0].why], ['unknown', NOT_READ]);
  await get();
  assert.equal((await questions(fake)).versions, 1);
  await fake.set({ failing: '' });
  await get('?refresh=1');
  assert.equal((await settledPage(get)).baselines.trends.lists[0].state, 'changed');
  assert.equal((await questions(fake)).versions, 2);
});

test('nothing is asked on what was saved before the board started', async (t) => {
  const first = await board(t, onFake());
  await settledPage(first.get);
  const gone = new Promise((resolve) => first.server.once('exit', resolve));
  first.server.kill();
  await gone;
  await rm(historyFile(first.dir, 'p'));
  // Saved as private; GitHub can't be asked whether it still is.
  await first.fake.set({ down: true });
  const { server, port } = await startServer({ cwd: first.dir, env: first.env });
  t.after(() => server.kill());
  const before = await questions(first.fake);
  const page = await (await fetch(`http://127.0.0.1:${port}/api/projects/p`)).json();
  assert.ok(page.baselines.text, 'the saved reading is shown');
  assert.equal(page.baselines.trends, undefined);
  assert.deepEqual(await questions(first.fake), before);
  // Gone before the test ends: `board` then removes the stand-in, and a server that still runs asks the next `gh` on PATH.
  const ended = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await ended;
});

test('the texts are asked by their ids, and one that GitHub does not have is left out', async (t) => {
  const fake = await fakeGh(onFake().start);
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = was;
    await removeTempDir(fake.bin);
  });
  assert.deepEqual(await readBaselineVersions('o/r'), { versions: ['b1', 'old0'], more: false });
  assert.deepEqual((await readBaselineTexts('o/r', ['old0', 'gone'])).map((x) => [x.oid, x.text]), [['old0', OLDER]]);
});
