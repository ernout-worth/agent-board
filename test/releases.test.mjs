import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readQueryArgs } from '../src/github.mjs';
import { askedEnvironments, builtFrom, environmentsOf, releasesDocOf, releasesDocQuery, releasesOf, releasesQuery, rowsOf } from '../src/releases.mjs';
import { releasesHtml } from '../public/releases.js';
import { state, viewsOf } from '../public/shared.js';
import { demoProject } from './demo.mjs';

const doc = (envs) => `# Releases\n\n## Environments\n${envs}\n\n## When we roll out\nOn Fridays.\n`;

test('the environments are the list under ## Environments: a name with or without backticks, with or without path:', () => {
  const text = doc('- `speeltuin`: where we try things\n  - path: `omgevingen/speeltuin/`\n- proefdraai: the rehearsal\n  - path: omgevingen/proefdraai\n- `kaal`: no path here\n- `leeg`:\n  - path: ``');
  assert.deepEqual(environmentsOf(text), [
    { name: 'speeltuin', what: 'where we try things', path: 'omgevingen/speeltuin/' },
    { name: 'proefdraai', what: 'the rehearsal', path: 'omgevingen/proefdraai' },
    { name: 'kaal', what: 'no path here', path: null },
    { name: 'leeg', what: '', path: null },
  ]);
});

test('None., no list, no such heading, or a heading followed by another heading give no environment', () => {
  assert.deepEqual(environmentsOf(doc('None.')), []);
  assert.deepEqual(environmentsOf(doc('')), []);
  assert.deepEqual(environmentsOf('# Releases\n\nNothing about environments.\n'), []);
  assert.deepEqual(environmentsOf('# R\n\n## Environments\n\n## When we roll out\n- `a`: not this\n  - path: `x`\n'), []);
  assert.deepEqual(environmentsOf(null), []);
  // A list inside a code block, or under another heading, is not the list.
  assert.deepEqual(environmentsOf('## Environments\n```\n- `a`: x\n  - path: `y`\n```\n'), []);
});

test('only environments with a path are asked about, and the question keeps their place', () => {
  const asked = askedEnvironments(doc('- `a`: x\n- `b`: y\n  - path: `p/b`\n- `c`: z\n  - path: `p/c`'));
  assert.deepEqual(asked.map((e) => [e.name, e.i]), [['b', 1], ['c', 2]]);
  const q = releasesQuery(asked);
  assert.match(q, /e1:history\(path:"p\/b",first:30\)/);
  assert.match(q, /e2:history\(path:"p\/c",first:30\)/);
  assert.doesNotMatch(q, /e0:/);
});

const pr = (n, body, oid, over = {}) => ({ number: n, title: `Title ${n}`, url: `https://github.com/o/r/pull/${n}`, body, state: 'MERGED', mergedAt: '2026-01-02T10:00:00Z', mergeCommit: { oid }, ...over });
const node = (oid, at, prs = [], headline = 'Headline') => ({ oid, committedDate: at, messageHeadline: headline, associatedPullRequests: { nodes: prs } });

test('Built from: names the commit; a pull request without it is a change', () => {
  assert.equal(builtFrom('Text\n\nBuilt from: abc1234\n'), 'abc1234');
  assert.equal(builtFrom('Built from: `ABC1234def`'), 'abc1234def');
  assert.equal(builtFrom('I Built from: abc1234 once'), null);
  assert.equal(builtFrom(null), null);
  const rows = rowsOf([node('a'.repeat(40), '2026-01-02T10:00:00Z', [pr(5, 'x\nBuilt from: 1234567', 'a'.repeat(40))]), node('b'.repeat(40), '2026-01-01T10:00:00Z', [pr(4, 'no line', 'b'.repeat(40))])], 'o/r');
  assert.deepEqual(rows.map((r) => [r.kind, r.built, r.prs.map((p) => p.number)]), [['build', '1234567', [5]], ['change', null, [4]]]);
  assert.equal(rows[0].builtUrl, 'https://github.com/o/r/commit/1234567');
  assert.equal(rows[1].commitUrl, `https://github.com/o/r/commit/${'b'.repeat(40)}`);
});

test('a commit without a pull request is a change with its own time; a pull request that did not make this commit does not count', () => {
  const rows = rowsOf([node('c'.repeat(40), '2026-01-03T08:00:00Z', [], 'Direct fix'), node('d'.repeat(40), '2026-01-02T08:00:00Z', [pr(9, 'Built from: 1234567', 'e'.repeat(40))], 'Other')], 'o/r');
  assert.deepEqual(rows.map((r) => [r.kind, r.at, r.prs.length, r.title]), [['change', '2026-01-03T08:00:00Z', 0, 'Direct fix'], ['change', '2026-01-02T08:00:00Z', 0, 'Other']]);
});

test('two builds from the same commit are one build in steps, at the time of the last; the newest is on top', () => {
  const t = (h) => `2026-01-02T${h}:00:00Z`;
  const rows = rowsOf([
    node('1'.repeat(40), t('09'), [pr(1, 'Built from: aaaaaaa', '1'.repeat(40), { mergedAt: t('09') })]),
    node('2'.repeat(40), t('12'), [pr(2, 'Built from: bbbbbbb', '2'.repeat(40), { mergedAt: t('12') })]),
    node('3'.repeat(40), t('10'), [pr(3, 'Built from: aaaaaaa', '3'.repeat(40), { mergedAt: t('10') })]),
    node('4'.repeat(40), t('11'), [pr(4, 'only a setting', '4'.repeat(40), { mergedAt: t('11') })]),
  ], 'o/r');
  assert.deepEqual(rows.map((r) => [r.kind, r.built, r.at, r.prs.map((p) => p.number)]), [
    ['build', 'bbbbbbb', t('12'), [2]],
    ['change', null, t('11'), [4]],
    ['build', 'aaaaaaa', t('10'), [3, 1]],
  ]);
});

test('only questions go to gh: a graphql query with the account of the project, never a mutation', () => {
  const args = readQueryArgs(releasesQuery(askedEnvironments(doc('- `a`: x\n  - path: `p`'))), { owner: 'o', name: 'r' });
  assert.deepEqual(args.slice(0, 3), ['api', 'graphql', '-f']);
  assert.match(args[3], /^query=query\(/);
  assert.doesNotMatch(args[3], /mutation/i);
  assert.deepEqual(args.slice(4), ['-f', 'owner=o', '-f', 'name=r']);
  assert.match(releasesDocQuery(), /docs\/releases\.md/);
  assert.throws(() => readQueryArgs('mutation { x }', {}), /Only questions/);
  // A path that holds the word is only text in a string.
  assert.doesNotThrow(() => readQueryArgs(releasesQuery([{ path: 'mutation/x', i: 0 }]), { owner: 'o', name: 'r' }));
});

const blob = (text) => ({ oid: 'abc', byteSize: text.length, isBinary: false, isTruncated: false, text });

test('without docs/releases.md there is no document and no tab', () => {
  assert.equal(releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: null }, 'o/r'), null);
  const found = releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc('None.')) }, 'o/r');
  assert.equal(found.url, 'https://github.com/o/r/blob/main/docs/releases.md');
  state.data = { id: 'p', docs: [], releases: null };
  assert.deepEqual(viewsOf('p').map(([v]) => v), ['home', 'specs', 'board', 'stories', 'designs']);
  state.data = { id: 'p', docs: [{ id: 'security', name: 'Security' }], releases: { doc: {}, environments: [] } };
  assert.deepEqual(viewsOf('p').map(([v]) => v), ['home', 'specs', 'security', 'releases', 'board', 'stories', 'designs']);
});

const ui = { ago: () => 'just now' };

test('None.: the document and one sentence, and GitHub is asked nothing more', () => {
  const found = releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc('None.')) }, 'o/r');
  assert.deepEqual(askedEnvironments(found.text), []);
  const html = releasesHtml({ repo: 'o/r' }, releasesOf({ doc: found, repo: 'o/r' }), ui);
  assert.match(html, /Dit project heeft geen omgeving: er wordt niets uitgerold\./);
  assert.match(html, /When we roll out/);
  assert.match(html, /niet of het daar al draait/);
});

test('a failed question shows the reason and the document; an environment without commits says so', () => {
  const found = releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc('- `speeltuin`: x\n  - path: `map/a/`\n- `kaal`: y')) }, 'o/r');
  const failed = releasesHtml({ repo: 'o/r' }, releasesOf({ doc: found, repo: 'o/r', error: 'GitHub could not be read: timeout' }), ui);
  assert.match(failed, /role="alert">GitHub could not be read: timeout/);
  assert.match(failed, /Er is nog niets samengevoegd onder <code>map\/a\/<\/code> op <code>main<\/code>/);
  assert.match(failed, /Het document noemt geen pad voor deze omgeving/);
  assert.match(failed, /When we roll out/);
});

test('the demo shows both environments with builds and changes, the sentence, and the document', () => {
  const demo = demoProject();
  const rel = demo.github().releases;
  assert.deepEqual(rel.environments.map((e) => e.name), ['speeltuin', 'proefdraai']);
  assert.ok(rel.environments[0].rows.some((r) => r.kind === 'build' && r.prs.length === 2));
  assert.ok(rel.environments[0].rows.some((r) => r.kind === 'change' && r.prs.length === 0));
  const html = releasesHtml({ repo: 'example/demo' }, rel, ui);
  assert.match(html, /Build van <a [^>]*><code>4444444<\/code><\/a> samengevoegd/);
  assert.match(html, /Wijziging samengevoegd/);
  assert.match(html, /in 2 stappen/);
  assert.match(html, /Open on GitHub/);
  assert.equal(demo.quiet.github().releases.environments.length, 0);
});
