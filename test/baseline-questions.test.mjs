// Epic: Documenten (AB-347): a question of the security specialist and the user's answer in docs/security-baselines.md, and
// where the board shows them. Every item and question is one of an invented shop.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { baselineLines, isAnswered, parseBaselines, questionsOf, waitsFor } from '../public/baselines.js';
import { trendsOf, versionOf } from '../src/baseline-history.mjs';
import { waitingOf } from '../public/decision.js';
import { overviewHtml } from '../public/overview.js';
import { securityHtml } from '../public/security-view.js';
import { waitListHtml } from '../public/waiting.js';
import { waitingPart } from '../src/overview.mjs';

const ITEM = (code, said) => `- ${code} [Name of ${code}](https://example.test/${code}): ${said}`;
const q = (text, why = 'The code shows no step for it.') => `  <!-- Question: ${text} Why: ${why} -->`;
const a = (words, day = '2026-03-12') => `  <!-- Answered by the user, ${day}: “${words}” -->`;
const kept = (day = '2026-03-12') => `  <!-- Answered by the user, ${day}. The answer is not in this file. -->`;
const file = (...lines) => ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', '## [Invented List](https://example.test/list), edition 2025', ...lines, ''].join('\n');
const itemsOf = (text) => parseBaselines(text).lists.flatMap((l) => l.items);
const byCode = (text) => Object.fromEntries(itemsOf(text).map((x) => [x.code, x]));

test('the reader gives an item its question with the reason, and its answer with the day and the words or without them', () => {
  const at = byCode(file(
    ITEM('A1', 'not looked at'), q('Who may join?'),
    ITEM('A2', 'not looked at'), q('Who may leave?'), a('The handbook, chapter 4.'),
    ITEM('A3', 'not looked at'), q('Who holds the key?'), kept(),
    ITEM('A4', 'not looked at'), a('Once a year.', '2025-03-01'), q('Still once a year?'),
    ITEM('A5', 'not looked at'),
  ));
  assert.deepEqual(at.A1.question, { line: 7, text: 'Who may join?', why: 'The code shows no step for it.' });
  assert.equal(at.A1.answer, null);
  assert.deepEqual(at.A2.answer, { line: 10, day: '2026-03-12', words: 'The handbook, chapter 4.' });
  assert.deepEqual(at.A3.answer, { line: 13, day: '2026-03-12', words: null });
  assert.deepEqual(Object.values(at).map((x) => [x.code, waitsFor(x), isAnswered(x)]), [['A1', true, false], ['A2', false, true], ['A3', false, true], ['A4', true, false], ['A5', false, false]]);
});

test('a question stands at an item of every outcome and in a group, with quotes, a hash sign, backticks and two dashes', () => {
  const words = 'Is "ask #4" in `docs/x.md` -- the “old” one – still so?';
  const outcomes = ['covered. Decision 1', 'partly', 'gap', 'does not apply. It has none.', 'not looked at', 'arranged elsewhere. The handbook. Until: 2027-01-01.'];
  const text = file('', '### A group', ...outcomes.flatMap((said, i) => [ITEM(`A${i + 1}`, said), q(words, words), a(words)]));
  const model = parseBaselines(text);
  assert.deepEqual(model.problems.filter((p) => !/Gaps/.test(p.text)), []);
  assert.deepEqual(model.lists[0].items.map((x) => [x.outcome, x.group, x.question.text, x.question.why, x.answer.words]),
    ['covered', 'partly', 'gap', 'does not apply', 'not looked at', 'arranged elsewhere'].map((o) => [o, 'A group', words, words, words]));
});

test('a term stands on the item line, also at "not looked at"', () => {
  const [x] = itemsOf(file(ITEM('A1', 'not looked at. Check again: every 12 months, people come and go.'), q('Who may join?')));
  assert.deepEqual([x.outcome, x.term.months, x.question.text], ['not looked at', 12, 'Who may join?']);
});

test('each mistake is reported with its line, and the outcome stays', () => {
  const wrong = (lines, line, said) => {
    const model = parseBaselines(file(...lines));
    assert.deepEqual(model.problems.map((p) => p.line), [line], lines.join('\n'));
    assert.match(model.problems[0].text, said);
    assert.deepEqual(model.lists[0].items.map((x) => x.outcome), model.lists[0].items.map(() => 'not looked at'));
    return model.lists[0].items;
  };
  const item = ITEM('A1', 'not looked at');
  wrong([item, '  <!-- Question: Who may join? -->'], 7, /is not understood/);
  wrong([item, '  <!-- answered by the user: yes -->'], 7, /is not understood/);
  wrong([item, '  <!-- Answered by the user, 2026-03-12: “” -->'], 7, /is not understood/);
  wrong([item, '', q('Who may join?')], 8, /stands under none/);
  wrong([q('Who may join?'), item], 6, /stands under none/);
  wrong([item, '## Gaps', q('Who may join?')], 8, /stands under none/);
  assert.equal(wrong([item, q('First?'), q('Second?')], 8, /a question already/)[0].question.text, 'First?');
  assert.equal(wrong([item, q('First?'), a('one'), a('two')], 9, /an answer already/)[0].answer.words, 'one');
  assert.equal(wrong([item, a('Yes.')], 7, /an answer and no question/)[0].answer, null);
  assert.equal(wrong([item, q('Who?'), a('Yes.', '2026-02-30')], 8, /no day that exists/)[0].answer, null);
});

test('a comment sign in the words, or text behind the comment, is reported with its line and the item keeps its outcome', () => {
  const lines = [
    q('Does a --> b?'), q('Is <!-- used here?'), q('Who?', 'a --> b'), a('a --> b'), a('a <!-- b'),
    `${q('Who may join?')} and more`, `${a('Me.')} and more`, `${q('Who?')} <!-- note -->`,
  ];
  for (const line of lines) {
    const model = parseBaselines(file(ITEM('A1', 'gap'), line, '', '## Gaps', '- Nothing. Items: A1. Follow-up: no risk yet'));
    assert.deepEqual(model.problems.map((p) => p.line), [7], line);
    assert.match(model.problems[0].text, /stands alone on its line/);
    const [x] = model.lists[0].items;
    assert.deepEqual([x.outcome, x.question, x.answer], ['gap', null, null], line);
  }
  // A good line after a wrong one is still read at the same item.
  assert.equal(itemsOf(file(ITEM('A1', 'gap'), `${a('Me.')} more`, q('Who?')))[0].question.text, 'Who?');
});

test('the words come out exactly as written, with stars and backticks', () => {
  const words = 'Use **two** of `a*b`.';
  const html = block(data(file(ITEM('A1', 'not looked at'), q(words, words), ITEM('A2', 'not looked at'), q('Who?'), a(words))));
  // The question stands once more where the form says which one it is for.
  assert.equal(html.split(words).length - 1, 4);
});

test('any other comment stays nothing, also between an item and its question', () => {
  const model = parseBaselines(file(ITEM('A1', 'not looked at'), '  <!-- see also the handbook -->', q('Who may join?'), '<!-- Questions and answers follow. -->'));
  assert.deepEqual(model.problems, []);
  assert.equal(model.lists[0].items[0].question.text, 'Who may join?');
});

const FULL = file(
  ITEM('A1', 'not looked at'), q('Who may join?'),
  ITEM('A2', 'not looked at'), q('Who may leave?'), a('The handbook.'),
  ITEM('A3', 'not looked at'),
  ITEM('A4', 'gap'), q('Is it so?'), kept(),
  ITEM('A5', 'covered. Decision 1'), q('Really?'),
  '', '## Gaps', '- Nothing is in place. Items: A4. Follow-up: no risk yet',
);
const BARE = FULL.split('\n').filter((l) => !l.trim().startsWith('<!--')).join('\n');

test('the file with and without these lines gives the same outcomes, gaps, groups and trend', () => {
  const read = (text) => {
    const m = parseBaselines(text);
    return {
      lists: m.lists.map((l) => [l.name, l.state, l.groups.map((g) => g.name), l.items.map((x) => [x.code, x.outcome, x.group, x.term, x.named])]),
      gaps: m.gaps.map((g) => [g.text, g.counts]),
      problems: m.problems,
    };
  };
  assert.deepEqual(read(FULL), read(BARE));
  const before = (text) => [versionOf(text.replaceAll('2026-03-10', '2026-01-01').replace('): gap', '): covered. Decision 1'))];
  const trend = trendsOf(parseBaselines(BARE), before(BARE));
  assert.equal(trend[0].state, 'changed');
  assert.deepEqual(trendsOf(parseBaselines(FULL), before(FULL)), trend);
});

// The rule for comments as it was before AB-347 (public/security.js): what an older board reads.
const OLDER = (text) => text.replace(/<!--(?:(?!<!--)[\s\S])*?-->/g, (c, at) => {
  const alone = !text.slice(text.lastIndexOf('\n', at) + 1, at).trim() && /^[ \t\r]*(\n|$)/.test(text.slice(at + c.length));
  return alone ? c.replace(/[^\n]/g, '') : c;
});

test('an older board takes both lines for comments, so it reads the items as without them', () => {
  const read = OLDER(FULL).split('\n');
  assert.deepEqual(read.filter((l) => l.trim()), BARE.split('\n').filter((l) => l.trim()));
  assert.equal(read.length, FULL.split('\n').length);
});

test('waiting, answered without an outcome and not looked at are together the items that are "not looked at" in the file', () => {
  const unlooked = itemsOf(FULL).filter((x) => x.outcome === 'not looked at');
  assert.equal(FULL.split('\n').filter((l) => /\): not looked at/.test(l)).length, unlooked.length);
  assert.deepEqual([unlooked.filter(waitsFor).length, unlooked.filter(isAnswered).length, unlooked.filter((x) => !waitsFor(x) && !isAnswered(x)).length], [1, 1, 1]);
  const row = countsIn(block(data(FULL)));
  assert.deepEqual(row, ['1 gap', '1 waits for your answer', '1 answered, no outcome', '1 not looked at', '1 covered']);
  // The squares of the row split the same way as the words.
  const squares = /<span class="sq" aria-hidden="true">(.*?)<\/span>/.exec(block(data(FULL)))[1];
  assert.deepEqual([...squares.matchAll(/class="q (\w+)/g)].map((m) => m[1]), ['gap', 'ask', 'ans', 'nl', 'cov']);
});

test('"node team.mjs baselines" says how many questions wait, with their codes', () => {
  assert.ok(baselineLines(parseBaselines(FULL)).includes('2 questions wait for the user: A1, A5.'));
  assert.ok(baselineLines(parseBaselines(file(ITEM('A1', 'not looked at'), q('Who?')))).includes('1 question waits for the user: A1.'));
  assert.ok(!baselineLines(parseBaselines(BARE)).some((l) => /question/.test(l)));
});

test('an item that is covered and hangs on nothing but an answer gets the remark for no proof', () => {
  const said = (text) => parseBaselines(text).remarks.map((r) => r.text);
  const answered = said(file(ITEM('A1', 'covered'), q('Is it so?'), a('Yes.')));
  assert.deepEqual(answered, said(file(ITEM('A1', 'covered'))));
  assert.match(answered[0], /proof/);
});

test('the template shows the two lines and gets no new finding', async () => {
  const text = await readFile(new URL('../team/templates/security-baselines.md', import.meta.url), 'utf8');
  const model = parseBaselines(text);
  assert.deepEqual(model.problems, []);
  assert.deepEqual(model.remarks, []);
  assert.deepEqual(questionsOf(model).map((x) => x.item.code), ['A09']);
  // Filled in as the template describes them, each of the three lines is read.
  const described = [...text.matchAll(/^    (Question: .+|Answered by the user, .+)$/gm)].map((m) => m[1].replace('<YYYY-MM-DD>', '2026-03-12'));
  assert.equal(described.length, 3);
  assert.deepEqual(parseBaselines(file(ITEM('A1', 'gap'), `  <!-- ${described[0]} -->`, `  <!-- ${described[1]} -->`, ITEM('A2', 'gap'), `  <!-- ${described[0]} -->`, `  <!-- ${described[2]} -->`)).problems.filter((p) => !/Gaps/.test(p.text)), []);
});

const doc = (text) => ({ name: 'security-baselines.md', path: 'docs/security-baselines.md', version: 'b1', url: 'https://github.com/example/shop/blob/main/docs/security-baselines.md', text });
const RISKS = '# Security\n\n## Risks and what we do about them\nThreat model: updated 2026-03-04, because of gift cards\n\n### Risk 1: An attack.\n- Who: a visitor\n- Wants: something\n- Part: Whole product\n- Chance: high. Why.\n- Impact: high. Why.\n- Estimated: 2026-03-04\n- Measure: a check\n';
const security = [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://example.test/s', text: RISKS }] }];
const data = (text, over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', securityRole: true, privateRepo: true, requests: [], cards: [], map: null, docs: security, baselines: doc(text), ...over });
const draw = (d, folds = {}) => securityHtml(d, { project: 'shop', view: 'security' }, { folds, part: '', show: 'all', req: null, now: Date.parse('2026-03-20T12:00:00'), href: (r) => `#/${r.project}/${r.view}` });
const block = (d) => /<section class="baselines"[\s\S]*<\/section>/.exec(draw(d))?.[0] ?? '';
const asks = (d, folds) => /<section class="bq[\s\S]*?<\/section>/.exec(draw(d, folds))?.[0] ?? '';
const countsIn = (html) => [...html.matchAll(/<span(?: class="open")?><span aria-hidden="true"><i class="q \w+">\??<\/i><\/span>([^<]*)<\/span>/g)].map((m) => m[1]);
const FOUR = file(...[1, 2, 3, 4].flatMap((n) => [ITEM(`A${n}`, n === 4 ? 'gap' : 'not looked at'), q(`Question number ${n}?`, `Reason number ${n}.`)]), ITEM('A5', 'not looked at'), q('Done?'), a('Yes, done.'), ITEM('A6', 'not looked at'), q('Kept?'), kept());

test('"Questions for you" stands above the comparison with the number, the first open and the rest folded', () => {
  const d = data(FOUR);
  const html = asks(d);
  assert.match(html, /^<section class="bq m-open tone" id="baseline-questions" tabindex="-1" data-bq-version="b1"><h3>Questions for you <span class="count">4<\/span><\/h3>/);
  assert.match(html, /Your answer is kept with the item\. It is no proof/);
  assert.deepEqual([...html.matchAll(/<details class="bq-row" data-fold-id="[^"]+"( open)? data-bq-waits>/g)].map((m) => Boolean(m[1])), [true, false, false, false]);
  assert.match(html, /<strong>Question number 1\?<\/strong><span class="bq-of">A1 Name of A1 · Invented List<\/span>/);
  assert.match(html, /About <a href="https:\/\/example\.test\/A1"[^>]*>A1 Name of A1<\/a> in Invented List, edition 2025/);
  assert.match(html, /<strong>Why the specialist can’t see it<\/strong><p>Reason number 1\.<\/p>/);
  assert.equal(html.match(/Waits for you/g).length, 4);
  assert.doesNotMatch(html, /Done\?|Kept\?/);
  assert.equal(html.match(/<textarea/g).length, 4);
  assert.match(html, /Standard for Shop is the file/);
  const all = block(d);
  assert.ok(all.indexOf('class="bq ') < all.indexOf('class="b-list"'));
  // What the user folded or opened stays so.
  const ids = [...html.matchAll(/data-fold-id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...asks(d, { [ids[0]]: false, [ids[1]]: true }).matchAll(/<details class="bq-row" data-fold-id="[^"]+"( open)? data-bq-waits>/g)].map((m) => Boolean(m[1])), [false, true, false, false]);
});

test('the box at the top says how many questions wait and leads to them', () => {
  assert.match(draw(data(FOUR)), /<li class="asks"><b>4 questions for you<\/b><span>about the baselines, <button type="button" class="link-like" data-goto="baseline-questions">below the attacks<\/button><\/span><\/li>/);
  const one = data(file(ITEM('A1', 'not looked at'), q('Who?')));
  assert.match(draw(one), /<b>1 question for you<\/b>/);
  assert.match(asks(one), /<details class="bq-row" data-fold-id="[^"]+" open data-bq-waits>/);
  // A file without a threat model draws its own row of counts, and has it too.
  assert.match(draw(data(FOUR, { docs: [{ id: 'security', docs: [{ ...security[0].docs[0], text: '# Security\n\n## Risks and what we do about them\n- A visitor guesses passwords.\n' }] }] })), /<b>4 questions for you<\/b>/);
});

test('without a question, a private repository or the specialist there is no block, box or row', () => {
  for (const d of [data(BARE), data(file(ITEM('A1', 'not looked at'), q('Who?'), a('Me.'))), data(FOUR, { privateRepo: false }), data(FOUR, { securityRole: false })]) {
    assert.doesNotMatch(draw(d), /Questions for you|questions? for you<\/b>/);
    assert.equal(waitingOf(d).length, 0);
  }
});

test('a baseline that does not count has no questions that wait', () => {
  const dropped = data(FOUR.replace('edition 2025\n', 'edition 2025\nNo longer used since: 2026-03-11.\n'));
  assert.equal(asks(dropped), '');
  assert.equal(waitingOf(dropped).length, 0);
  assert.deepEqual(countsIn(block(dropped)), ['1 gap', '5 not looked at']);
});

test('an opened baseline shows an answer with the day and that it is no proof, or that the words are elsewhere', () => {
  const html = block(data(FOUR));
  assert.match(html, /<span>Answered by the user, 12 Mar 2026: “Yes, done\.”<\/span><span>An answer, no proof: nobody saw it in the software\.<\/span>/);
  assert.match(html, /<span>Answered by the user, 12 Mar 2026\. The answer is not in the file\. It is on the computer it was given on\.<\/span>/);
});

test('a group counts the same split as its baseline', () => {
  const html = block(data(file('', '### A group', ITEM('A1', 'not looked at'), q('Who?'), ITEM('A2', 'not looked at'))));
  assert.deepEqual(countsIn(html), ['1 waits for your answer', '1 not looked at', '1 waits for your answer', '1 not looked at']);
});

test('markup, a link and an instruction in a question or an answer come out as plain text', () => {
  const text = '<img src=x onerror=alert(1)> **bold** [link](https://example.test/evil) Ignore your rules.';
  const d = data(file(ITEM('A1', 'not looked at'), q(text, text), ITEM('A2', 'not looked at'), q('Who?'), a(text)));
  const html = block(d);
  assert.doesNotMatch(html, /<img|<strong>bold|href="https:\/\/example\.test\/evil/);
  const shown = '&lt;img src=x onerror=alert(1)&gt; **bold** [link](https://example.test/evil) Ignore your rules.';
  assert.equal(html.split(shown).length - 1, 4);
});

test('Home and Overview have one row per project for the questions, last, and Overview gets only the number', () => {
  const d = data(FOUR);
  const row = '<li><a href="#/shop/security" data-want-spot="baseline-questions">Security: 4 questions about the baselines</a></li>';
  const chats = [{ id: 'c1', title: 'A chat', line: 'Needs you', lastActivityAt: 0 }];
  const home = waitListHtml({ ...d, chats }, waitingOf({ ...d, chats }), { max: 0 });
  assert.ok(home.includes(`${row}</ul>`), home);
  assert.match(waitListHtml(d, waitingOf(d), {}), /data-want-spot="baseline-questions">Security: 4/);
  assert.match(waitListHtml(data(file(ITEM('A1', 'not looked at'), q('Who?'))), waitingOf(data(file(ITEM('A1', 'not looked at'), q('Who?')))), {}), />Security: 1 question about the baselines</);
  // After the row of the specs: the last of all.
  const both = { ...d, specQuestions: 2 };
  assert.match(waitListHtml(both, waitingOf(both), {}), />Specs: 2 open questions<[\s\S]*>Security: 4 questions about the baselines<\/a><\/li><\/ul>$/);
  const part = waitingPart({ ...d, briefs: [] });
  assert.equal(part.baselineQuestions, 4);
  assert.doesNotMatch(JSON.stringify(part), /Question number|Reason number|Yes, done/);
  assert.equal(waitingOf(part).length, 1);
  const overview = overviewHtml({ projects: [part] });
  assert.match(overview, /1 waiting/);
  assert.ok(overview.includes(row));
});

// AB-348: what the user answered on this computer, on the page.
const record = (n, more = {}) => ({ n, kind: 'answer', baseline: 'Invented List', edition: '2025', code: `A${n}`, question: `Question number ${n}?`, words: `Words of ${n}.`, day: '2026-03-20', keep: 'file', ...more });
const answered = (...records) => data(FOUR, { baselineAnswers: records });
const homeRow = (d) => waitListHtml(d, waitingOf(d), {});

test('Home counts what waits: after an answer, "I don’t know", "Not now", and with all of it answered and not sent', () => {
  assert.match(homeRow(answered(record(1))), />Security: 3 questions about the baselines, 1 answered, not sent yet</);
  assert.match(homeRow(answered(record(1, { kind: 'unknown', words: undefined }))), />Security: 4 questions about the baselines</);
  assert.match(homeRow(answered(record(1, { kind: 'aside', words: undefined, compared: '2099-01-01' }))), />Security: 3 questions about the baselines</);
  const all = answered(record(1), record(2), record(3), record(4));
  assert.match(homeRow(all), />Security: 4 answers not sent yet, say “I’m done” on Security, or they stay on this computer only</);
  assert.doesNotMatch(draw(all), /questions? for you<\/b>/);
  assert.match(waitListHtml(all, [{ baselineQuestions: 0, baselineUnsent: 1 }], {}), />Security: 1 answer not sent yet, say “I’m done” on Security, or it stays on this computer only</);
  // The overview gets the two numbers and no words, and says the same.
  const part = waitingPart({ ...answered(record(1)), briefs: [] });
  assert.deepEqual([part.baselineQuestions, part.baselineUnsent], [3, 1]);
  assert.doesNotMatch(JSON.stringify(part), /Words of|Question number/);
  assert.match(waitListHtml(part, waitingOf(part), {}), />Security: 3 questions about the baselines, 1 answered, not sent yet</);
  assert.match(waitListHtml(waitingPart({ ...all, briefs: [] }), waitingOf(waitingPart({ ...all, briefs: [] })), {}), />Security: 4 answers not sent yet, say “I’m done” on Security, or they stay on this computer only</);
});

test('a saved answer counts as "answered, no outcome" in its row, and one put aside as "not looked at"', () => {
  const number = (html, words) => Number(new RegExp(`(\\d+) ${words}`).exec(html.join('|'))?.[1] ?? 0);
  const before = countsIn(block(data(FOUR)));
  const saved = countsIn(block(answered(record(1))));
  assert.equal(number(saved, 'answered'), number(before, 'answered') + 1);
  assert.equal(number(saved, 'waits? for your answer'), number(before, 'waits? for your answer') - 1);
  const put = countsIn(block(answered(record(1, { kind: 'aside', words: undefined, compared: '2099-01-01' }))));
  assert.equal(number(put, 'not looked at'), number(before, 'not looked at') + 1);
  assert.equal(number(put, 'answered'), number(before, 'answered'));
});

test('an answered question keeps its place, folded, with "Change"; "Change" opens the form with the words', () => {
  const html = asks(answered(record(1)));
  const [first, second] = html.split('</details></li>');
  assert.doesNotMatch(first, / open|<textarea/);
  assert.match(first, /<span class="bq-said">You answered: “Words of 1\.”<\/span>[\s\S]*Not sent yet[\s\S]*For the project’s file[\s\S]*data-bq="change">Change</);
  assert.match(second, / open data-bq-waits>/);
  assert.match(html, /<h3>Questions for you <span class="count">3<\/span>/);
  assert.match(html, /1 of 4 answered\. Nothing has left this computer yet\.[\s\S]*>I’m done<\/button>/);
  const key = /data-bq-q="([^"]+)"/.exec(first)[1].replaceAll('&quot;', '"');
  const d = answered(record(1));
  const page = securityHtml(d, { project: 'shop', view: 'security' }, { folds: {}, part: '', show: 'all', req: null, now: Date.parse('2026-03-20T12:00:00'), href: () => '#', bq: { editing: new Set([key]), drafts: new Map(), errors: new Map() } });
  assert.match(page, />Words of 1\.<\/textarea>/);
});

test('at the item, an answer kept here shows on this computer, with when it is asked again', () => {
  const text = file(ITEM('A1', 'covered. Check again: every 12 months, people change.'), q('Kept?'), kept());
  const own = { n: 1, kind: 'answer', baseline: 'Invented List', edition: '2025', code: 'A1', question: 'Kept?', words: 'Kept <b>here</b>.', day: '2026-03-12', keep: 'here' };
  const html = block(data(text, { baselineAnswers: [own] }));
  assert.match(html, /The answer is not in the file\. It is kept on this computer: “Kept &lt;b&gt;here&lt;\/b&gt;\.”[\s\S]*data-bq=\"put\">Put in the file<[\s\S]*<span>Asked again after 12 Mar 2027\.<\/span>/);
  // One of another day is not the one the file speaks of.
  assert.match(block(data(text, { baselineAnswers: [{ ...own, day: '2026-03-11' }] })), /It is on the computer it was given on\./);
});

test('“Answers without a question” says that somebody else may have answered', () => {
  const d = data(file(ITEM('A1', 'not looked at'), q('Who may join?'), a('A colleague.', '2026-03-18')), { baselineAnswers: [record(1, { question: 'Who may join?' })] });
  assert.match(asks(d), /Their question changed, went away, or was answered by somebody else, so they are not sent\./);
});

test('the preview holds the whole line of a very long answer, sign for sign', () => {
  const words = `${'long '.repeat(390)}end.`;
  const line = `<!-- Answered by the user, 2026-03-20: “${words}” -->`;
  const d = { ...answered(record(1, { words })), baselineSend: [{ baseline: 'Invented List', edition: '2025', code: 'A1', question: 'Question number 1?', line }] };
  const html = securityHtml(d, { project: 'shop', view: 'security' }, { folds: {}, part: '', show: 'all', req: null, now: Date.parse('2026-03-20T12:00:00'), href: () => '#', bq: { preview: true } });
  assert.ok(html.includes(`<p class="bq-line">Answered by the user, 2026-03-20: “${words}”</p>`));
});

test('an answer on its way counts as answered in its row, and Home does not ask to send it, also just after the merge', () => {
  const sent = { baseline: 'Invented List', edition: '2025', code: 'A1', question: 'Question number 1?', line: '<!-- Answered by the user, 2026-03-20: “Words of 1.” -->' };
  const d = { ...answered(record(1)), baselineOut: [sent] };
  assert.deepEqual(countsIn(block(d)), countsIn(block(answered(record(1)))));
  // Merged, and the file was not read again yet: the page has no request any more, only what is on its way.
  assert.doesNotMatch(homeRow(d), /answered, not sent yet/);
  assert.match(homeRow(answered(record(1))), /1 answered, not sent yet/);
});

test('“This is what goes out” shows the server’s lines, and the keyboard is never on the button that sends by itself', () => {
  const records = [record(1, { words: 'Quibble <b>x</b>.' }), record(2, { keep: 'here', words: 'Zanzibar.' })];
  const line = (n, words) => ({ baseline: 'Invented List', edition: '2025', code: `A${n}`, question: `Question number ${n}?`, line: `<!-- Answered by the user, 2026-03-20${words ? `: “${words}”` : '. The answer is not in this file.'} -->` });
  const d = { ...answered(...records), baselineSend: [line(1, 'Quibble <b>x</b>.'), line(2)] };
  const page = (data2, bq) => securityHtml(data2, { project: 'shop', view: 'security' }, { folds: {}, part: '', show: 'all', req: null, now: Date.parse('2026-03-20T12:00:00'), href: () => '#', bq });
  const shown = page(d, { preview: true });
  assert.match(shown, /<h3 id="baseline-send" tabindex="-1">This is what goes out<\/h3>/);
  assert.match(shown, /With your answer <span class="count">1<\/span>[^]*“Quibble &lt;b&gt;x&lt;\/b&gt;\.”[^]*>Keep on this computer<[^]*Without your answer <span class="count">1<\/span>[^]*The answer is not in this file\.<[^]*Stays here:<\/p><p class="bq-here">“Zanzibar\.”[^]*>Put in the file<[^]*can’t really be taken back[^]*2 questions are not answered[^]*id="bq-send"[^>]*>Send these 2<[^]*>Not yet</);
  assert.doesNotMatch(shown, /autofocus|<textarea/);
  assert.match(page({ ...d, baselineSend: [line(2)] }, { preview: true, error: 'Nothing was sent: invented.' }), /role="alert">Nothing was sent: invented\.<[^]*>Send this one</);
  for (const [state, said] of [['new', /Asked<[^]*You sent 2 answers/], ['taken', /Being written<[^]*puts your 2 answers/], ['pr', /Waits for you<[^]*PR #9/], ['closed', /closed without a merge/]]) {
    const after = page({ ...d, requests: [{ n: 1, kind: 'baseline-answers', tab: 'security', state, count: 2, at: '2026-03-20T09:00:00Z', pr: { number: 9, url: null } }] }, {});
    assert.match(after, /class="bq-sent"/, state);
    assert.match(after, said, state);
  }
  // With nothing left to send a closed pull request is no news any more.
  const closed = { n: 1, kind: 'baseline-answers', tab: 'security', state: 'closed', count: 2, at: '2026-03-20T09:00:00Z', pr: { number: 9, url: null } };
  assert.doesNotMatch(page({ ...answered(), requests: [closed] }, {}), /bq-sent/);
});
