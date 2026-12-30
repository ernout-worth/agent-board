import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { approveButton, countsText, openMarksHtml, openNoteHtml, staysOpenText, reasonHtml, reviewQuestions, verdictHtml, waitingReviewHtml, waitsLineHtml } from '../public/decision.js';
import { approveHtml } from '../public/approve.js';
import { parseBrief } from '../src/board.mjs';
import { demoProject } from './demo.mjs';
import { questionsHtml } from '../public/questions.js';

const report = { summary: 'Works, one message leaks.', findings: [{ severity: 'important' }, { severity: 'minor' }, { severity: 'minor' }, { severity: 'question' }, { severity: 'important', status: 'resolved' }] };
const card = (over) => ({ id: 'issue-4', key: 'A-4', name: 'Sign in', report, mergeBlocks: [], ...over });

test('the findings are counted by kind, resolved ones left out', () => {
  assert.equal(countsText(report), '1 important, 2 minor, 1 question');
  assert.equal(countsText({ findings: [{ severity: 'question' }, { severity: 'question' }] }), '2 questions');
  assert.equal(countsText({ findings: [] }), 'No findings');
});

test('Home shows the summary, the counts and both buttons', () => {
  const html = waitingReviewHtml(card(), '#/p/board/issue-4');
  assert.match(html, /Works, one message leaks\./);
  assert.match(html, /1 important, 2 minor, 1 question/);
  assert.match(html, /href="#\/p\/board\/issue-4"[^>]*data-want="decision"[^>]*>Choose what to fix</);
  assert.match(html, /<button[^>]*data-home-merge="issue-4"[^>]*>Approve and merge<\/button>/);
  assert.doesNotMatch(html, /disabled/);
});

test('a ticket that cannot be merged has the button off, with the reason, on Home and in the panel', () => {
  const blocked = card({ mergeBlocks: ['A check fails.', 'The PR conflicts with the branch it goes into.'] });
  const home = waitingReviewHtml(blocked, '#x');
  assert.match(home, /<button[^>]*disabled[^>]*aria-describedby="home-why-issue-4"[^>]*>Approve and merge/);
  assert.match(home, /id="home-why-issue-4">Can't merge from here: A check fails\. The PR conflicts/);
  const panel = approveButton(blocked, 'panel', 'data-confirm');
  assert.match(panel, /id="approve" data-confirm disabled aria-describedby="panel-why-issue-4"/);
  assert.match(reasonHtml(blocked, 'panel'), /id="panel-why-issue-4"/);
  assert.equal(reasonHtml(card(), 'panel'), '');
});

test('text from a report is escaped', () => {
  assert.doesNotMatch(waitingReviewHtml(card({ name: '<b>x</b>', report: { ...report, summary: '<i>y</i>' } }), '#x'), /<b>|<i>/);
});

test('the verdict says it in words, and an old report shows none', () => {
  assert.match(verdictHtml({ report: { wouldMerge: true } }), /verdict-yes">Would merge</);
  assert.match(verdictHtml({ report: { wouldMerge: false } }), /verdict-no">Would not merge yet</);
  assert.equal(verdictHtml({ report }), '');
  assert.equal(verdictHtml({ report: null }), '');
  assert.match(waitingReviewHtml(card({ report: { ...report, wouldMerge: true } }), '#x'), /Would merge/);
  assert.doesNotMatch(waitingReviewHtml(card(), '#x'), /merge<\/span>|verdict-/);
});

const asked = { severity: 'question', title: 'Keep it <b>30</b> days?', plain: 'About <i>time</i>.', options: [
  { text: '30 <u>days</u>', then: 'Nothing <em>changes</em>.', asks: 'nothing', advice: true },
  { text: '90 days', then: 'The coder changes it.', asks: 'fix' },
  { text: 'A setting', then: 'A new ticket.', asks: 'later' }] };

test('an open question with answers is drawn with the advice marked, what happens and what it asks', () => {
  const items = reviewQuestions({ findings: [asked, { ...asked, status: 'resolved' }, { severity: 'question', title: 'Old', plain: 'p' }, { severity: 'minor', title: 'm' }] });
  assert.equal(items.length, 1);
  const html = questionsHtml(items, { inline: (t) => t.replace(/</g, '&lt;'), by: 'reviewer' });
  assert.equal((html.match(/The reviewer’s advice/g) ?? []).length, 1);
  assert.match(html, /30 &lt;u>days[\s\S]*The reviewer’s advice[\s\S]*Nothing &lt;em>changes/);
  for (const line of ['Asks nothing of this pull request', 'Asks a change in this pull request', 'Work for later, not in this pull request']) assert.match(html, new RegExp(line));
  assert.doesNotMatch(html, /<(b|i|u|em)>|<button|<textarea/);
});

test('a brief’s question looks as it did: the lead’s advice, no extra line', () => {
  const html = questionsHtml([{ item: 'Q', q: 'Q', options: [{ text: 'A', advised: true }, { text: 'B' }], advice: null }], { inline: (t) => t });
  assert.match(html, /The lead’s advice/);
  assert.doesNotMatch(html, /class="about"|detail line/);
});

test('the line with the reason has its own class, not `why`, and the button still points at it', () => {
  const blocked = card({ mergeBlocks: ['The checks are still running.'] });
  const home = waitingReviewHtml(blocked, '#x');
  assert.match(home, /<p class="muted merge-why" id="home-why-issue-4">/);
  assert.match(reasonHtml(blocked, 'panel'), /^<p class="muted merge-why" id="panel-why-issue-4">/);
  for (const html of [home, reasonHtml(blocked, 'panel')]) assert.doesNotMatch(html, /class="(?:[^"]* )?why[" ]/);
  const brief = approveHtml({ ...{ slug: 'returns', path: 'data/demo/briefs/returns.md', ...parseBrief('## What it is\n- Returns.\n\n## Open questions\n- How long?\n- Who pays?\n', 'returns') }, answers: [], approval: null }, { to: 'demo/briefs/returns', ago: () => 'just now' });
  assert.match(brief, /aria-describedby="approve-returns-why"/);
  assert.match(brief, /<p class="muted merge-why" id="approve-returns-why">/);
  assert.doesNotMatch(brief, /class="(?:[^"]* )?why[" ]/);
});

test('style.css has no rule that puts the bare class `why` in a grid or gives it a background', async () => {
  const css = (await readFile(new URL('../public/style.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const bare = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) => sel.split(',').some((s) => /(^|[\s>+~])\.why\b/.test(s.trim()) && !/\.t\.why\b/.test(s)));
  assert.deepEqual(bare.map(([, sel]) => sel.trim()), []);
  assert.match(css, /\.t\.why \{ grid-column: span 7; background: var\(--blue-bg\)/);
});

test('in a narrow space the Why tile fills the row like every other tile', async () => {
  const css = (await readFile(new URL('../public/style.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const narrow = css.match(/@container \(max-width: 56rem\) \{([\s\S]*?)\n\}/)[1];
  assert.match(narrow, /\.t, \.t\.why, \.scope \{ grid-column: 1 \/ -1; \}/);
});

// ---- findings of the security report under "Your decision" (AB-32) ----
import { allOpenOf, openSecurityOf, securityPicksOf } from '../public/review.js';
import { securityOlderHtml, securityPicksHtml } from '../public/decision.js';

const secReport = { findings: [{ severity: 'important', title: 'Link <b>reused</b>' }, { severity: 'minor', title: 'No limit' }, { severity: 'question', title: 'Old one', status: 'resolved' }, { severity: 'question', title: 'Why?' }] };

test('each open security finding gets a tick box with the mark Security, a resolved one none', () => {
  const html = securityPicksHtml(securityPicksOf(secReport, true));
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 3);
  assert.deepEqual([...html.matchAll(/data-pick-security="(\d+)"/g)].map((m) => m[1]), ['0', '1', '3']);
  assert.equal((html.match(/>Security</g) ?? []).length, 3);
  assert.match(html, /\(from the security report\)/);
  assert.doesNotMatch(html, /Old one/);
  assert.match(html, /Link &lt;b&gt;reused&lt;\/b&gt;/);
});

test('a security report about an older commit has no tick boxes, and one line says why', () => {
  assert.equal(securityPicksHtml(securityPicksOf(secReport, false)), '');
  assert.match(securityOlderHtml({ securityReport: secReport, securityCurrent: false }), /about an older commit/);
  assert.equal(securityOlderHtml({ securityReport: secReport, securityCurrent: true }), '');
  assert.equal(securityOlderHtml({ securityReport: null, securityCurrent: false }), '');
});

test('the count on the card and on Home takes the open security findings along, only for the newest commit', () => {
  const c = card({ reviewAnswers: [], securityReport: secReport, securityCurrent: true });
  assert.equal(openSecurityOf(secReport, true).length, 3);
  assert.equal(allOpenOf(c).length, 4 + 3);
  assert.equal(allOpenOf({ ...c, securityCurrent: false }).length, 4);
  assert.equal(allOpenOf({ ...c, securityReport: null }).length, 4);
  assert.match(waitingReviewHtml(c, '#/x'), /2 important, 3 minor, 2 questions/);
  assert.match(waitingReviewHtml({ ...c, securityCurrent: false }, '#/x'), /1 important, 2 minor, 1 question</);
});

test('the marks, the panel line and the merge question say in words that the ticket stays open', () => {
  assert.equal(openMarksHtml(card()), '');
  assert.equal(openNoteHtml(card()), '');
  assert.equal(staysOpenText(card()), '');
  const wont = card({ number: 4, wontClose: true, pr: { number: 9 } });
  assert.match(openMarksHtml(wont), /<span class="tag waits">Won&#39;t close the ticket<\/span>/);
  assert.match(openNoteHtml(wont), /doesn't say <code>Closes #4<\/code>.*stays open after the merge/);
  assert.match(staysOpenText(wont), /PR #9 doesn't say Closes #4, so the ticket stays open after the merge\./);
  const left = card({ leftOpen: true });
  assert.match(openMarksHtml(left), /PR merged, issue still open/);
  assert.match(openNoteHtml(left), /closes the ticket, or writes a new ticket for what is left/);
});

test('a ticket in review that waits on another says so on its row, with a link when the ticket is on the board', () => {
  const waiting = card({ waitsOn: [{ key: 'A-3', number: 3, state: 'OPEN' }, { ref: '#9', state: 'OPEN' }] });
  const html = waitingReviewHtml(waiting, '#x', { targetUrl: (d) => (d.number === 3 ? '#/p/board/issue-3' : null) });
  assert.match(html, /waits on <a href="#\/p\/board\/issue-3">A-3<\/a>, #9</);
  assert.doesNotMatch(waitingReviewHtml(card(), '#x'), /waits on/);
  assert.doesNotMatch(waitingReviewHtml(card({ waitsOn: [] }), '#x'), /waits on/);
  assert.doesNotMatch(waitingReviewHtml(card({ waitsOn: [{ key: '<b>x</b>' }] }), '#x'), /<b>/);
  // The overview uses the same row, without buttons.
  assert.match(waitingReviewHtml(waiting, '#x', { buttons: false }), /waits on A-3, #9/);
});

test('the panel says above the choices what the pull request waits on, and the merge button stays on', () => {
  const waiting = card({ waitsOn: [{ key: 'A-3', number: 3, state: 'OPEN' }] });
  const line = waitsLineHtml(waiting, () => '#/p/board/issue-3');
  assert.match(line, /This pull request waits on <a href="#\/p\/board\/issue-3">A-3<\/a>: merge that ticket first\./);
  assert.equal(waitsLineHtml(card(), () => null), '');
  assert.doesNotMatch(waitingReviewHtml(waiting, '#x'), /disabled/);
});

test('the panel line says "that ticket" for one and "those tickets" for several', () => {
  assert.match(waitsLineHtml(card({ waitsOn: [{ key: 'A-3' }] }), () => null), /merge that ticket first/);
  assert.match(waitsLineHtml(card({ waitsOn: [{ key: 'A-3' }, { key: 'A-5' }] }), () => null), /A-3, A-5: merge those tickets first/);
});

test('the link after "waits on" on a row is not a block and has the link colour', async () => {
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  const rule = css.match(/\.rows \.waits-on a \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /display:\s*inline\b/);
  assert.match(rule, /color:\s*var\(--link\)/);
  assert.match(rule, /text-decoration:\s*underline/);
  assert.match(waitingReviewHtml(card({ waitsOn: [{ key: 'A-3', number: 3 }] }), '#x', { targetUrl: () => '#t' }), /<span class="muted waits-on">waits on <a href="#t">A-3<\/a><\/span>/);
});

const told = { ...report, wouldMerge: false, part: 'Checkout', about: ['The customer now picks a delivery day.', 'Nothing else changes.'] };

test('the row says the part and the first sentence of what it is about, not the conclusion, in a fixed order', () => {
  const html = waitingReviewHtml(card({ report: told, waitsOn: [{ key: 'A-3' }], mergeBlocks: ['A check fails.'] }), '#x');
  assert.match(html, /<span class="about-line"><span class="tag part">Checkout<\/span> The customer now picks a delivery day\.<\/span>/);
  assert.doesNotMatch(html, /Nothing else changes|Works, one message leaks|No summary yet/);
  assert.match(html, /<span class="state-line"><span class="tag verdict-no">Would not merge yet<\/span> <span class="muted counts">1 important, 2 minor, 1 question<\/span><\/span>/);
  const order = ['A-4', 'class="about-line"', 'class="state-line"', 'waits on', 'Choose what to fix', 'Approve and merge', 'Can\'t merge from here'].map((t) => html.indexOf(t));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(!order.includes(-1));
  // A part is not needed for the sentence, and there is no empty label.
  const bare = waitingReviewHtml(card({ report: { ...told, part: '' } }), '#x');
  assert.match(bare, /<span class="about-line">The customer now picks a delivery day\.<\/span>/);
  assert.doesNotMatch(bare, /tag part/);
});

test('a report from before "about" says there is no summary yet, with the conclusion and no empty label', () => {
  const html = waitingReviewHtml(card(), '#x');
  assert.match(html, /<span class="muted">No summary yet\. The reviewer’s conclusion: Works, one message leaks\.<\/span>/);
  assert.doesNotMatch(html, /about-line|tag part|verdict-/);
  assert.match(waitingReviewHtml(card({ report: { findings: [] } }), '#x'), /<span class="muted">No summary yet\.<\/span>/);
});

test('a pull request that conflicts says so in front of the counts, and only then', () => {
  const counts = (mergeable, state = 'OPEN', findings = [{ severity: 'minor' }]) => /class="muted counts">([^<]*)</.exec(waitingReviewHtml(card({ report: { findings }, pr: { state, mergeable, baseRefName: 'main' } }), '#x'))[1];
  assert.equal(counts('CONFLICTING'), '1 conflict, 1 minor');
  assert.equal(counts('CONFLICTING', 'OPEN', []), '1 conflict');
  assert.equal(counts('MERGEABLE'), '1 minor');
  assert.equal(counts('UNKNOWN'), '1 minor');
  assert.equal(counts(undefined), '1 minor');
  assert.equal(counts('CONFLICTING', 'MERGED'), '1 minor');
});

test('the part and the sentence from a report are escaped', () => {
  const html = waitingReviewHtml(card({ report: { ...told, part: '<b>p</b>', about: ['<i>s</i>'] } }), '#x');
  assert.doesNotMatch(html, /<b>|<i>/);
  assert.match(html, /&lt;b&gt;p&lt;\/b&gt;.*&lt;i&gt;s&lt;\/i&gt;/);
});

test('every open question in a new review report of the demo has answers to choose from and one advice', () => {
  // A report without "wouldMerge" is in the old form, where a question keeps its tick box. A security report has none.
  const questions = Object.values(demoProject().reports()).filter((r) => r.wouldMerge !== undefined).flatMap((r) => r.findings.filter((f) => f.severity === 'question' && f.status === 'open'));
  assert.ok(questions.some((f) => f.title === 'How long does a sign-in link work?'));
  for (const f of questions) {
    assert.ok(f.options?.length >= 2, f.title);
    assert.equal(f.options.filter((o) => o.advice === true).length, 1, f.title);
  }
});

/* "Sensitive" and "Large" after the number on Home and Overview (D257). */

test('a row on Home and Overview has the words after the number, each ticket of a bundle its own', async () => {
  const { flagWordsHtml, rowNameHtml, waitingReviewHtml } = await import('../public/decision.js');
  const { cardRowHtml, laterRowHtml } = await import('../public/waiting.js');
  const c = { id: '1', number: 1, key: 'A-1', name: 'One', sensitive: true, together: [{ id: '2', number: 2, key: 'A-2', name: 'Two', large: true, unsaidMark: true }], waitsOn: [], reviewAnswers: [], pr: null, report: null, advisedWait: { reason: 'x', ref: 'A-3' } };
  const named = '<span class="key">A-1<span class="flags"> · Sensitive</span></span> One, <span class="key">A-2<span class="flags"> · Large</span></span> Two <span class="tag later">Not clear if sensitive</span>';
  assert.equal(rowNameHtml(c), named);
  assert.ok(cardRowHtml('demo', c).includes(named));
  assert.ok(laterRowHtml(c, '#x').includes(named));
  const row = waitingReviewHtml(c, '#x');
  assert.ok(row.includes(named));
  // Once per ticket that doesn't say it.
  assert.equal(row.split('Not clear if sensitive').length, 2);
  assert.equal(flagWordsHtml({ sensitive: false }), '');
  assert.equal(rowNameHtml({ number: 4, name: 'No key', large: true, together: [] }), 'No key<span class="flags"> · Large</span>');
});

test('a ticket without a key has the words on Home too', async () => {
  const { teamHtml } = await import('../public/home-blocks.js');
  const card = { id: '7', number: 7, name: 'No key', large: true, column: 'building', sessions: [], waitsOn: [], turn: { who: 'coder', line: 'building', since: null } };
  assert.match(teamHtml({ id: 'demo', cards: [card], briefs: [], choices: [], chats: [], sessionsRead: true }), /<span class="key">#7<span class="flags"> · Large<\/span><\/span> No key/);
});

test('the rows of Home without a key, and the line "Now" of a brief, say it too', async () => {
  const { teamHtml } = await import('../public/home-blocks.js');
  const { nowHtml } = await import('../public/brief-now.js');
  const card = { id: '7', number: 7, key: 'A-7', name: 'Seven', sensitive: true, unsaidMark: true, column: 'review', sessions: [], waitsOn: [], reviewAnswers: [], turn: { who: 'you', line: 'review', since: null } };
  const bare = { ...card, id: '8', number: 8, key: null, column: 'building', turn: { who: 'coder', line: 'building', since: null } };
  assert.match(teamHtml({ id: 'demo', cards: [bare], briefs: [], choices: [], chats: [], sessionsRead: true }), /#8<span class="flags"> · Sensitive<\/span><\/span> Seven <span class="tag later">Not clear if sensitive<\/span>/);
  const d = { id: 'demo', cards: [{ ...card, epic: 9 }], epics: [{ number: 9, name: 'Sign-in', state: 'OPEN', groups: [{ title: '', items: [{ number: 7 }] }] }], briefs: [], chats: [], choices: [] };
  assert.match(nowHtml({ slug: 'x', name: 'X', status: 'approved', epic: 9, body: '', answers: [] }, d), />A-7<span class="flags"> · Sensitive<\/span><\/a> <span class="tag later">Not clear if sensitive<\/span>/);
});
