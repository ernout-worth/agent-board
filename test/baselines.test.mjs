// The comparison with OWASP in docs/security-baselines.md: the reader and `node team.mjs baselines`. Every outcome and
// gap here is one of an invented shop.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { parseBaselines } from '../public/baselines.js';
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

test('the template reads without a problem, with the five outcomes, a list that is not used and the gaps', async () => {
  const model = parseBaselines(await read('team/templates/security-baselines.md'), { risks: [1] });
  assert.deepEqual(model.problems, []);
  assert.equal(model.state, 'compared');
  assert.deepEqual(model.lists.map((l) => [l.name, l.edition]), [['OWASP Top 10', '2025'], ['OWASP API Security Top 10', '2023'], ['OWASP Top 10 for LLM Applications', '2026'], ['OWASP ASVS', '5.0.0']]);
  const items = model.lists.flatMap((l) => l.items);
  assert.deepEqual([...new Set(items.map((i) => i.outcome))].sort(), ['covered', 'does not apply', 'gap', 'not looked at', 'partly']);
  assert.ok(items.every((i) => i.url?.startsWith('https://') && i.name && i.code));
  assert.ok(model.lists[1].reason && !model.lists[1].items.length);
  assert.deepEqual(model.gaps.map((g) => g.items), [['A05']]);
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
  for (const text of [null, undefined, '', '  \n']) assert.deepEqual(parseBaselines(text), { state: 'not compared', compared: null, lists: [], gaps: [], problems: [] });
  const nothing = FILE.replace(/: (covered|partly|gap|does not apply)[^\n]*/g, ': not looked at').split('## Gaps')[0];
  const model = parseBaselines(nothing);
  assert.deepEqual([model.problems, model.state, model.compared], [[], 'not compared', '2026-03-04']);
  assert.equal(parseBaselines(FILE.replace('Compared: 2026-03-04, by the security specialist.', '')).state, 'not compared');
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
    assert.equal(right.out, 'docs/security-baselines.md is right: compared on 2026-03-04, 3 lists, 5 items (1 not looked at), 1 gap.\n', right.err);
    await writeFile(path, FILE.replace('Risk 2, ticket', 'Risk 7, ticket'));
    const wrong = await run(offline, 'shop', path);
    assert.ok(wrong.failed);
    assert.match(wrong.err, /is not right yet:\n- Line \d+: Risk 7 is not in docs\/security\.md\./);
    assert.deepEqual(await offline.calls(), []);

    await writeFile(path, FILE.replace(/: (covered|partly|gap|does not apply)[^\n]*/g, ': not looked at').split('## Gaps')[0]);
    assert.equal((await run(offline, 'shop', path)).out, 'docs/security-baselines.md is right, but nothing is compared yet.\n');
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
