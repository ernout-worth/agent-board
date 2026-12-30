import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBlocks } from '../src/actions.mjs';
import { fixWithoutCommit } from '../src/board.mjs';
import { buildBoard, checksState, externalRefs, isEpic, keysInTitle, latestChecks, matchSessions, parseDependencies, parseEpic, splitTitle } from '../src/board.mjs';
import { markdown } from '../public/markdown.js';
import { findCard } from '../src/team.mjs';
import { issue, pull, session } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const board = (over) => buildBoard({ repo: 'example/demo', issues: [], prs: [], sessions: [], reports: {}, ...over });
const column = (over) => board(over).cards[0].column;
const CLOSED = { state: 'CLOSED', closedAt: '2026-01-01T00:00:00Z' };

test('a ticket moves through the columns', () => {
  const one = issue(1, 'A-1 · Thing');
  const pr = pull(9, 'A-1 · Thing', { closes: [1] });
  const report = { headSha: pr.headSha, findings: [] };
  assert.equal(column({ issues: [{ ...one, labels: ['brief'] }] }), 'brief');
  assert.equal(column({ issues: [one] }), 'ready');
  assert.equal(column({ issues: [one], sessions: [session('x', 'A-1: Thing')] }), 'building');
  assert.equal(column({ issues: [one], prs: [{ ...pr, isDraft: true }] }), 'building');
  assert.equal(column({ issues: [one], prs: [pr] }), 'prereview');
  assert.equal(column({ issues: [one], prs: [pr], reports: { 9: report } }), 'review');
  assert.equal(column({ issues: [{ ...one, ...CLOSED }], prs: [{ ...pr, state: 'MERGED' }] }), 'done');
});

test('new commits after the report send a ticket back to pre-review', () => {
  const data = { issues: [issue(1, 'A-1 · Thing')], prs: [pull(9, 'x', { closes: [1], headSha: 'new' })], reports: { 9: { headSha: 'old' } } };
  assert.equal(column(data), 'prereview');
  assert.equal(board(data).cards[0].reportCurrent, false);
});

test('an archived session does not count as someone building', () => {
  assert.equal(column({ issues: [issue(1, 'A-1 · Thing')], sessions: [session('x', 'A-1: Thing', { isArchived: true })] }), 'ready');
});

test('a ticket waits only on dependencies that are still open', () => {
  const b = board({
    issues: [issue(1, 'A-1 · One', CLOSED), issue(2, 'A-2 · Two'), issue(3, 'A-3 · Three', { body: '**Depends on:** #1, #2, other/repo#7, other/repo#8' })],
    external: { 'other/repo#7': { title: 'Seven', state: 'CLOSED' } },
  });
  assert.deepEqual(b.cards.find((c) => c.number === 3).waitsOn.map((d) => d.ref), ['#2', 'other/repo#8']);
  assert.deepEqual(b.cards.find((c) => c.number === 2).unblocks.map((u) => u.key), ['A-3']);
});

test('a PR without an issue gets its own card, unless it was closed unmerged', () => {
  const b = board({ prs: [pull(5, 'Fix a thing'), pull(6, 'Given up', { state: 'CLOSED' })] });
  assert.deepEqual(b.cards.map((c) => [c.id, c.column]), [['pr-5', 'prereview']]);
});

test('the open PR wins from an older merged one', () => {
  const b = board({ issues: [issue(1, 'A-1 · One')], prs: [pull(8, 'old', { closes: [1], state: 'MERGED' }), pull(7, 'open', { closes: [1] })] });
  assert.equal(b.cards[0].pr.number, 7);
  assert.equal(b.cards[0].otherPrs[0].number, 8);
});

test('PW-1 does not match sessions of PW-11', () => {
  const all = [session('a', 'PW-11: Proposals', { branch: 'feature/pw-11-proposals' }), session('b', 'PW-1: Skeleton')];
  assert.deepEqual(matchSessions(all, { key: 'PW-1', number: 1, branches: [] }).map((s) => s.id), ['local_b']);
});

test('titles, dependencies and epics are read from the text', () => {
  assert.deepEqual(splitTitle('PW-9 · Visual editing: overview'), { key: 'PW-9', name: 'Visual editing: overview' });
  assert.deepEqual(splitTitle('Code view: a nonce'), { key: null, name: 'Code view: a nonce' });
  assert.deepEqual(splitTitle('PW-8 · The `paint` tool'), { key: 'PW-8', name: 'The paint tool' });
  assert.deepEqual(parseDependencies('**Depends on:** —'), []);
  assert.deepEqual(parseDependencies('**Depends on:** #1, A/B#181'), [{ repo: null, number: 1 }, { repo: 'A/B', number: 181 }]);
  const epic = '## Slice 1\n- [ ] #1 x\n- [x] A/B#2 y\n## Done when\n- [ ] It works';
  assert.deepEqual(parseEpic(epic), [{ title: 'Slice 1', refs: [{ repo: null, number: 1 }, { repo: 'A/B', number: 2 }] }]);
  assert.deepEqual(externalRefs([{ body: epic }], 'x/y').map((r) => r.number), [2]);
});

test('a PR that closes nothing belongs to the key at the start of its title', () => {
  const b = board({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two')], prs: [pull(5, 'A-1 and 2: both', { state: 'MERGED' }), pull(6, 'Follow-up for A-1', { state: 'MERGED' })] });
  assert.deepEqual(b.cards.map((c) => [c.id, c.pr?.number, Boolean(c.leftOpen)]), [['1', 5, true], ['2', 5, true], ['pr-6', 6, false]]);
});

test('an open issue with a merged PR and no session is in Building, not Ready', () => {
  const one = issue(1, 'A-1 · Thing');
  const merged = pull(9, 'A-1 · Thing', { closes: [1], state: 'MERGED' });
  const c = board({ issues: [one], prs: [merged] }).cards[0];
  assert.equal(c.column, 'building');
  assert.equal(c.leftOpen, true);
  // The issue closing is what makes it done.
  assert.equal(board({ issues: [{ ...one, ...CLOSED }], prs: [merged] }).cards[0].leftOpen, false);
  // A new open PR for the same ticket is shown, with its own review, as before.
  const next = pull(10, 'A-1 · More', { closes: [1] });
  const again = board({ issues: [one], prs: [merged, next] }).cards[0];
  assert.deepEqual([again.column, again.pr.number, again.leftOpen], ['prereview', 10, false]);
});

test('an open PR found only by the key in its title is marked as not closing its ticket', () => {
  const one = issue(1, 'A-1 · Thing');
  const by = (p) => board({ issues: [one], prs: [p] }).cards[0].wontClose;
  assert.equal(by(pull(9, 'A-1 · Thing')), true);
  assert.equal(by(pull(9, 'A-1 · Thing', { closes: [1] })), false);
  assert.equal(by(pull(9, 'A-1 · Thing', { closes: [1], state: 'MERGED' })), false);
  assert.equal(board({ issues: [one, issue(2, 'A-2 · Two')], prs: [pull(9, 'A-1 and 2 · Both', { closes: [1, 2] })] }).cards.every((x) => !x.wontClose), true);
});

test('one session can take several tickets', () => {
  const keys = (t) => [...keysInTitle(t)].join(' ');
  assert.equal(keys('UX-10 to UX-12 · Admin designs'), 'UX-10 UX-11 UX-12');
  assert.equal(keys('Runner M5 End to end: BUILD-19 and 20'), 'BUILD-19 BUILD-20');
  assert.equal(keys('Runner architect: ARCH-1, 2, 5'), 'ARCH-1 ARCH-2 ARCH-5');
  assert.equal(keys('PW-13: Preview'), 'PW-13');
  const b = board({ issues: [issue(1, 'UX-11 · Runners')], sessions: [session('x', 'UX-10 to UX-15 · Designs')] });
  assert.equal(b.cards[0].column, 'building');
});

test('epics are found by label, sub-issues or checklist, and sub-issues are not lost', () => {
  const list = '## Stories\n- [ ] #1\n- [ ] example/demo#2';
  assert.equal(isEpic(issue(8, 'ENG · Engine', { body: list })), true);
  assert.equal(isEpic(issue(8, 'ENG-1 · A ticket', { body: list })), false);
  const b = board({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two'), issue(3, 'A-3 · Three'), issue(8, 'Engine', { body: list, subIssues: [{ repo: 'example/demo', number: 2 }, { repo: 'example/demo', number: 3 }] })] });
  assert.deepEqual(b.epics[0].groups.map((g) => [g.title, g.items.map((i) => i.number)]), [['Stories', [1, 2]], ['Other sub-issues', [3]]]);
  assert.equal(b.cards.length, 3);
});

test('a ticket sits in one epic: its parent first, then the first that lists it', () => {
  const list = (n) => ({ labels: ['epic'], body: `## Stories\n- [ ] #${n}\n- [ ] #2` });
  const b = board({ issues: [issue(1, 'A-1 · One'), issue(2, 'A-2 · Two'), issue(3, 'A-3 · Three'), issue(8, 'First', list(1)), issue(9, 'Second', { ...list(1), subIssues: [{ repo: 'Example/demo', number: 1 }] })] });
  assert.deepEqual(b.cards.map((c) => [c.number, c.epic]), [[1, 9], [2, 8], [3, null]]);
});

test('checks: one failure fails, unfinished is running', () => {
  assert.equal(checksState([]), 'none');
  assert.equal(checksState([{ result: 'SUCCESS' }, { result: 'SKIPPED' }]), 'pass');
  assert.equal(checksState([{ result: 'SUCCESS' }, { result: 'IN_PROGRESS' }]), 'running');
  assert.equal(checksState([{ result: 'IN_PROGRESS' }, { result: 'FAILURE' }]), 'fail');
});

test('a cancelled run that was replaced does not count', () => {
  const run = (result, startedAt) => ({ name: 'build', source: 'ci/pull_request', result, startedAt });
  const old = run('CANCELLED', '2026-11-24T20:11:25Z');
  assert.equal(checksState(latestChecks([run('SUCCESS', '2026-11-24T20:11:28Z'), old])), 'pass');
  assert.equal(checksState(latestChecks([old, run('QUEUED', null)])), 'running');
  assert.equal(checksState(latestChecks([old])), 'fail');
});

test('text from GitHub cannot add HTML or script links', () => {
  const html = markdown('<img src=x onerror=alert(1)> [a](javascript:alert(1)) `<b>` **bold** #4 [x](https://e.com/"onx)', 'a/b');
  assert.doesNotMatch(html, /<img|<b>|href="javascript|"onx/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /href="https:\/\/github.com\/a\/b\/issues\/4"/);
});

test('a ticket made from a report has the key FB-<number>, also when the key is gone from the title', () => {
  const kept = issue(6, 'FB-6 · Dark mode', { labels: ['feedback', 'status:ticket'] });
  const bare = issue(7, 'Dark mode', { labels: ['feedback', 'status:ticket'] });
  const b = board({ issues: [kept, bare] });
  assert.deepEqual(b.cards.map((c) => c.key), ['FB-6', 'FB-7']);
  assert.equal(findCard(b.cards, 'FB-7').number, 7);
  assert.equal(findCard(b.cards, 'fb-6').number, 6);
  assert.equal(findCard(b.cards, '7').number, 7);
  assert.equal(findCard(b.cards, '#7').name, 'Dark mode');
  assert.equal(b.cards[1].column, 'ready');
});

test('a PR that names FB-<number> belongs to the ticket whose title lost its key', () => {
  const bare = issue(7, 'Dark mode', { labels: ['feedback', 'status:ticket'] });
  const b = board({ issues: [bare], prs: [pull(20, 'FB-7 · Dark mode')] });
  assert.equal(b.cards.length, 1);
  assert.equal(b.cards[0].pr?.number, 20);
});

test('a report from the app is no card, on Board or in Stories, until it is a ticket', () => {
  const report = issue(5, 'Button is cut off', { labels: ['feedback'] });
  const ticket = issue(6, 'FB-6 · Dark mode', { labels: ['feedback', 'status:ticket'] });
  const epic = issue(8, 'E · Release', { labels: ['epic'], body: '## Basics\n\n- [ ] #5\n- [ ] #6' });
  const b = board({ issues: [report, ticket, epic] });
  assert.deepEqual(b.cards.map((c) => c.number), [6]);
  assert.equal(b.cards[0].column, 'ready');
});

test('a security report sits on the card and only counts for the commit it is about', () => {
  const one = issue(1, 'A-1 · Thing');
  const pr = pull(9, 'A-1 · Thing', { closes: [1] });
  const card = (headSha) => board({ issues: [one], prs: [pr], security: { 9: { headSha, findings: [] } } }).cards[0];
  assert.equal(card(pr.headSha).securityReport.headSha, pr.headSha);
  assert.equal(card(pr.headSha).securityCurrent, true);
  assert.equal(card('old').securityCurrent, false);
  assert.equal(board({ issues: [one], prs: [pr] }).cards[0].securityReport, null);
  // It does not move the ticket: only the ordinary report does.
  assert.equal(card(pr.headSha).column, 'prereview');
});

test('a ticket is sensitive when its text says so', () => {
  const sensitive = (body) => board({ issues: [issue(1, 'A-1 · Thing', { body })] }).cards[0].sensitive;
  assert.equal(sensitive('**Depends on:** #2\n**Sensitive:** yes, login'), true);
  assert.equal(sensitive('**Sensitive:** Yes'), true);
  assert.equal(sensitive('**Sensitive:** no'), false);
  assert.equal(sensitive('Nothing about it'), false);
  assert.equal(sensitive('The word **Sensitive:** yes in the middle of a line'), false);
});

test('a session "Security review of PR #n" is no builder and no ordinary reviewer', () => {
  const pr = pull(9, 'A-1 · Thing', { closes: [1], branch: 'feature/a-1' });
  const sec = session('s', 'Security review of PR #9', { branch: 'feature/a-1' });
  const rev = session('r', 'Review of PR #9', { branch: 'feature/a-1' });
  const c = board({ issues: [issue(1, 'A-1 · Thing')], prs: [pr], sessions: [sec, rev] }).cards[0];
  assert.deepEqual(c.sessions, []);
  assert.deepEqual(c.reviewers.map((s) => s.id), ['local_r']);
  assert.deepEqual(c.securitySessions.map((s) => s.id), ['local_s']);
});

test('the reader keeps <n>-security.json apart from <n>.json, and a plan has its security.md', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { readReports } = await import('../src/local.mjs');
  const { readPlans } = await import('../src/start.mjs');
  const root = await mkdtemp(join(tmpdir(), 'board-security-'));
  try {
    const reviews = join(root, 'data', 'p', 'reviews');
    const plan = join(root, 'data', 'p', 'plans', 'one');
    await mkdir(reviews, { recursive: true });
    await mkdir(plan, { recursive: true });
    await writeFile(join(reviews, '7.json'), '{"headSha":"a","findings":[]}');
    await writeFile(join(reviews, '7-security.json'), '{"headSha":"b","findings":[]}');
    await writeFile(join(reviews, '8-security.json'), '{nope');
    await writeFile(join(plan, 'plan.md'), '# Plan');
    await writeFile(join(plan, '01-thing.md'), 'ticket');
    await writeFile(join(plan, 'security.md'), 'Fine.');
    const got = await readReports(reviews);
    assert.equal(got.reports[7].headSha, 'a');
    assert.equal(got.security[7].headSha, 'b');
    assert.deepEqual(got.unreadableReviews, {}); // a broken security report stops nothing
    assert.equal(got.notices.length, 1);
    const [p] = await readPlans(root, 'p');
    assert.equal(p.tickets, 1); // security.md is no ticket
    assert.equal(p.security, 'Fine.');
  } finally {
    await removeTempDir(root);
  }
});

/* ---------- a fix without a new commit (AB-290) ---------- */
const HEAD = 'a'.repeat(40);
const found = (severity, title, status = 'open') => ({
  severity, kind: 'docs', title, plain: 'Invented.', ifLeft: 'Invented.', why: 'Invented.', comment: 'Invented.', status,
  advice: { do: 'now', because: 'Invented.' },
});
const securityOf = (findings, createdAt = '2026-01-03T00:00:00Z', more = {}) => ({ pr: 5, headSha: HEAD, model: 'm', createdAt, summary: 'Invented.', checked: [], findings, ...more });
const reviewBy = (findings, createdAt = '2026-01-03T00:00:00Z', more = {}) => ({
  ...securityOf(findings, createdAt), conventions: 'Nothing applied.', part: 'Shop', about: ['A customer sees it.', 'This belongs to the shop.'], verdictLine: 'Invented.',
  wouldMerge: !findings.some((f) => f?.severity === 'important' && f.status !== 'resolved'), ...more,
});
const sent = (more = {}) => ({
  pr: 5, headSha: HEAD, requestedAt: '2026-01-01T00:00:00Z', status: 'sent', sentAt: '2026-01-02T00:00:00Z', note: '',
  findings: [found('important', 'The text is wrong')], answers: [], ...more,
});
const solved = () => found('important', 'The text is wrong', 'resolved');
const SECURITY_ASKED = { findings: [], securityFindings: [found('minor', 'The text names too much')] };
const safe = () => found('minor', 'The text names too much', 'resolved');
/** The card of one ticket after that request, with the reports as they are now. */
function after({ fix = sent(), report = reviewBy([solved()]), security = null, state = 'OPEN', ...more } = {}) {
  const prs = [pull(5, 'A-1 · One', { closes: [1], headSha: HEAD, state })];
  return board({ issues: [issue(1, 'A-1 · One')], prs, fixes: { 5: fix }, reports: report ? { 5: report } : {}, security: security ? { 5: security } : {}, ...more }).cards[0];
}
const held = (card) => mergeBlocks(card.pr, card.report, card.fix).includes('A fix was asked for on this commit.');
const isDone = (card) => !card.fix && Boolean(card.fixDone) && !held(card);

test('a newer report on the same commit with the asked finding resolved brings the card to "Your review"', () => {
  const card = after();
  assert.equal(card.column, 'review');
  assert.deepEqual([card.fix, card.fixDone, card.fixStillOpen, held(card)], [null, sent(), undefined, false]);
  // A pull request without a ticket goes the same way.
  const loose = board({ prs: [pull(5, 'No ticket', { headSha: HEAD })], fixes: { 5: sent() }, reports: { 5: reviewBy([solved()]) } }).cards[0];
  assert.deepEqual([loose.column, loose.fix], ['review', null]);
  // After the merge it is still what it was.
  assert.ok(after({ state: 'MERGED' }).fixDone);
});

test('it goes to pre-review when another report is still awaited', () => {
  const card = after({ securityRole: true, issues: [issue(1, 'A-1 · One', { body: '**Sensitive:** yes' })] });
  assert.equal(card.column, 'prereview');
  assert.ok(isDone(card));
});

test('in doubt the request is not done: the card stays in Building and the merge stays off', () => {
  // Complete, or the report counts as broken and the answer is never looked at.
  const question = () => ({ ...found('question', 'How long?'), kind: 'choice', options: [{ text: 'A week', then: 'It stays.', asks: 'nothing', advice: true }, { text: 'A month', then: 'The coder changes it.', asks: 'fix' }] });
  const answered = { findings: [], answers: [{ question: 'How long?', answer: 'A week' }] };
  for (const [name, over] of [
    ['not sent yet', { fix: sent({ status: 'new' }) }],
    ['sent at a time that can’t be read', { fix: sent({ sentAt: 'soon' }) }],
    ['a report from before the sending', { report: reviewBy([solved()], '2026-01-01T12:00:00Z') }],
    ['a report from the moment of sending', { report: reviewBy([solved()], '2026-01-02T00:00:00Z') }],
    ['the report’s date can’t be read', { report: reviewBy([solved()], 'today') }],
    ['the asked finding still open', { report: reviewBy([found('important', 'The text is wrong')]) }],
    ['the asked finding is not there any more', { report: reviewBy([found('minor', 'Another name', 'resolved')]) }],
    ['one of two with that title is open', { fix: sent({ findings: [found('minor', 'Twice')] }), report: reviewBy([found('minor', 'Twice', 'resolved'), found('minor', 'Twice')]) }],
    ['an important finding open', { report: reviewBy([solved(), found('important', 'New and grave')]) }],
    ['a conflict was asked', { fix: sent({ conflict: { base: 'main' } }) }],
    ['the user wrote their own note', { fix: sent({ note: 'Also rename it' }) }],
    ['nothing but a note was asked', { fix: sent({ findings: [] }) }],
    ['the request has no list of findings', { fix: { ...sent(), ...SECURITY_ASKED, findings: undefined }, security: securityOf([safe()]) }],
    ['the request’s security list is no list', { fix: sent({ securityFindings: {} }) }],
    ['the request’s answers are no list', { fix: sent({ answers: {} }) }],
    ['solved, but the question that was answered too is open', { fix: sent({ answers: answered.answers }), report: reviewBy([solved(), question()]) }],
    ['the report is broken', { report: reviewBy([solved()], undefined, { summary: '' }) }],
    ['a finding in the report is none', { report: reviewBy([solved(), null], undefined, { wouldMerge: true }) }],
    ['there is no report', { report: null }],
    ['a report of an older commit', { report: reviewBy([solved()], undefined, { headSha: 'b'.repeat(40) }) }],
    ['the question that was answered is open', { fix: sent(answered), report: reviewBy([question()]) }],
    ['the security report was not written again', { fix: sent(SECURITY_ASKED), security: securityOf([safe()], '2026-01-01T12:00:00Z') }],
    ['the security report is missing', { fix: sent(SECURITY_ASKED) }],
    ['the asked security finding still open', { fix: sent(SECURITY_ASKED), security: securityOf([found('minor', 'The text names too much')]) }],
    ['the reviewer’s report is gone, asked by security', { fix: sent(SECURITY_ASKED), security: securityOf([safe()]), report: null }],
    ['only the security report is newer', { fix: sent({ securityFindings: SECURITY_ASKED.securityFindings }), report: reviewBy([solved()], '2026-01-01T12:00:00Z'), security: securityOf([safe()]) }],
    ['only the reviewer’s report is newer', { fix: sent({ securityFindings: SECURITY_ASKED.securityFindings }), security: securityOf([safe()], '2026-01-01T12:00:00Z') }],
    ['a security report that is broken, not asked', { security: securityOf([], undefined, { summary: '' }) }],
    ['a security report without a list of findings, not asked', { security: securityOf('none') }],
    ['a security report that can’t be read', { unreadableSecurity: ['5'] }],
    ['an important finding of security, of an older commit', { security: securityOf([found('important', 'Grave')], undefined, { headSha: 'b'.repeat(40) }) }],
  ]) {
    const card = after(over);
    assert.equal(card.column, 'building', name);
    assert.ok(card.fix && !card.fixDone, name);
    assert.ok(held(card), name);
  }
});

test('what the newer reports have solved of both does end the request', () => {
  const both = sent({ securityFindings: SECURITY_ASKED.securityFindings });
  assert.ok(isDone(after({ fix: both, security: securityOf([safe()]) })));
  // Asked by security only: the reviewer's report does not have to be newer.
  assert.ok(isDone(after({ fix: sent(SECURITY_ASKED), security: securityOf([safe()]), report: reviewBy([], '2026-01-01T00:00:00Z') })));
  // An answer: the reviewer set the question to resolved.
  assert.ok(isDone(after({ fix: sent({ findings: [], answers: [{ question: 'How long?', answer: 'A week' }] }), report: reviewBy([{ ...found('question', 'How long?', 'resolved'), kind: 'choice' }]) })));
});

test('the card counts the asked points a newer report does not call solved', () => {
  const two = sent({ findings: [found('minor', 'One'), found('minor', 'Two')], securityFindings: SECURITY_ASKED.securityFindings });
  const open = (over) => after({ fix: two, ...over }).fixStillOpen;
  assert.equal(open({ report: reviewBy([found('minor', 'One', 'resolved'), found('minor', 'Two')]), security: securityOf([found('minor', 'The text names too much')]) }), 2);
  // A report that is not newer says nothing yet.
  assert.equal(open({ report: reviewBy([found('minor', 'One'), found('minor', 'Two')], '2026-01-01T12:00:00Z'), security: securityOf([found('minor', 'The text names too much')]) }), 1);
  assert.equal(open({ report: reviewBy([found('minor', 'One', 'resolved'), found('minor', 'Two', 'resolved')]), security: securityOf([safe()]) }), undefined);
});

test('a report of a shape the check does not expect is not one to end a request on, and does not stop the board', () => {
  const report = reviewBy([solved()], { toString: 1, valueOf: 1 });
  assert.equal(fixWithoutCommit(sent(), { pr: pull(5, 'x', { headSha: HEAD }), report }).done, false);
});
