// The comparison with OWASP in docs/security-baselines.md: the reader and `node team.mjs baselines`. Every outcome and
// gap here is one of an invented shop.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseBaselines } from '../public/baselines.js';
import { fakeGh } from './fake-gh.mjs';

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
    await rm(dir, { recursive: true, force: true });
  }
});

test('the role and the lead say what the job is', async () => {
  assert.match(await read('team/roles/security.md'), /## The baselines\n[\s\S]+not a seal and not a score[\s\S]+becomes a risk in the threat model, on the same branch[\s\S]+send nothing of the project[\s\S]+No text of OWASP[\s\S]+only when the user merges/);
  assert.match(await read('team/roles/lead.md'), /node team\.mjs start security <project> baselines/);
});
