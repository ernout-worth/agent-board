// A pull request without a review on the board's own server (D346): the command of the lead, the change, the click and
// what is checked again right before the merge. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { board } from './board-on-fake.mjs';
import { checks, issue, pull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const HEAD = '5'.repeat(40);
const PATCH = '@@ -1 +1 @@\n-# Shop\n+# The shop';
const CHANGE = [{ path: 'README.md', status: 'modified', patch: PATCH }];
const CONVENTIONS = '# Conventions\n\n## This project\n\nNo review for: `README.md`\n';
const work = (more = {}) => pull(5, {
  commits: checks('SUCCESS'), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] },
  files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'README.md', changeType: 'MODIFIED', additions: 1, deletions: 1 }] }, ...more,
});
const start = (more = {}) => ({ issues: [issue(1, { body: '**Sensitive:** no' })], prs: [work()], conventions: CONVENTIONS, compare: CHANGE, ...more });

async function running(t, more) {
  const b = await board(t, { start: start(more) });
  const lead = (...args) => promisify(execFile)(process.execPath, ['team.mjs', 'no-review', 'p', ...args], { cwd: b.dir, env: b.env, timeout: 30_000 });
  await b.get();
  let shown;
  let print;
  const card = async () => (shown = (await b.get()).cards.find((c) => c.pr?.number === 5));
  const change = async () => {
    // The card is on the page when its change is asked.
    await card();
    const res = await fetch(`${b.base}/api/projects/p/prs/5/change`);
    if (!res.ok) return res.status;
    const got = await res.json();
    print = got.print;
    return got;
  };
  // As the page sends it: with what the card showed of the reports.
  const merge = async () => b.post('prs/5/merge', { headSha: HEAD, report: shown?.reportSeen, securityReport: shown?.securitySeen, change: print });
  const merges = async () => (await b.fake.calls()).filter((c) => c.a[0] === 'pr' && c.a[1] === 'merge');
  const compares = async () => (await b.fake.calls()).filter((c) => c.a[1]?.includes('/compare/main...') && c.a.includes('--jq'));
  const kept = () => readdir(join(b.dir, 'data', 'p', 'no-review')).catch(() => []);
  return { ...b, lead, card, change, merge, merges, compares, kept };
}

test('the lead says why, the change is asked when the card is opened and once, and the click merges', async (t) => {
  const b = await running(t);
  assert.equal((await b.card()).column, 'prereview');
  assert.equal(await b.change(), 404, 'without a word there is nothing to show');
  await b.lead('5', 'Only the name of the shop.');
  const card = await b.card();
  assert.deepEqual([card.column, card.noReview.why, card.mergeBlocks], ['review', 'Only the name of the shop.', []]);
  assert.equal((await b.compares()).length, 0, 'the board alone asks for no change');
  const opened = await b.change();
  assert.deepEqual(opened, { headSha: HEAD, print: opened.print, files: [{ path: 'README.md', patch: PATCH }] });
  assert.match(opened.print, /^[0-9a-f]{64}$/);
  await b.change();
  assert.equal((await b.compares()).length, 1, 'once per commit');
  assert.deepEqual(await b.merge(), { status: 200, text: JSON.stringify({ message: 'Merged without a review.' }) });
  assert.equal((await b.merges()).length, 1);
  assert.equal((await b.compares()).length, 2, 'read again right before the merge');
  assert.deepEqual((await b.kept()).filter((n) => n.startsWith('merged-')), [`merged-5-${HEAD}.json`]);
});

test('a new commit between the click and the merge takes the word away', async (t) => {
  const b = await running(t);
  await b.lead('5', 'Only the name of the shop.');
  await b.change();
  await b.fake.set({ prs: [work({ headRefOid: '7'.repeat(40) })] });
  const answer = await b.merge();
  assert.equal(answer.status, 409, answer.text);
  assert.deepEqual(await b.merges(), []);
});

for (const [what, now, says] of [
  ['the change is not the one GitHub counts any more', { compare: [{ ...CHANGE[0], patch: '@@ -1 +1 @@\n+# The shop' }] }, 'can’t show the whole change'],
  ['another line stands in the change, with as many lines', { compare: [{ ...CHANGE[0], patch: '@@ -1 +1 @@\n-# Shop\n+# Our shop' }] }, 'not the one you were looking at'],
  ['it goes into another branch', { prs: [work({ baseRefName: 'next' })] }, 'another branch than the main one'],
  ['the project took the file off its list', { conventions: '# Conventions\n' }, 'names no files'],
  ['the ticket became sensitive', { issues: [issue(1, { body: '**Sensitive:** yes, rights', updatedAt: '2026-07-01T00:00:00Z' })] }, 'sensitive or large'],
]) {
  test(`nothing merges when, by the time of the click, ${what}`, async (t) => {
    const b = await running(t);
    await b.lead('5', 'Only the name of the shop.');
    await b.change();
    await b.fake.set(now);
    const answer = await b.merge();
    assert.equal(answer.status, 409, answer.text);
    assert.ok(answer.text.includes(says), answer.text);
    assert.deepEqual(await b.merges(), []);
  });
}

test('a change that can’t be read gives no files, and no word is taken past the limit', async (t) => {
  const b = await running(t, { compare: [{ ...CHANGE[0], patch: undefined }] });
  await b.lead('5', 'Only the name of the shop.');
  const opened = await b.change();
  assert.equal(opened.files, null);
  assert.equal((await b.merge()).status, 409);
  assert.deepEqual(await b.merges(), []);

  const off = await running(t, { conventions: '# Conventions\n' });
  await assert.rejects(off.lead('5', 'Only the name of the shop.'), (e) => e.stderr.includes('names no files'));
  await assert.rejects(off.lead('5'), (e) => e.stderr.includes('Use: node team.mjs no-review'));
  await assert.rejects(off.lead('9', 'Why.'), (e) => e.stderr.includes('is not on the board'));
  assert.deepEqual(await off.kept(), []);
});

test('a word that is gone by the time of the click stops it, though the limit has nothing to say', async (t) => {
  const b = await running(t);
  await b.lead('5', 'Only the name of the shop.');
  await b.change();
  await removeTempDir(join(b.dir, 'data', 'p', 'no-review'));
  const answer = await b.merge();
  assert.equal(answer.status, 409, answer.text);
  assert.ok(answer.text.includes('no longer waits without a review'), answer.text);
  assert.deepEqual(await b.merges(), []);
});

const RELEASES = '# Releases\n\n## Environments\n\n- `Shop`: the shop\n  - path: `README.md`\n  - kind: `production`\n';
test('the card says what merging it releases', async (t) => {
  const b = await running(t, { releases: RELEASES });
  await b.lead('5', 'Only the name of the shop.');
  assert.deepEqual((await b.card()).noReview.releases, ['Merging this puts it live on Shop.']);
});

// The last guard before a merge nobody reviewed: the first answers are good, the ones right before the merge are not.
for (const [what, now, says] of [
  ['GitHub gives no change', { failing: '/compare/' }, 'did not give the change of this pull request or the list of the project'],
  ['GitHub gives no list', { failing: 'conventions' }, 'did not give the change of this pull request or the list of the project'],
  ['the change comes without its files', { compare: [] }, 'can’t show the whole change'],
  ['the answer comes without the list', { conventions: null }, 'names no files'],
]) {
  test(`nothing merges, and the user reads why, when right before the merge ${what}`, async (t) => {
    const b = await running(t);
    await b.lead('5', 'Only the name of the shop.');
    assert.deepEqual((await b.change()).files.length, 1);
    await b.fake.set(now);
    const answer = await b.merge();
    assert.equal(answer.status, 409, answer.text);
    assert.ok(answer.text.includes(says), answer.text);
    assert.deepEqual(await b.merges(), []);
  });
}

test('a changed mode or a link is not shown, and nothing merges', async (t) => {
  const diff = `diff --git a/README.md b/README.md\nold mode 100644\nnew mode 100755\n${PATCH}\n`;
  const b = await running(t, { diff });
  await b.lead('5', 'Only the name of the shop.');
  assert.equal((await b.change()).files, null);
  assert.equal((await b.merge()).status, 409);
  assert.deepEqual(await b.merges(), []);
});

test('with what was once sensitive unreadable, the page holds it back too', async (t) => {
  const b = await running(t);
  await b.lead('5', 'Only the name of the shop.');
  assert.equal((await b.card()).column, 'review');
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'sensitive.json'), '{ half');
  assert.equal((await b.card()).column, 'prereview');
});

test('the command says that a card in Building waits there', async (t) => {
  const b = await running(t);
  await mkdir(join(b.dir, 'data', 'p', 'fixes'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'fixes', '5.json'), JSON.stringify({ pr: 5, headSha: HEAD, status: 'new', requestedAt: '2026-01-01T00:00:00Z', note: 'Other words.', findings: [] }));
  assert.match((await b.lead('5', 'Only the name of the shop.')).stdout, /Its card is in Building, so it waits there\./);
});

test('the command takes no word while what the board keeps can’t be read', async (t) => {
  const b = await running(t);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'fix-5-1.json'), '{ half');
  await assert.rejects(b.lead('5', 'Only the name of the shop.'), (e) => e.stderr.includes('can’t read everything of this project'));
  assert.deepEqual(await b.kept(), []);
});

test('with what was once sensitive unreadable, a word that was given counts no more, also for `status`', async (t) => {
  const b = await running(t);
  await b.lead('5', 'Only the name of the shop.');
  const status = async () => (await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env, timeout: 30_000 })).stdout;
  assert.match(await status(), /no review: Only the name of the shop\./);
  await mkdir(join(b.dir, 'data', 'p', 'auto-merge'), { recursive: true });
  await writeFile(join(b.dir, 'data', 'p', 'auto-merge', 'sensitive.json'), '{ half');
  assert.doesNotMatch(await status(), /no review:/);
});
