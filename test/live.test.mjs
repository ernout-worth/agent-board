// Whether a project is live (AB-259), from what the releases document says, what was merged, and what the user said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveOf } from '../src/live.mjs';
import { releasesOf } from '../src/releases.mjs';

const SAID = '2030-01-05T12:00:00.000Z';
const doc = (list) => ({ path: 'docs/releases.md', url: '', title: 'Releases', text: `# Releases\n\n## Environments\n${list}\n` });
const env = (name, ...lines) => [`- \`${name}\`: invented`, '  - path: `deploy`', ...lines.map((l) => `  - ${l}`)].join('\n');
const pr = (at, body) => ({ ...merged(at, true), associatedPullRequests: { nodes: [{ ...merged(at, true).associatedPullRequests.nodes[0], body }] } });
const merged = (at, build) => ({ oid: String(Date.parse(at)).padStart(40, '0'), committedDate: at, associatedPullRequests: { nodes: [{ number: 1, title: 'x', url: '', body: build ? 'Built from: abcdef0' : '', mergedAt: at, mergeCommit: { oid: String(Date.parse(at)).padStart(40, '0') } }] } });
const releases = (list, commits = [], { more = false, error = null } = {}) => releasesOf({ doc: doc(list), repo: 'o/r', error, history: { name: 'main', target: { e0: { pageInfo: { hasNextPage: more }, nodes: commits } } } });
const of = (rel, notLive = SAID, more = {}) => liveOf({ releases: rel, notLive, ...more });
const LIVE = { is: 'live', why: 'document', unread: false };
const NOT = { is: 'not-live', why: null, unread: false };
const UNSURE = { is: 'unsure', why: null, unread: false };
const BUILD = { is: 'unsure', why: 'build', unread: false };
const AFTER = '2030-01-06T08:00:00Z';
const BEFORE = '2030-01-04T08:00:00Z';

test('live when the document says so, whatever the user said and whatever was merged', () => {
  const rel = releases(env('production', 'live: yes'), [merged(AFTER, true)]);
  assert.deepEqual(of(rel), LIVE);
  assert.deepEqual(of(rel, null), LIVE);
  // Also on an item that is no environment, and when the builds can't be read.
  assert.deepEqual(of(releases('- the shop of today\n  - path: `deploy`\n  - live: yes')), { ...LIVE, line: '- the shop of today' });
  assert.deepEqual(of(releases(env('production', 'live: yes'), [], { error: 'no' })), LIVE);
});

test('not live when the user said so and no build for production came since', () => {
  assert.deepEqual(of(releases(env('production'))), NOT);
  assert.deepEqual(of(releases(env('production'), [merged(BEFORE, true)])), NOT);
  assert.deepEqual(of(releases(env('production'), [merged(AFTER, false)])), NOT, 'a change without “Built from:” is no build');
  assert.deepEqual(of(releases(env('test'), [merged(AFTER, true)])), NOT);
  assert.deepEqual(of(releases(env('production'), [merged(AFTER, true)])), BUILD);
});

test('not sure for everything else, also without the document or an environment', () => {
  assert.deepEqual(liveOf(), UNSURE);
  assert.deepEqual(of(null, null), UNSURE);
  assert.deepEqual(of(releases(env('production')), null), UNSURE);
  assert.deepEqual(of(releases('None.'), null), UNSURE);
  // What the user said counts without a document too.
  assert.deepEqual(of(null), NOT);
  assert.deepEqual(of(releases('None.')), NOT);
});

test('a build counts for `kind: production` with any name, and without `kind` for the four names', () => {
  const built = (name, ...lines) => of(releases(env(name, ...lines), [merged(AFTER, true)])).is;
  for (const name of ['production', 'prod', 'productie', 'live', 'Production', 'PROD', 'Productie', 'LIVE']) assert.deepEqual(of(releases(env(name), [merged(AFTER, true)])), BUILD, name);
  assert.equal(built('shop', 'kind: production'), 'unsure');
  assert.equal(built('production', 'kind: test'), 'not-live');
  assert.equal(built('production', 'kind: sandbox'), 'not-live');
  assert.equal(built('shop'), 'not-live');
  assert.equal(built('prod-like'), 'not-live');
});

test('unread when the document or the builds of production can’t be read', () => {
  const unread = (got) => [got.is, got.unread];
  assert.deepEqual(unread(liveOf({ releasesUnread: 'no', notLive: SAID })), ['not-live', true]);
  assert.deepEqual(unread(liveOf({ releasesUnread: 'no' })), ['unsure', true]);
  assert.deepEqual(unread(of({ doc: { text: null }, environments: [] })), ['not-live', true]);
  assert.deepEqual(unread(of(releases(env('production'), [], { error: 'no' }))), ['not-live', true]);
  assert.deepEqual(unread(of(releases(env('test'), [], { error: 'no' }))), ['not-live', false]);
  // Older commits were left out, and none of those read goes back to when the user said it.
  assert.deepEqual(unread(of(releases(env('production'), [merged(AFTER, false)], { more: true }))), ['not-live', true]);
  assert.deepEqual(unread(of(releases(env('production'), [merged(AFTER, false), merged(BEFORE, false)], { more: true }))), ['not-live', false]);
  assert.deepEqual(unread(of(releases(env('test'), [merged(AFTER, false)], { more: true }))), ['not-live', false]);
});

test('a build merged with a merge commit or a rebase is never “no build”', () => {
  // The commit of the branch is older than what the user said; the pull request it came with was merged after it.
  const along = (mergedAt, body) => ({ oid: 'a'.repeat(40), committedDate: BEFORE, associatedPullRequests: { nodes: [{ number: 2, title: 'x', url: '', body, mergedAt, mergeCommit: { oid: 'b'.repeat(40) } }] } });
  assert.deepEqual(of(releases(env('production'), [along(AFTER, 'Built from: abcdef0')])), BUILD);
  assert.deepEqual(of(releases(env('production'), [along(BEFORE, 'Built from: abcdef0')])), NOT);
  assert.deepEqual(of(releases(env('production'), [along(AFTER, 'no line')])), NOT);
  assert.deepEqual(of(releases(env('test'), [along(AFTER, 'Built from: abcdef0')])), NOT);
});

test('what merging calls a build, going back calls one too', () => {
  for (const body of ['**Built from:** abcdef0', '- Built from: abcdef0', 'Built from: v1.2.0']) assert.deepEqual(of(releases(env('production'), [pr(AFTER, body)])), BUILD, body);
  assert.deepEqual(of(releases(env('production'), [pr(BEFORE, 'Built from: v1.2.0')])), NOT);
});

test('a `kind` line that can’t be read counts as production', () => {
  for (const kind of ['kind: production (customers)', 'kind: prod', 'kind: productie']) assert.deepEqual(of(releases(env('shop', kind), [merged(AFTER, true)])), BUILD, kind);
});

test('a `live` line: yes in any wording is live, no is no, anything else is not sure', () => {
  assert.deepEqual(of(releases(env('production', 'live: yes, since 3 May'))), LIVE);
  assert.deepEqual(of(releases('- the shop of today\n  - live: yes')), { ...LIVE, line: '- the shop of today' });
  assert.deepEqual(of(releases(env('production', 'live: no'))), NOT);
  const odd = { is: 'unsure', why: 'line', unread: false };
  assert.deepEqual(of(releases(env('production', 'live: true'))), odd);
  assert.deepEqual(of(releases(env('production', 'live: true')), null), odd);
});

test('an environment for production without a path is named, as the board sees no build there', () => {
  const bare = (name, ...lines) => [`- \`${name}\`: invented`, ...lines.map((l) => `  - ${l}`)].join('\n');
  assert.deepEqual(of(releases(bare('production'))), { ...NOT, blind: ['production'] });
  assert.deepEqual(of(releases(`${bare('shop', 'kind: production')}\n${bare('prod')}`), null), { ...UNSURE, blind: ['shop', 'prod'] });
  assert.deepEqual(of(releases(bare('test'))), NOT);
  assert.deepEqual(of(releases(bare('production', 'kind: sandbox'))), NOT);
  assert.deepEqual(of(releases(env('production'))), NOT);
  assert.deepEqual(of(releases(bare('production', 'live: yes'))), LIVE);
});

test('an environment the board can’t read: not sure, also after “Not yet”, and the line is named', () => {
  const numbered = '1. `production`: invented\n   - path: `deploy`';
  const indented = `${env('test', 'kind: test')}\n  - \`production\`: invented\n    - path: \`deploy\``;
  for (const [list, line] of [[numbered, '1. `production`: invented'], [indented, '- `production`: invented']]) {
    for (const said of [SAID, null]) {
      const got = of(releases(list), said);
      assert.deepEqual([got.is, got.why, got.line], ['unsure', 'item', line], list);
    }
  }
  // Where the document says live, that wins, and the line is still named.
  const both = of(releases(`${env('production', 'live: yes')}\n2. more`));
  assert.deepEqual([both.is, both.line], ['live', '2. more']);
});
