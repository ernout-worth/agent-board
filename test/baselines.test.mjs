// The comparison with the baselines in docs/security-baselines.md: the reader and `node team.mjs baselines`. Every outcome and
// gap here is one of an invented shop.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { baselineLines, countsOf, ORDER, parseBaselines } from '../public/baselines.js';
import { DEMO, DEMO_READ, TEMPLATE, TEMPLATE_READ } from './baselines-before.mjs';
import { fakeGh } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
const top = (code, name) => `https://top10.owasp.org/2025/${code}_2025-${name}/`;
const FILE = [
  '# Security baselines',
  '',
  'Compared: 2026-03-04, by the security specialist.',
  '',
  '## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025',
  `- A01 [Broken Access Control](${top('A01', 'Broken_Access_Control')}): covered. Risk 1`,
  `- A02 [Security Misconfiguration](${top('A02', 'Security_Misconfiguration')}): partly. Decision 4`,
  `- A05 [Injection](${top('A05', 'Injection')}): gap. Risk 2`,
  `- A09 [Security Logging and Alerting Failures](${top('A09', 'Security_Logging_and_Alerting_Failures')}): not looked at`,
  '',
  '## [OWASP API Security Top 10](https://api-security.owasp.org/), edition 2023',
  'Not compared: the shop has no API.',
  '',
  '## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0',
  '- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. The shop makes no calls.',
  '',
  '## Gaps',
  '- The till takes a note from a customer as it comes,',
  '  also from a stranger. Items: A05. Follow-up: Risk 2, ticket #12',
  '',
].join('\n');
const at = (text, part) => text.split('\n').findIndex((l) => l.includes(part)) + 1;

test('the template reads without a problem, with the six outcomes, a list that is not used, one that is not compared yet, groups and both kinds of gaps', async () => {
  const model = parseBaselines(await read('team/templates/security-baselines.md'), { risks: [1] });
  assert.deepEqual(model.problems, []);
  assert.equal(model.state, 'compared');
  assert.deepEqual(model.lists.map((l) => [l.name, l.edition]), [['OWASP Top 10', '2025'], ['OWASP API Security Top 10', '2023'], ['OWASP Top 10 for LLM Applications', '2026'], ['OWASP ASVS', '5.0.0'], ['<Another baseline that this project uses>', '1.0']]);
  assert.deepEqual(model.lists.map((l) => l.state), ['compared', 'not used', 'not yet', 'compared', 'compared']);
  assert.deepEqual(model.lists.map((l) => l.groups.length), [0, 0, 0, 0, 2]);
  const items = model.lists.flatMap((l) => l.items);
  assert.deepEqual([...new Set(items.map((i) => i.outcome))].sort(), ['arranged elsewhere', 'covered', 'does not apply', 'gap', 'not looked at', 'partly']);
  assert.ok(items.every((i) => i.url?.startsWith('https://') && i.name && i.code));
  assert.ok(model.lists[1].reason && !model.lists[1].items.length);
  assert.deepEqual(model.gaps.map((g) => [g.items, g.organisation]), [[['A05'], false], [['5.01.02'], true]]);
});

test('the date, the lists with their items and the gaps are read as written', () => {
  const model = parseBaselines(FILE, { risks: [1, 2] });
  assert.deepEqual(model.problems, []);
  assert.deepEqual([model.state, model.compared], ['compared', '2026-03-04']);
  const [web, api, asvs] = model.lists;
  assert.equal(web.url, 'https://top10.owasp.org/2025/');
  assert.deepEqual(web.items.map((i) => [i.code, i.name, i.outcome, i.note, i.risks]).slice(0, 2), [['A01', 'Broken Access Control', 'covered', 'Risk 1', [1]], ['A02', 'Security Misconfiguration', 'partly', 'Decision 4', []]]);
  assert.equal(web.items[3].outcome, 'not looked at');
  assert.deepEqual([api.reason, api.items], ['the shop has no API.', []]);
  assert.deepEqual([asvs.edition, asvs.items[0].note], ['5.0.0', 'The shop makes no calls.']);
  const [gap] = model.gaps;
  assert.deepEqual([gap.text, gap.items, gap.risks, gap.tickets], ['- The till takes a note from a customer as it comes, also from a stranger.'.slice(2), ['A05'], [2], [12]]);
});

test('each mistake gives a line with its number, and the rest of the file still reads', () => {
  const cases = [
    [': covered. Risk 1', ': fine. Risk 1', /outcome of A01 is one of: covered, partly, gap, does not apply, not looked at/, 'fine.'],
    [`[Broken Access Control](${top('A01', 'Broken_Access_Control')})`, 'Broken Access Control', /A01 has no link/, 'Broken Access Control:'],
    ['does not apply. The shop makes no calls.', 'does not apply.', /V17 "does not apply" has no reason/, 'V17'],
    ['Items: A05. Follow-up: Risk 2,', 'Items: A05. Follow-up: Risk 7,', /Risk 7 is not in docs\/security\.md/, 'also from'],
    [': covered. Risk 1', ': covered. Risk 9', /Risk 9 is not in/, 'Risk 9'],
    ['- A02 [', '- A01 [', /A01 is there twice/, '): partly'],
    ['Items: A05.', 'Items: A06.', /"A06" is not an item/, 'also from'],
    ['ticket #12', 'later', /"later" is no follow-up/, 'also from'],
    ['Items: A05.', 'Items: .', /names no item/, 'also from'],
    ['Follow-up: Risk 2, ticket #12', '', /A gap is written as/, 'The till'],
    ['Not compared: the shop has no API.', 'Not compared:', /why this list is not compared/, 'Not compared:'],
    ['Not compared: the shop has no API.', 'No API here.', /An item is written as/, 'No API here.'],
    ['## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0', '## OWASP ASVS', /A list starts with/, '## OWASP ASVS'],
    ['Compared: 2026-03-04', 'Compared: March', /Write this line as "Compared/, 'March'],
    ['Not compared: the shop has no API.', '- no item here', /An item is written as/, 'no item here'],
    ['## Gaps\n', '## Gaps\nA stray line.\n', /A gap is written as/, 'A stray line.'],
    ['## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0', '## [OWASP API Security Top 10](https://asvs.owasp.org/), version 5.0.0', /"OWASP API Security Top 10" is there twice/, 'https://asvs'],
    ['by the security specialist.', 'by the security specialist.\nCompared: 2026-03-05', /This date is there twice/, '2026-03-05'],
  ];
  for (const [from, to, message, where] of cases) {
    assert.ok(FILE.includes(from), from);
    const text = FILE.replace(from, to);
    const model = parseBaselines(text, { risks: [1, 2] });
    const found = model.problems.find((p) => message.test(p.text));
    assert.ok(found, `${to}: ${JSON.stringify(model.problems)}`);
    // A gap that runs over two lines is named at its first.
    assert.equal(found.line, at(text, where) - (where === 'also from' ? 1 : 0), to);
    assert.equal(model.lists.length, 3, to);
    assert.equal(model.lists[0].items.length, 4, to);
  }
  const problems = (text) => parseBaselines(text).problems;
  const named = (text, line, message) => assert.ok(problems(text).some((p) => p.line === line && message.test(p.text)), `${message}: ${JSON.stringify(problems(text))}`);
  // A gap that no line under "Gaps" names, a list without anything, and a list that is not compared but has items.
  named(FILE.split('## Gaps')[0], at(FILE, 'A05 ['), /A05 is a gap, but no line under "## Gaps"/);
  named(FILE.replace('Not compared: the shop has no API.', ''), at(FILE, 'API Security'), /has no items/);
  const both = FILE.replace('## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0', '');
  named(both, at(FILE, 'API Security'), /not compared and yet has items/);
  named(FILE.replace('Compared:', 'Looked:'), 1, /no line "Compared:/);
  named('# Security baselines\n\nCompared: 2026-03-04, by the security specialist.\n', 1, /There is no list/);
});

const ITEM = (code, said) => `- ${code} [Name](https://example.test/${code}): ${said}`;
const HEAD = ['# Security baselines', '', 'Compared: 2026-03-04, by the security specialist.', '', '## [A list](https://example.test/list), edition 2025'];
const doc = (...lines) => [...HEAD, ...lines, ''].join('\n');

test('a line that can be read in two ways is named, and its item never counts as covered', () => {
  // Under an item: indented, whatever stands in front of it, or a word on a line of its own.
  const under = [...['', '+ ', '* ', '1. ', '1) ', 'a) ', '• ', '– ', '> ', '**', '| '].map((mark) => `  ${mark}${ITEM('A05', 'gap').slice(2)}`), '  A05 Injection: gap', '  Not compared: no API.', '  gap', '  but partly', 'gap', '| A05 | gap |'];
  for (const line of under) {
    const model = parseBaselines(doc(ITEM('A01', 'covered. Risk 1'), line));
    assert.ok(model.problems.some((p) => p.line === HEAD.length + 2), `${line}: ${JSON.stringify(model.problems)}`);
    assert.equal(model.lists[0].items[0].outcome, null, line);
    assert.equal(model.state, 'not compared', line);
  }
  // On the line of the item itself.
  for (const said of ['covered, gap', 'covered, partly', 'covered, partly or gap', 'covered - not looked at', 'covered. Gap', 'covered: but partly', 'covered. Risk 1, gap', 'covered. Risk 1 (gap)', 'covered. But the till is open', `covered. ${ITEM('A05', 'gap').slice(2)}`, 'covered - [a gap](x)', 'covered. [A05](x)', 'does not apply, partly. No shop.', 'does not apply. Covered elsewhere.', 'covered or partly', 'partly/gap', 'covered (gap)']) {
    const model = parseBaselines(doc(ITEM('A01', said)));
    assert.ok(model.problems.some((p) => p.line === HEAD.length + 1), `${said}: ${JSON.stringify(model.problems)}`);
    assert.equal(model.lists[0].items[0].outcome, null, said);
  }
  // A gap that names an item which says nothing is missing.
  for (const said of ['covered', 'not looked at', 'does not apply. No till.']) {
    const model = parseBaselines(doc(ITEM('A01', said), '', '## Gaps', '- The till stays open. Items: A01. Follow-up: no risk yet'));
    assert.match(model.problems.map((p) => p.text).join(), /names it\. It is a gap or partly/, said);
    assert.equal(model.lists[0].items[0].outcome, null, said);
  }
  // Under a gap: what could stand on its own is named, never taken as its rest.
  const gap = ['', '## Gaps', '- The till stays open. Items: A01. Follow-up: Risk 1'];
  for (const line of ['  + Another. Items: A01. Follow-up: no risk yet', '  1. Another one', '  • Another one', '  A05 [Name](x): gap', '  A05 Injection: gap', '  Not compared: no API.', '  Another gap. Items: A01. Follow-up: no risk yet', '  and more is missing']) {
    const model = parseBaselines(doc(ITEM('A01', 'gap'), ...gap, line));
    assert.ok(model.problems.length, `${line}: ${JSON.stringify(model.gaps)}`);
  }
  // Also before the gap is complete.
  for (const line of ['  + Another', '  A05 [Name](x): gap', '  **Another**']) {
    const model = parseBaselines(doc(ITEM('A01', 'gap'), '', '## Gaps', '- The till stays open.', line, '  Items: A01. Follow-up: no risk yet'));
    assert.ok(model.problems.some((p) => p.line === HEAD.length + 5), `${line}: ${JSON.stringify(model.problems)}`);
  }
});

test('every risk behind an item or a gap is read and checked', () => {
  for (const said of ['covered. Risk 1 and 9', 'covered. Risk 1, 9', 'covered. Risks 1, 9', 'covered. Risks 1 and 9', 'covered. Risk #9', 'covered. Risk 1; risk 9', 'covered. Risk 1 & 9', 'covered. [Risk 9](security.md)', 'does not apply. See risks 1 and 9.', 'does not apply. See risk 1, risk 9.']) {
    assert.deepEqual(parseBaselines(doc(ITEM('A01', said)), { risks: [1] }).problems.map((p) => p.text), ['Risk 9 is not in docs/security.md.'], said);
  }
  const gap = parseBaselines(doc(ITEM('A01', 'gap'), '', '## Gaps', '- Open. Items: A01. Follow-up: Risks 1 and 9, tickets #3, #4'), { risks: [1] });
  assert.deepEqual([gap.problems.map((p) => p.text), gap.gaps[0].risks, gap.gaps[0].tickets], [['Risk 9 is not in docs/security.md.'], [1, 9], [3, 4]]);
  // What it hangs on: nothing, a ticket, a decision however it is written.
  for (const said of ['covered', 'covered.', 'covered. Decision 4', 'partly. D171 and ticket #12', 'covered. [decision 4](adr/0004.md)', 'covered. [Sign-in by mail](adr/0004.md), ADR-0004', 'gap. Risk 1.']) {
    const model = parseBaselines(doc(ITEM('A01', said)));
    assert.deepEqual(model.problems.filter((p) => !/is a gap, but/.test(p.text)), [], said);
    assert.ok(model.lists[0].items[0].outcome, said);
  }
});

test('a follow-up is a risk, a ticket or "no risk yet", and nothing else', () => {
  for (const follow of ['', 'decision 4', 'D171', 'Risk 1, decision 4', 'no risk yet, Risk 1', 'the lead']) {
    const model = parseBaselines(doc(ITEM('A01', 'gap'), '', '## Gaps', `- Open. Items: A01. Follow-up: ${follow}`));
    assert.ok(model.problems.some((p) => /is no follow-up/.test(p.text)), `${follow}: ${JSON.stringify(model.problems)}`);
  }
});

test('no file, or a file in which nothing was looked at, is "not compared"', () => {
  for (const text of [null, undefined, '', '  \n']) assert.deepEqual(parseBaselines(text), { state: 'not compared', compared: null, lists: [], gaps: [], problems: [], remarks: [] });
  const nothing = FILE.replace(/: (covered|partly|gap|does not apply)[^\n]*/g, ': not looked at').split('## Gaps')[0];
  const model = parseBaselines(nothing);
  assert.deepEqual([model.problems, model.state, model.compared], [[], 'not compared', '2026-03-04']);
  assert.equal(parseBaselines(FILE.replace('Compared: 2026-03-04, by the security specialist.', '')).state, 'not compared');
});

test('a file in the form of before AB-306 reads the same, without a problem', () => {
  const shape = (text) => {
    const m = parseBaselines(text);
    return {
      state: m.state, compared: m.compared, by: m.by, problems: m.problems,
      lists: m.lists.map((l) => [l.name, l.edition, l.reason, ...l.items.map((i) => [i.code, i.outcome, i.note, ...i.risks].join(' | '))]),
      gaps: m.gaps.map((g) => [g.text, g.items.join(), g.risks.join(), g.tickets.join()]),
    };
  };
  assert.deepEqual(shape(TEMPLATE), TEMPLATE_READ);
  assert.deepEqual(shape(DEMO), DEMO_READ);
  assert.deepEqual([TEMPLATE_READ.problems, DEMO_READ.problems, DEMO_READ.lists[3].length], [[], [], 20]);
  // Every baseline has the date of the file, and so has every item that was looked at.
  const { lists, gaps } = parseBaselines(DEMO);
  assert.deepEqual(lists.map((l) => [l.state, l.compared, l.by, l.closed]), [['compared', '2026-12-12', 'the security specialist', null], ['compared', '2026-12-12', 'the security specialist', null], ['not used', null, null, null], ['compared', '2026-12-12', 'the security specialist', null]]);
  assert.deepEqual(lists[0].items.slice(1, 4).map((x) => x.checked), ['2026-12-12', null, '2026-12-12']);
  assert.ok(gaps.every((g) => g.counts && !g.organisation));
  // What reads as text in that form stays text, also when it looks like something new.
  for (const said of ['does not apply. We checked: nobody uploads a file.', 'does not apply. Arranged elsewhere by the bank.', 'does not apply. Not until: there is a till.']) {
    const model = parseBaselines(doc(ITEM('A01', said)));
    assert.deepEqual([model.problems, model.lists[0].items[0].outcome, model.lists[0].items[0].note], [[], 'does not apply', said.slice(16)], said);
  }
  const on = parseBaselines(doc(ITEM('A01', 'gap'), '', '## Gaps', '- The till waits', '  2.5 seconds too long. Items: A01. Follow-up: no risk yet'));
  assert.deepEqual([on.problems, on.gaps[0].text], [[], 'The till waits 2.5 seconds too long.']);
});

const LIST = (name, edition, ...lines) => [`## [${name}](https://example.test/), ${edition}`, ...lines, ''];
const GAPS = (...lines) => ['## Gaps', ...lines];
const whole = (...lines) => ['# Security baselines', ...lines.flat(), ''].join('\n');
const DAY = 'Compared: 2026-03-04, by the security specialist.';
const said = (model) => model.problems.map((p) => `${p.line}: ${p.text}`);
/** That these lines, and no other, are reported: [the number of the line or text that stands in it, what is said about it]. */
function reports(text, ...wanted) {
  const { problems } = parseBaselines(text);
  assert.equal(problems.length, wanted.length, JSON.stringify(problems));
  wanted.forEach(([part, message], i) => {
    assert.equal(problems[i].line, typeof part === 'number' ? part : at(text, part), `${part}: ${JSON.stringify(problems)}`);
    assert.match(problems[i].text, message);
  });
}

test('a code is the code of its source: letters, digits, dots and hyphens', () => {
  const codes = ['A01', 'V6', 'S6.1', 'AB.CD-01', '5.01.01', '5.1', 'API10', 'a.2b', 'AB.CD'];
  const model = parseBaselines(doc(...codes.map((c) => ITEM(c, 'gap')), '', '## Gaps', `- Open. Items: ${codes.join(', ')}. Follow-up: no risk yet`));
  assert.deepEqual([model.problems, model.lists[0].items.map((x) => x.code), model.gaps[0].items], [[], codes, codes]);
  for (const code of ['5', '501', 'The', 'e-mail', '5-1', '2026-03-04', '5.', '.5', '5..1', 'A_1', '-A1']) reports(doc(ITEM('A01', 'not looked at'), ITEM(code, 'not looked at')), [`- ${code} [`, /is no code\. A code has letters and a digit/]);
  // Under a gap a new item is never its rest, whatever its code looks like.
  for (const line of ['  S6.1 [Name](x): gap', '  5.01.01 Name: arranged elsewhere. The bank.']) {
    const text = doc(ITEM('A01', 'gap'), '', '## Gaps', '- Open.', line, '  Items: A01. Follow-up: no risk yet');
    assert.ok(parseBaselines(text).problems.some((p) => p.line === at(text, line)), line);
  }
});

test('a code that is there more than once has the name before it, and the edition when the name is there twice', () => {
  const two = [LIST('A list', 'edition 2021', DAY, ITEM('A05', 'gap')), LIST('A list', 'edition 2025', DAY, 'Replaces: edition 2021.', ITEM('A05', 'gap'), ITEM('A06', 'gap')), LIST('Shop, and till', 'version 1.0', DAY, ITEM('A05', 'gap'), ITEM('8.05.01', 'gap'))];
  const asks = (items) => parseBaselines(whole(...two, GAPS(`- Open. Items: ${items}. Follow-up: no risk yet`)));
  const found = (items) => asks(items).gaps[0].asks.map((a) => a.items.map((x) => `${x.list} ${x.code}`).join() || (a.unclear ? 'unclear' : 'none'));
  // As few words as it takes. The name of a baseline can have a comma in it.
  assert.deepEqual(found('A06, 8.05.01, a list 2021 A05, A list edition 2025 A05, Shop, and till A05, Shop, and till, version 1.0 8.05.01'), ['1 A06', '2 8.05.01', '0 A05', '1 A05', '2 A05', '2 8.05.01']);
  assert.deepEqual(asks('A06, Shop, and till A05').gaps[0].items, ['A06', 'Shop, and till A05']);
  assert.deepEqual(found('A05, A list A05, A07, Other A06, A list 2021 A06'), ['unclear', 'unclear', 'none', 'none', 'none']);
  const text = whole(...two, GAPS('- Open. Items: A05, A06, 8.05.01, A07. Follow-up: no risk yet'));
  // Nobody knows which A05 it is: none of them is called a gap without a line as well.
  reports(text, ['- Open.', /"A05" is an item of more than one list: A list, edition 2021 and A list, edition 2025 and Shop, and till, version 1\.0\. Put the name and the edition before it, such as "A list 2021 A05"/], ['- Open.', /"A07" is not an item/]);
  const names = whole(LIST('One', 'version 1', DAY, ITEM('A05', 'gap')), LIST('Two', 'version 1', DAY, ITEM('A05', 'covered')), GAPS('- Open. Items: A05. Follow-up: no risk yet'));
  reports(names, ['- Open.', /Put the name before it, such as "One A05"\.$/]);
  assert.deepEqual(parseBaselines(names).lists.map((l) => l.items[0].outcome), ['gap', 'covered']);
  // Twice in one baseline is still a mistake.
  reports(doc(ITEM('A01', 'not looked at'), ITEM('A01', 'partly')), [': partly', /A01 is there twice/]);
});

test('every baseline has a date of its own, or that of the file', () => {
  const model = parseBaselines(whole('Compared: 2026-01-01, by the first.', LIST('One', 'version 1', 'Compared: 2026-02-02, by the second.', ITEM('A01', 'partly')), LIST('Two', 'version 1', ITEM('A02', 'partly')), LIST('Three', 'version 1', 'Compared: 2026-03-03.', ITEM('A03', 'partly'))));
  assert.deepEqual([model.problems, model.lists.map((l) => [l.compared, l.by])], [[], [['2026-02-02', 'the second'], ['2026-01-01', 'the first'], ['2026-03-03', null]]]);
  // No date at the top is right as long as every baseline that was compared has one.
  const own = whole(LIST('One', 'version 1', DAY, ITEM('A01', 'partly')), LIST('Two', 'version 1', 'Not compared yet.'), LIST('Three', 'version 1', ITEM('A03', 'not looked at')));
  assert.deepEqual([parseBaselines(own).problems, parseBaselines(own).state], [[], 'compared']);
  reports(whole(LIST('One', 'version 1', DAY, ITEM('A01', 'partly')), LIST('Two', 'version 1', ITEM('A02', 'partly'))), ['[Two]', /"Two" does not say when it was compared/]);
  // One that is there and can't be read is never replaced by the date of the file.
  for (const line of ['Compared: March', 'Compared: 12 March 2026, by me.', 'Compared: 2026-02-30', 'Compared:']) {
    const text = whole(DAY, LIST('One', 'version 1', line, '', ITEM('A01', 'partly')));
    reports(text, [4, /Write this line as "Compared/]);
    assert.deepEqual([parseBaselines(text).lists[0].compared, parseBaselines(text).state, parseBaselines(text).lists[0].items[0].checked], [null, 'not compared', null], line);
  }
  // It is said once, with or without a date at the top.
  reports(whole(LIST('One', 'version 1', 'Compared: March', ITEM('A01', 'partly'))), ['March', /Write this line as/]);
  reports(whole('Compared: March', LIST('One', 'version 1', ITEM('A01', 'partly'))), ['March', /Write this line as/]);
  const late = whole(DAY, LIST('One', 'version 1', ITEM('A01', 'partly'), '', 'Compared: 2026-05-05'));
  reports(late, ['2026-05-05', /"Compared:" stands right under the heading/]);
  assert.equal(parseBaselines(late).lists[0].compared, null);
  reports(whole(LIST('One', 'version 1', DAY, 'Compared: 2026-05-05', ITEM('A01', 'partly'))), ['2026-05-05', /is there twice in this list/]);
});

test('groups: every item knows its own, and what stands above the first is reported', () => {
  const lines = ['### Doors', ITEM('5.1', 'covered. Risk 1'), ITEM('5.2', 'gap'), '### Tills', ITEM('6.1', 'partly')];
  const model = parseBaselines(doc(...lines, '', '## Gaps', '- Open. Items: 5.2. Follow-up: no risk yet'));
  assert.deepEqual([model.problems, model.lists[0].groups.map((g) => g.name), model.lists[0].items.map((x) => [x.code, x.group, x.outcome])], [[], ['Doors', 'Tills'], [['5.1', 'Doors', 'covered'], ['5.2', 'Doors', 'gap'], ['6.1', 'Tills', 'partly']]]);
  assert.equal(parseBaselines(doc(ITEM('5.1', 'partly'))).lists[0].items[0].group, null);
  reports(doc(ITEM('5.0', 'partly'), ...lines.slice(0, 2)), ['- 5.0', /5\.0 stands above the first group/]);
  reports(doc(...lines.slice(0, 2), '### doors', ITEM('5.3', 'partly')), ['### doors', /The group "doors" is there twice/]);
  assert.equal(parseBaselines(doc(...lines.slice(0, 2), '### doors', ITEM('5.3', 'partly'))).lists[0].items[1].group, 'Doors');
  reports(doc(...lines.slice(0, 2), '### Empty'), ['### Empty', /The group "Empty" has no items/]);
  // A group ends with its baseline, and one with the same name in another is another.
  const next = whole(DAY, LIST('One', 'version 1', '### Doors', ITEM('5.1', 'partly')), LIST('Two', 'version 1', ITEM('6.1', 'partly')), LIST('Three', 'version 1', '### Doors'));
  assert.deepEqual(parseBaselines(next).lists.map((l) => l.items.map((x) => x.group)), [['Doors'], [null], []]);
  assert.match(said(parseBaselines(next)).join(), /The group "Doors" has no items/);
  // A line about the whole baseline does not belong in a group: it would look like a date of the group.
  reports(doc('### Doors', 'Compared: 2026-05-05', ITEM('5.1', 'partly')), ['2026-05-05', /stands right under the heading/]);
});

test('arranged elsewhere has a place, may have an end, and is never covered and never a gap', () => {
  const item = (said) => parseBaselines(doc(ITEM('A01', said))).lists[0].items[0];
  assert.deepEqual(['outcome', 'where', 'until'].map((k) => item('arranged elsewhere. Statement of the host, 2026. Until: 2027-05-01.')[k]), ['arranged elsewhere', 'Statement of the host, 2026', '2027-05-01']);
  assert.deepEqual(['outcome', 'where', 'until'].map((k) => item('Arranged elsewhere: the bank')[k]), ['arranged elsewhere', 'the bank', null]);
  assert.deepEqual(['outcome', 'where', 'until', 'checked'].map((k) => item('arranged elsewhere. The bank. Checked: 2026-02-02. Until: 2027-05-01')[k]), ['arranged elsewhere', 'The bank', '2027-05-01', '2026-02-02']);
  for (const none of ['arranged elsewhere', 'arranged elsewhere.', 'arranged elsewhere. Until: 2027-05-01.']) {
    reports(doc(ITEM('A01', none)), ['- A01', /A01 is arranged elsewhere, but it does not say where/]);
    assert.equal(item(none).outcome, null, none);
  }
  reports(doc(ITEM('A01', 'arranged elsewhere. The bank. Until: May 2027.')), ['- A01', /A01: Write "Until: <YYYY-MM-DD>\."/]);
  // An end is only for what is arranged elsewhere.
  reports(doc(ITEM('A01', 'covered. Risk 1. Until: 2027-05-01.')), ['- A01', /After the outcome of A01 stands only what it hangs on/]);
  // In no list of gaps.
  const named = doc(ITEM('A01', 'arranged elsewhere. The bank.'), '', '## Gaps', '- Open. Items: A01. Follow-up: no risk yet');
  reports(named, ['- A01', /A01 is "arranged elsewhere", but a line under "## Gaps" names it/]);
  assert.equal(parseBaselines(named).lists[0].items[0].outcome, null);
  assert.deepEqual(countsOf([item('arranged elsewhere. The bank.'), item('covered. Risk 1'), item('arranged elsewhere')]), [{ outcome: null, n: 1 }, { outcome: 'covered', n: 1 }, { outcome: 'arranged elsewhere', n: 1 }]);
});

test('the counts have one order, and an outcome that no item has is not in them', () => {
  assert.deepEqual(ORDER, ['gap', 'partly', 'not looked at', null, 'covered', 'arranged elsewhere', 'does not apply']);
  assert.deepEqual(countsOf([{ outcome: 'covered' }, { outcome: 'gap' }, { outcome: 'covered' }]), [{ outcome: 'gap', n: 1 }, { outcome: 'covered', n: 2 }]);
  assert.deepEqual(countsOf([]), []);
});

test('proof can be a file of the project between backticks, and other loose text is still reported', () => {
  const read1 = (said) => parseBaselines(doc(ITEM('A01', said))).lists[0].items[0];
  const item = read1('covered. `src/orders.mjs`, `test/orders.test.mjs`');
  assert.deepEqual([item.outcome, item.files, item.note], ['covered', ['src/orders.mjs', 'test/orders.test.mjs'], '`src/orders.mjs`, `test/orders.test.mjs`']);
  const mixed = read1('covered. Risk 1, `app/[id]/(shop)/page.tsx` and `.env.example`, ticket #3, decision 2.');
  assert.deepEqual([mixed.risks, mixed.files, mixed.tickets, mixed.decisions], [[1], ['app/[id]/(shop)/page.tsx', '.env.example'], [3], 1]);
  assert.deepEqual(read1('covered. `src/a,b.mjs`, `./Makefile`').files, ['src/a,b.mjs', './Makefile']);
  for (const loose of ['`really`', '`it is fine`', '`/etc/passwd`', '`../other/a.mjs`', '`src/../../a.mjs`', '`https://example.test/a`', '`C:\\a.mjs`', '`src/`', '``', '`src/a.mjs` and more', 'Risk 1, `src/a.mjs`, 2', 'src/a.mjs', '`src/a.mjs` `src/b.mjs`']) {
    reports(doc(ITEM('A01', `covered. ${loose}`)), ['- A01', /After the outcome of A01 stands only what it hangs on/]);
    assert.equal(read1(`covered. ${loose}`).outcome, null, loose);
  }
  // It names what it could not read as it was written.
  assert.match(said(parseBaselines(doc(ITEM('A01', 'covered. `not, a file`'))))[0], /"`not, a file`" is none of these/);
  // A file is no follow-up of a gap.
  reports(doc(ITEM('A01', 'gap'), '', '## Gaps', '- Open. Items: A01. Follow-up: Risk 1, `src/a.mjs`'), ['- Open.', /is no follow-up/]);
});

test('something covered without proof, or with only a ticket, is a remark and no mistake', () => {
  const text = doc(ITEM('A01', 'covered'), ITEM('A02', 'covered. Ticket #3'), ITEM('A03', 'covered. Risk 1'), ITEM('A04', 'covered. Decision 1, ticket #3'), ITEM('A05', 'covered. `src/a.mjs`'), ITEM('A06', 'partly'), ITEM('A07', 'covered. Loose'));
  const model = parseBaselines(text);
  assert.deepEqual(model.remarks, [{ line: at(text, '- A01'), text: 'A01 is covered with no proof. Proof is a file with its test, a decision or a risk.' }, { line: at(text, '- A02'), text: 'A02 is covered with only a ticket. Proof is a file with its test, a decision or a risk.' }]);
  assert.deepEqual(model.problems.map((p) => p.line), [at(text, '- A07')]);
});

test('a gap for the organisation stands alone in its line', () => {
  const gap = (follow) => parseBaselines(doc(ITEM('A01', 'gap'), '', '## Gaps', `- Open. Items: A01. Follow-up: ${follow}`));
  for (const follow of ['the organisation.', 'the organisation', 'The organization', 'organisation']) {
    const model = gap(follow);
    assert.deepEqual([model.problems, model.gaps[0].organisation, model.gaps[0].risks, model.gaps[0].tickets, model.lists[0].items[0].outcome], [[], true, [], [], 'gap'], follow);
  }
  for (const follow of ['the organisation, Risk 1', 'ticket #3 and the organisation', 'the organisation, no risk yet']) {
    const model = gap(follow);
    assert.equal(model.gaps[0].organisation, false, follow);
    assert.match(said(model).join(), /for the organisation or for the software/, follow);
  }
  assert.equal(gap('no risk yet').gaps[0].organisation, false);
});

test('an item can have a last check and a term, and a term has a reason', () => {
  const item = (line) => parseBaselines(doc(ITEM('A01', line))).lists[0].items[0];
  const all = item('covered. Risk 1. Checked: 2026-02-02. Check again: every 6 months, suppliers change. Often.');
  assert.deepEqual([all.outcome, all.note, all.risks, all.checked, all.term], ['covered', 'Risk 1.', [1], '2026-02-02', { months: 6, reason: 'suppliers change. Often' }]);
  assert.deepEqual([item('partly').checked, item('partly').term], ['2026-03-04', null], 'without one the date of its baseline holds');
  assert.deepEqual(item('gap. Check again: every 1 month, it is new. Checked: 2026-02-02.').term, { months: 1, reason: 'it is new' });
  const reason = item('does not apply. We checked: no till. Checked: 2026-02-02.');
  assert.deepEqual([reason.note, reason.checked], ['We checked: no till.', '2026-02-02']);
  // Never looked at is never checked.
  assert.equal(item('not looked at').checked, null);
  reports(doc(ITEM('A01', 'not looked at. Checked: 2026-02-02.')), ['- A01', /A01 is not looked at, so it was never checked/]);
  for (const [line, message] of [
    ['partly. Checked: February.', /A01: Write "Checked: <YYYY-MM-DD>\."/], ['partly. Checked: 2026-02-02, by me.', /A01: Write "Checked/], ['partly. Checked: 2026-02-02. Checked: 2026-02-03.', /A01: "Checked:" is there twice/],
    ['partly. Check again: every 6 months.', /A01: This term has no reason/], ['partly. Check again: every 6 months, .', /A01: This term has no reason/], ['partly. Check again: twice a year, it is new.', /A01: Write a term as/], ['partly. Check again: every 0 months, it is new.', /A01: Write a term as/],
  ]) {
    reports(doc(ITEM('A01', line)), ['- A01', message]);
    assert.equal(item(line).outcome, 'partly', line);
  }
  // A date that can't be read is not that of the baseline.
  assert.equal(item('partly. Checked: February.').checked, null);
});

test('a baseline that is not compared yet is not one that does not fit', () => {
  const model = parseBaselines(whole(LIST('One', 'version 1', 'Not compared yet.'), LIST('Two', 'version 1', 'Not compared: no API.')));
  assert.deepEqual([model.problems, model.state, model.lists.map((l) => [l.state, l.reason])], [[], 'not compared', [['not yet', null], ['not used', 'no API.']]]);
  // Only a heading: not compared yet, and the file should say so.
  const bare = whole(DAY, LIST('One', 'version 1'));
  assert.equal(parseBaselines(bare).lists[0].state, 'not yet');
  reports(bare, ['[One]', /"One" has no items\. .*"Not compared yet\."/]);
  reports(doc('Not compared yet.', 'Not compared yet'), [HEAD.length + 2, /"Not compared yet" is there twice/]);
  reports(doc('Not compared yet.', ITEM('A01', 'partly')), [HEAD.length, /is not compared and yet has items/]);
  // With items in it, it is not one that does not fit.
  assert.equal(parseBaselines(doc('Not compared: no API.', ITEM('A01', 'not looked at'))).lists[0].state, 'not yet');
  reports(doc('Not compared yet.', 'Not compared: no API.'), [HEAD.length, /can't be both/]);
  reports(doc(DAY, 'Not compared yet.'), [HEAD.length, /is not compared and yet has a date/]);
  reports(doc(DAY, 'Not compared: no API.'), [HEAD.length, /is not compared and yet has a date/]);
});

const closed = (text) => parseBaselines(text).lists.map((l) => l.closed);
const OLD = LIST('A list', 'edition 2021', DAY, ITEM('A05', 'gap'));

test('the old edition counts until the new one is compared, and then neither do its gaps', () => {
  const file = (...newer) => whole(OLD, LIST('A list', 'edition 2025', 'Replaces: edition 2021.', ...newer), LIST('Other', 'version 1', DAY, ITEM('B1', 'gap')), GAPS('- Old. Items: A list 2021 A05. Follow-up: no risk yet', '- Both. Items: A list 2021 A05, B1. Follow-up: no risk yet'));
  const gaps = (text) => parseBaselines(text).gaps.map((g) => g.counts);
  for (const newer of [['Not compared yet.'], [ITEM('A05', 'not looked at')]]) {
    assert.deepEqual([said(parseBaselines(file(...newer))), closed(file(...newer)), gaps(file(...newer))], [[], [null, null, null], [true, true]], newer[0]);
  }
  const done = file(DAY, ITEM('A05', 'partly'));
  assert.deepEqual([said(parseBaselines(done)), closed(done), gaps(done)], [[], ['replaced', null, null], [false, true]]);
  // What was compared stays readable, and nobody has to keep its gaps.
  assert.equal(parseBaselines(done).lists[0].items[0].outcome, 'gap');
  assert.deepEqual(said(parseBaselines(done.replace(/- Old.*\n- Both.*/, '- New. Items: B1. Follow-up: no risk yet'))), []);
  // A new one without a readable date was not compared as far as the board knows.
  assert.deepEqual(closed(file('Compared: March', ITEM('A05', 'partly'))), [null, null, null]);
  // A gap that names something that is not there counts: nobody knows what it is about.
  assert.deepEqual(gaps(done.replace('Items: A list 2021 A05. ', 'Items: A list 2021 A05, A99. ')), [true, true]);
  assert.deepEqual(gaps(done.replace('Items: A list 2021 A05. ', 'Items: . ')), [true, true]);
});

test('a baseline can replace one with another name, and one that was replaced already', () => {
  const renamed = whole(OLD, LIST('Another, list', 'version 2', 'Replaces: A list, edition 2021.', DAY, ITEM('A06', 'partly')));
  assert.deepEqual([said(parseBaselines(renamed)), closed(renamed), parseBaselines(renamed).lists[1].replaces.name], [[], ['replaced', null], 'A list']);
  // 2023 was never compared: with 2025 done neither of the two before it counts.
  const three = whole(OLD, LIST('A list', 'edition 2023', 'Replaces: edition 2021.', 'Not compared yet.'), LIST('A list', 'edition 2025', 'Replaces: edition 2023.', DAY, ITEM('A05', 'partly')));
  assert.deepEqual([said(parseBaselines(three)), closed(three)], [[], ['replaced', 'replaced', null]]);
  const comma = whole(LIST('A, b', 'version 1', DAY, ITEM('A05', 'partly')), LIST('C', 'version 2', 'Replaces: A, b, version 1.', DAY, ITEM('A06', 'partly')));
  assert.deepEqual([said(parseBaselines(comma)), closed(comma)], [[], ['replaced', null]]);
});

test('the same name twice, and a line about an older edition that is not right, are reported', () => {
  const twice = (a, b) => whole(LIST('A list', a, DAY, ITEM('A05', 'partly')), LIST('A list', b, DAY, ITEM('A06', 'partly')));
  // The line to add names the older one, wherever it stands in the file.
  reports(twice('edition 2021', 'edition 2025'), [6, /"A list" is there twice\. Write "Replaces: edition 2021\." under the heading of edition 2025\.$/]);
  reports(twice('version 10.0', 'version 9.0'), [6, /Write "Replaces: version 9\.0\." under the heading of version 10\.0\.$/]);
  reports(twice('edition 2021', 'edition 2021'), [6, /"A list" is there twice\.$/]);
  assert.deepEqual(closed(twice('edition 2021', 'edition 2025')), [null, null], 'the board does not choose');
  const replaces = (line) => whole(OLD.map((l) => l.replace('gap', 'partly')), LIST('Other', 'version 2', line, DAY, ITEM('A06', 'partly')));
  for (const [line, message] of [
    ['Replaces: edition 2021.', /This file has no Other, edition 2021/], ['Replaces: A list, version 2021.', /has no A list, version 2021/], ['Replaces: A list, edition 2020.', /has no A list, edition 2020/], ['Replaces: Other, version 2.', /has no Other, version 2/],
    ['Replaces: the old one.', /Write this line as "Replaces/], ['Replaces:', /Write this line as "Replaces/],
  ]) {
    reports(replaces(line), [line, message]);
    assert.deepEqual(closed(replaces(line)), [null, null], line);
  }
  // Two that replace each other: both are reported, and both keep counting.
  const each = whole(LIST('One', 'version 1', 'Replaces: Two, version 1.', DAY, ITEM('A05', 'partly')), LIST('Two', 'version 1', 'Replaces: One, version 1.', DAY, ITEM('A06', 'partly')));
  assert.deepEqual(said(parseBaselines(each)).map((x) => /replace each other/.test(x)), [true, true]);
  assert.deepEqual(closed(each), [null, null]);
  // One before such a pair is not a part of it.
  const third = whole(LIST('Zero', 'version 1', 'Replaces: One, version 1.', DAY, ITEM('A07', 'partly')), each.split('\n').slice(1).join('\n'));
  assert.deepEqual([said(parseBaselines(third)).map((x) => /: (One|Two), version 1 and the one it replaces/.test(x)), closed(third)], [[true, true], [null, 'replaced', null]]);
  // The newer one may stand first, and one with another name may stand between.
  const first = whole(LIST('A list', 'edition 2025', 'Replaces: Edition 2021.', DAY, ITEM('A06', 'partly')), LIST('A list', 'edition 2021', DAY, ITEM('A05', 'partly')));
  assert.deepEqual([said(parseBaselines(first)), closed(first)], [[], [null, 'replaced']]);
  const between = whole(LIST('A list', 'edition 2021', DAY, ITEM('A05', 'partly')), LIST('B list', 'edition 2023', 'Replaces: A list, edition 2021.', DAY, ITEM('A06', 'partly')), LIST('A list', 'edition 2025', 'Replaces: B list, edition 2023.', DAY, ITEM('A07', 'partly')));
  assert.deepEqual([said(parseBaselines(between)), closed(between)], [[], ['replaced', 'replaced', null]]);
});

test('a baseline that is no longer used does not count from the start, and stays readable', () => {
  const file = (line) => whole(LIST('One', 'version 1', line, DAY, ITEM('A01', 'gap'), ITEM('A02', 'covered')), LIST('Two', 'version 1', DAY, ITEM('B1', 'partly')), GAPS('- Open. Items: A01. Follow-up: no risk yet'));
  const model = parseBaselines(file('No longer used since: 2026-05-05.'));
  assert.deepEqual([model.problems, model.remarks, model.lists.map((l) => [l.closed, l.dropped]), model.gaps[0].counts, model.lists[0].items[0].outcome], [[], [], [['dropped', '2026-05-05'], [null, null]], false, 'gap']);
  // Without the line, or with one that can't be read, it counts.
  for (const line of ['', 'No longer used since: May.', 'No longer used since:']) {
    const counts = parseBaselines(file(line));
    assert.deepEqual([counts.lists[0].closed, counts.gaps[0].counts, counts.problems.length], [null, true, line ? 1 : 0], line);
  }
  reports(file('No longer used since: May.'), ['since: May', /Until then this baseline counts/]);
  // Also one that is not compared, and one that never was.
  assert.deepEqual(closed(whole(LIST('One', 'version 1', 'No longer used since: 2026-05-05.', 'Not compared yet.'), LIST('Two', 'version 1', DAY, ITEM('B1', 'partly')))), ['dropped', null]);
  // A newer edition that was dropped before it was compared leaves the old one as it is.
  const dropped = (...rest) => closed(whole(OLD, LIST('A list', 'edition 2025', 'Replaces: edition 2021.', 'No longer used since: 2026-05-05.', ...rest)));
  assert.deepEqual([dropped('Not compared yet.'), dropped(DAY, ITEM('A05', 'partly'))], [[null, 'dropped'], ['replaced', 'dropped']]);
});

test('"None." says that a project uses no baseline', () => {
  const none = parseBaselines('# Security baselines\n\nNone.\n');
  assert.deepEqual([none.state, none.problems, none.lists], ['none', [], []]);
  assert.equal(parseBaselines('None').state, 'none');
  // Those it used before stay readable next to it. Without the line it says the same.
  const before = LIST('One', 'version 1', 'No longer used since: 2026-05-05.', DAY, ITEM('A01', 'partly'));
  for (const text of [whole('None.', before), whole(before), whole('None.', LIST('One', 'version 1', 'Not compared: no API.'))]) assert.deepEqual([parseBaselines(text).state, parseBaselines(text).problems], ['none', []], text);
  // Next to one that is in use it is a mistake, and then that one holds.
  const both = whole('None.', LIST('One', 'version 1', DAY, ITEM('A01', 'partly')));
  reports(both, ['None.', /"None\." says that this project uses no baseline, but the file has "One"/]);
  assert.equal(parseBaselines(both).state, 'compared');
  assert.equal(parseBaselines(whole('None.', LIST('One', 'version 1', 'Not compared yet.'))).state, 'not compared');
  // An empty file, or one with only a title, does not say it.
  assert.equal(parseBaselines('# Security baselines\n').state, 'not compared');
  reports('# Security baselines\n', [1, /There is no list\. A project that uses no baseline has a line "None\."/]);
});

test('168 items in four groups: the counts of the groups together are those of the baseline', () => {
  const said168 = (i) => ['gap', 'partly', 'not looked at', 'covered. Risk 1', 'arranged elsewhere. The host', 'does not apply. No till', 'fine'][i % 7];
  const lines = Array.from({ length: 168 }, (_, i) => [...(i % 42 ? [] : [`### Group ${i / 42 + 1}`]), ITEM(`5.${String(Math.floor(i / 42) + 1).padStart(2, '0')}.${String((i % 42) + 1).padStart(2, '0')}`, said168(i))]).flat();
  const [list] = parseBaselines(doc(...lines)).lists;
  assert.deepEqual([list.items.length, list.groups.length], [168, 4]);
  assert.deepEqual(countsOf(list.items), ORDER.map((outcome) => ({ outcome, n: 24 })));
  for (const outcome of ORDER) assert.equal(list.groups.reduce((n, g) => n + (countsOf(list.items.filter((x) => x.group === g.name)).find((c) => c.outcome === outcome)?.n ?? 0), 0), 24, String(outcome));
});

test('the command says per baseline the date, the counts and whether it counts, and then what to look at', () => {
  const model = parseBaselines(whole(
    LIST('A list', 'edition 2025', 'Replaces: edition 2021.', DAY, ITEM('A05', 'gap'), ITEM('A06', 'covered'), ITEM('A07', 'arranged elsewhere. The bank. Until: 2027-01-01.'), ITEM('A08', 'gap')), OLD,
    LIST('Gone', 'version 1', 'No longer used since: 2026-05-05.', DAY, ITEM('C1', 'partly')), LIST('Two', 'version 1', 'Not compared yet.'), LIST('Three', 'version 1', 'Not compared: no till.'),
    GAPS('- Open. Items: A list 2025 A05. Follow-up: no risk yet', '- Policy. Items: A08. Follow-up: the organisation', '- Old. Items: A list 2021 A05. Follow-up: no risk yet')));
  assert.deepEqual(model.problems, []);
  assert.deepEqual(baselineLines(model), [
    'docs/security-baselines.md is right.',
    '- A list, edition 2025: compared on 2026-03-04, 4 items (2 gap, 1 covered, 1 arranged elsewhere). Counts.',
    '- A list, edition 2021: compared on 2026-03-04, 1 item (1 gap). Does not count: a newer one took its place.',
    '- Gone, version 1: compared on 2026-03-04, 1 item (1 partly). Does not count: no longer used since 2026-05-05.',
    '- Two, version 1: not compared yet. Does not count.',
    '- Three, version 1: not used. Does not count.',
    '2 gaps that count, 1 for the organisation.',
    'To look at, no mistakes:',
    `- Line ${model.remarks[0].line}: A06 is covered with no proof. Proof is a file with its test, a decision or a risk.`,
  ]);
  assert.deepEqual(baselineLines(parseBaselines('None.')), ['docs/security-baselines.md is right: this project uses no baseline.']);
  assert.equal(baselineLines(parseBaselines(whole(DAY, LIST('One', 'version 1', ITEM('A1.1', 'gap')), GAPS('- Open. Items: A1.1. Follow-up: no risk yet')))).at(-1), '1 gap that counts.');
});

test('`node team.mjs baselines` checks a file and the default branch, against the risks of docs/security.md', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'team-baselines-'));
  try {
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), join(dir, f), { recursive: true });
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'shop', name: 'Shop', code: 'S2AB', repo: 'example/shop' }, { id: 'new', name: 'New', code: 'N2AB' }] }));
    await mkdir(join(dir, 'branch'), { recursive: true });
    const path = join(dir, 'branch', 'security-baselines.md');
    const threats = ['## Risks and what we do about them', '- A till stays open.', ...[1, 2].flatMap((n) => [`### Risk ${n}: A.`, '- Who: a', '- Wants: b', '- Part: Whole product', '- Chance: low. c', '- Impact: low. d', '- Estimated: 2026-03-04'])].join('\n');
    const run = (gh, ...args) => new Promise((resolve) => execFile('node', ['team.mjs', 'baselines', ...args], { cwd: dir, env: { ...process.env, PATH: gh.path }, timeout: 30_000 }, (e, out, err) => resolve({ failed: Boolean(e), out, err })));

    // A file with docs/security.md next to it: nothing is asked of GitHub.
    const offline = await fakeGh({ isPrivate: true });
    await writeFile(path, FILE);
    await writeFile(join(dir, 'branch', 'security.md'), threats);
    const right = await run(offline, 'shop', path);
    assert.equal(right.out, `${baselineLines(parseBaselines(FILE)).join('\n')}\n`, right.err);
    assert.match(right.out, /^docs\/security-baselines\.md is right\.\n- [^\n]*compared on 2026-03-04, \d items? \(/);
    await writeFile(path, FILE.replace('Risk 2, ticket', 'Risk 7, ticket'));
    const wrong = await run(offline, 'shop', path);
    assert.ok(wrong.failed);
    assert.match(wrong.err, /is not right yet:\n- Line \d+: Risk 7 is not in docs\/security\.md\./);
    assert.deepEqual(await offline.calls(), []);

    await writeFile(path, FILE.replace(/: (covered|partly|gap|does not apply)[^\n]*/g, ': not looked at').split('## Gaps')[0]);
    assert.match((await run(offline, 'shop', path)).out, /^docs\/security-baselines\.md is right, but nothing is compared yet\.\n- [^\n]*not compared yet/);
    await writeFile(path, FILE);

    // No docs/security.md anywhere: the rest is checked, and it says the risks were not.
    await rm(join(dir, 'branch', 'security.md'));
    assert.match((await run(offline, 'new', path)).out, /is right[\s\S]*risks it names could not be checked\. There is no docs\/security\.md/);
    assert.match((await run(offline, 'new')).err, /no repository on GitHub\. Give the file/);
    assert.match((await run(offline, 'new', join(dir, 'none.md'))).err, /Not compared: there is no file/);

    // Without a file: the default branch.
    const online = await fakeGh({ isPrivate: true, security: threats, baselines: FILE.replace('covered.', 'fine.') });
    assert.match((await run(online, 'shop')).err, /outcome of A01 is one of/);
    assert.ok((await online.calls()).some((a) => a[1] === 'repos/example/shop/contents/docs/security-baselines.md'));
    const none = await run(await fakeGh({ isPrivate: true }), 'shop');
    assert.ok(none.failed);
    assert.match(none.err, /Not compared: GitHub gives no docs\/security-baselines\.md for Shop/);
    // Any other failure says it could not read, never that nothing is compared.
    const refused = await run(await fakeGh({ isPrivate: true, baselines: { error: 'HTTP 403' } }), 'shop');
    assert.ok(refused.failed);
    assert.match(refused.err, /Couldn’t read docs\/security-baselines\.md on GitHub: gh: invented \(HTTP 403\)/);
    assert.doesNotMatch(refused.err, /Not compared/);
  } finally {
    await removeTempDir(dir);
  }
});

test('the role and the lead say what the job is', async () => {
  assert.match(await read('team/roles/security.md'), /## The baselines\n[\s\S]+not a seal and not a score[\s\S]+becomes a risk in the threat model, on the same branch[\s\S]+send nothing of the project[\s\S]+No text of OWASP[\s\S]+only when the user merges/);
  assert.match(await read('team/roles/lead.md'), /node team\.mjs start security <project> baselines/);
});

test('the role says how both kinds of items are decided and what may be copied, and the lead where a source goes', async () => {
  const role = /\n## The baselines\n([\s\S]*?)\n## /.exec(await read('team/roles/security.md'))[1];
  const [organisation, application] = /\*\*No, only of process or organisation,\*\*([\s\S]*?)\*\*Yes, also,\*\*([\s\S]*?)\*\*In doubt\*\* it is the second kind/.exec(role).slice(1);
  assert.match(organisation, /`arranged elsewhere` when a source[\s\S]*`gap` with `Follow-up: the organisation\.`[\s\S]*`not looked at` when there is no source/);
  assert.match(application, /whatever the source says[\s\S]*`covered` only with proof there: a file and its test, a decision or a risk[\s\S]*`partly`[\s\S]*`gap` without proof\. An open ticket is no proof/);
  assert.match(role, /A certificate is no proof[\s\S]*Never write that a project "meets" a baseline[\s\S]*has an end date, or a term[\s\S]*a question at its item[\s\S]*`data\/<project>\/sources\/`[\s\S]*hold no text of it/);
  assert.match(role, /A paid standard[^\n]*a name in your own words[^\n]*also not the title[^\n]*read its licence first/);
  const lead = /\n## The baselines\n([\s\S]*?)\n## /.exec(await read('team/roles/lead.md'))[1];
  assert.match(lead, /you put it in `data\/<project>\/sources\/` on this computer\. Never put it, or text of it, in a repository/);
  assert.match(lead, /\*\*Questions for the user\.\*\*[^\n]*Don't repeat them one by one[^\n]*Until there is an answer the item is not looked at, or stays what it was/);
  assert.doesNotMatch(lead, /one list/);
});

test('a risk that is gone is a mistake only where a baseline counts', () => {
  const text = (...more) => whole(LIST('A list', 'edition 2021', DAY, ...more, ITEM('A05', 'gap. Risk 7'), ITEM('A06', 'covered. Risk 7')), LIST('Other', 'version 1', DAY, ITEM('B01', 'partly')), GAPS('- Old. Items: A05. Follow-up: Risk 7'));
  assert.deepEqual(parseBaselines(text('No longer used since: 2026-04-01.'), { risks: [1] }).problems, []);
  assert.equal(parseBaselines(text(), { risks: [1] }).problems.filter((p) => p.text === 'Risk 7 is not in docs/security.md.').length, 3);
});

const outcomeOf = (said) => { const m = parseBaselines(doc(ITEM('A01', said))); return [m.lists[0].items[0].outcome, m.problems.length]; };

test('a link to another item or to "arranged elsewhere" is no proof', () => {
  for (const name of ['Arranged elsewhere, at the host', '5.01.01', 'S6.1', 'AB.CD-01', 'A05']) assert.deepEqual(outcomeOf(`covered. [${name}](https://example.test/x)`), [null, 1], name);
  for (const name of ['Use one database', 'RFC-12', '0012-use-one-database', 'D12', 'v1.2']) assert.deepEqual(outcomeOf(`covered. [${name}](https://example.test/x)`), ['covered', 0], name);
  // A code with only a hyphen can be a decision too: it is an item when this file has it.
  assert.equal(parseBaselines(doc(ITEM('AB-01', 'partly'), ITEM('AB-02', 'covered. [AB-01](https://example.test/x)'))).problems.length, 1);
  // The words are a reason here, as they were before.
  const there = parseBaselines(doc(ITEM('A01', 'does not apply. Arranged elsewhere: the payment company.')));
  assert.deepEqual([there.problems, there.lists[0].items[0].outcome, there.lists[0].items[0].note], [[], 'does not apply', 'Arranged elsewhere: the payment company.']);
});

test('an end or a term that is not read is reported, and never stays unseen in the place', () => {
  for (const said of ['Contract. Until 2027-07-01.', 'Contract, until July 2027.', 'Contract, until 1 July.', 'Contract, until 2027.', 'Contract. Check again every 12 months, it runs on.', 'Contract, checked on 2026-01-01. Until: 2027-07-01.', 'Contract 2027-07-01.']) {
    assert.deepEqual(outcomeOf(`arranged elsewhere. ${said}`), ['arranged elsewhere', 1], said);
  }
  assert.match(said(parseBaselines(doc(ITEM('A01', 'arranged elsewhere. Contract, valid until: 2027-07-01.'))))[0], /The place ends with a point/);
  assert.deepEqual(outcomeOf('covered. Risk 1 Checked: 2026-02-03.'), ['covered', 0], 'only a place has to end');
  assert.deepEqual(outcomeOf('arranged elsewhere. Contract. Until 2027-07-01. Check again: soon.'), ['arranged elsewhere', 1], 'one mistake is said once');
  for (const said of ['Contract', 'Statement of 2026-01-15. Until: 2027-01-15.', 'Statement of 2026-01-15. Check again: every 12 months, it runs on.', 'The list checked by office 3.', 'Handbook, until further notice.', 'The host keeps this until decided otherwise.', 'The host, until marketing moves.', 'The host, until 3 shops close.']) {
    assert.deepEqual(outcomeOf(`arranged elsewhere. ${said}`), ['arranged elsewhere', 0], said);
  }
});

test('a reason with "checked:" or "check again:" in it stays a reason, unless a date or a term follows', () => {
  for (const said of ['Checked: all 3 shops have no calls.', 'Checked: 3 shops have no calls.', 'Checked: 24/7 by the host, no calls.', 'Checked: 2.5 years of orders, none.', 'Checked: 1/2 of the shops, none has calls.', 'Checked: 2.5-3 years of orders, none.', 'Checked: 3 marketing sites have no calls.', 'Checked: 2 decoders, no calls.', 'Checked: 3 may have calls, later.', 'No calls. Check again: when phase 2 starts.']) {
    const m = parseBaselines(doc(ITEM('A01', `does not apply. ${said}`)));
    assert.deepEqual([m.problems, m.lists[0].items[0].note], [[], said], said);
  }
  const item = parseBaselines(doc(ITEM('A01', 'does not apply. No calls. Checked: 2026-02-03. Check again: every 6 months, shops change.'))).lists[0].items[0];
  assert.deepEqual([item.note, item.checked, item.term], ['No calls.', '2026-02-03', { months: 6, reason: 'shops change' }]);
  for (const date of ['3 March 2026', '3 mar 2026', '3 Sept 2026', '3-3-2026', '3/3/26', '2026-13-40']) assert.equal(outcomeOf(`does not apply. No calls. Checked: ${date}.`)[1], 1, date);
});

test('with a contradiction in the newer edition the old one keeps counting', () => {
  const gap = GAPS('- Old. Items: A list 2021 A05. Follow-up: no risk yet');
  const two = (...rest) => parseBaselines(whole(OLD, LIST('A list', 'edition 2025', 'Replaces: edition 2021.', ...rest), gap));
  const counts = (m) => [m.lists[0].closed, m.gaps[0].counts];
  assert.deepEqual(counts(two(DAY, ITEM('A05', 'covered. Risk 1'))), ['replaced', false]);
  assert.deepEqual(counts(two(DAY, 'Not compared yet.', '', ITEM('A05', 'covered. Risk 1'))), [null, true]);
  assert.deepEqual(counts(two(DAY, 'Not compared: no till.', '', ITEM('A05', 'covered. Risk 1'))), [null, true]);
  // Its only item says covered, and a gap names it: then it is not known.
  const unknown = parseBaselines(whole(OLD, LIST('A list', 'edition 2025', 'Replaces: edition 2021.', DAY, ITEM('A05', 'covered. Risk 1')), GAPS('- New. Items: A list 2025 A05. Follow-up: no risk yet', '- Old. Items: A list 2021 A05. Follow-up: no risk yet')));
  assert.deepEqual([unknown.lists.map((l) => l.closed), unknown.gaps.map((g) => g.counts)], [[null, null], [true, true]]);
  assert.deepEqual(unknown.lists.map((l) => [l.state, l.compared]), [['compared', '2026-03-04'], ['not yet', null]]);
  assert.equal(parseBaselines(doc(ITEM('A01', 'covered. Risk 1'), '', '## Gaps', '- Open. Items: A01. Follow-up: no risk yet')).state, 'not compared');
  // Of two with another name that both replace it, the one that is compared took its place.
  const both = parseBaselines(whole(OLD, LIST('B list', 'version 1', 'Replaces: A list, edition 2021.', 'Not compared yet.'), LIST('C list', 'version 1', 'Replaces: A list, edition 2021.', DAY, ITEM('C1', 'partly'))));
  assert.deepEqual([both.lists[0].closed, both.lists[0].newer], ['replaced', 2]);
  const circle = parseBaselines(whole(LIST('A list', 'edition 1', 'Replaces: edition 2.', DAY, ITEM('A05', 'partly')), LIST('A list', 'edition 2', 'Replaces: edition 1.', DAY, ITEM('A05', 'partly'))));
  assert.deepEqual([circle.lists.map((l) => l.closed), circle.problems.map((p) => /replace each other/.test(p.text))], [[null, null], [true, true]]);
});

test('two newer editions that both replace the same one are reported, with the line to add', () => {
  const three = (last) => whole(LIST('A list', 'edition 1', DAY, ITEM('A05', 'partly')), LIST('A list', 'edition 2', 'Replaces: edition 1.', DAY, ITEM('A05', 'partly')), LIST('A list', 'edition 3', last, DAY, ITEM('A05', 'partly')));
  reports(three('Replaces: edition 1.'), ['edition 3', /Write "Replaces: edition 2\." under the heading of edition 3/]);
  assert.deepEqual(said(parseBaselines(three('Replaces: edition 2.'))), []);
});

test('an own date in another form is reported, and the date of the file does not take its place', () => {
  for (const line of ['Compared 2026-12-01, by x.', 'Compared on 2026-12-01.', '**Compared:** 2026-12-01', '- Compared: 2026-12-01.', 'Compared: 2026-13-01, by x.']) {
    const m = parseBaselines(whole(DAY, '', OLD.filter((l) => l !== DAY && !l.startsWith('- ')), ITEM('A05', 'partly'), '', LIST('A list', 'edition 2025', 'Replaces: edition 2021.', line, ITEM('A05', 'partly'))));
    assert.deepEqual([m.lists[1].compared, m.lists[0].closed, m.problems.length], [null, null, 1], line);
    assert.match(m.problems[0].text, /Write this line as "Compared/, line);
  }
});

test('a new edition that was compared and dropped later does not make the old one count again, and an edition that is not there is reported', () => {
  assert.deepEqual(closed(whole(OLD, LIST('A list', 'edition 2025', 'Replaces: edition 2021.', 'No longer used since: 2026-05-05.', DAY, ITEM('A05', 'partly')))), ['replaced', 'dropped']);
  reports(whole(LIST('A list', 'edition 2025', 'Replaces: edition 2017.', DAY, ITEM('A05', 'partly'))), ['Replaces:', /This file has no A list, edition 2017/]);
});

test('a very long line or very many baselines never keep the board busy', async () => {
  // Each at the largest size that the board reads. In a process of its own, so that a reader that hangs ends here too.
  const code = `
    import { parseBaselines } from ${JSON.stringify(new URL('../public/baselines.js', import.meta.url).href)};
    const top = ['# T', '', '## [A](https://example.test/), version 0', ${JSON.stringify(DAY)}, '- A1 [N](https://example.test/x): gap', ''];
    const fill = (part) => part.repeat(Math.ceil(200000 / part.length));
    const gap = (line) => parseBaselines([...top, '## Gaps', line].join('\\n')).problems.length;
    const newer = Array.from({ length: 2500 }, (_, i) => ['## [A](https://example.test/), version ' + (i + 1), 'Replaces: version ' + i + '.', '- A1 [N](https://example.test/x): partly', '']).flat();
    const editions = parseBaselines([...top.slice(0, 2), ${JSON.stringify(DAY)}, ...top.slice(2, 3), ...top.slice(4), ...newer].join('\\n'));
    console.log(JSON.stringify([gap('- ' + fill('Items: ')), gap('- x' + fill(' ') + 'y'), gap('- x Items: ' + fill('Q 1.1, ') + 'A1. Follow-up: no risk yet') > 1000, editions.problems.length, editions.lists.filter((l) => !l.closed).length]));`;
  const { stdout } = await new Promise((done, fail) => execFile(process.execPath, ['--input-type=module', '-e', code], { timeout: 30_000, killSignal: 'SIGKILL' }, (e, out) => (e ? fail(e) : done({ stdout: out }))));
  assert.deepEqual(JSON.parse(stdout), [2, 2, true, 0, 1]);
});

test('one that stands before two that replace each other, and a branch, end as well', () => {
  const one = (n, of) => LIST('A list', `edition ${n}`, ...(of ? [`Replaces: edition ${of}.`] : []), DAY, ITEM('A05', 'partly'));
  const circle = parseBaselines(whole(one(1, 2), one(2, 3), one(3, 2), one(4, 1)));
  assert.deepEqual(circle.lists.map((l) => l.closed), ['replaced', 'replaced', null, null]);
  assert.equal(circle.problems.filter((p) => /replace each other/.test(p.text)).length, 2);
  const branch = parseBaselines(whole(one(1), one(2, 1), one(3, 1), one(4, 2)));
  assert.deepEqual(said(branch).map((x) => x.replace(/^\d+: /, '')), ['"A list" is there twice. Write "Replaces: edition 2." under the heading of edition 3.', '"A list" is there twice. Write "Replaces: edition 3." under the heading of edition 4.']);
});

test('what is arranged elsewhere without an end date or a term is named as a remark, and the file stays right', () => {
  const at = (...lines) => parseBaselines(whole(LIST('One', 'version 1', ...lines, DAY, ITEM('A1', 'arranged elsewhere. The bank.'), ITEM('A2', 'arranged elsewhere. The bank. Until: 2027-01-01.'), ITEM('A3', 'arranged elsewhere. The bank. Check again: every 12 months, it has no end.'), ITEM('A4', 'partly'))));
  const model = at();
  assert.deepEqual([model.problems, model.remarks.map((r) => r.line), model.lists[0].items[0].outcome], [[], [4], 'arranged elsewhere']);
  assert.match(model.remarks[0].text, /^A1 is arranged elsewhere without an end date or a term/);
  assert.match(baselineLines(model).join('\n'), /is right\.\n[^]*To look at, no mistakes:\n- Line 4: A1 is arranged elsewhere/);
  assert.deepEqual(at('No longer used since: 2026-05-05.').remarks, [], 'one that does not count any more stays as it was');
});
