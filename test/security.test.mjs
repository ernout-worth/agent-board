// The threat model in docs/security.md: the reader and `node team.mjs security`. Every risk here is one of an invented shop.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseSecurity } from '../public/security.js';
import { fakeGh } from './fake-gh.mjs';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

const RISK = [
  '### Risk 1: A visitor reads the order of another customer of the shop.',
  '- Who: a customer of the shop',
  '- Wants: the address of someone else',
  '- Part: Orders, Till',
  '- Chance: medium. The shop has many customers.',
  '- Impact: high. An address is personal.',
  '- Estimated: 2026-03-04',
  '- Measure: an order is shown to its buyer only [built, seen 2026-03-05] Proof: `src/orders.js`, [decision 4](adr/0004.md)',
  '- Measure: order numbers that can’t be guessed [ticket #12] Proof: #12',
  '- Measure: the shop says who looked at an order',
];
const HEAD = ['# Security', '', 'Updated: 2026-03-04, by the security specialist.', '', '## How security works', '- Login: by mail.', '', '## Risks and what we do about them'];
const TAIL = ['', '## Sensitive data', '- Addresses, in the shop’s database.', '', '## Open', '- Who may refund?', ''];
const file = (...list) => [...HEAD, ...list, ...TAIL].join('\n');
const at = (text, part) => text.split('\n').findIndex((l) => l.includes(part)) + 1;

test('the template reads without a problem, with every field of a risk and the three states of a measure', async () => {
  const model = parseSecurity(await read('team/templates/security.md'), { parts: [] });
  assert.deepEqual(model.problems, []);
  assert.equal(model.risks.length, 1);
  const [risk] = model.risks;
  assert.equal(risk.number, 1);
  for (const key of ['title', 'who', 'wants', 'estimated']) assert.ok(risk[key], key);
  assert.deepEqual(risk.parts, ['Whole product']);
  for (const key of ['chance', 'impact']) assert.ok(risk[key].level === 'low' && risk[key].reason, key);
  assert.deepEqual(risk.measures.map((m) => m.state), ['built', 'ticket', null]);
  assert.deepEqual([risk.measures[0].seen, risk.measures[1].ticket], ['2000-01-01', 1]);
  assert.ok(model.updated.reason && model.updated.date && model.wholeLook);
  assert.match(model.sections.how, /Login:/);
  assert.ok(model.sections.data && model.sections.open);
});

test('a risk, the two dates and the other parts are read as written', () => {
  const model = parseSecurity(file('Threat model: updated 2026-03-04, because the shop takes gift cards.', 'Looked at as a whole: 2026-01-02', '', ...RISK), { parts: ['Orders', 'Till'] });
  assert.deepEqual(model.problems, []);
  assert.deepEqual(model.updated, { date: '2026-03-04', reason: 'the shop takes gift cards' });
  assert.equal(model.wholeLook, '2026-01-02');
  const [risk] = model.risks;
  assert.deepEqual([risk.who, risk.wants, risk.parts, risk.estimated], ['a customer of the shop', 'the address of someone else', ['Orders', 'Till'], '2026-03-04']);
  assert.deepEqual([risk.chance, risk.impact], [{ level: 'medium', reason: 'The shop has many customers.' }, { level: 'high', reason: 'An address is personal.' }]);
  const [built, ticket, none] = risk.measures;
  // The square brackets of a link and of code are not the state.
  assert.deepEqual([built.text, built.state, built.seen, built.proof], ['an order is shown to its buyer only', 'built', '2026-03-05', '`src/orders.js`, [decision 4](adr/0004.md)']);
  assert.deepEqual([ticket.state, ticket.ticket, ticket.proof], ['ticket', 12, '#12']);
  assert.deepEqual([none.text, none.state, none.proof], ['the shop says who looked at an order', null, '']);
  assert.equal(model.sections.data, '- Addresses, in the shop’s database.');
  assert.equal(model.sections.open, '- Who may refund?');
  // A field may run on over an indented line.
  const wrapped = parseSecurity(file(...RISK.map((l) => l.replace('- Wants: the address of someone else', '- Wants: the address\n  of someone else'))));
  assert.equal(wrapped.risks[0].wants, 'the address of someone else');
});

test('a file in the form of before reads without a problem: each line a risk without an estimate', () => {
  const model = parseSecurity(file('- A customer pays too little. Against it: the till adds up again, see [decision 2](adr/0002.md).', '- A parcel goes to the wrong house,', '  or to nobody.'), { parts: ['Orders'] });
  assert.deepEqual(model.problems, []);
  assert.deepEqual(model.risks.map((r) => [r.number, r.title, r.against]), [
    [null, 'A customer pays too little.', 'the till adds up again, see [decision 2](adr/0002.md).'],
    [null, 'A parcel goes to the wrong house, or to nobody.', ''],
  ]);
  for (const r of model.risks) assert.deepEqual([r.chance, r.impact, r.estimated, r.who, r.measures], [null, null, null, null, []]);
  assert.deepEqual([model.updated, model.wholeLook], [null, null]);
  assert.equal(model.sections.how, '- Login: by mail.');
  assert.equal(model.sections.data, '- Addresses, in the shop’s database.');
  assert.equal(model.sections.open, '- Who may refund?');
  // An old line after a risk in the new form is still a risk of its own.
  const mixed = parseSecurity(file(...RISK, '', '- A till stays open. Against it: it closes by itself.'));
  assert.deepEqual([mixed.problems, mixed.risks.length, mixed.risks[1].against], [[], 2, 'it closes by itself.']);
});

test('each mistake gives a line with its number, and the rest of the file still reads', () => {
  const cases = [
    ['- Chance: medium. The shop has many customers.', '- Chance: often. Many customers.', /"Chance" is low, medium or high/],
    ['- Chance: medium. The shop has many customers.', '- Chance: medium to high. Many.', /"Chance" is low, medium or high/],
    ['- Impact: high. An address is personal.', '- Impact: high', /"Impact" has no reason/],
    ['- Who: a customer of the shop', '- Who:', /has no "Who"/],
    ['[built, seen 2026-03-05]', '[built]', /built measure says when it was seen/],
    ['[built, seen 2026-03-05]', '[built, seen 2026-02-30]', /built measure says when it was seen/],
    [' Proof: `src/orders.js`, [decision 4](adr/0004.md)', '', /names its proof/],
    ['[ticket #12]', '[planned]', /"\[planned\]" is not a state/],
    ['[ticket #12]', '[ticket #12] [built, seen 2026-03-05]', /one state/],
    ['- Part: Orders, Till', '- Part: Orders, Cellar', /"Cellar" is not a part on the map/],
    ['- Estimated: 2026-03-04', '- Estimated: March', /"Estimated" is a date/],
    ['- Estimated: 2026-03-04', '- Guessed: 2026-03-04', /line is not understood/],
    ['- Wants: the address of someone else', 'The address.', /line is not understood/],
    ['### Risk 1:', '### Danger 1:', /A risk starts with/],
  ];
  for (const [from, to, message] of cases) {
    const text = file(RISK.join('\n').replace(from, to), '', '### Risk 2: The next one.', ...RISK.slice(1));
    const model = parseSecurity(text, { parts: ['Orders', 'Till'] });
    const found = model.problems.find((p) => message.test(p.text));
    assert.ok(found, `${to}: ${JSON.stringify(model.problems)}`);
    const line = to && text.includes(to) ? at(text, to.split('\n')[0]) : at(text, 'an order is shown');
    // A field that is missing altogether is named at the risk; an empty one at its own line.
    assert.equal(found.line, line, to);
    assert.equal(model.risks.length, 2, to);
    assert.equal(model.risks[1].measures.length, 3, to);
    assert.equal(model.sections.open, '- Who may refund?');
  }
  // A field that is not there at all is named at the heading of its risk.
  const gone = file(...RISK.filter((l) => !l.startsWith('- Who:')));
  assert.deepEqual(parseSecurity(gone).problems, [{ line: at(gone, '### Risk 1'), text: 'This risk has no "Who".' }]);
  // Twice, a wrong date above the list, a risk or a part in the wrong place, and no list.
  const one = (text, line, message) => assert.ok(parseSecurity(text).problems.some((p) => p.line === line && message.test(p.text)), `${message}: ${JSON.stringify(parseSecurity(text).problems)}`);
  let text = file(...RISK, '- Who: someone', '', '### Risk 1: Again.', ...RISK.slice(1));
  one(text, at(text, '- Who: someone'), /"Who" is there twice/);
  one(text, at(text, 'Again.'), /Risk 1 is there twice/);
  text = file('Threat model: updated yesterday, because', 'Looked at as a whole: never');
  one(text, at(text, 'yesterday'), /Threat model: updated/);
  one(text, at(text, 'never'), /Looked at as a whole/);
  text = file().replace('- Who may refund?', '### Risk 3: Hidden.\n\n## Extra\n- Not read.');
  one(text, at(text, 'Hidden.'), /A risk stands under/);
  one(text, at(text, '## Extra'), /not one of the four parts/);
  one('# Security\n\n## Open\n- x\n', 1, /no heading "## Risks/);
});

test('`node team.mjs security` checks a file and the default branch, with the parts of the map', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'team-security-'));
  try {
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), join(dir, f), { recursive: true });
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'shop', name: 'Shop', code: 'S2AB', repo: 'example/shop' }, { id: 'new', name: 'New', code: 'N2AB' }] }));
    await mkdir(join(dir, 'branch', 'docs'), { recursive: true });
    const path = join(dir, 'branch', 'docs', 'security.md');
    const map = '# Parts\n\n## Orders\n- place: middle\n\n## Till\n- place: left\n';
    const run = (gh, ...args) => new Promise((resolve) => execFile('node', ['team.mjs', 'security', ...args], { cwd: dir, env: { ...process.env, PATH: gh.path }, timeout: 30_000 }, (e, out, err) => resolve({ failed: Boolean(e), out, err })));

    // A file with the map next to it: nothing is asked of GitHub.
    const offline = await fakeGh({ isPrivate: true });
    await writeFile(path, file(...RISK));
    await writeFile(join(dir, 'branch', 'docs', 'map.md'), map);
    assert.match((await run(offline, 'shop', path)).out, /security\.md is right: 1 risk, 1 in the form of the threat model\.\n$/);
    await writeFile(path, file(...RISK).replace('Orders, Till', 'Cellar'));
    const wrong = await run(offline, 'shop', path);
    assert.ok(wrong.failed);
    assert.match(wrong.err, /is not right yet:\n- Line \d+: "Cellar" is not a part on the map\./);
    assert.deepEqual(await offline.calls(), []);

    // No map anywhere: the rest is checked, and it says the parts were not.
    await rm(join(dir, 'branch', 'docs', 'map.md'));
    assert.match((await run(offline, 'new', path)).out, /is right[\s\S]*could not be checked\. New has no map yet/);
    assert.match((await run(offline, 'new')).err, /no repository on GitHub\. Give the file/);

    // Without a file: the default branch.
    const online = await fakeGh({ isPrivate: true, security: file(...RISK).replace('medium.', 'often.') });
    assert.match((await run(online, 'shop')).err, /"Chance" is low, medium or high/);
    assert.ok((await online.calls()).some((a) => a[1] === 'repos/example/shop/contents/docs/security.md'));
    const none = await fakeGh({ isPrivate: true, security: null });
    assert.match((await run(none, 'shop')).err, /no docs\/security\.md on its default branch/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the security specialist, the architect and the lead have the same sentences on when it is updated', async () => {
  const [security, architect, lead] = await Promise.all(['security', 'architect', 'lead'].map(async (role) => (await read(`team/roles/${role}.md`)).split('## When the threat model is updated\n')[1]?.split('\n## ')[0].trim()));
  assert.match(security ?? '', /new way in, a new integration, a new kind of sensitive data, a new group of users or a new module[\s\S]+Then only the part that is touched[\s\S]+once in six months, and only when the product changed[\s\S]+The lead advises the moment, the user decides/);
  assert.deepEqual([architect, lead], [security, security]);
  assert.match(await read('team/roles/architect.md'), /`Threat model: touched, <why>` or `Threat model: not touched`/);
  assert.match(await read('team/roles/lead.md'), /node team\.mjs start security <project> threat-model/);
  assert.match(await read('team/roles/security.md'), /## The threat model\n[\s\S]+never touch a running environment[\s\S]+no steps, no working example, no code of an attack/);
});
