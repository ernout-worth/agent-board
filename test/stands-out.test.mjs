// The top of "The last 14 days" on Team (AB-132): the sentences and the list. Every number is invented.
process.env.TZ = 'Europe/Amsterdam';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { periodsAt } from '../src/periods.mjs';
import { sentences, standsOutHtml, STANDS_COUNTED } from '../public/stands-out.js';
import { NUMBERS_COUNTED } from '../public/team-numbers.js';

const now = new Date(2026, 11, 28, 15).getTime();
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ \./g, '.').trim();
const SUBJECTS = ['waiting', 'conflicts', 'rounds', 'findings', 'bugs'];
const parties = (more) => Object.fromEntries(['you', 'reviewer', 'coder', 'ticket'].map((p) => [p, { ms: more?.[p] ?? 0 }]));
/** `verdicts` in the order of the list. */
const numbers = (verdicts, more = {}) => ({
  periods: periodsAt(now),
  finished: { last: 21, before: 19 },
  waiting: { began: '2026-01-01T00:00:00Z', last: { parties: parties({ you: 5, coder: 2 }) } },
  conflicts: { last: { why: null }, before: { why: null } },
  compare: SUBJECTS.map((subject, i) => ({ subject, verdict: verdicts[i] })),
  ...more,
});
const said = (...verdicts) => sentences(numbers(verdicts)).join(' ');
/** The sentences as a reader counts them. */
const count = (text) => text.split(/\.(?: |$)/).filter(Boolean).length;
const all = { waiting: true, conflicts: true, rounds: true, findings: true, bugs: true };
const html = (verdicts, more, has = all) => standsOutHtml({ id: 'lemon' }, numbers(verdicts, more), has);

test('what is worse comes first, then what is better, then the findings, at most three', () => {
  assert.equal(said('more', 'more', 'fewer', 'same', 'few'), 'Work waits longer than before, most of all for you. More tickets had a merge conflict. Fewer tickets had to go back to the coder.');
  assert.equal(said('fewer', 'fewer', 'more', 'more', 'more'), 'More tickets had to go back to the coder. More bugs were found after merging. Work waits less than before; what still waits is most of all for you.');
  for (const verdicts of [['fewer', 'fewer', 'fewer', 'fewer', 'fewer'], ['more', 'more', 'fewer', 'more', 'fewer'], ['fewer', 'fewer', 'more', 'more', 'more']]) assert.equal(count(said(...verdicts)), 3);
  assert.equal(said('same', 'same', 'same', 'more', 'fewer'), 'Fewer bugs were found after merging. More tickets had findings in their reviews.');
  assert.equal(said('same', 'same', 'same', 'fewer', 'same'), 'Fewer tickets had findings in their reviews.');
  assert.equal(said('same', 'fewer', 'same', 'same', 'same'), 'Fewer tickets had a merge conflict.');
});

test('waiting says on whom most of all, and nothing about that when no time is anybody’s', () => {
  for (const [party, text] of [['reviewer', 'for the reviewer'], ['coder', 'for a coder'], ['ticket', 'on other tickets']]) {
    assert.deepEqual(sentences(numbers(['more', 'same', 'same', 'same', 'same'], { waiting: { last: { parties: parties({ [party]: 9, you: 1 }) } } })), [`Work waits longer than before, most of all ${text}.`]);
  }
  for (const [verdict, text] of [['more', 'Work waits longer than before.'], ['fewer', 'Work waits less than before.']]) {
    assert.deepEqual(sentences(numbers([verdict, 'same', 'same', 'same', 'same'], { waiting: { last: { parties: parties() } } })), [text]);
  }
});

test('when nothing is clearly different it says why, and nothing about what was not measured', () => {
  assert.equal(said('same', 'same', 'same', 'same', 'few'), 'About the same as the 14 days before.');
  assert.equal(said('unmeasured', 'same', 'same', 'same', 'few'), 'About the same as the 14 days before, as far as it was measured.');
  assert.equal(said('unmeasured', 'unmeasured', 'few', 'few', 'unmeasured'), 'Not enough was measured to say if it goes better or worse.');
  // With enough finished tickets, too few is about what was measured of them: nothing says the period was small.
  assert.equal(said('few', 'few', 'few', 'few', 'few'), 'Too few tickets to say if it goes better or worse.');
  assert.doesNotMatch(html(['few', 'few', 'few', 'few', 'few']), /From 10 finished/);
  assert.equal(said('unmeasured', 'unmeasured', 'fewer', 'same', 'few'), 'Fewer tickets had to go back to the coder. The rest is about the same, or not measured yet.');
});

test('bugs that only the tester reports say why they are not compared, without a colour', () => {
  const page = html(['same', 'same', 'same', 'same', 'tester']);
  assert.match(words(page), /Bugs found Not compared: the tester finds more when they test more$/);
  assert.match(page, /<span class="tm-verdict">Not compared: /);
  assert.equal(said('same', 'same', 'same', 'same', 'tester'), 'About the same as the 14 days before, as far as it was measured.');
  assert.equal(said('more', 'same', 'same', 'same', 'tester'), 'Work waits longer than before, most of all for you. The rest is about the same, or not measured yet.');
  assert.match(STANDS_COUNTED, /The tester’s bugs are not compared, because the tester finds more when they test more\./);
});

test('every mark has its words, findings have no colour, and each line links to its block', () => {
  const page = html(['more', 'fewer', 'same', 'more', 'few']);
  assert.match(words(page), /Next to the 14 days before Waiting ▲ Clearly longer Merge conflicts ▼ Clearly fewer Repair rounds = About the same Findings in reviews ▲ Clearly more Bugs found Too few to compare/);
  assert.match(page, /<span class="tm-verdict is-worse"><span aria-hidden="true">▲<\/span> Clearly longer/);
  assert.match(page, /<span class="tm-verdict is-better"><span aria-hidden="true">▼<\/span> Clearly fewer/);
  assert.match(page, /<span class="tm-verdict"><span aria-hidden="true">▲<\/span> Clearly more/);
  for (const at of ['waiting', 'conflicts', 'rounds', 'findings', 'bugs']) assert.match(page, new RegExp(`<a id="team-to-${at}" href="#/lemon/team" data-team-jump="team-${at}">`));
  assert.match(words(html(['fewer', 'more', 'fewer', 'fewer', 'unmeasured'])), /Clearly shorter .* Clearly more .* Bugs found Not measured$/);
  // A block that is not on the page gets no link.
  const without = html(['few', 'few', 'few', 'few', 'few'], {}, { ...all, waiting: false });
  assert.doesNotMatch(without, /data-team-jump="team-waiting"/);
  assert.match(without, /<span class="tm-line"><span>Waiting<\/span>/);
  assert.equal(standsOutHtml({ id: 'lemon' }, { ...numbers([]), compare: undefined }, all), '');
});

test('a small project and a board that only just started say from when it compares', () => {
  const small = words(html(['few', 'few', 'few', 'few', 'few'], { finished: { last: 5, before: 3 } }));
  assert.match(small, /With 5 and 3 finished tickets, one odd ticket changes everything\. The numbers below are right, but they are no trend\. From 10 finished tickets in both periods, the board compares them\./);
  assert.doesNotMatch(small, /since/);
  // Only one period small: which one, and nothing about one odd ticket.
  const one = (last, before) => sentences(numbers(['few', 'few', 'few', 'few', 'few'], { finished: { last, before } })).join(' ');
  assert.equal(one(57, 0), 'Too few tickets to say if it goes better or worse. The 14 days before have no finished ticket.');
  assert.equal(one(21, 9), 'Too few tickets to say if it goes better or worse. The 14 days before have only 9 finished tickets.');
  assert.equal(one(1, 30), 'Too few tickets to say if it goes better or worse. These 14 days have only 1 finished ticket.');
  const began = new Date(2026, 11, 20, 10).getTime();
  const late = html(['unmeasured', 'unmeasured', 'fewer', 'same', 'few'], {
    waiting: { began: new Date(began).toISOString(), last: { parties: parties() } },
    conflicts: { last: { why: null }, before: { why: { kind: 'since', at: began } } },
    compare: [{ subject: 'waiting', verdict: 'unmeasured', only: 'before' }, { subject: 'conflicts', verdict: 'unmeasured', only: 'before' }],
  });
  assert.match(words(late), /The board keeps waiting times and merge conflicts since 20 December\. It can compare them from 17 January\./);
  assert.match(words(late), /Waiting Not measured before Merge conflicts Not measured before/);
  assert.match(STANDS_COUNTED, /less than 2 times in 100/);
  assert.ok(NUMBERS_COUNTED.includes(STANDS_COUNTED));
});
