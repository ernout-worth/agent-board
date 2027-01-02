import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixInstructions, fixRequest, mergeBlocks, squashMessage, mergedInstructions, seenName, unseenMerges, autoMergeBlocks, mergeRecord, reviewedInstructions } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { mergeArgs } from '../src/github.mjs';
import { releasesOf } from '../src/releases.mjs';
import { issue, pull, session } from './demo.mjs';

const pr = (over) => pull(5, 'A-1 · One', { closes: [1], ...over });
const report = { headSha: 'a'.repeat(40), findings: [{ severity: 'important', title: 'T', plain: 'P', comment: 'C', file: 'a.ts', line: 3, status: 'open' }, { title: 'Old', status: 'resolved' }] };
const run = (result) => ({ name: 'build', result });

test('the reviewer’s verdict holds nothing back', () => {
  assert.deepEqual(mergeBlocks(pr(), { ...report, wouldMerge: false }), mergeBlocks(pr(), { ...report, wouldMerge: true }));
  assert.deepEqual(mergeBlocks(pr(), { ...report, wouldMerge: false }), []);
});

test('a PR merges only when it is reviewed, green and without conflict', () => {
  assert.deepEqual(mergeBlocks(pr(), report), []);
  for (const [over, rep] of [
    [{ checks: [run('FAILURE')] }, report],
    [{ checks: [run('IN_PROGRESS')] }, report],
    [{ checks: [] }, report],
    [{ isDraft: true }, report],
    [{ state: 'MERGED' }, report],
    [{ mergeable: 'CONFLICTING' }, report],
    [{ headSha: 'b'.repeat(40) }, report],
    [{}, null],
  ]) assert.equal(mergeBlocks(pr(over), rep).length, 1, JSON.stringify(over));
});

test('the merge is tied to the reviewed commit and never forces', () => {
  const args = mergeArgs({ repo: 'example/demo', number: 5, headSha: 'abc', subject: 'S', body: '' });
  assert.equal(args[args.indexOf('--match-head-commit') + 1], 'abc');
  assert.ok(!args.includes('--admin') && !args.includes('--auto'));
});

test('the merged commit keeps the text and drops an AI co-author', () => {
  const one = squashMessage(pr(), ['A-1: one\n\nWhat changed.\n\nDrafted with AI assistance (Claude).\n\nCo-Authored-By: Claude <noreply@anthropic.com>']);
  assert.deepEqual(one, { subject: 'A-1 · One (#5)', body: 'What changed.\n\nDrafted with AI assistance (Claude).' });
  const two = squashMessage(pr(), ['First', 'Second\n\nCo-authored-by: A Person <a@example.org>']);
  assert.equal(two.body, '* First\n\n* Second\n\nCo-authored-by: A Person <a@example.org>');
});

test('a fix request holds the ticked findings and refuses an odd choice', () => {
  const ask = (over) => fixRequest({ pr: pr(), report, picked: [0], note: '', ...over });
  assert.deepEqual(ask().findings.map((f) => f.title), ['T']);
  assert.equal(ask({ picked: [], note: ' Rename it ' }).note, 'Rename it');
  for (const over of [{ picked: [] }, { picked: [1] }, { picked: [9] }, { picked: ['0'] }, { picked: null }, { pr: pr({ headSha: 'b'.repeat(40) }) }]) assert.throws(() => ask(over));
});

test('a fix goes to the open session, and the ticket is building until a new commit', () => {
  const fix = fixRequest({ pr: pr(), report, picked: [0], note: 'N' });
  const board = (over, sessions) => buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr(over)], sessions, reports: { 5: report }, fixes: { 5: fix } }).cards[0];
  const card = board({}, [session('x', 'A-1: One')]);
  assert.equal(card.column, 'building');
  assert.equal(board({ headSha: 'b'.repeat(40) }, []).column, 'prereview');
  const go = (c) => fixInstructions({ project: { id: 'demo' }, card: c, fix, boardDir: 'C:/board' });
  assert.equal(go(card).to, 'local_x');
  assert.match(go(card).message, /a\.ts:3/);
  assert.equal(go(board({}, [session('x', 'A-1: One', { isArchived: true })])).to, null);
});

test('a security report with an important finding changes nothing about merging', () => {
  const security = { headSha: report.headSha, findings: [{ severity: 'important', title: 'S', plain: 'P', status: 'open' }] };
  const card = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr()], sessions: [], reports: { 5: report }, security: { 5: security } }).cards[0];
  assert.deepEqual(mergeBlocks(card.pr, card.report), []);
  assert.equal(card.report.findings.length, 2);
});

// ---- findings of the security report (AB-32) ----
const sec = { headSha: report.headSha, findings: [{ severity: 'important', title: 'S1', plain: 'SP', comment: 'SC', file: 's.ts', line: 9, status: 'open' }, { severity: 'minor', title: 'S2', plain: 'SP2', comment: 'SC2', status: 'open' }, { severity: 'question', title: 'S3', plain: 'SP3', status: 'resolved' }] };

test('a fix request takes findings from the security report, kept apart from the reviewer’s', () => {
  const ask = (over) => fixRequest({ pr: pr(), report, picked: [0], pickedSecurity: [1, 0], securityReport: sec, note: '', ...over });
  const fix = ask();
  assert.deepEqual(fix.findings.map((f) => f.title), ['T']);
  assert.deepEqual(fix.securityFindings.map((f) => f.title), ['S2', 'S1']);
  // Number 0 of the security report is not number 0 of the reviewer's report.
  assert.deepEqual(ask({ picked: [], pickedSecurity: [0] }).securityFindings.map((f) => f.title), ['S1']);
  // Without a security choice the request looks as it did.
  assert.equal('securityFindings' in ask({ pickedSecurity: [] }), false);
  assert.equal('securityFindings' in ask({ pickedSecurity: undefined, securityReport: null }), false);
  for (const over of [{ pickedSecurity: [3] }, { pickedSecurity: [2] }, { pickedSecurity: [-1] }, { pickedSecurity: ['0'] }, { pickedSecurity: 0 }, { securityReport: null }]) assert.throws(() => ask(over), /not valid/, JSON.stringify(over));
  assert.throws(() => ask({ securityReport: { ...sec, headSha: 'b'.repeat(40) } }), /security report is about an older commit/);
  // An old security report is fine as long as none of its findings is chosen.
  assert.equal(ask({ pickedSecurity: [], securityReport: { ...sec, headSha: 'b'.repeat(40) } }).findings.length, 1);
});

test('only security findings, with no reviewer finding and no text, is a valid request', () => {
  const only = fixRequest({ pr: pr(), report, picked: [], pickedSecurity: [0], securityReport: sec, note: '' });
  assert.equal(only.findings.length, 0);
  assert.equal(only.securityFindings.length, 1);
  assert.throws(() => fixRequest({ pr: pr(), report, picked: [], pickedSecurity: [], securityReport: sec, note: '' }), /Tick a finding or write what should change\./);
  assert.throws(() => fixRequest({ pr: pr(), report, picked: [], note: '' }), /Tick a finding or write what should change\./);
});

test('the message to the coder says which finding comes from the security report', () => {
  const go = (fix) => fixInstructions({ project: { id: 'demo' }, card: { key: 'A-1', sessions: [], pr: { url: 'https://example.org/pr/5' } }, fix, boardDir: 'C:/board' }).message;
  const both = go(fixRequest({ pr: pr(), report, picked: [0], pickedSecurity: [0], securityReport: sec, note: '' }));
  assert.match(both, /1\. T \(important\)\n/);
  assert.match(both, /2\. S1 \(important\), from the security report\n/);
  assert.match(both, /s\.ts:9/);
  assert.doesNotMatch(go(fixRequest({ pr: pr(), report, picked: [0], note: '' })), /security/i);
  // A request saved before this existed has no security list and reads as before.
  assert.match(go({ pr: 5, headSha: 'a', findings: [report.findings[0]], answers: [] }), /1\. T \(important\)\n/);
});

/* What the lead hears of auto-merge (D79). */

const attempt = (pr, over = {}) => ({ pr, headSha: String(pr).repeat(40).slice(0, 40), ticket: 'A-1', at: '2026-07-01T10:00:00Z', result: 'merged', doneAt: '2026-07-01T10:01:00Z', ...over });

test('a merge by the board is told to the lead, with and without a ticket for a minor finding', () => {
  const project = { id: 'demo' };
  const sha = '5'.repeat(40);
  const told = mergedInstructions({ project, merge: attempt(5) });
  const sentences = `The board merged PR #5 (A-1) by itself at 2026-07-01T10:01:00Z, at commit ${sha}. Do what you do after a merge: step 8 in lead.md. Its open minor findings stay with the ticket for the look-back.`;
  assert.deepEqual(told, { kind: 'auto-merged', project: 'demo', pr: 5, ticket: 'A-1', commit: sha, time: '2026-07-01T10:01:00Z', message: sentences, after: `node team.mjs merged-seen demo 5 ${sha}` });
  assert.equal(mergedInstructions({ project, merge: attempt(5), records: [{ ticket: 12 }, { ticket: 12 }] }).message, `${sentences} Ticket #12 waited on this one and can start now.`);
  assert.equal(mergedInstructions({ project, merge: attempt(5), records: [{ ticket: 12 }, { ticket: 13 }] }).message, `${sentences} Tickets #12 and #13 waited on this one and can start now.`);
  // A pull request without a ticket names none.
  assert.match(mergedInstructions({ project, merge: attempt(5, { ticket: null }) }).message, /^The board merged PR #5 by itself at /);
});

test('a merge the board did not do is told with its reason, on one line, and is no go', () => {
  const said = (result, reason) => mergedInstructions({ project: { id: 'demo' }, merge: attempt(5, { result, reason, doneAt: undefined }), records: [{ ticket: 12 }] }).message;
  assert.equal(said('refused', 'Required review is missing.\n  Ask for one.'), 'The board tried to merge PR #5 and did not: Required review is missing. Ask for one. Tell the user in one line. This is not a go to merge.');
  assert.equal(said('interrupted', 'The board stopped while merging. Merge it yourself.'), 'The board tried to merge PR #5 and did not: The board stopped while merging. Merge it yourself. Tell the user in one line. This is not a go to merge.');
  assert.equal(said('refused', undefined), 'The board tried to merge PR #5 and did not: GitHub gave no reason. Tell the user in one line. This is not a go to merge.');
});

test('the lead hears an attempt that ended and was not seen, the oldest first', () => {
  const merges = {
    5: [attempt(5, { at: '2026-07-01T12:00:00Z' })],
    6: [attempt(6, { at: '2026-07-01T09:00:00Z', result: 'refused' })],
    7: [attempt(7, { result: 'merging' })],
    8: [attempt(8)],
  };
  assert.deepEqual(unseenMerges(merges, new Set([seenName(8, attempt(8).headSha)])).map((m) => m.pr), [6, 5]);
});

/* ---------- the three positions and the rules for merging (AB-258) ---------- */
const ticket = (number, over = {}) => ({ number, key: `A-${number}`, name: `Ticket ${number}`, body: '', pr: { number: 5 }, ...over });
const open = (over = {}) => pull(5, 'A-1 · One', { closes: [1], mergeable: 'MERGEABLE', intoMain: true, mergeQueue: false, filesComplete: true, restComplete: true, files: ['src/a.js'], checks: [run('SUCCESS')], ...over });
const reviewed = { headSha: report.headSha, wouldMerge: true, findings: [] };
const card = (over = {}, pr = {}) => ticket(1, { pr: open(pr), report: reviewed, reviewers: [], securitySessions: [], reportProof: {}, ...over });
const given = { position: 'all', rulesSeen: [], own: false, specialist: false };
const security = (findings = []) => ({ pr: 5, headSha: report.headSha, model: 'x', summary: 'S', createdAt: '2026-07-01T10:00:00Z', checked: [], findings });
const ids = (c, over = {}) => autoMergeBlocks(c, { ...given, cards: [c], ...over }).map((b) => b.id);
const MINE = 'It changes the rules for merging. That always waits for you.';

test('only a sensitive and a large ticket differ between the positions', () => {
  const clean = card();
  assert.deepEqual(ids(clean), ids(clean, { position: 'ordinary' }));
  for (const [c, more] of [[card({ sensitive: true }), ['sensitive']], [card({ prSensitive: true }), ['sensitive']], [card(), ['sensitive', { sensitiveSeen: [1] }]], [card({ large: true }), ['large']], [card({ prLarge: true }), ['large']], [card(), ['large', { largeSeen: [1] }]]]) {
    const [id, over = {}] = more;
    assert.deepEqual(ids(c, { ...over, position: 'ordinary' }), [...ids(clean), id]);
    assert.deepEqual(ids(c, over), ids(clean));
    // Without a position, or with another word, it holds as on the narrow one, and says it can't decide.
    for (const position of [undefined, 'wide']) assert.deepEqual(ids(c, { ...over, position }), [...ids(clean), id, 'unread']);
  }
});

test('every other reason holds in both positions', () => {
  const cases = {
    draft: [card({}, { isDraft: true })], 'checks-fail': [card({}, { checks: [run('FAILURE')] })], verdict: [card({ report: { ...reviewed, wouldMerge: false } })],
    important: [card({ report: { ...reviewed, findings: report.findings } })], question: [card({ report: { ...reviewed, findings: [{ severity: 'question' }] } })],
    'sensitive-unsaid': [card({ ticketDoubts: ['unsaid'] })], title: [card({ ticketDoubts: ['title'] })], 'ticket-unknown': [card({ ticketDoubts: ['unknown'] })],
    build: [card({}, { body: 'Built from: abc' })], checks: [card({}, { files: ['.github/workflows/test.yml'] })],
    environment: [card(), { environments: [{ name: 'production', path: 'src' }] }], paused: [card(), { pause: { paused: true } }], unread: [card(), { unread: true }],
    'no-report': [card({ report: null })], 'old-report': [card({ report: { ...reviewed, headSha: 'f'.repeat(40) } })], 'checks-running': [card({}, { checks: [run('IN_PROGRESS')] })],
    'no-checks': [card({}, { checks: [] })], 'checks-skipped': [card({}, { checks: [run('SKIPPED')] })], conflict: [card({}, { mergeable: 'CONFLICTING' })], fix: [card({ fix: { kind: 'fix' } })],
    queue: [card({}, { mergeQueue: true })], branch: [card({}, { intoMain: false })], 'conflict-unknown': [card({}, { mergeable: 'UNKNOWN' })], 'no-verdict': [card({ report: { ...reviewed, wouldMerge: undefined } })],
    'security-report': [card({ securityReview: true })], 'security-important': [card({ securityReport: security(report.findings.filter((f) => f.severity === 'important')) })],
    'security-question': [card({ securityReport: security([{ severity: 'question' }]) })], reviewer: [card({ reportProof: null })], 'security-writer': [card({ securityReport: security() })],
    'reviewer-busy': [card({ reviewers: [{ work: { turnEdgeAt: null, userAt: Date.now() } }] }), { now: Date.now() }], 'security-busy': [card({ securitySessions: [{ work: { turnEdgeAt: null, userAt: Date.now() } }] }), { now: Date.now() }],
    'not-taken': [card({ reviewerWork: { why: 'refused' } })], 'no-ticket': [card({ number: null }, { closes: [] })], 'goes-back': [card(), { goesBack: true }],
    withdrawn: [card(), { attempts: [{ headSha: report.headSha, withdrawn: true }] }], reviewed: [card({ fix: { kind: 'reviewed' } })], waits: [card({ waitsOn: [{ key: 'A-9' }] })],
    advised: [card(), { round: true }], 'ticket-closed': [card({ closedOpenPr: true })], closes: [card({ wontClose: true })], files: [card({}, { filesComplete: false })],
    tried: [card(), { tried: { at: '2026-07-01T10:00:00Z', result: 'refused' } }], again: [card(), { again: 'Not now.' }], 'main-running': [card(), { main: { id: 'main-running', text: 'The checks on main are still running.' } }],
    order: [card({ orderHold: 'It waits for the pull request before it.' })],
  };
  for (const [id, [c, over = {}]] of Object.entries(cases)) for (const position of ['ordinary', 'all']) assert.ok(ids(c, { ...over, position }).includes(id), `${id} on ${position}`);
});

test('a change to the rules for merging waits for the user in both positions', () => {
  const body = '**Sensitive:** yes, it changes the rules for\tmerging.';
  const bundle = [card(), ticket(2, { body })];
  const cases = [
    [card({ body })], [card({ body: '- **Large:** yes: the *Rules for merging*' })], [card({ body: '**Sensitive:** yes, sign-in\n**Sensitive:** yes, rules for merging' })],
    [card({ body: '**Sensitive:** yes, it is about the rules for\nmerging.' })], [card({ body: '**Sensitive:** yes, sign-in.\nIt also changes the\n- rules for merging' })],
    [card({ body: '**Sensitive:**\nyes, the rules for merging' })], [card({ body: '**Sensitive:** no. It does change the rules for merging' })],
    [card({ sensitiveWhy: 'the rules for merging' })], [card({ largeWhy: 'the rules for merging' })], [card(), { rulesSeen: [1] }], [bundle[0], { cards: bundle }],
    [card({}, { files: ['docs/CODEOWNERS'] })], [card({}, { files: ['codeowners'] })],
    ...['src/actions.mjs', './src/auto.mjs', 'src/found-reports.mjs', 'team/rules.md'].map((f) => [card({}, { files: [f] }), { own: true }]),
  ];
  for (const [c, over = {}] of cases) {
    for (const position of ['ordinary', 'all']) assert.equal(autoMergeBlocks(c, { ...given, cards: [c], ...over, position }).find((b) => b.id === 'rules')?.text, MINE, JSON.stringify([c.body, c.pr.files, over]));
  }
  for (const c of [card({ body: '**Sensitive:** yes, sign-in\n\nAbout the rules for merging.' }), card({ body: '**Sensitive:** no\n**Depends on:** the rules for merging' }), card({ body: '**Sensitive:** no\n## The rules for merging' }), card({ body: 'About the rules for merging.\n<!--\nSensitive: yes, rules for merging\n-->' }), card({}, { files: ['src/actions.mjs', 'src/auto.mjs'] })]) {
    assert.ok(!ids(c).includes('rules'), JSON.stringify([c.body, c.pr.files]));
  }
  // Not knowing whether the folder is the board's own, or what was remembered, holds.
  assert.ok(ids(card({}, { files: ['src/auto.mjs'] }), { own: undefined }).includes('rules'));
  assert.ok(ids(card(), { rulesSeen: undefined }).includes('unread'));
  // Without a position it is looked at all the same, and nothing goes.
  assert.ok(ids(card({ body }, { files: ['CODEOWNERS'] }), { position: undefined }).includes('rules'));
  for (const position of [undefined, 'off', 'wide']) assert.ok(ids(card(), { position }).includes('unread'), position);
  assert.ok(ids(card(), { position: 'ordinary', rulesSeen: undefined }).includes('unread'));
});

test('the message after "My review is done" names the accounts whose words count as the user’s', () => {
  const of = (accounts) => reviewedInstructions({ project: { id: 'p' }, card: { key: 'T-1', pr: { url: 'https://example.test/5' } }, fix: { pr: 5, headSha: 'a'.repeat(40) }, accounts }).message;
  assert.match(of(['the-owner', 'a-friend']), /^Only what these accounts wrote counts as the user's: the-owner, a-friend\. Look at who wrote each review and each comment\.$/m);
  assert.match(of([]), /could not read which account is the user’s\. Ask the user/);
  assert.match(of(undefined), /could not read which account/);
});

/** Why a pull request with these files waits, with this docs/releases.md as the server reads it. */
const heldFor = (items, files) => {
  const { environments, unreadable = [] } = releasesOf({ repo: 'o/r', doc: { text: `## Environments\n${items.join('\n')}\n` } });
  return autoMergeBlocks(card({}, { files }), { ...given, environments: [...environments, ...unreadable] }).filter((b) => b.id === 'environment').map((b) => b.text);
};
const shop = (...lines) => ['- `shop`: invented', ...lines.map((l) => `  - ${l}`)];
const unreadable = (name) => `The board can't read the path of ${name} as one folder, so this may roll out.`;

test('a path of an environment that is not one plain folder holds every pull request', () => {
  const ways = [['path: /'], ['path: `/`'], ['path: .'], ['path: `./`'], ['path: `live/`', 'path: `deploy/`'], ['path: `live/`, `deploy/`'], ['path: `deploy/` (the shop)'], ['path: `deploy/a/../b/`'], ['path: `deploy/./b/`'], ['path: `deploy/.`'],
    ['path: `deploy//b/`'], ['path: `deploy/**`'], ['path: [deploy](deploy/)']];
  for (const lines of ways) assert.deepEqual(heldFor(shop(...lines), ['src/a.js']), [unreadable('shop')], lines.join(' and '));
  // Without a changed file there is nothing that could roll out.
  assert.deepEqual(heldFor(shop('path: `deploy/**`'), []), []);
});

test('a list item that is no environment but has a path holds as an environment does', () => {
  const stray = (path) => ['- The shop for customers', `  - path: ${path}`];
  assert.deepEqual(heldFor(stray('`deploy/`'), ['deploy/x.yaml']), ['It changes the path of The shop for customers: that rolls out.']);
  assert.deepEqual(heldFor(stray('`deploy/`'), ['src/a.js']), []);
  assert.deepEqual(heldFor(stray('`deploy//`'), ['src/a.js']), [unreadable('The shop for customers')]);
});

test('a path written as one plain folder holds only what touches it', () => {
  for (const path of ['path: deploy', 'path: `deploy/`', 'path: ./deploy', 'path: /deploy/', 'path: `apps/my-shop_2.0/`']) {
    const folder = /(apps[^`]*|deploy)/.exec(path)[1].replace(/\/$/, '');
    assert.deepEqual(heldFor(shop(path), [`${folder}/x`]), ['It changes the path of shop: that rolls out.'], path);
    assert.deepEqual(heldFor(shop(path), ['src/a.js']), [], path);
  }
});

test('on the widest position a sensitive ticket waits for its security report where there is a specialist', () => {
  const bundle = [card(), ticket(2)];
  const sensitive = [[card({ sensitive: true })], [card({ securityReview: true })], [card(), { sensitiveSeen: [1] }], [bundle[0], { cards: bundle, sensitiveSeen: [2] }], [bundle[0], { cards: [bundle[0], ticket(2, { securityReview: true })] }]];
  for (const [c, over = {}] of sensitive) {
    assert.equal(ids(c, { ...over, specialist: true }).filter((id) => id === 'security-report').length, 1);
    assert.ok(ids(c, { ...over, specialist: undefined }).includes('security-report'));
  }
  assert.ok(!ids(card({ sensitive: true })).includes('security-report'));
  assert.ok(!ids(card(), { specialist: true }).includes('security-report'));
  const looked = card({ sensitive: true, securityReport: security(), securityProof: {} });
  assert.ok(!ids(looked, { specialist: true }).includes('security-report'));
  const found = card({ sensitive: true, securityReport: security([{ severity: 'important', title: 'T', plain: 'P', comment: 'C', status: 'open' }]), securityProof: {} });
  assert.ok(ids(found, { specialist: true }).includes('security-important'));
});

test('a try to merge says the position, every ticket with both reasons, and whether security looked', () => {
  const cards = [card({ sensitive: true, sensitiveWhy: 'sign-in' }), ticket(2, { large: true, largeWhy: '17 files' }), ticket(9, { pr: { number: 8 } })];
  assert.deepEqual(mergeRecord(cards[0], { cards, position: 'all' }), {
    position: 'all',
    securityReport: false,
    specialist: true,
    tickets: [
      { number: 1, key: 'A-1', name: 'Ticket 1', sensitive: true, large: false, sensitiveWhy: 'sign-in', largeWhy: null },
      { number: 2, key: 'A-2', name: 'Ticket 2', sensitive: false, large: true, sensitiveWhy: null, largeWhy: '17 files' },
    ],
  });
  assert.equal(mergeRecord(cards[0], { cards, position: 'all', specialist: false }).specialist, false);
  // An ordinary one, with a ticket the board has no card of, known from before.
  const ordinary = card({ securityReport: {} }, { closes: [1, 3] });
  const written = mergeRecord(ordinary, { cards: [ordinary], position: undefined, memory: { 3: { sensitive: 'rights' } } });
  assert.deepEqual([written.position, written.securityReport, written.tickets[0].sensitive, written.tickets[1]], ['ordinary', true, false, { number: 3, key: null, name: null, sensitive: true, large: false, sensitiveWhy: 'rights', largeWhy: null }]);
});

test('the lead hears that a merged ticket was sensitive or large, and on which position', () => {
  const said = (over) => mergedInstructions({ project: { id: 'demo' }, merge: attempt(5, over) }).message;
  const plain = said({});
  const one = (over) => ({ number: 1, key: 'A-1', sensitive: false, large: false, ...over });
  assert.equal(said({ position: 'all', tickets: [one({ sensitive: true })] }), `${plain} A-1 was sensitive, and auto-merge was on “Almost all tickets”: tell the user that in the chat.`);
  assert.equal(said({ position: 'ordinary', tickets: [one({ large: true })] }), `${plain} A-1 was large, and auto-merge was on “Ordinary tickets”: tell the user that in the chat.`);
  assert.equal(said({ position: 'all', tickets: [one({ sensitive: true, large: true }), one({ number: 2, key: null, large: true })] }), `${plain} A-1 was sensitive and large, #2 was large, and auto-merge was on “Almost all tickets”: tell the user that in the chat.`);
  assert.equal(said({ position: 'ordinary', tickets: [one()] }), plain);
});

// AB-315 lets the lead merge the pull request of a release. What the board merges by itself did not change with it: these
// are the reasons to wait as they were before, written out, for pull requests that roll out and that do not.
test('a fixed table: what auto-merge waits for is the same as before the lead could merge a release', () => {
  const { environments } = releasesOf({ repo: 'o/r', doc: { text: '## Environments\n- `sandbox`: x\n  - kind: sandbox\n  - path: `env/sandbox/`\n- `live`: x\n  - kind: production\n  - path: `env/live/`\n' } });
  const built = { body: 'Built from: abcdef1' };
  const table = [
    [{}, {}, ['incomplete']],
    [{ files: ['env/sandbox/app'], ...built }, {}, ['incomplete', 'build', 'environment']],
    [{ files: ['env/live/app'], ...built }, {}, ['incomplete', 'build', 'environment']],
    [{ files: ['env/sandbox/app', 'src/a.js'] }, {}, ['incomplete', 'environment']],
    [{ files: ['env/sandbox-old/app'] }, {}, ['incomplete']],
    [{ files: ['docs/releases.md'] }, {}, ['incomplete', 'releases-doc']], // since AB-259, on this widest position
    [{ files: ['team/rules.md'] }, { own: true }, ['incomplete', 'rules']],
    [{ mergeQueue: true }, {}, ['queue', 'incomplete']],
    [{ intoMain: false, baseRefName: 'next' }, {}, ['branch', 'incomplete']],
    [{ checks: [run('SKIPPED')] }, {}, ['checks-skipped', 'incomplete']],
    [{ files: ['env/sandbox/app'] }, { position: 'ordinary' }, ['incomplete', 'environment']],
  ];
  for (const [over, more, waits] of table) assert.deepEqual(ids(card({}, over), { environments, ...more }), waits, JSON.stringify([over, more]));
});

test('on the widest position a change of docs/releases.md waits for the user (AB-259)', () => {
  const changes = (file, position) => ids(card({}, { files: [file] }), { position }).includes('releases-doc');
  for (const file of ['docs/releases.md', './docs/Releases.md']) assert.equal(changes(file, 'all'), true, file);
  for (const file of ['docs/releases.md.txt', 'docs/other.md', 'notes/docs/releases.md']) assert.equal(changes(file, 'all'), false, file);
  // On ordinary tickets it merges as before.
  assert.equal(changes('docs/releases.md', 'ordinary'), false);
});
