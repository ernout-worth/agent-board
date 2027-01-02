import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareArgs, compareReader, readQueryArgs } from '../src/github.mjs';
import { buildBoard } from '../src/board.mjs';
import { askedEnvironments, attachCompares, builtFrom, clickThrough, comparesNeeded, environmentsOf, pairKey, releasesDocOf, releasesDocQuery, releasesOf, releasesQuery, rowsOf, withTickets, liveSaid, saysBuild, unreadItem } from '../src/releases.mjs';
import { latestHtml, releasesHtml, rowHtml, stuckReleaseHtml } from '../public/releases.js';
import { autoMergeBlocks } from '../src/actions.mjs';
import { state, viewsOf } from '../public/shared.js';
import { demoProject } from './demo.mjs';

const doc = (envs) => `# Releases\n\n## Environments\n${envs}\n\n## When we roll out\nOn Fridays.\n`;

test('the environments are the list under ## Environments: a name with or without backticks, with or without path:', () => {
  const text = doc('- `speeltuin`: where we try things\n  - path: `omgevingen/speeltuin/`\n- proefdraai: the rehearsal\n  - path: omgevingen/proefdraai\n- `kaal`: no path here\n- `leeg`:\n  - path: ``');
  assert.deepEqual(environmentsOf(text), [
    { name: 'speeltuin', what: 'where we try things', path: 'omgevingen/speeltuin/', kind: null },
    { name: 'proefdraai', what: 'the rehearsal', path: 'omgevingen/proefdraai', kind: null },
    { name: 'kaal', what: 'no path here', path: null, kind: null },
    { name: 'leeg', what: '', path: null, kind: null },
  ]);
});

const kinds = (envs) => environmentsOf(doc(envs)).map((e) => e.kind);
const under = (...lines) => `- \`a\`: x\n${lines.map((l) => `  ${l}`).join('\n')}`;

test('the line kind says production, test or sandbox, also with capitals and in backticks, before or after the path', () => {
  assert.deepEqual(['production', 'test', 'sandbox'].map((word) => kinds(under(`- kind: ${word}`))[0]), ['production', 'test', 'sandbox']);
  for (const line of ['- Kind: Production', '- kind: `production`', '- `kind: PRODUCTION`', '* KIND : production ']) assert.deepEqual(kinds(under(line)), ['production'], line);
  const after = under('- path: `p`', '- kind: test');
  const before = under('- kind: test', '- path: `p`');
  for (const envs of [after, before]) assert.deepEqual(environmentsOf(doc(envs)), [{ name: 'a', what: 'x', path: 'p', kind: 'test' }]);
  // More than one may be production, and the same line twice says the same.
  assert.deepEqual(kinds(`${under('- kind: production', '- kind: Production')}\n- b: y\n  - kind: production`), ['production', 'production']);
});

test('another word, an empty line or two lines that differ give no kind', () => {
  for (const lines of [['- kind: live'], ['- kind: production (the shop)'], ['- kind:'], ['- kind: ``'], ['- kind: production', '- kind: test'], ['- kind: test', '- kind: live'], ['- kind:', '- kind: sandbox']]) {
    assert.deepEqual(kinds(under(...lines)), [null], lines.join(' / '));
  }
});

test('a kind in a piece of code, under another heading or under another item is not read', () => {
  assert.deepEqual(kinds(under('```', '- kind: production', '```')), [null]);
  assert.deepEqual(kinds(`${under()}\n\n## Who rolls out\n  - kind: production`), [null]);
  assert.deepEqual(kinds(`${under()}\n- not an environment: \`x\`: y\n  - kind: production`)[0], null);
});

test('a kind that is commented out is not read, and one after a closed comment is', () => {
  assert.deepEqual(kinds(under('<!--', 'was:', '- kind: sandbox', '-->')), [null]);
  assert.deepEqual(kinds(under('<!-- old:', '- kind: test', '-->', '- kind: production')), ['production']);
  assert.deepEqual(kinds(under('<!-- a note -->', '- kind: test')), ['test']);
});

test('without the line the kind is null, also for an environment that is called production', () => {
  assert.deepEqual(environmentsOf(doc('- `production`: the live shop\n  - path: `p`')), [{ name: 'production', what: 'the live shop', path: 'p', kind: null }]);
});

test('the kind of an environment changes nothing in what the board merges by itself: every path holds it back', () => {
  for (const word of ['production', 'test', 'sandbox', 'other']) {
    const environments = environmentsOf(doc(under('- path: `deploy`', `- kind: ${word}`)));
    const held = (file) => autoMergeBlocks({ pr: { number: 1, state: 'OPEN', files: [file], checks: [] } }, { environments }).some((b) => b.id === 'environment');
    assert.deepEqual([held('deploy/x.yaml'), held('src/x.mjs')], [true, false], word);
  }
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
  assert.deepEqual(viewsOf('p').map(([v]) => v), ['home', 'specs', 'board', 'stories', 'team', 'plans']);
  state.data = { id: 'p', docs: [{ id: 'security', name: 'Security' }], releases: { doc: {}, environments: [] } };
  assert.deepEqual(viewsOf('p').map(([v]) => v), ['home', 'specs', 'security', 'board', 'stories', 'releases', 'team', 'plans']);
});

const ui = { ago: () => 'just now' };

test('None.: the document and one sentence, and GitHub is asked nothing more', () => {
  const found = releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc('None.')) }, 'o/r');
  assert.deepEqual(askedEnvironments(found.text), []);
  const html = releasesHtml({ repo: 'o/r' }, releasesOf({ doc: found, repo: 'o/r' }), ui);
  assert.match(html, /This project has no environment: nothing is rolled out\./);
  assert.match(html, /When we roll out/);
  assert.match(html, /not whether the rollout worked/);
});

test('a failed question shows the reason and the document, and nothing about what was merged; an environment without commits says so', () => {
  const found = releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc('- `speeltuin`: x\n  - path: `map/a/`\n- `kaal`: y')) }, 'o/r');
  const failed = releasesHtml({ repo: 'o/r' }, releasesOf({ doc: found, repo: 'o/r', error: 'GitHub could not be read: timeout' }), ui);
  assert.match(failed, /role="alert">The builds and the merged changes could not be read\. GitHub could not be read: timeout/);
  assert.doesNotMatch(failed, /Nothing has been merged/);
  assert.match(releasesHtml({ repo: 'o/r' }, releasesOf({ doc: found, repo: 'o/r' }), ui), /Nothing has been merged under <code>map\/a\/<\/code> on <code>main<\/code> yet/);
  assert.match(failed, /The document names no path for this environment/);
  assert.match(failed, /When we roll out/);
  assert.match(releasesHtml({ repo: 'o/r' }, null, ui), /This project has no document about releases\./);
});

/* ---------- which tickets went with a build ---------- */

// An invented history: commits c(n) are in order of n; a short commit is the first seven characters.
const c = (n) => `c${String(n).padStart(6, '0')}`.padEnd(40, '0');
const short = (n) => c(n).slice(0, 7);
const mergedPr = (number, n, over = {}) => ({ number, title: `PR ${number}`, url: `https://github.com/o/r/pull/${number}`, state: 'MERGED', body: '', closes: [], mergedAt: '2026-01-02T10:00:00Z', mergeCommit: { oid: c(n) }, ...over });
const built = (n) => `Puts a build in the folder.\n\nBuilt from: ${short(n)}`;
const ticketBody = (lines) => `## Done when\n- [ ] x\n${lines ? `\n## Click through\n${lines}\n` : ''}\n## Not in this ticket\n- y\n`;
const card = (number, over = {}) => ({ id: String(number), number, key: `T-${number}`, name: `Ticket ${number}`, body: ticketBody(`- check ${number}`), epic: 90, ...over });
const EPICS = [{ number: 90, key: 'T-E1', name: 'First epic' }, { number: 91, key: 'T-E2', name: 'Second epic' }];
const CARDS = [card(1), card(2, { epic: 91 }), card(3, { body: ticketBody(null) }), card(7), card(8, { epic: null, body: ticketBody(null) }), card(9)];
const commitNode = (n, pr) => ({ oid: c(n), committedDate: pr?.mergedAt ?? '2026-01-02T10:00:00Z', messageHeadline: `Commit ${n}`, associatedPullRequests: { nodes: pr ? [{ ...pr }] : [] } });
const found = (envs) => releasesDocOf({ defaultBranchRef: { name: 'main' }, releases: blob(doc(envs)) }, 'o/r');
/** The releases of one environment `speeltuin` with `nodes` (newest first), the answers of the compares by pair, and the head of the branch. */
const scene = ({ nodes, prs, compares, head = 99, cards = CARDS }) => {
  const got = new Map(Object.entries(compares).map(([k, v]) => [pairKey(...k.split('>').map((n) => (Number(n) === head ? c(head) : short(Number(n))))), v]));
  const head0 = { name: 'main', target: { oid: c(head), e0: { pageInfo: { hasNextPage: false }, nodes } } };
  const rel = attachCompares(releasesOf({ doc: found('- `speeltuin`: x\n  - path: `p/s/`'), repo: 'o/r', history: head0 }), got);
  return withTickets(rel, { cards, epics: EPICS, prs });
};
const range = (from, to, status = 'ahead') => ({ status, shas: Array.from({ length: to - from }, (_, i) => c(from + 1 + i)), total: to - from });

test('between two builds go the tickets of the pull requests whose merge commit is between them: squash and merge commit; a build is no ticket', () => {
  const prs = [
    mergedPr(70, 5, { closes: [1] }), // squash merge: one commit
    mergedPr(71, 6, { closes: [2] }), // merge commit: its branch commits 7 and 8 have no pull request of their own
    mergedPr(72, 9, { closes: [3] }),
    mergedPr(73, 11), // closes no ticket
    mergedPr(90, 50, { body: built(1) }),
    mergedPr(91, 60, { body: built(10) }),
    mergedPr(95, 12, { closes: [1] }), // after the build: not in the compare
  ];
  const rel = scene({
    nodes: [commitNode(60, prs[5]), commitNode(50, prs[4])],
    prs,
    compares: { '1>10': { status: 'ahead', shas: [c(5), c(6), c(7), c(8), c(9), c(11), c(50)], total: 7 }, '10>99': range(10, 12) },
  });
  const row = rel.environments[0].rows[0];
  assert.equal(row.kind, 'build');
  assert.deepEqual([row.counts.prs, row.counts.tickets, row.counts.lines, row.counts.commits], [4, 3, 2, 2]);
  assert.deepEqual(row.withLines.map((g) => [g.epic.name, g.tickets.map((t) => t.number)]), [['First epic', [1]], ['Second epic', [2]]]);
  assert.deepEqual(row.withoutLines.flatMap((g) => g.tickets.map((t) => [g.epic.name, t.number])), [['First epic', 3]]);
  assert.deepEqual(row.noTicket.map((p) => p.number), [73]);
  assert.equal(row.first, undefined);
  assert.equal(JSON.stringify(rel).includes(c(5)), false, 'the commits do not go to the page');
});

test('the first build has no tickets and its sentence; a build off the default branch says so', () => {
  const prs = [mergedPr(90, 50, { body: built(1) })];
  const rel = scene({ nodes: [commitNode(50, prs[0])], prs, compares: { '1>99': range(1, 3) } });
  const row = rel.environments[0].rows[0];
  assert.equal(row.first, true);
  assert.equal(row.counts, undefined);
  assert.match(releasesHtml({ id: 'p', repo: 'o/r' }, rel, ui), /The board sees no earlier build to <code>speeltuin<\/code>\./);
  assert.equal(rel.environments[0].pending.counts.prs, 0);

  const prs2 = [mergedPr(70, 5, { closes: [1] }), mergedPr(90, 50, { body: built(1) }), mergedPr(91, 60, { body: built(10) })];
  const off = scene({ nodes: [commitNode(60, prs2[2]), commitNode(50, prs2[1])], prs: prs2, compares: { '1>10': { status: 'diverged', shas: [c(5)], total: 1 }, '10>99': range(10, 10, 'identical') } });
  assert.equal(off.environments[0].rows[0].counts.tickets, 1);
  assert.match(releasesHtml({ id: 'p', repo: 'o/r' }, off, ui), /This build was not made from a commit on the default branch\./);
});

test('a change shows the ticket of its own pull request; a ticket that also changed the path says so at the build', () => {
  const prs = [
    mergedPr(70, 5, { closes: [1] }),
    mergedPr(80, 7, { closes: [7] }), // a change under the path, in the range of the build
    mergedPr(81, 14, { closes: [9] }), // a change under the path, after the build: in no build yet
    mergedPr(74, 15, { closes: [8] }),
    mergedPr(90, 50, { body: built(1) }),
    mergedPr(91, 60, { body: built(10) }),
  ];
  const rel = scene({
    nodes: [commitNode(15, prs[3]), commitNode(14, prs[2]), commitNode(60, prs[5]), commitNode(50, prs[4]), commitNode(7, prs[1])],
    prs,
    compares: { '1>10': range(1, 10), '10>99': range(10, 15) },
  });
  const [, change9, build, , change7] = rel.environments[0].rows;
  assert.deepEqual(change7.tickets.map((t) => [t.number, t.also, t.lines]), [[7, false, '- check 7']]);
  assert.deepEqual(change9.tickets.map((t) => t.number), [9]);
  const alsoAtBuild = build.withLines.flatMap((g) => g.tickets).filter((t) => t.also).map((t) => t.number);
  assert.deepEqual(alsoAtBuild, [7]);
  const pending = rel.environments[0].pending;
  assert.deepEqual([pending.counts.prs, pending.counts.tickets], [2, 2]);
  assert.deepEqual(pending.withLines.flatMap((g) => g.tickets).filter((t) => t.also).map((t) => t.number), [9]);
  const html = releasesHtml({ id: 'p', repo: 'o/r' }, rel, ui);
  assert.match(html, /Its change under <code>p\/s\/<\/code> already went with its merge\./);
  assert.match(html, /<h3>Merged, in no build yet /);
  // A change without a ticket shows its title, a commit without a pull request its own.
  assert.match(rowHtml({ id: 'p', repo: 'o/r' }, { kind: 'change', at: '2026-01-02T10:00:00Z', commit: c(1), commitUrl: '', prs: [], title: 'Direct fix', tickets: [], noTicket: [] }, { name: 'x', path: 'p/' }, ui), /Direct fix/);
});

test('Everything merged is in the latest build; without a build there is no such part', () => {
  const prs = [mergedPr(90, 50, { body: built(1) }), mergedPr(91, 60, { body: built(10) })];
  const rel = scene({ nodes: [commitNode(60, prs[1]), commitNode(50, prs[0])], prs, compares: { '1>10': range(1, 10), '10>99': range(10, 10, 'identical') } });
  assert.match(releasesHtml({ id: 'p', repo: 'o/r' }, rel, ui), /Everything that was merged is in the latest build to <code>speeltuin<\/code>\./);
  const none = scene({ nodes: [commitNode(7, mergedPr(80, 7, { closes: [7] }))], prs: [], compares: {} });
  assert.equal(none.environments[0].pending, null);
  assert.doesNotMatch(releasesHtml({ id: 'p', repo: 'o/r' }, none, ui), /Merged, in no build/);
});

test('a rolled back build names what is no longer in it, and those tickets are in no build again', () => {
  const prs = [
    mergedPr(70, 5, { closes: [1] }),
    mergedPr(72, 9, { closes: [3] }),
    mergedPr(90, 50, { body: built(1) }),
    mergedPr(91, 60, { body: built(10) }),
    mergedPr(92, 70, { body: built(4) }), // goes back to commit 4
  ];
  const rel = scene({
    nodes: [commitNode(70, prs[4]), commitNode(60, prs[3]), commitNode(50, prs[2])],
    prs,
    compares: { '1>10': range(1, 10), '10>4': { status: 'behind', shas: [], total: 0 }, '4>10': range(4, 10), '4>99': range(4, 99) },
  });
  const back = rel.environments[0].rows[0];
  assert.equal(back.status, 'behind');
  assert.deepEqual(back.lost.groups.flatMap((g) => g.tickets.map((t) => t.number)), [1, 3]);
  assert.ok(back.lost.groups.every((g) => g.tickets.every((t) => t.lines === null)));
  const html = releasesHtml({ id: 'p', repo: 'o/r' }, rel, ui);
  assert.match(html, /Rolled back to <code>c000004<\/code>/);
  assert.match(html, /No longer in it:/);
  // They are merged and in no build again: the compare of the build we went back to with the head holds them.
  assert.ok(rel.environments[0].pending.withLines.flatMap((g) => g.tickets).some((t) => t.number === 1));
});

test('a compare that fails leaves its build without tickets, with a sentence', () => {
  const prs = [mergedPr(90, 50, { body: built(1) }), mergedPr(91, 60, { body: built(10) })];
  const rel = scene({ nodes: [commitNode(60, prs[1]), commitNode(50, prs[0])], prs, compares: { '1>10': null, '10>99': null } });
  assert.equal(rel.environments[0].rows[0].failed, true);
  assert.equal(rel.environments[0].pending.failed, true);
  const html = releasesHtml({ id: 'p', repo: 'o/r' }, rel, ui);
  assert.match(html, /GitHub could not compare this build with the one before it\./);
  assert.match(html, /GitHub could not compare the latest build with the default branch\./);
});

test('the lines to click through are read up to the next heading; no heading, an empty one or one inside a code block gives none', () => {
  assert.equal(clickThrough('## Done when\n- a\n\n## Click through\n- one\n- two\n\n## Read first\n- x'), '- one\n- two');
  assert.equal(clickThrough('## click through\n- one\n### Sub\n- two'), '- one');
  assert.equal(clickThrough('## Click through\n```\n## not a heading\n```\n- after\n'), '```\n## not a heading\n```\n- after');
  assert.equal(clickThrough('## Click through\n\n## Next'), null);
  assert.equal(clickThrough('## Done when\n- a'), null);
  assert.equal(clickThrough('```\n## Click through\n- no\n```'), null);
  assert.equal(clickThrough(null), null);
  assert.equal(clickThrough('### Click through\n- no'), null);
});

test('the compares: only reads, a pair is asked once, a long compare is paged up to 1000, a failed pair is asked again', async () => {
  const args = compareArgs({ repo: 'o/r', from: 'abc1234', to: 'ABCDEF1234', page: 2 });
  assert.deepEqual(args.slice(0, 2), ['api', 'repos/o/r/compare/abc1234...ABCDEF1234?per_page=100&page=2']);
  // Nothing that makes gh write: no field, no method, no input, and nothing that is not a commit or a repository.
  assert.equal(args.some((a) => /^(-f|-F|-X|--field|--raw-field|--method|--input)$/.test(a)), false);
  assert.throws(() => compareArgs({ repo: 'o/r', from: 'abc1234; rm', to: 'abc1234' }), /Not a compare/);
  assert.throws(() => compareArgs({ repo: 'o/r/../x', from: 'abc1234', to: 'abc1234' }), /Not a compare/);
  assert.throws(() => compareArgs({ repo: 'o/r', from: 'main', to: 'abc1234' }), /Not a compare/);

  const asked = [];
  const read = compareReader(async (a) => {
    asked.push(a);
    const page = Number(/page=(\d+)/.exec(a[1])[1]);
    return JSON.stringify({ status: 'ahead', total: 1500, shas: Array.from({ length: 100 }, (_, i) => `${page}-${i}`) });
  });
  const first = await read('o/r', 'abc1234', 'def5678');
  const again = await read('O/R', 'ABC1234', 'def5678');
  assert.equal(asked.length, 10, 'ten pages of 100, then no more');
  assert.equal(first.shas.length, 1000);
  assert.equal(first.total, 1500);
  assert.equal(again, first);
  assert.ok(asked.every((a) => a[0] === 'api' && a[1].startsWith('repos/o/r/compare/abc1234...def5678?per_page=100&page=')));

  let tries = 0;
  const flaky = compareReader(async () => {
    if (++tries === 1) throw new Error('timeout');
    return JSON.stringify({ status: 'identical', total: 0, shas: [] });
  });
  await assert.rejects(flaky('o/r', 'abc1234', 'def5678'));
  assert.equal((await flaky('o/r', 'abc1234', 'def5678')).status, 'identical');
  assert.equal(tries, 2);
});

test('which compares are needed: each build with the one before, the newest with the head, and the way back for a build that went back', () => {
  const prs = [mergedPr(90, 50, { body: built(1) }), mergedPr(91, 60, { body: built(10) }), mergedPr(92, 70, { body: built(4) })];
  const rel = releasesOf({ doc: found('- `speeltuin`: x\n  - path: `p/s/`'), repo: 'o/r', history: { name: 'main', target: { oid: c(99), e0: { pageInfo: { hasNextPage: false }, nodes: [commitNode(70, prs[2]), commitNode(60, prs[1]), commitNode(50, prs[0])] } } } });
  const got = new Map();
  const first = comparesNeeded(rel, got).map(([a, b]) => `${a}>${b}`);
  assert.deepEqual(first.sort(), [`${short(1)}>${short(10)}`, `${short(10)}>${short(4)}`, `${short(4)}>${c(99)}`].sort());
  got.set(pairKey(short(10), short(4)), { status: 'behind', shas: [], total: 0 });
  for (const [a, b] of comparesNeeded(rel, got)) got.set(pairKey(a, b), { status: 'ahead', shas: [], total: 0 });
  assert.deepEqual(comparesNeeded(rel, got), []);
  assert.ok(got.has(pairKey(short(4), short(10))), 'the way back was asked too');
});

test('the demo: a build with more than a hundred pull requests reads in one screen, with the rest folded; both environments, the rollback and the sentences', () => {
  const demo = demoProject();
  const gh = demo.github();
  const board = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, sessions: [], reports: {}, security: {}, briefs: [], fixes: {}, reviewAnswers: {}, external: {} });
  const rel = withTickets(gh.releases, { cards: board.cards, epics: board.epics, prs: gh.prs });
  assert.deepEqual(rel.environments.map((e) => [e.name, e.kind]), [['speeltuin', 'sandbox'], ['proefdraai', 'test'], ['winkel', 'production']]);
  const [speeltuin, proefdraai, winkel] = rel.environments;
  assert.equal(winkel.rows[0].kind, 'build');
  const big = speeltuin.rows.find((r) => r.kind === 'build' && r.prs.length === 2);
  assert.ok(big.counts.prs > 100);
  assert.ok(big.counts.tickets > 40 && big.counts.lines > 20 && big.noTicket.length > 3 && big.counts.commits > 3);
  assert.deepEqual(big.withLines.map((g) => g.epic?.name ?? null), ['DEMO · Returns and gifts', 'DEMO · Order tools', null], 'in two epics, and a ticket without one');
  assert.ok(speeltuin.pending.counts.tickets > 0);
  assert.ok(proefdraai.rows[0].status === 'behind' && proefdraai.rows[0].lost.groups.length > 0);
  assert.equal(proefdraai.rows.find((r) => r.first).kind, 'build');

  // The rows are those of one environment at a time, so both are drawn.
  const html = ['speeltuin', 'proefdraai'].map((env) => releasesHtml({ id: 'demo', repo: 'example/demo' }, rel, { ...ui, env })).join('');
  assert.match(html, /49 tickets · 31 with steps to click through · \d{3} pull requests/);
  assert.match(html, /<h4>(?:<span class="key">[^<]+<\/span> )?DEMO · Returns and gifts<\/h4>/);
  assert.match(html, /tickets? without steps to click through/);
  assert.match(html, /pull requests? without a ticket/);
  assert.match(html, /commits? without a pull request/);
  assert.match(html, /Build of <code>[0-9a-f]{7}<\/code>/);
  assert.match(html, /in 2 steps/);
  assert.match(html, /<span class="kind">Change<\/span>/);
  assert.match(html, /Its change under <code>omgevingen\/speeltuin\/<\/code> already went with its merge\./);
  assert.match(html, /Rolled back to <code>[0-9a-f]{7}<\/code>/);
  assert.match(html, /The board sees no earlier build to <code>proefdraai<\/code>\./);
  assert.match(html, /Open the whole file/);
  // The newest build of an environment is open, the older ones are folded; every fold has an id and a summary to reach with Tab.
  const folds = [...html.matchAll(/<details[^>]*data-fold-id="releases\/speeltuin\/[^"]+"([^>]*)>/g)].map((m) => /\sopen\b/.test(m[1]));
  assert.ok(folds.length >= 3 && folds.filter(Boolean).length >= 1);
  assert.equal([...html.matchAll(/<details/g)].length, [...html.matchAll(/<\/summary>/g)].length);
  assert.equal(demo.quiet.github().releases.environments.length, 0);
  assert.doesNotMatch(html, /succeeded|deployed|running/i);
  // All words are English.
  assert.doesNotMatch(html, /samengevoegd|Wijziging|pull request zonder|Teruggedraaid|Pad:/);
});

const row = (kind, at, over = {}) => ({ kind, at, commit: 'a'.repeat(40), built: kind === 'build' ? 'b'.repeat(7) : null, prs: [], ...over });
const buildRow = (at, tickets, over = {}) => row('build', at, { status: 'ahead', counts: { prs: tickets, tickets, lines: 0, commits: 0 }, ...over });
const envOf = (name, rows, over = {}) => ({ name, what: '', path: `p/${name}/`, rows, more: false, error: null, ...over });
const relOf = (...environments) => ({ doc: { path: 'docs/releases.md' }, branch: 'main', environments, error: null });
const ago = (at) => `ago(${at.slice(0, 10)})`;
const line = (rel) => latestHtml({ id: 'demo' }, rel, { ago });
const text = (html) => html.replace(/<[^>]+>/g, '');

test('Home line: a build with tickets, and how many changes went after it', () => {
  assert.equal(text(line(relOf(envOf('speeltuin', [buildRow('2026-03-02T10:00:00Z', 5)])))), 'Latest build on speeltuin: merged ago(2026-03-02), 5 tickets');
  assert.equal(text(line(relOf(envOf('speeltuin', [buildRow('2026-03-02T10:00:00Z', 1)])))), 'Latest build on speeltuin: merged ago(2026-03-02), 1 ticket');
  const html = line(relOf(envOf('speeltuin', [row('change', '2026-03-04T10:00:00Z'), row('change', '2026-03-03T10:00:00Z'), buildRow('2026-03-02T10:00:00Z', 5), row('change', '2026-03-01T10:00:00Z')])));
  assert.equal(text(html), 'Latest build on speeltuin: merged ago(2026-03-02), 5 tickets, then 2 changes');
  assert.match(html, /<a href="#\/demo\/releases">/, 'the line is a link to the tab Releases');
  assert.match(text(line(relOf(envOf('x', [row('change', '2026-03-04T10:00:00Z'), buildRow('2026-03-02T10:00:00Z', 2)])))), /then 1 change$/);
});

test('Home line: rolled back, only changes, and a build without tickets', () => {
  assert.equal(text(line(relOf(envOf('proefdraai', [buildRow('2026-03-02T10:00:00Z', 0, { status: 'behind', counts: undefined })])))), 'Rolled back on proefdraai, ago(2026-03-02)');
  assert.equal(text(line(relOf(envOf('proefdraai', [row('change', '2026-03-02T10:00:00Z'), row('change', '2026-03-01T10:00:00Z')])))), 'Latest change on proefdraai: merged ago(2026-03-02)');
  assert.equal(text(line(relOf(envOf('proefdraai', [row('build', '2026-03-02T10:00:00Z', { first: true })])))), 'Latest build on proefdraai: merged ago(2026-03-02)');
  assert.equal(text(line(relOf(envOf('proefdraai', [row('build', '2026-03-02T10:00:00Z', { failed: true })])))), 'Latest build on proefdraai: merged ago(2026-03-02)');
});

test('Home line: the newest build over two environments counts; a build beats a newer change elsewhere', () => {
  const a = envOf('speeltuin', [buildRow('2026-03-02T10:00:00Z', 5)]);
  const b = envOf('proefdraai', [buildRow('2026-03-03T10:00:00Z', 7)]);
  assert.equal(text(line(relOf(a, b))), 'Latest build on proefdraai: merged ago(2026-03-03), 7 tickets');
  assert.equal(text(line(relOf(b, a))), 'Latest build on proefdraai: merged ago(2026-03-03), 7 tickets');
  assert.equal(text(line(relOf(a, envOf('proefdraai', [row('change', '2026-03-09T10:00:00Z')])))), 'Latest build on speeltuin: merged ago(2026-03-02), 5 tickets');
});

test('Home line: none without a document, an environment, anything under a path', () => {
  assert.equal(line(null), '');
  assert.equal(line(undefined), '');
  assert.equal(line(relOf()), '');
  assert.equal(line(relOf(envOf('a', []), envOf('b', [], { path: null }))), '');
  assert.equal(text(line({ ...relOf(envOf('a', [buildRow('2026-03-02T10:00:00Z', 5)])), error: 'GitHub said no' })), 'Releases could not be read');
  assert.equal(line(relOf(envOf('a', [buildRow('2026-03-02T10:00:00Z', 5)], { error: 'x' }))), '');
  assert.doesNotMatch(line(relOf(envOf('a', [buildRow('2026-03-02T10:00:00Z', 5)]))), /succeeded|deployed|running/i);
});

test('Home line in the demo: the shop has one, a project with no environment has none', () => {
  const demo = demoProject();
  const gh = demo.github();
  const board = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, sessions: [], reports: {}, security: {}, briefs: [], fixes: {}, reviewAnswers: {}, external: {} });
  const rel = withTickets(gh.releases, { cards: board.cards, epics: board.epics, prs: gh.prs });
  assert.match(text(line(rel)), /^Latest build on speeltuin: merged ago\(.+\), 4\d tickets?$/);
  assert.equal(line(withTickets(demo.quiet.github().releases, { cards: [], epics: [], prs: [] })), '');
});

test('the lines "reports" and "takes": capitals, backticks, before and after the path, twice and in a piece of code (AB-312)', () => {
  const of = (...lines) => {
    const [env] = environmentsOf(doc(`- \`a\`: x\n${lines.map((l) => `  ${l}`).join('\n')}`));
    return [env.reports, env.takes, env.takesNamed];
  };
  assert.deepEqual(of('- reports: deployments', '- takes: 45 minutes', '- path: `p`'), [true, 45, true]);
  assert.deepEqual(of('- path: `p`', '- `Reports`: `Deployments`', '- `TAKES`: `5 Minutes`'), [true, 5, true]);
  assert.deepEqual(of('- reports: deployments', '- reports: deployments'), [true, 30, false]);
  assert.deepEqual(of('- takes: 10 minutes', '- takes: 20 minutes'), [false, 30, false]);
  for (const value of ['0 minutes', '721 minutes', 'half an hour', '']) assert.deepEqual(of(`- takes: ${value}`), [false, 30, false], value);
  // Without a line that counts, the environment is as it was: in code, commented out, or none at all.
  for (const lines of [['- path: p'], ['```', '- reports: deployments', '```'], ['<!--', '- reports: deployments', '-->']]) assert.deepEqual(of(...lines), [undefined, undefined, undefined], lines.join(' '));
});

// The line about a release that failed or went quiet (AB-316).
const NOW = new Date(2026, 2, 5, 12).getTime();
const time = (day, h, m = 0) => new Date(2026, 2, day, h, m).toISOString();
const reportedEnv = (name, release, { kind = 'sandbox', on = true, error = null, ask = null } = {}) => ({
  name, kind, rows: [], auto: { on },
  report: { release: { quiet: false, ...release }, readAt: Date.parse(time(5, 11, 30)), error },
  ...(ask && { ask: { progress: { stage: ask } } }),
});
const failed = (at) => ({ state: 'failed', since: at, lastWord: at });
const quiet = (at) => ({ state: 'going', since: time(1, 0), lastWord: at, quiet: true });
const stuck = (...environments) => stuckReleaseHtml({ id: 'demo' }, { environments }, NOW);

test('Home: a release that failed, with the environment, since when and that the project says it', () => {
  const html = stuck(reportedEnv('sandbox', failed(time(5, 7, 4))));
  assert.equal(text(html), '<x> Release failedThe release to sandbox failed today at 07:04, the project says. The daily moment stands still.'.replace('<x>', '✕'));
  assert.match(html, /<span class="tag open">/);
  assert.match(html, /<a href="#\/demo\/releases">The release to <code>sandbox<\/code><\/a>/);
});

test('Home: a release that went quiet says since when, dashed, and never that it is there', () => {
  const html = stuck(reportedEnv('sandbox', quiet(time(5, 7, 1)), { kind: 'test' }));
  assert.equal(text(html), 'No word since 07:01The release to sandbox: whether it is there is not known. The daily moment stands still.');
  assert.match(html, /<span class="tag later">/);
  assert.match(text(stuck(reportedEnv('sandbox', quiet(time(4, 7, 1))))), /^No word since yesterday at 07:01/);
});

test('Home: with more than one, the newest and how many more', () => {
  const both = stuck(reportedEnv('a', failed(time(5, 8))), reportedEnv('b', quiet(time(5, 9))));
  assert.match(text(both), /The release to b: .* And 1 more\.$/);
  const three = stuck(reportedEnv('a', failed(time(5, 10))), reportedEnv('b', quiet(time(5, 9))), reportedEnv('c', failed(time(5, 8))));
  assert.match(text(three), /The release to a failed .* And 2 more\.$/);
});

test('Home: no line when all is well, after one that is done, or once a new one is asked', () => {
  for (const state of ['done', 'going', 'waiting', 'unknown']) assert.equal(stuck(reportedEnv('a', { state, since: time(5, 8), lastWord: time(5, 8) })), '', state);
  assert.equal(stuck({ name: 'a', kind: 'sandbox', rows: [], report: { release: null } }, { name: 'b', kind: 'test', rows: [] }), '');
  for (const ask of ['asked', 'not-begun']) assert.equal(stuck(reportedEnv('a', failed(time(5, 8)), { ask })), '', ask);
  // A withdrawn ask is no new one.
  assert.notEqual(stuck(reportedEnv('a', failed(time(5, 8)), { ask: 'withdrawn' })), '');
  assert.equal(stuckReleaseHtml({ id: 'demo' }, null, NOW), '');
});

test('Home: with the switch off nothing is said of the daily moment, and production and an unnamed kind get no line', () => {
  assert.doesNotMatch(stuck(reportedEnv('a', failed(time(5, 8)), { on: false })), /daily moment/);
  for (const kind of ['production', null]) assert.equal(stuck(reportedEnv('a', failed(time(5, 8)), { kind })), '', String(kind));
});

test('Home: when the reports could not be read, the line says what was last known and of when', () => {
  assert.match(text(stuck(reportedEnv('a', failed(time(5, 8)), { error: 'invented' }))), /GitHub could not be read now: this is what was known today at 11:30\./);
});

test('the `live` lines of the whole list together, whatever they stand under (AB-259)', () => {
  const said = (...lines) => liveSaid(`## Environments\n${lines.join('\n')}\n\n## Other\n- real users\n`);
  for (const lines of [['- The shop of today', '  - live: yes'], ['- `a`: x', '- live: yes'], ['1. `a`: x', '   - live: yes'], ['- `a`: x', '  - **live:** yes'], ['- `a`: x', 'live: yes'], ['  - live: maybe', '  - live: yes']]) assert.equal(said(...lines), 'yes', lines.join('|'));
  for (const value of ['true', 'ja', 'soon', '', 'nope', '<yes, once real users work with it>']) assert.equal(said(`  - live: ${value}`), 'unclear', value);
  for (const lines of [['  - live: no'], ['  - live: Not yet.'], ['- `a`: x'], ['```', '- live: yes', '```'], ['<!--', '- live: yes', '-->'], ['<!-- - live: yes -->'], ['- `a`: real users, live: yes']]) assert.equal(said(...lines), null, lines.join('|'));
});

test('a `live` line outside the section makes it not sure, also under a heading written differently (AB-259)', () => {
  const env = '- `a`: x\n  - path: `p`\n  - live: yes\n';
  for (const heading of ['## Environment', '## Environments:', '## **Environments**', '### Environments', ' ## Environments', '# Environments']) assert.equal(liveSaid(`${heading}\n${env}`), 'unclear', heading);
  for (const line of ['- live: yes', 'live: no', '  - live: maybe']) {
    assert.equal(liveSaid(`${line}\n## Environments\n- \`a\`: x\n`), 'unclear', line);
    assert.equal(liveSaid(`## Environments\n- \`a\`: x\n\n## Other\n${line}\n`), 'unclear', line);
  }
  for (const hidden of ['```\n- live: yes\n```', '<!--\n- live: yes\n-->', '<!-- - live: yes -->', 'Is it live: yes, it is.']) assert.equal(liveSaid(`## Other\n${hidden}\n## Environments\n- \`a\`: x\n`), null, hidden);
  // A yes inside the section still counts.
  assert.equal(liveSaid(`## Other\n- live: no\n## Environments\n- \`a\`: x\n  - live: yes\n`), 'yes');
});

test('an environment that is itself called live is no `live` line (AB-259)', () => {
  const said = (...lines) => liveSaid(`## Environments\n${lines.join('\n')}\n`);
  for (const first of ['- live: the shop', '- live: yes, our shop', '- `live`: the shop', '- Live: the shop']) {
    for (const under of ['  - path: `p`', '  - kind: production']) assert.equal(said(first, under), null, `${first} ${under}`);
    assert.equal(said(first, '  - path: `p`', '  - live: yes'), 'yes', first);
  }
  // Without a path or kind under it, it is the line itself.
  assert.equal(said('- `a`: x', '- live: yes'), 'yes');
  assert.equal(said('- live: yes', '- `a`: x', '  - path: `p`'), 'yes');
});

test('a `kind` line that gives no kind is told apart from no line (AB-259)', () => {
  const of = (line) => environmentsOf(`## Environments\n- \`a\`: x\n${line}\n`)[0].kindOdd;
  for (const line of ['  - kind: production (customers)', '  - kind: prod', '  - kind:', '  - **kind:** production', '  - kind: production\n  - kind: test']) assert.equal(of(line), true, line);
  for (const line of ['  - kind: production', '  - kind: test', '  - what kind of thing', '<!--\n  - kind: prod\n-->']) assert.equal(of(line), undefined, line);
});

test('a pull request says it is a build also where no commit can be read from it (AB-259)', () => {
  for (const body of ['Built from: abcdef0', '**Built from:** abcdef0', '- Built from: abcdef0', 'Built from: v1.2.0']) assert.equal(saysBuild(body), true, body);
  for (const body of ['This was built from abcdef0', '', null]) assert.equal(saysBuild(body), false, String(body));
});

test('the line `live` says that real users work with an environment, only with yes (AB-259)', () => {
  const live = (...lines) => environmentsOf(`## Environments\n- \`a\`: x\n  - path: \`p\`\n${lines.join('\n')}\n`)[0].live;
  for (const line of ['  - live: yes', '  - Live: YES', '  - `live`: `yes`', '  * live : yes  ', '  - live: yes, from May', '  - live: yes.', '  - live: yes (customers)', '  - live: yes <!-- since May -->', '  - live: **yes**']) assert.equal(live(line), true, line);
  for (const line of ['  - live: no', '  - live: true', '  - live: yesterday', '  - live:', 'live: yes']) assert.equal(live(line), undefined, line);
  assert.equal(live('  - live: yes', '  - live: yes'), true);
  // Lines that differ: yes counts, as it only makes the board more careful.
  assert.equal(live('  - live: no', '  - live: yes'), true);
  assert.equal(live('```', '  - live: yes', '```'), undefined);
  assert.equal(live('<!--', '  - live: yes', '-->'), undefined);
  assert.deepEqual(environmentsOf('## Environments\n- `a`: x\n  - path: `p`\n'), [{ name: 'a', what: 'x', path: 'p', kind: null }]);
});

test('an item under “Environments” that is not read as an environment is found, ordinary text is not (AB-259)', () => {
  const of = (...lines) => unreadItem(`# Releases\n\n## Environments\n${lines.join('\n')}\n\n## Who\n1. The lead.\n`);
  assert.equal(of('- `test`: x', '  - path: `t`', '2. `production`: y', '   - path: `p`'), '2. `production`: y');
  assert.equal(of('1) production'), '1) production');
  assert.equal(of('  - `production`: y', '    - path: `p`'), '- `production`: y');
  assert.equal(of('- `test`: x', '  - path: `t`', '  - `production`: y', '    - path: `p`'), '- `production`: y');
  assert.equal(of('- `test`: x', ' - production', '   - kind: production'), '- production');
  assert.equal(of('- The shop of today', '  - path: `p`'), '- The shop of today');
  assert.equal(of('- `test`: x', '### Production', '- path: `p`'), '- path: `p`');
  for (const lines of [
    ['None.'], ['- None.'], ['1. None.'], ['We roll out to one place. 1. is not a list here.'],
    ['- `test`: x', '  - path: `t`', '  - kind: test', '  - live: no', '  - reports: deployments', '  - takes: 30 minutes', '  - address: https://example.test'],
    ['- `test`: x', '  - path: `t`', '  - Notes for whoever rolls out:', '  - path: `t`', '  1. first step', '  2. second step'],
    ['- production', '* `test`: x', '+ shop: the shop'],
    ['```', '1. `production`: y', '```'], ['<!--', '1. `production`: y', '-->'], ['<!-- 1. production -->'],
    ['- `test`: x', '### Notes', '- We roll out on Fridays.', 'Text.'],
  ]) assert.equal(of(...lines), null, lines.join('|'));
  assert.equal(unreadItem(undefined), null);
  assert.deepEqual(environmentsOf('## Environments\n- `a`: x\n### More\n- `b`: y\n').map((e) => e.name), ['a']);
});
