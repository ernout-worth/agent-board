// An answer to an open question that goes along with the pull request of a ticket (AB-61). Everything here is invented.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { answerSaysHtml } from '../public/request.js';
import { specsHtml } from '../public/specs.js';
import { questionsHtml } from '../public/questions.js';
import { buildBoard } from '../src/board.mjs';
import { waitingOf } from '../public/decision.js';
import { joinMap } from '../src/map-files.mjs';
import { carrierOf, prPatch, requestInstructions, requestsOnPage, requestState, ticketPatch, waitingRequests } from '../src/requests.mjs';
import { startInstructions } from '../src/team.mjs';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './fake-gh.mjs';

const settings = (await import('../team/settings.json', { with: { type: 'json' } })).default;
const project = { id: 'demo', name: 'Demo', repo: 'example/demo', dir: 'C:/demo' };
const Q1 = 'Shop: How long may a return take?';
const Q2 = 'Shop: Which colour is the button?';
const TEXT = `# Parts\n\n## Shop\nSells.\n- place: middle\n\n# Open questions\n- ${Q1}\n  - Recommendation: 30 days.\n- ${Q2}\n`;
const MAP = { text: TEXT, base: null };
const answer = (n, more = {}) => ({ n, kind: 'answer', tab: 'specs', path: 'docs/map.md', question: Q1, title: 'How long may a return take?', choice: '30 days.', advised: true, own: '', text: '30 days.', status: 'taken', pr: null, issue: null, at: '2026-05-01T10:00:00Z', ...more });
const card = (number, more = {}) => ({ id: String(number), number, key: `T-${number}`, name: `Ticket ${number}`, column: 'ready', pr: null, otherPrs: [], dependsOn: [], url: `https://example.test/${number}`, ...more });
const pr = (number, state) => ({ number, state, url: `https://example.test/pull/${number}`, headSha: 'a'.repeat(40) });

test('a taken answer goes along with one ticket that is still to be started, and everything else is refused with a sentence', () => {
  const cards = [card(1), card(2), card(3, { column: 'building' })];
  assert.deepEqual(ticketPatch(answer(1), cards[0], cards), { status: 'taken', ticket: 1, pr: null });
  assert.throws(() => ticketPatch(undefined, cards[0], cards), /There is no such request\./);
  assert.throws(() => ticketPatch({ n: 4, kind: 'change', status: 'taken' }, cards[0], cards), /Request 4 is not an answer to an open question/);
  for (const status of ['new', 'dropped']) assert.throws(() => ticketPatch(answer(1, { status }), cards[0], cards), new RegExp(`Request 1 is ${status}\\.`));
  assert.throws(() => ticketPatch(answer(1, { status: 'pr', pr: 9 }), cards[0], cards), /Request 1 is pr\./);
  assert.throws(() => ticketPatch(answer(1, { ticket: 1 }), cards[1], cards), /goes along with T-1 already\. An answer goes along with one ticket\./);
  assert.throws(() => ticketPatch(answer(1), cards[2], cards), /T-3 is started or done already/);
  assert.throws(() => ticketPatch(answer(1), { id: 'brief-x', column: 'brief' }, cards), /not a ticket/);
  // Taken off, and only when it has a ticket.
  assert.deepEqual(ticketPatch(answer(1, { ticket: 1 }), 'none', cards), { status: 'taken', ticket: null, pr: null });
  assert.throws(() => ticketPatch(answer(1), 'none', cards), /goes along with no ticket/);
});

test('a closed ticket carries nothing, so the answer can go along with another one', () => {
  const cards = [card(1, { column: 'done' }), card(2)];
  assert.equal(carrierOf(answer(1, { ticket: 1 }), cards), null);
  assert.equal(ticketPatch(answer(1, { ticket: 1 }), cards[1], cards).ticket, 2);
  // A ticket that is not on the board any more: gone when the board has tickets, kept when GitHub was not read.
  assert.equal(carrierOf(answer(1, { ticket: 7 }), cards), null);
  assert.deepEqual(carrierOf(answer(1, { ticket: 7 }), []), { number: 7 });
});

test('an answer whose pull request was closed without a merge waits again; one with a pull request of its own stays closed', () => {
  const closed = [pr(9, 'CLOSED')];
  assert.equal(requestState(answer(1, { status: 'pr', pr: 9, ticket: 1 }), closed), 'taken');
  assert.equal(requestState(answer(1, { status: 'pr', pr: 9 }), closed), 'closed');
  assert.equal(requestState(answer(1, { status: 'pr', pr: 9, ticket: 1 }), [pr(9, 'MERGED')]), 'merged');
  const [shown] = requestsOnPage([answer(1, { status: 'pr', pr: 9, ticket: 1 })], closed, 'o/r', [card(1, { pr: pr(9, 'CLOSED') })]);
  assert.deepEqual([shown.state, shown.pr, shown.ticket.key], ['taken', null, 'T-1']);
  // And the lead can move it from there.
  const cards = [card(1, { column: 'done', pr: pr(9, 'CLOSED') }), card(2)];
  assert.equal(ticketPatch(answer(1, { status: 'pr', pr: 9, ticket: 1 }), cards[1], cards).ticket, 2);
});

test('two answers hang on one pull request, and after the merge neither is running', () => {
  const requests = [answer(1), answer(2, { question: Q2 })].map((r) => ({ ...r, ...prPatch(r, '9') }));
  assert.deepEqual(requestsOnPage(requests, [pr(9, 'OPEN')]).map((r) => [r.n, r.state, r.pr.number]), [[1, 'pr', 9], [2, 'pr', 9]]);
  assert.deepEqual(requestsOnPage(requests, [pr(9, 'MERGED')]), []);
});

const specs = (requests) => specsHtml({ id: 'demo', name: 'Demo', repo: 'o/r', epics: [], map: MAP }, { project: 'demo', view: 'specs' }, null, {
  ic: () => '', href: () => '#', say: (t) => t, folds: {}, ago: () => 'now', requests, privateRepo: false, req: null,
  answer: (given) => ({ to: 'x', scope: 's-', kind: 'answer', tab: 'specs', given, ago: () => 'now', text: () => '', error: () => '', busy: false, saysHtml: (x) => answerSaysHtml(x, (item) => `#/demo/board/${item}`) }),
});

test('Specs says where an answer is: it waits, it goes along with a ticket, or its pull request is open', () => {
  const on = (requests, cards = [], prs = []) => specs(requestsOnPage(requests, prs, 'o/r', cards));
  assert.match(on([answer(1)]), /Your answer is noted\. It goes along with the next pull request that changes the specs\./);
  assert.match(on([answer(1, { status: 'new' })]), /the specs\. A lead that watches the board hears it now/);
  assert.match(on([answer(1, { ticket: 1 })], [card(1)]), /Your answer is noted\. It goes along with ticket <a href="#\/demo\/board\/1">T-1 · Ticket 1<\/a>\./);
  assert.match(on([answer(1, { ticket: 1 })]), /It goes along with ticket #1\./);
  assert.match(on([answer(1, { status: 'pr', pr: 9, ticket: 1 })], [card(1)], [pr(9, 'OPEN')]), /<a href="https:\/\/example\.test\/pull\/9"[^>]*>PR #9<\/a> waits for you\./);
  // In all three the question takes no second answer.
  assert.doesNotMatch(on([answer(1, { ticket: 1 })], [card(1)]), /data-answer-choice="30 days\."/);
});

test('text from the answer and from the ticket comes into the markup escaped', () => {
  const html = specs(requestsOnPage([answer(1, { choice: null, own: '<i>mine</i>', ticket: 1 })], [], 'o/r', [card(1, { name: '<b>x</b>' })]));
  assert.match(html, /&lt;i&gt;mine&lt;\/i&gt;/);
  assert.match(html, /T-1 · &lt;b&gt;x&lt;\/b&gt;<\/a>/);
  assert.doesNotMatch(html, /<i>mine|<b>x/);
  // A plain line stays text.
  assert.match(questionsHtml([{ item: 'a', q: 'a', options: [] }], { inline: (t) => t, answer: { to: 'x', scope: '', given: () => ({ choice: 'y', at: 'a' }), ago: () => 'now', says: () => '<b>' } }), /&lt;b&gt;/);
});

test('status names an answer without a ticket, not one that has one, and says what to do when the ticket is closed or its pull request is open', () => {
  const rows = (request, cards) => waitingRequests([request], cards);
  assert.match(rows(answer(1), [card(1)])[0], /^#1 Answer .*: taken, goes along with no ticket yet$/);
  assert.deepEqual(rows(answer(1, { ticket: 1 }), [card(1)]), []);
  assert.match(rows(answer(1, { ticket: 1 }), [card(1, { column: 'done' })])[0], /its ticket #1 is closed or gone/);
  assert.match(rows(answer(1, { ticket: 1 }), [card(1, { pr: pr(9, 'OPEN') })])[0], /T-1 has PR #9 open: node team\.mjs request-pr <project> 1 9/);
  assert.deepEqual(rows(answer(1, { status: 'pr', pr: 9, ticket: 1 }), [card(1, { pr: pr(9, 'OPEN') })]), []);
  assert.match(rows(answer(1, { status: 'pr', pr: 9, ticket: 1 }), [card(1, { column: 'done', pr: pr(9, 'CLOSED') })])[0], /closed or gone/);
});

const start = (role, over) => {
  const r = startInstructions({ role, project, settings, boardDir: '/board', ...over });
  return r.then?.message ?? r.prompt;
};
const coder = (answers, over = {}) => start('coder', { target: { card: card(1) }, answers, map: MAP, ...over });
const PIECES = { text: joinMap(`# Parts\n\n## Shop\nSells.\n- place: middle\n`, [{ name: 'T-0.md', text: `# Open questions\n- ${Q1}\n` }]), folder: true };

test('start coder prints each answer of its ticket with the number, the question and the answer, and where it goes', () => {
  const text = coder([answer(3, { ticket: 1 }), answer(4, { ticket: 1, question: Q2, choice: null, own: 'Blue, please', issue: 41 }), answer(5, { ticket: 2 })]);
  assert.match(text, /Request 3\. The open question, its line in the map: `Shop: How long may a return take\?`\. They chose the option "30 days\.", the one the team advised\./);
  assert.match(text, /Request 4\..*Their own answer, in the user's words: "Blue, please"/);
  assert.match(text, /out of `# Open questions` in `docs\/map\.md`, and put the decision under `# Decisions` in `docs\/map\.md`\./);
  assert.match(text, /`Closes #41`/);
  assert.match(text, /team's own words.*Name no person and nothing of another project/);
  assert.match(text, /`Request <n>` in the text of the pull request/);
  // What can become public holds none of the user's own words, not only the map.
  assert.match(text, /never quote the user's own words in the text of the pull request, a commit, code or a test either.*name no person and nothing of another project there/);
  // The number is the ticket's, never the next free one: two coders would take the same.
  assert.match(text, /Its number is that of T-1, as your role file numbers the decision of a ticket.*Never the next free number/);
  assert.doesNotMatch(text, /with the first free number/);
  assert.doesNotMatch(text, /Request 5/);
  assert.doesNotMatch(coder([answer(3, { ticket: 2 })]), /Request 3|The user answered/);
  assert.doesNotMatch(coder([answer(3, { ticket: 1, status: 'dropped' })]), /Request 3/);
  // Merged already, on a ticket that was left open: not done a second time.
  assert.doesNotMatch(start('coder', { target: { card: card(1, { pr: pr(9, 'MERGED') }) }, answers: [answer(3, { ticket: 1, status: 'pr', pr: 9 })], map: MAP }), /Request 3/);
});

test('with a folder docs/map the question leaves the file it stands in and the decision goes in the ticket\'s own file', () => {
  assert.equal(parseMap(PIECES.text).questions[0].file, 'docs/map/T-0.md');
  assert.match(coder([answer(3, { ticket: 1 })], { map: PIECES }), /out of `# Open questions` in `docs\/map\/T-0\.md`, and put the decision under `# Decisions` in `docs\/map\/T-1\.md`, your own file\./);
  assert.match(coder([answer(3, { ticket: 1, question: 'Shop: Gone?' })], { map: PIECES }), /That line is not under `# Open questions` any more\..*`docs\/map\/T-1\.md`/);
});

test('a coder whose answers cannot be placed, because the map could not be read, is not started', () => {
  assert.throws(() => coder([answer(3, { ticket: 1 })], { map: null, mapUnread: 'Invented trouble.' }), /Invented trouble\.\nRun the command again/);
  assert.doesNotThrow(() => coder([], { map: null, mapUnread: 'Invented trouble.' }));
});

test('a bundle gets the answers of each of its tickets', () => {
  const text = start('coder', { target: { card: card(1, { epic: 9 }), cards: [card(1, { epic: 9 }), card(2, { epic: 9 })] }, answers: [answer(5, { ticket: 2 })], map: PIECES });
  assert.match(text, /Request 5[\s\S]*`docs\/map\/T-2\.md`, your own file/);
});

test('start reviewer names the answers of the tickets of the pull request, and those linked to it', () => {
  const together = [{ id: '2', number: 2, key: 'T-2', name: 'Two', url: 'u' }];
  const reviewed = card(1, { pr: pr(9, 'OPEN'), together });
  const answers = [answer(3, { ticket: 1 }), answer(4, { ticket: 2, question: Q2 }), answer(5, { status: 'pr', pr: 9 }), answer(6, { ticket: 8 })];
  const text = start('reviewer', { target: { card: reviewed }, cards: [reviewed], answers });
  for (const n of [3, 4, 5]) assert.match(text, new RegExp(`- Request ${n}: `));
  assert.match(text, /belongs in it and is no finding\. Check that the decision says what the user chose/);
  assert.match(text, /the text of the pull request, the commits, the code and the tests do not quote the user's own words, and name no person and nothing of another project/);
  assert.doesNotMatch(text, /Request 6/);
  assert.doesNotMatch(start('reviewer', { target: { card: reviewed }, cards: [reviewed], answers: [answers[3]] }), /The user answered/);
});

test('the architect is not started for an answer that goes along with a ticket', () => {
  const request = answer(3, { ticket: 1 });
  assert.throws(() => start('architect', { target: {}, request }), /take it off first: node team\.mjs answer-ticket demo 3 none/);
  assert.match(start('architect', { target: {}, request: answer(3) }), /They chose the option "30 days\.", the one the team advised\./);
});

test('the issue of a request that the pull request of a ticket closes too is no second card and no second row', () => {
  const made = (number, labels = []) => ({ number, title: `T-${number} · x`, url: 'u', state: 'OPEN', body: '', labels, subIssues: [], updatedAt: '2026-05-01T00:00:00Z' });
  const both = (closes) => ({ number: 9, state: 'OPEN', title: 'x', url: 'u', isDraft: false, closes, checks: [], headSha: 'a', branch: 'b', updatedAt: '2026-05-01T00:00:00Z' });
  const of = (closes, labels = ['board-request']) => buildBoard({ repo: 'o/r', issues: [made(1), made(41, labels)], prs: [both(closes)], sessions: [], reports: { 9: { headSha: 'a', findings: [] } } });
  assert.deepEqual(of([1, 41]).cards.map((c) => c.number), [1]);
  assert.equal(waitingOf({ cards: of([1, 41]).cards, briefs: [] }).filter((x) => x.card).length, 1);
  // A pull request for the answer alone keeps its card: there is no other one.
  assert.deepEqual(of([41]).cards.map((c) => c.number).sort(), [1, 41]);
  // Without the label it is a ticket like any other.
  assert.equal(of([1, 41], []).cards.length, 2);
});

test('status names an answer whose pull request is merged while the question is still open, and the answer can go along again', () => {
  const sent = answer(1, { status: 'pr', pr: 9, ticket: 1 });
  const done = [card(1, { column: 'done', pr: pr(9, 'MERGED') }), card(2)];
  assert.match(waitingRequests([sent], done, MAP)[0], /PR #9 is merged, but the question is still under Open questions: node team\.mjs answer-ticket <project> 1 <ticket>/);
  assert.deepEqual(ticketPatch(sent, done[1], done, MAP), { status: 'taken', ticket: 2, pr: null });
  // Written down: nothing to say, and nothing to link.
  const written = { text: TEXT.replace(`- ${Q1}\n  - Recommendation: 30 days.\n`, '') };
  assert.deepEqual(waitingRequests([sent], done, written), []);
  assert.throws(() => ticketPatch(sent, done[1], done, written), /Request 1 is merged\./);
  // A ticket that stayed open after the merge.
  const left = [card(1, { column: 'building', pr: pr(9, 'MERGED') })];
  assert.match(waitingRequests([answer(1, { ticket: 1 })], left, MAP)[0], /PR #9 of T-1 is merged, but the question is still.*answer-ticket <project> 1 <another ticket>/);
  assert.equal(ticketPatch(answer(1, { ticket: 1 }), card(2), [...left, card(2)], MAP).ticket, 2);
  // Answered again since: only the new answer is named.
  assert.match(waitingRequests([sent, answer(2)], done, MAP).join('\n'), /^#2 /);
});

test('the message that wakes the lead lets the answer go along with a ticket', () => {
  const { message } = requestInstructions({ project, request: answer(3), boardDir: '/b' });
  assert.match(message, /It gets no pull request of its own: it goes along with the next ticket.*answer-ticket demo 3 <ticket>/);
  assert.match(message, /the go for that one line in the map/);
  assert.doesNotMatch(message, /go for one pull request|new file/);
});

test('answer-ticket, status, start coder, start reviewer and the page, through the command and the server on an invented GitHub', async (t) => {
  const b = await board(t, { start: { issues: [issue(1), issue(2), issue(3, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-05-02T10:00:00Z' })], map: TEXT } });
  const requests = join(b.dir, 'data', 'p', 'requests');
  await mkdir(requests, { recursive: true });
  const write = (r) => writeFile(join(requests, `${r.n}.json`), JSON.stringify(r));
  const saved = async (n) => JSON.parse(await readFile(join(requests, `${n}.json`), 'utf8'));
  await write(answer(1));
  // Its ticket is closed: `open` says so only when it reads the board's cards.
  await write(answer(2, { question: Q2, ticket: 3 }));
  const team = (...args) => spawnSync(process.execPath, ['team.mjs', ...args], { cwd: b.dir, encoding: 'utf8', env: b.env });
  const ran = (...args) => {
    const run = team(...args);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  const prompt = (out) => {
    const r = JSON.parse(out);
    return r.then?.message ?? r.prompt;
  };
  // `open` prints the status under its own list, so only its own list is read here.
  const opened = () => ran('open', 'p').split('See "A request from the board"')[0];
  assert.match(ran('status', 'p'), /#1 Answer .*goes along with no ticket yet/);
  assert.match(opened(), /#1 Answer .*goes along with no ticket yet/);
  assert.match(opened(), /#2 Answer .*its ticket #3 is closed or gone/);
  assert.match(team('answer-ticket', 'p', '1', 'T-9').stderr, /Nothing called "T-9"/);
  assert.match(team('answer-ticket', 'p', '1').stderr, /Use: node team\.mjs answer-ticket/);
  assert.match(ran('answer-ticket', 'p', '1', 'T-1'), /goes along with T-1\./);
  assert.equal((await saved(1)).ticket, 1);
  assert.match(team('answer-ticket', 'p', '1', 'T-2').stderr, /goes along with T-1 already/);
  assert.doesNotMatch(ran('status', 'p'), /#1 Answer/);
  assert.doesNotMatch(opened(), /#1 Answer/);
  assert.match(prompt(ran('start', 'coder', 'p', 'T-1')), /Request 1\. The open question/);
  assert.doesNotMatch(prompt(ran('start', 'coder', 'p', 'T-2')), /Request 1/);
  const shown = (await b.get('?force=1')).requests[0];
  assert.deepEqual([shown.state, shown.ticket.key], ['taken', 'T-1']);
  await b.fake.set({ prs: [pull(5, { closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] });
  assert.match(prompt(ran('start', 'reviewer', 'p', 'pr-5')), /- Request 1: /);
  assert.match(ran('status', 'p'), /request-pr <project> 1 5/);
  ran('answer-ticket', 'p', '1', 'none');
  assert.equal((await saved(1)).ticket, null);
  // Merged without the decision: named by `status` and `open`, and it can go along again.
  await write(answer(1, { status: 'pr', pr: 5, ticket: 1 }));
  await b.fake.set({ prs: [pull(5, { state: 'MERGED', mergedAt: '2026-05-03T10:00:00Z', closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] });
  assert.match(ran('status', 'p'), /PR #5 is merged, but the question is still under Open questions/);
  assert.match(opened(), /PR #5 is merged, but the question is still under Open questions/);
  ran('answer-ticket', 'p', '1', 'T-2');
  assert.equal((await saved(1)).ticket, 2);
});
