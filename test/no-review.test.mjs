// A small change without a review (D346): the list of the project, the limit, the word of the lead for one commit, the
// change as it is shown, and the column of the card. Every project and file here is invented.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autoMergeBlocks, releaseWords, unreviewedBlocks } from '../src/actions.mjs';
import { applyAutoFix } from '../src/auto-fix.mjs';
import { buildBoard } from '../src/board.mjs';
import { changeArgs, changeReader, oddModes } from '../src/github.mjs';
import { isMergingFile, MERGING_FILES } from '../src/merging-files.mjs';
import { mergedUnreviewedHtml, noReviewHeldHtml, noReviewHtml, ofCommit } from '../public/no-review.js';
import { waitNote } from '../public/waiting.js';
import { verdictOf } from '../public/review.js';
import { MAX_LINES, MAX_WHY, changePrint, factsFor, mergeWithoutReviewBlocks, noReviewBlocks, noReviewListOf, readNoReview, saveNoReview, saveUnreviewedMerge, shownChange, wordFor } from '../src/no-review.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const HEAD = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const LIST = ['README.md', 'docs/guide'];
const doc = (line) => `# How we work\n\n## This project\n\n- Language: English\n${line}\n\n## Learned\n\n- Something.\n`;
const LINE = '- No review for: `README.md` and `docs/guide/`.';
const word = (over = {}) => ({ pr: 5, headSha: HEAD, why: 'A heading.', at: '2026-01-02T00:00:00Z', ...over });

// ---------- the list ----------

test('the list is the names between backticks of one line under “This project”', () => {
  assert.deepEqual(noReviewListOf(doc(LINE)), LIST);
  assert.deepEqual(noReviewListOf(doc('- **No review for:** `README.md`, `docs/guide`')), LIST);
  assert.deepEqual(noReviewListOf(doc(LINE).replaceAll('\n', '\r\n')), LIST);
});

test('no line, or one the board can’t read, means no file', () => {
  for (const line of [
    '',
    '- No review for:',
    '- No review for: README.md',
    '- No review for: `docs/` except `docs/rules.md`',
    '- No review for: `docs/*.md`',
    '- No review for: `docs/<name>.md`',
    '- No review for: `../elsewhere`',
    '- No review for: `/README.md`',
    '- No review for: `.`',
    '- No review for: `a b`',
    '- No review for: `README.md`\n  but not its first part.',
    '- No review for: `README.md`\nbut not its first part.',
    `${LINE}\n${LINE}`,
  ]) assert.deepEqual(noReviewListOf(doc(line)), [], line);
  assert.deepEqual(noReviewListOf(`# How we work\n\n## Learned\n\n${LINE}\n`), [], 'under another heading');
  assert.deepEqual(noReviewListOf(`## This project\n\n<!--\n${LINE}\n-->\n`), [], 'in a comment');
  assert.deepEqual(noReviewListOf(`## This project\n\n\`\`\`\n${LINE}\n\`\`\`\n`), [], 'in an example');
  // Also when what follows the line in the example would not spoil it.
  assert.deepEqual(noReviewListOf(`## This project\n\n\`\`\`\n${LINE}\n\n\`\`\`\n`), [], 'in an example with a blank line');
  for (const nothing of [null, undefined, { unread: 'too large' }]) assert.deepEqual(noReviewListOf(nothing), []);
});

// ---------- the limit ----------

const ofPull = (over = {}) => pull(5, 'A-1 · A heading', { closes: [1], headSha: HEAD, files: ['README.md'], changedFiles: 1, additions: 1, deletions: 1, filesWithoutLines: false, ...over });
const WRITERS = { viewer: ofPull().author, isPrivate: false, list: [] };
const cardOf = (over = {}, card = {}) => ({ number: 1, pr: ofPull(over), ...card });
const blocks = (over, card, facts = {}) => noReviewBlocks(cardOf(over, card), { list: LIST, writers: WRITERS, ...facts }).map((b) => b.id);
const files = (...names) => ({ files: names, changedFiles: names.length });

test('a small change to a file on the list, on the user’s own small ticket, may go without a review', () => {
  assert.deepEqual(blocks(), []);
  assert.deepEqual(blocks(files('README.md', 'docs/guide/start.md', 'docs/guide/more/next.md')), []);
});

test('every changed file is on the list, and GitHub gave all of them', () => {
  assert.deepEqual(blocks(files('README.md', 'src/shop.js')), ['off-list']);
  assert.deepEqual(blocks(files('docs/guidelines.md')), ['off-list'], 'a folder is not a prefix of a name');
  assert.deepEqual(blocks(files('readme.md')), ['off-list'], 'another case is another file');
  assert.deepEqual(blocks({ filesComplete: false }), ['files']);
  assert.deepEqual(blocks({ filesComplete: undefined }), ['files']);
  assert.deepEqual(blocks({ changedFiles: 2 }), ['files']);
  assert.deepEqual(blocks(files()), ['files']);
  assert.deepEqual(blocks({}, {}, { list: [] }), ['list']);
});

test(`at most ${MAX_LINES} lines added and removed together, and no file is moved`, () => {
  assert.deepEqual(blocks({ additions: MAX_LINES - 10, deletions: 10 }), []);
  assert.deepEqual(blocks({ additions: MAX_LINES - 10, deletions: 11 }), ['lines']);
  assert.deepEqual(blocks({ additions: MAX_LINES + 1, deletions: 0 }), ['lines']);
  assert.deepEqual(blocks({ additions: undefined }), ['lines']);
  assert.deepEqual(blocks({ filesMoved: true }), ['moved']);
  assert.deepEqual(blocks({ filesMoved: undefined }), ['moved']);
});

test('never the conventions, .github/ or a file that decides about merging, also when the list names it', () => {
  const never = ['docs/conventions.md', 'Docs/Conventions.md', '.github/workflows/test.yml', 'CODEOWNERS', 'docs/CODEOWNERS', 'src/no-review.mjs', ...MERGING_FILES];
  for (const path of never) assert.deepEqual(blocks(files(path), {}, { list: [path] }), ['never'], path);
  assert.deepEqual(blocks(files('docs/conventions-for-readers.md', '.githubbed'), {}, { list: ['docs', '.githubbed'] }), [], 'just beside them');
  // In another project those paths are files like any other; the conventions and the checks never are.
  assert.deepEqual(blocks(files('src/auto.mjs'), {}, { list: ['src'], own: false }), []);
  assert.deepEqual(blocks(files('docs/conventions.md'), {}, { list: ['docs'], own: false }), ['never']);
});

test('a file that says what goes live, who approves or what steers the agents never goes, also when the list names it', () => {
  const kinds = [
    'docs/conventions.md', 'docs/releases.md', 'docs/testing.md', 'CODEOWNERS', '.github/CODEOWNERS', 'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md',
    'AGENTS.override.md', 'GEMINI.md', 'CONTRIBUTING.md', '.claude/settings.json', '.claude/skills/x/SKILL.md', '.agents/x.md', '.codex/config.toml',
    '.cursor/rules/x.mdc', '.windsurf/rules.md', '.cursorrules', '.windsurfrules', '.mcp.json', '.github/x.yml',
  ];
  for (const kind of kinds) {
    for (const path of [kind, `shop/${kind}`, kind.toUpperCase()]) assert.deepEqual(blocks(files(path), {}, { list: [path], own: false }), ['never'], path);
  }
  for (const path of ['team/roles/coder.md', 'Team/pause.md', ...MERGING_FILES, 'src/no-review.mjs', 'packages/board/SRC/Auto.mjs']) assert.deepEqual(blocks(files(path), {}, { list: [path] }), ['never'], path);
  const beside = ['docs/releases-notes.md', 'claude.mdx', 'shop/claude-shop.md', 'my.claude/x.md', 'docs/codeowners.md', 'agents/list.md', 'steam/x.md'];
  assert.deepEqual(blocks(files(...beside), {}, { list: beside }), [], 'just beside them');
  assert.deepEqual(blocks(files('team/roles/coder.md'), {}, { list: ['team'], own: false }), [], 'another project has its own team/');
});

test('a file without lines is never allowed', () => {
  assert.deepEqual(blocks({ filesWithoutLines: true }), ['no-lines']);
  assert.deepEqual(blocks({ filesWithoutLines: undefined }), ['no-lines']);
});

test('no report about an earlier commit has an important finding that is still open', () => {
  const report = (findings, headSha = NEXT) => ({ headSha, findings, wouldMerge: true });
  const important = { severity: 'important', status: 'open' };
  assert.deepEqual(blocks({}, { report: report([important]) }), ['finding']);
  assert.deepEqual(blocks({}, { report: report([{ severity: 'important' }]) }), ['finding'], 'no status is not solved');
  assert.deepEqual(blocks({}, { report: report([{ severity: 'huge' }]) }), ['finding'], 'a severity the board doesn’t know');
  assert.deepEqual(blocks({}, { report: report(undefined) }), ['finding'], 'a report the board can’t read');
  assert.deepEqual(blocks({}, { report: report([null]) }), ['finding']);
  assert.deepEqual(blocks({}, {}, { earlier: [report([]), report([important])] }), ['finding']);
  assert.deepEqual(blocks({}, { report: report([{ severity: 'important', status: 'resolved' }, { severity: 'minor', status: 'open' }, { severity: 'question', status: 'resolved' }]) }), []);
});

test('a report about the newest commit goes before the word, also past Pre-review', () => {
  assert.deepEqual(blocks({}, { reportCurrent: true, report: { headSha: HEAD, findings: [] } }), ['reviewed']);
});

const passed = [{ name: 'test', result: 'SUCCESS' }];
const merge = (over = {}, change = [changed()], facts = {}) => mergeWithoutReviewBlocks(cardOf({ checks: passed, ...over }), { change, list: LIST, writers: WRITERS, ...facts }).map((b) => b.id);

test('a merge needs a check that ran and passed, and the change shown whole', () => {
  assert.deepEqual(merge(), []);
  assert.deepEqual(merge({ checks: [...passed, { name: 'screens', result: 'SKIPPED' }] }), []);
  for (const checks of [[], undefined, [{ result: 'SKIPPED' }, { result: 'SKIPPED' }], [{ result: 'NEUTRAL' }], [{ result: 'FAILURE' }], [{ result: 'IN_PROGRESS' }]]) assert.deepEqual(merge({ checks }), ['no-check'], JSON.stringify(checks));
  assert.deepEqual(merge({}, null), ['unshown']);
  assert.deepEqual(merge({}, [changed({ patch: undefined })]), ['unshown']);
  assert.deepEqual(mergeWithoutReviewBlocks(cardOf({ checks: passed }), { list: LIST, writers: WRITERS }).map((b) => b.id), ['unshown'], 'not asked is not shown');
  assert.deepEqual(merge({}, [changed()], { list: [] }), ['list'], 'and the limit holds');
});

test('the ticket isn’t sensitive or large, and never was', () => {
  for (const flag of ['sensitive', 'prSensitive', 'large', 'prLarge']) assert.deepEqual(blocks({}, { [flag]: true }), ['flagged'], flag);
  assert.deepEqual(blocks({}, { ticketDoubts: ['unsaid'] }), ['doubt']);
  assert.deepEqual(blocks({ closes: [1, 9] }), ['doubt'], 'it closes one that has no card here');
  assert.deepEqual(blocks({ closes: [] }, { number: null }), ['no-ticket']);
  // A second ticket of the same pull request counts as much as the first.
  const one = cardOf();
  assert.deepEqual(noReviewBlocks(one, { cards: [one, { number: 2, pr: one.pr, large: true }], list: LIST, writers: WRITERS }).map((b) => b.id), ['flagged']);
  assert.deepEqual(noReviewBlocks(one, { cards: [one, { number: 2, pr: null, otherPrs: [{ number: 5 }], sensitive: true }], list: LIST, writers: WRITERS }).map((b) => b.id), ['flagged']);
});

test('a pull request with a part for the security specialist gets a review', () => {
  for (const over of [{ securityReview: true }, { securityReport: {} }, { securityUnreadable: true }, { securitySessions: [{}] }]) assert.deepEqual(blocks({}, over), ['security'], JSON.stringify(over));
});

test('the pull request is the user’s own work and open, and the board could read all it needs', () => {
  assert.deepEqual(blocks({ author: 'someone-else' }), ['writer']);
  assert.deepEqual(blocks({ author: null }), ['writer']);
  assert.deepEqual(blocks({ fromFork: null }), ['writer']);
  assert.deepEqual(blocks({ fromFork: true, headOwner: 'someone-else' }), ['writer']);
  assert.deepEqual(blocks({}, {}, { writers: null }), ['writer']);
  assert.deepEqual(blocks({ state: 'MERGED' }), ['closed']);
  assert.deepEqual(blocks({}, {}, { unread: true }), ['unread']);
});

// ---------- the word of the lead ----------

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'no-review-'));
  t.after(() => removeTempDir(root));
  return root;
}

test('the word is saved for one commit and never replaced; the newest counts', async (t) => {
  const root = await folder(t);
  await saveNoReview(root, 'demo', word());
  await saveNoReview(root, 'demo', word({ why: 'Two headings.', at: '2026-01-03T00:00:00Z' }));
  assert.deepEqual((await readdir(join(root, 'data', 'demo', 'no-review'))).sort(), [`5-${HEAD}-2.json`, `5-${HEAD}.json`]);
  const { words, notices } = await readNoReview(root, 'demo');
  assert.deepEqual(notices, []);
  assert.equal(wordFor(words, ofPull()).why, 'Two headings.');
});

test('a new commit takes the word away', async (t) => {
  const root = await folder(t);
  await saveNoReview(root, 'demo', word());
  const { words } = await readNoReview(root, 'demo');
  assert.equal(wordFor(words, ofPull({ headSha: NEXT })), null);
  assert.equal(wordFor(words, ofPull({ number: 6 })), null);
  assert.equal(wordFor(words, { number: 6, headSha: HEAD }), null);
});

test('a word needs one line that says why, and a whole commit', async (t) => {
  const root = await folder(t);
  await saveNoReview(root, 'demo', word({ why: 'x'.repeat(MAX_WHY) }));
  for (const over of [{ why: '' }, { why: '  ' }, { why: 'a\nb' }, { why: 'x'.repeat(MAX_WHY + 1) }, { headSha: 'abc123' }, { pr: '5' }]) await assert.rejects(saveNoReview(root, 'demo', word(over)), JSON.stringify(over));
});

test('a file that can’t be read counts for nothing and gets one line', async (t) => {
  const root = await folder(t);
  const dir = join(root, 'data', 'demo', 'no-review');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `5-${HEAD}.json`), '{ half');
  await writeFile(join(dir, `6-${HEAD}.json`), JSON.stringify(word({ pr: 6, why: '' })));
  const { words, notices } = await readNoReview(root, 'demo');
  assert.deepEqual(words, {});
  assert.equal(notices.length, 2);
  assert.match(notices[0], /no-review\/5-a+\.json/);
});

// ---------- the change ----------

const patch = '@@ -1 +1 @@\n-# Shop\n+# The shop';
const changed = (over = {}) => ({ path: 'README.md', status: 'modified', patch, ...over });

test('the change is shown when every file is there with all its lines', () => {
  assert.deepEqual(shownChange([changed()], ofPull()), [changed()]);
  for (const [what, got, over] of [
    ['nothing', null, {}],
    ['a file is missing', [], {}],
    ['another file', [changed({ path: 'GUIDE.md' })], {}],
    ['a file too many', [changed(), changed({ path: 'GUIDE.md' })], {}],
    ['a file too many without a changed line', [changed(), changed({ path: 'GUIDE.md', patch: '@@ -1 +1 @@\n same' })], {}],
    ['one file twice', [changed(), changed()], { ...files('README.md', 'GUIDE.md'), additions: 2, deletions: 2 }],
    ['no lines given', [changed({ patch: undefined })], {}],
    ['a moved file', [changed({ status: 'renamed' })], {}],
    ['a copied file', [changed({ status: 'copied' })], {}],
    ['fewer lines added than GitHub counts', [changed()], { additions: 2 }],
    ['fewer lines removed than GitHub counts', [changed()], { deletions: 2 }],
  ]) assert.equal(shownChange(got, ofPull(over)), null, what);
});

test('the change is asked once per commit, and a failed question again', async () => {
  const asked = [];
  let fail = true;
  const read = changeReader(async (args, account) => {
    if (args.includes('-H')) return 'diff --git a/README.md b/README.md\nindex 1..2 100644\n';
    asked.push([args[1], account]);
    if (fail) throw new Error('GitHub did not answer.');
    return JSON.stringify([changed()]);
  });
  const pr = ofPull();
  await assert.rejects(read('example/demo', pr, 'me'));
  fail = false;
  assert.deepEqual(await read('example/demo', pr, 'me'), [changed()]);
  assert.deepEqual(await read('example/demo', pr, 'me'), [changed()]);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1], [`repos/example/demo/compare/main...${HEAD}?per_page=1`, 'me']);
  await read('example/demo', ofPull({ headSha: NEXT }), 'me');
  assert.equal(asked.length, 3);
});

test('the question for a change only reads, and takes nothing but a commit', () => {
  const args = changeArgs({ repo: 'example/demo', base: 'release/1.0', head: HEAD });
  assert.deepEqual([args[0], args[2], args.length], ['api', '--jq', 4]);
  for (const over of [{ repo: 'demo' }, { base: 'a..b' }, { base: 'main?x=1' }, { head: 'main' }]) assert.throws(() => changeArgs({ repo: 'example/demo', base: 'main', head: HEAD, ...over }), JSON.stringify(over));
});

// ---------- the board ----------

const CONVENTIONS = doc(LINE);
const built = (over = {}, { pr = {}, body = '**Sensitive:** no' } = {}) =>
  buildBoard({ repo: 'example/demo', sessions: [], issues: [issue(1, 'A-1 · A heading', { body })], prs: [ofPull(pr)], reports: {}, writers: WRITERS, conventions: CONVENTIONS, noReviewWords: { 5: [word()] }, own: false, ...over }).cards.find((c) => c.pr?.number === 5);

test('with the word of the lead the card is in “Your review”, with the reason', () => {
  const card = built();
  assert.equal(card.column, 'review');
  assert.deepEqual(card.noReview, { why: 'A heading.', at: '2026-01-02T00:00:00Z' });
});

test('without a word, a list or room in the limit the card stays where it was', () => {
  for (const [what, card] of [
    ['no word', built({ noReviewWords: {} })],
    ['a new commit', built({}, { pr: { headSha: NEXT } })],
    ['no list', built({ conventions: null })],
    ['a list the board can’t read', built({ conventions: { unread: 'too large' } })],
    ['a sensitive ticket', built({}, { body: '**Sensitive:** yes, rights' })],
    ['a ticket that was sensitive', built({ memory: { 1: { sensitive: 'rights' } } })],
    ['too many lines', built({}, { pr: { additions: MAX_LINES + 1 } })],
    ['an open important finding on an earlier commit', built({ reports: { 5: { headSha: NEXT, createdAt: '2026-01-01T00:00:00Z', summary: 'S', findings: [{ severity: 'important', status: 'open', title: 'T' }] } } })],
  ]) {
    assert.equal(card.column, 'prereview', what);
    assert.equal(card.noReview, undefined, what);
  }
  assert.equal(built({}, { pr: { isDraft: true } }).column, 'building');
  assert.equal(built({ fixes: { 5: { pr: 5, headSha: HEAD, status: 'new' } } }).column, 'building');
});

test('a card without a pull request is not one that was merged without a review', () => {
  const { cards } = buildBoard({ repo: 'example/demo', sessions: [], issues: [issue(2, 'A-2 · Not started', {})], prs: [], reports: {}, writers: WRITERS });
  assert.equal(cards.find((c) => c.number === 2).mergedUnreviewed, undefined);
});

test('auto-fix leaves a conflict on a card without a review where it is', () => {
  const card = { ...built({}, { pr: { mergeable: 'CONFLICTING' } }), key: 'A-1' };
  assert.equal(card.column, 'review');
  assert.equal(applyAutoFix([card], { on: true }).size, 0);
  assert.deepEqual([card.column, card.goesBack], ['review', undefined]);
});

test('a pull request that adds its own file to the list gets nothing', () => {
  // The list is that of the main branch, and the conventions themselves never go without a review.
  const added = built({}, { pr: files('src/shop.js', 'docs/conventions.md') });
  assert.equal(added.column, 'prereview');
  assert.deepEqual(noReviewBlocks(added, { list: noReviewListOf(CONVENTIONS), writers: WRITERS }).map((b) => b.id), ['off-list', 'never']);
});

test('a report about the newest commit goes before the word', () => {
  const card = built({ reports: { 5: { headSha: HEAD, createdAt: '2026-01-01T00:00:00Z', summary: 'S', findings: [] } } });
  assert.equal(card.column, 'review');
  assert.equal(card.noReview, undefined);
});

// ---------- the button, auto-merge and the card ----------

const FACTS = { list: LIST, writers: WRITERS };
const held = (card, change = [changed()]) => unreviewedBlocks(card, { ...FACTS, change }).map((b) => b.id);

test('without a review the button still waits for a draft, a conflict, a fix and the checks', () => {
  assert.deepEqual(held(cardOf({ checks: passed })), [], 'no report is needed');
  assert.deepEqual(held(cardOf({ checks: passed, isDraft: true })), ['draft']);
  assert.deepEqual(held(cardOf({ checks: passed, mergeable: 'CONFLICTING' })), ['conflict']);
  assert.deepEqual(held(cardOf({ checks: passed }, { fix: { pr: 5 } })), ['fix']);
  assert.deepEqual(held(cardOf({ checks: [...passed, { name: 'b', result: 'FAILURE' }] })), ['checks-fail']);
  assert.deepEqual(held(cardOf({ checks: [] })), ['no-checks'], 'said once');
  assert.deepEqual(held(cardOf({ checks: [{ name: 'a', result: 'SKIPPED' }] })), ['no-check'], 'all skipped is not passed');
  assert.deepEqual(held(cardOf({ checks: passed }), null), ['unshown']);
});

test('auto-merge holds it in both positions, and says why', () => {
  for (const position of ['ordinary', 'all']) {
    const card = { ...cardOf({ checks: passed }), key: 'A-1', noReview: { why: 'A heading.' }, waitsOn: [] };
    const ids = autoMergeBlocks(card, { cards: [card], position, own: false, memory: {} }).map((b) => b.id);
    assert.ok(ids.includes('no-review'), `${position}: ${ids}`);
    assert.ok(!ids.includes('no-report') && !ids.includes('old-report'), 'the report is not what holds it');
  }
});

test('the card has no verdict, and Home does not call it reviewed', () => {
  const card = { column: 'review', noReview: { why: 'A heading.' }, report: { wouldMerge: true, findings: [] }, reportCurrent: false };
  assert.equal(verdictOf(card), null, 'never a green mark from an older report');
  assert.equal(waitNote(card), 'nobody reviewed this');
});

const shown = (change, x = {}, over = {}) => noReviewHtml({ id: '1', noReview: { why: '<b>why</b>' }, mergeBlocks: [], pr: ofPull(), ...over }, { project: 'demo', x, merged: false, change });
const button = />Merge without a review<\/button>/;

test('a diff with more than text in ordinary files is told apart', () => {
  const diff = (line) => `diff --git a/a b/a\n${line}\n@@ -1 +1 @@\n-x\n+y\n`;
  for (const line of ['index 1a..2b 100644', 'new file mode 100644', 'deleted file mode 100644']) assert.equal(oddModes(diff(line), 1), false, line);
  for (const line of ['new file mode 120000', 'index 1a..2b 120000', 'index 1a..2b 160000', 'old mode 100644', 'new mode 100755', 'new file mode 100755']) assert.equal(oddModes(diff(line), 1), true, line);
  assert.equal(oddModes(diff('index 1a..2b 100644'), 2), true, 'a file is missing in the diff');
  assert.equal(shownChange([changed({ odd: true })], ofPull()), null);
});

test('a reviewer at work, a refused report and a cut off list hold the word', () => {
  const now = Date.now();
  assert.deepEqual(blocks({}, { reviewers: [{ lastActivityAt: now, work: { userAt: now } }] }), ['reviewer']);
  assert.deepEqual(blocks({}, { reviewerWork: { state: 'working' } }), ['reviewer']);
  assert.deepEqual(blocks({}, { securityWork: { why: 'not taken' } }), ['reviewer']);
  assert.deepEqual(blocks({}, { reviewerWork: { state: 'stopped' } }), []);
  assert.deepEqual(blocks({ restComplete: false }), ['rest']);
});

test('what steers the agents needs a review, whatever the list says', () => {
  assert.ok(isMergingFile('test/no-review.test.mjs') && isMergingFile('test/no-review-board.test.mjs'), 'auto-merge holds a change to these tests');
  for (const path of ['.clinerules', 'x/.junie/a.md', '.kiro/a', '.roo/a', '.aider.conf.yml', 'QWEN.md', 'docs/SKILL.md', '.claude-plugin/a.json', 'docs/security.md', 'docs/security-baselines.md', 'docs/map.md', 'docs/map/A.md', 'docs/adr/1.md', 'public/no-review.js']) {
    assert.deepEqual(blocks(files(path), {}, { list: [path] }), ['never'], path);
  }
});

test('the reason of the lead hides nothing, and an answer about another commit is no change', () => {
  assert.match(shown({ files: null }, {}, { noReview: { why: 'a\u202eb' } }), /a‹U\+202E›b/);
  assert.match(mergedUnreviewedHtml({ mergedUnreviewed: { why: 'a\u202eb' } }), /a‹U\+202E›b/);
  assert.deepEqual(ofCommit({ headSha: NEXT, files: [] }, { headSha: HEAD }), { files: null });
});

test('odd spaces and spaces at the end are written out', () => {
  const odd = shown({ files: [{ path: 'README.md', patch: '@@ -0,0 +1 @@\n+a\u00a0b\u2800c  ' }] });
  assert.match(odd, /\+a‹U\+00A0›b‹U\+2800›c‹U\+0020›‹U\+0020›</);
});

test('characters that can’t be seen are written out', () => {
  const html = shown({ files: [{ path: 'README.md', patch: '@@ -0,0 +1 @@\n+\ta\u061cb\u00adc\u{e0041}d' }] });
  assert.match(html, /\ta‹U\+061C›b‹U\+00AD›c‹U\+E0041›d/);
});

test('the reason, the file names and the change stand on the card as text', () => {
  const html = shown({ files: [{ path: 'docs/<i>.md', patch: '@@ -1 +1 @@\n-<script>old</script>\n+new\u202e.' }] });
  assert.match(html, /Nobody reviewed this/);
  for (const raw of ['<b>why', '<i>', '<script>', '\u202e']) assert.ok(!html.includes(raw), raw);
  assert.match(html, /&lt;b&gt;why/);
  assert.match(html, /docs\/&lt;i&gt;\.md/);
  assert.match(html, /class="removed">-&lt;script&gt;/);
  assert.match(html, /class="added">\+new‹U\+202E›\./, 'a character that turns text around is written out');
  assert.match(html, button);
});

test('there is no button before the change is there, and none when it can’t be shown', () => {
  assert.doesNotMatch(shown(null), button);
  const not = shown({ files: null });
  assert.doesNotMatch(not, /<button/);
  assert.match(not, /Read it on GitHub/);
  assert.doesNotMatch(shown({ files: null }, { confirm: true }), /merge-now/);
  const blocked = shown({ files: [changed()] }, {}, { mergeBlocks: ['No check ran and passed on this commit.'] });
  assert.match(blocked, /disabled/);
  assert.match(blocked, /No check ran and passed/);
  assert.match(shown({ files: [changed()] }, { confirm: true }), /merge-now/);
  assert.doesNotMatch(shown({ files: [changed()] }, { confirm: true }, { mergeBlocks: ['Held.'] }), /merge-now/);
});

test('a merge without a review is written down, and the board shows it on the merged ticket', async (t) => {
  const root = await folder(t);
  await saveUnreviewedMerge(root, 'demo', { pr: 5, headSha: HEAD, why: 'A heading.' });
  const { merged, words, notices } = await readNoReview(root, 'demo');
  assert.deepEqual([merged[5].why, words, notices], ['A heading.', {}, []]);
  assert.equal(built({ noReviewMerged: merged }, { pr: { state: 'MERGED' } }).mergedUnreviewed.why, 'A heading.');
  assert.equal(built({ noReviewMerged: merged }, { pr: { state: 'MERGED', headSha: NEXT } }).mergedUnreviewed, undefined, 'merged at another commit, so not by this click');
});

test('what can’t be read about the reports or the past keeps a pull request out', () => {
  assert.equal(built({ noReviewUnread: true }).column, 'prereview');
  assert.equal(built({ unreadReports: { 5: 'The board can’t read it.' } }).column, 'prereview');
  assert.equal(built({ unreadReports: { 6: 'Another one.' } }).column, 'review');
  assert.equal(factsFor({ unreadReports: ['5'] }, { number: 5 }, []).unread, true);
});

test('a bundle of two tickets says under it that nobody reviewed it', async () => {
  globalThis.document ??= { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { boardViewHtml } = await import('../public/board-view.js');
  const { cards, columns } = buildBoard({ repo: 'example/demo', sessions: [], issues: [issue(1, 'A-1 · A heading', { body: '**Sensitive:** no' }), issue(2, 'A-2 · Another', { body: '**Sensitive:** no' })], prs: [ofPull({ closes: [1, 2] })], reports: {}, writers: WRITERS, conventions: CONVENTIONS, noReviewWords: { 5: [word()] }, own: false });
  const html = boardViewHtml({ id: 'demo', columns, cards, epics: [], forgotten: [] }, { project: 'demo', view: 'board' });
  assert.match(html, /class="bundle-foot[^]*?Nobody reviewed this/);
});

test('what merging releases is said in words, and that the board doesn’t know', () => {
  const env = (over) => ({ name: 'Shop', path: 'site', kind: 'production', ...over });
  const rel = (...environments) => ({ doc: { text: 'x' }, environments });
  const unknown = 'The board doesn’t know whether merging this releases something.';
  const files = ['site/a.md'];
  assert.deepEqual(releaseWords(files, rel(env())), ['Merging this puts it live on Shop.']);
  assert.deepEqual(releaseWords(files, rel(env({ kind: 'test' }))), ['Merging this releases Shop.']);
  assert.deepEqual(releaseWords(files, rel(env({ path: '.', kind: null }))), ['Merging this releases Shop.']);
  assert.deepEqual(releaseWords(files, rel(env({ path: 'app' }), env({ path: null }))), []);
  assert.deepEqual(releaseWords(files, null), [], 'a project without releases');
  assert.deepEqual(releaseWords(files, rel(env({ odd: true }))), [unknown]);
  assert.deepEqual(releaseWords(files, { ...rel(), unreadable: [env({ kind: null })] }), [unknown]);
  assert.deepEqual(releaseWords(files, { doc: { text: null }, environments: [] }), [unknown]);
  assert.deepEqual(releaseWords(files, null, 'not read'), [unknown]);
  // A line under “Environments” that is read as no environment may be one (AB-259).
  assert.deepEqual(releaseWords(files, { doc: { text: '## Environments\n\n1. the shop for real\n' }, environments: [] }), [unknown]);
  const html = shown({ files: [changed()] }, {}, { noReview: { why: 'w', releases: ['Merging this releases Shop.'] } });
  assert.ok(html.indexOf('Merging this releases Shop.') > 0 && html.indexOf('Merging this releases Shop.') < html.indexOf('id="approve"'), 'above the button');
  assert.match(shown({ files: [changed()] }, { confirm: true }, { noReview: { why: 'w', releases: ['Merging this releases Shop.'] } }), /releases Shop[^]*merge-now/);
});

test('an earlier review that is no clear yes sends it through a review, and the card says why', () => {
  const earlier = (over) => ({ 5: { headSha: NEXT, createdAt: '2026-01-01T00:00:00Z', summary: 'S', findings: [], wouldMerge: true, ...over } });
  assert.equal(built({ reports: earlier() }).column, 'review');
  for (const [over, says] of [[{ wouldMerge: false }, 'would not merge it'], [{ wouldMerge: undefined }, 'would not merge it'], [{ findings: [{ severity: 'question', status: 'open', title: 'T' }] }, 'has a question']]) {
    const card = built({ reports: earlier(over) });
    assert.deepEqual([card.column, card.noReview], ['prereview', undefined], says);
    assert.match(noReviewHeldHtml(card), new RegExp(says));
  }
  assert.equal(built({ reports: earlier({ wouldMerge: false }) }, { pr: { additions: MAX_LINES + 1 } }).noReviewHeld, undefined, 'something else holds it too');
});

test('another branch than the main one needs a review, and the branch is part of what was seen', () => {
  assert.deepEqual(blocks({ intoMain: false }), ['branch']);
  assert.notEqual(changePrint([changed()], { baseRefName: 'main' }), changePrint([changed()], { baseRefName: 'next' }));
});

test('the panel of a ticket that needs a review after all says why', async () => {
  globalThis.document ??= { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { state } = await import('../public/shared.js');
  const { ticketHtml } = await import('../public/ticket.js');
  const board = buildBoard({ repo: 'example/demo', sessions: [], issues: [issue(1, 'A-1 · A heading', { body: '**Sensitive:** no' })], prs: [ofPull()], reports: { 5: { headSha: NEXT, createdAt: '2026-01-01T00:00:00Z', summary: 'S', findings: [], wouldMerge: false } }, writers: WRITERS, conventions: CONVENTIONS, own: false });
  const data = { id: 'demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] };
  state.data = data;
  const card = board.cards[0];
  assert.match(ticketHtml(card, data, { project: 'demo', view: 'board', item: card.id }), /Needs a review: A review of an earlier commit would not merge it\./);
});

test('the card asks the change once, has no button when the asking fails, and asks again after the panel was closed', async (t) => {
  globalThis.document ??= { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { hooks } = await import('../public/shared.js');
  const { forgetMissed } = await import('../public/no-review.js');
  const real = { fetch: globalThis.fetch, render: hooks.render };
  t.after(() => { globalThis.fetch = real.fetch; hooks.render = real.render; });
  let answer = () => Promise.reject(new Error('down'));
  let asked = 0;
  globalThis.fetch = () => { asked++; return answer(); };
  hooks.render = () => {};
  const card = { id: '9', noReview: { why: 'w' }, mergeBlocks: [], pr: ofPull({ number: 9 }) };
  const draw = () => noReviewHtml(card, { project: 'asked', x: {}, merged: false });
  const settled = () => new Promise((done) => setTimeout(done, 20));
  assert.doesNotMatch(draw(), button);
  await settled();
  assert.match(draw(), /Read it on GitHub/);
  assert.doesNotMatch(draw(), button);
  assert.equal(asked, 1, 'not asked again while the panel is open');
  answer = async () => ({ ok: false });
  forgetMissed();
  draw();
  await settled();
  assert.doesNotMatch(draw(), button, 'an answer that is no yes gives no button');
  answer = async () => ({ ok: true, json: async () => ({ headSha: HEAD, files: [changed()] }) });
  forgetMissed();
  draw();
  await settled();
  assert.match(draw(), button);
  assert.equal(asked, 3);
});
