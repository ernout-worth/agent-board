// What a project can have set up: where a point stands, the count, what GitHub did not say, the command, and the scan that
// notices a role, setting, document or folder in data/ that no point and no row of NEVER_ASKED covers. All invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './no-github.mjs';
import { readDocs, readDocsAndFolder, readReleases } from '../src/github.mjs';
import { countOf, momentReached, NEVER_ASKED, POINTS, saysNone, setupOf, standing, toAsk } from '../src/setup-points.mjs';
import { callsIn } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const temps = [];
const temp = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setup-points-'));
  temps.push(dir);
  return dir;
};
after(() => Promise.all(temps.map((d) => removeTempDir(d))));

/* ---------- where a point stands ---------- */

const point = (id) => POINTS.find((p) => p.id === id);
const facts = (over = {}) => ({ roles: [], hasRepo: true, isPrivate: true, prototype: undefined, securityDoc: false, testingDoc: false, conventions: null, designs: false, releases: null, githubUnread: null, ...over });
const at = (id, over, more = {}) => {
  const p = point(id);
  return standing({ point: p, real: p.look(facts(over)), reached: 'finished', ...more });
};
const releases = (environments) => `# Releases\n\n## Environments\n${environments}\n`;

test('what could not be read is not known, never "not set up"', () => {
  assert.equal(at('environments', { releases: { unread: 'no answer' } }, { answer: 'no' }).state, 'unknown');
  assert.equal(at('designs', { designs: { unread: 'no access' } }).state, 'unknown');
  assert.equal(at('security', { githubUnread: 'GitHub could not be read' }).state, 'unknown');
});

test('what is there wins over the answer, and a role that is on while the answer says no is there', () => {
  assert.equal(at('security', { roles: ['security'], securityDoc: true }, { answer: 'no' }).state, 'there');
  assert.equal(at('security', { roles: ['security'], securityDoc: true, isPrivate: false }).state, 'there');
  assert.equal(at('prototype', { prototype: 'proto' }, { answer: 'later' }).state, 'there');
  assert.equal(at('designs', { designs: true }, { answer: 'no', broken: 'unreadable' }).state, 'there');
  assert.equal(at('environments', { releases: releases('- `sandbox`: to try') }, { answer: 'no' }).state, 'there');
});

test('the environments are there with and without their kind, and the note names those that do not say it', () => {
  const unsaid = at('environments', { releases: releases('- `shop`: x\n  - kind: production\n- `production`: y\n- `trial`: z\n  - kind: maybe') });
  assert.equal(unsaid.state, 'there');
  assert.equal(unsaid.note, 'What kind is not said for: production, trial. Add “- kind: production”, “- kind: test” or “- kind: sandbox” under each in docs/releases.md.');
  assert.deepEqual(at('environments', { releases: releases('- `shop`: x\n  - kind: production\n- `trial`: z\n  - kind: sandbox\n  - reports: deployments') }), { state: 'there' });
  // A test or sandbox environment that does not report is named; production never is.
  const silent = at('environments', { releases: releases('- `shop`: x\n  - kind: production\n- `trial`: z\n  - kind: sandbox\n- `check`: y\n  - kind: test\n- `ok`: o\n  - kind: test\n  - reports: deployments') });
  assert.deepEqual([silent.state, silent.note], ['there', 'How a release went is not reported for: trial, check. Once the project makes a deployment on GitHub for each release, add “- reports: deployments” under each.']);
});

test('a security specialist without docs/security.md is there, with the first picture still to be made', () => {
  assert.match(at('security', { roles: ['security'] }).note, /first picture .* still to be made/);
  assert.match(at('security', { roles: ['security'], securityDoc: null }).note, /could not be read/);
  assert.equal(at('security', { roles: ['security'], securityDoc: true }).note, undefined);
});

test('a public repository can’t have the security specialist, whatever the answer; without a repository it still can', () => {
  const found = at('security', { isPrivate: false }, { answer: 'yes' });
  assert.equal(found.state, 'impossible');
  assert.match(found.note, /not private/);
  assert.equal(at('security', { hasRepo: false, isPrivate: undefined }, { answer: 'yes' }).state, 'agreed');
});

test('the tester point follows the role, with and without docs/testing.md', () => {
  for (const testingDoc of [true, false, null]) {
    assert.equal(at('tester', { testingDoc }).state, 'not-set-up');
    assert.equal(at('tester', { testingDoc }, { answer: 'no' }).state, 'not-needed');
  }
  assert.deepEqual(at('tester', { roles: ['tester'], testingDoc: true }), { state: 'there' });
  assert.match(at('tester', { roles: ['tester'] }).note, /starts once docs\/testing\.md is there: the lead writes it with you before the first test/);
  assert.match(at('tester', { roles: ['tester'], testingDoc: null }).note, /could not be read/);
});

test('a releases document that says None. is not needed, before the answer', () => {
  assert.equal(at('environments', { releases: releases('<!-- the board reads this -->\nNone.') }, { answer: 'yes' }).state, 'not-needed');
  assert.equal(saysNone(releases('- `None`')), true);
  assert.equal(saysNone(releases('Nothing yet')), false);
  assert.equal(saysNone('# Releases\n\nNone.\n'), false);
  assert.equal(at('environments', { releases: releases('') }).state, 'not-set-up');
});

const conventions = (...lines) => `# How we work\n\n## This project\n\n${lines.join('\n')}\n`;

test('language and modules follow docs/conventions.md, and None. is not needed', () => {
  assert.equal(point('language').moment, 'start');
  assert.equal(point('modules').moment, 'repository');
  assert.equal(at('language', {}).state, 'not-set-up');
  assert.equal(at('modules', {}).state, 'not-set-up');
  const both = { conventions: conventions('- Language: English.', '- Modules: the menu.') };
  assert.equal(at('language', both, { answer: 'no' }).state, 'there');
  assert.equal(at('modules', both, { answer: 'no' }).state, 'there');
  assert.equal(at('modules', { conventions: conventions('- Language: English.') }).state, 'not-set-up');
  assert.equal(at('language', { conventions: conventions('- Modules: None.') }).state, 'not-set-up');
  assert.equal(at('modules', { conventions: conventions('- Modules: None.') }, { answer: 'yes' }).state, 'not-needed');
  for (const id of ['language', 'modules']) assert.deepEqual(at(id, { conventions: { unread: 'no answer' } }, { answer: 'no' }), { state: 'unknown', note: 'no answer' });
});

test('the answer: yes is agreed, later is later, no is not needed; a broken answer is not "no answer"', () => {
  assert.deepEqual(['yes', 'later', 'no'].map((answer) => at('designs', {}, { answer }).state), ['agreed', 'later', 'not-needed']);
  assert.deepEqual(at('designs', {}, { broken: 'the file is broken' }), { state: 'unknown', note: 'the file is broken' });
});

test('without an answer it comes later until its moment, and is not set up from then on', () => {
  assert.equal(at('security', { hasRepo: false }, { reached: null }).state, 'not-yet');
  assert.equal(at('security', { hasRepo: false }, { reached: 'start' }).state, 'not-set-up');
  assert.equal(at('designs', {}, { reached: 'start' }).state, 'not-yet');
  assert.equal(at('designs', {}, { reached: 'repository' }).state, 'not-set-up');
  assert.equal(at('environments', {}, { reached: 'repository' }).state, 'not-yet');
  assert.equal(at('environments', {}, { reached: 'finished' }).state, 'not-set-up');
});

test('the moments: an approved brief, a repository (past the start), a finished epic', () => {
  assert.equal(momentReached({ approved: false, hasRepo: false, finished: false }), null);
  assert.equal(momentReached({ approved: true, hasRepo: false, finished: false }), 'start');
  assert.equal(momentReached({ approved: false, hasRepo: true, finished: false }), 'repository');
  assert.equal(momentReached({ approved: true, hasRepo: true, finished: true }), 'finished');
});

test('the count leaves out not needed and can’t be here, and says how many are not known', () => {
  assert.deepEqual(countOf(['there', 'agreed', 'later', 'not-needed', 'not-yet', 'not-set-up', 'impossible', 'unknown']), { there: 1, of: 6, unknown: 1 });
  const { points, count } = setupOf({ facts: facts({ isPrivate: false, prototype: 'p', releases: { unread: 'no answer' } }), answers: { designs: { answer: 'no' } }, reached: 'finished' });
  assert.deepEqual(points.map((p) => p.state), ['impossible', 'impossible', 'not-set-up', 'not-set-up', 'not-needed', 'there', 'not-set-up', 'unknown', 'impossible']);
  assert.deepEqual(count, { there: 1, of: 5, unknown: 1 });
});

test('things to try yourself: there with the heading in docs/testing.md, and only with a tester', () => {
  const heading = (...lines) => ['## Try it yourself', ...lines].join('\n');
  const here = heading('- where: this computer', '- start: npm run demo', '- address: http://127.0.0.1:4318');
  const on = (testing) => at('try-yourself', { roles: ['tester'], testing });
  assert.deepEqual(on(here), { state: 'there' });
  assert.deepEqual(on(heading('- where: sandbox', '- fill: npm run fill')), { state: 'there' });
  assert.deepEqual(on(heading('- where: sandbox')), { state: 'there', note: 'There is no command yet that fills sandbox.' });
  assert.match(on(heading('- where: this computer')).note, /needs "- start:"/);
  for (const testing of [null, '# Testing']) assert.equal(on(testing).state, 'not-set-up', String(testing));
  assert.equal(on({ unread: 'no answer' }).state, 'unknown');
  assert.equal(at('try-yourself', { testing: here }).state, 'impossible');
  // Asked once a first epic is finished, not before.
  assert.equal(at('try-yourself', { roles: ['tester'] }, { reached: 'repository' }).state, 'not-yet');
  const others = Object.fromEntries(['security', 'language', 'designs', 'prototype', 'modules', 'environments'].map((id) => [id, saved('no', 'start')]));
  assert.ok(ids({ reached: 'finished', answers: others, over: { roles: ['tester'] } }).includes('try-yourself'));
});

/* ---------- what to ask now ---------- */

const saved = (answer, moment) => ({ answer, at: '2026-01-01T00:00:00.000Z', moment });
/** The ids that would be asked, for invented facts at a moment with saved answers. */
function ids({ reached, hasTickets = false, answers = {}, over = {} }) {
  const hasRepo = reached === 'repository' || reached === 'finished';
  const { points } = setupOf({ facts: facts({ hasRepo, ...over }), answers, reached });
  return toAsk({ points, answers, reached, hasTickets }).map((p) => p.id);
}

test('a new project is asked at each moment what has come and has no answer, never more than five', () => {
  assert.deepEqual(ids({ reached: null }), []);
  assert.deepEqual(ids({ reached: 'start' }), ['security', 'tester', 'language']);
  const answers = { security: saved('yes', 'start'), tester: saved('no', 'start'), language: saved('yes', 'start') };
  assert.deepEqual(ids({ reached: 'start', answers }), []);
  assert.deepEqual(ids({ reached: 'repository', answers }), ['designs', 'prototype', 'modules']);
  const all = { ...answers, designs: saved('no', 'repository'), prototype: saved('yes', 'repository'), modules: saved('no', 'repository') };
  assert.deepEqual(ids({ reached: 'repository', answers: all }), []);
  assert.deepEqual(ids({ reached: 'finished', answers: all }), ['environments']);
  assert.deepEqual(ids({ reached: 'finished' }), ['security', 'tester', 'language', 'designs', 'prototype']);
  // What is there, or can't be, is not asked about.
  assert.deepEqual(ids({ reached: 'start', over: { roles: ['security', 'tester'], conventions: conventions('- Language: English.') } }), ['baselines']);
  assert.deepEqual(ids({ reached: 'repository', answers, over: { isPrivate: false, prototype: 'p', designs: true } }), ['modules']);
});

test('later comes back once per moment, and no does not', () => {
  const rest = Object.fromEntries(['tester', 'language', 'designs', 'prototype', 'modules', 'environments'].map((id) => [id, saved('no', 'start')]));
  const security = (reached, moment, answer = 'later') => ids({ reached, answers: { ...rest, security: saved(answer, moment) } });
  assert.deepEqual(security('start', 'start'), []);
  assert.deepEqual(security('repository', 'start'), ['security']);
  assert.deepEqual(security('repository', 'repository'), []);
  assert.deepEqual(security('finished', 'repository'), ['security']);
  // After the last moment it is not asked again.
  assert.deepEqual(security('finished', 'finished'), []);
  assert.deepEqual(security('start', null), ['security']);
  assert.deepEqual(security('finished', 'start', 'no'), []);
  // Said later before its own moment: not before that moment has come.
  assert.deepEqual(ids({ reached: 'repository', answers: { ...rest, environments: saved('later', 'start') } }), ['security']);
});

test('a project that exists is asked nothing without an answer at its start, and then only about the end', () => {
  const at = (answers, reached = 'finished') => ids({ reached, hasTickets: true, answers });
  assert.deepEqual(at({}), []);
  assert.deepEqual(at({}, 'repository'), []);
  // An answer given later on, by hand, is not "got these questions at its start".
  assert.deepEqual(at({ security: saved('later', 'repository') }), []);
  assert.deepEqual(at({ tester: saved('no', 'start') }), ['environments']);
  assert.deepEqual(at({ tester: saved('no', 'start') }, 'repository'), []);
  assert.deepEqual(at({ language: saved('later', 'start') }), ['language', 'environments']);
  // Answered at its start and again later on: it still got the questions.
  assert.deepEqual(at({ security: { ...saved('no', 'repository'), start: true } }), ['environments']);
});

/** The points without a question, advice or way to arrange it. */
const without = (points) => points.flatMap((p) => ['ask', 'advise', 'arrange'].filter((k) => !p[k]?.trim()).map((k) => `${p.id}: ${k}`));

test('every point has a question, advice and a way to arrange it, and one without them fails', () => {
  assert.deepEqual(without(POINTS), []);
  for (const k of ['ask', 'advise', 'arrange']) assert.deepEqual(without([{ ...POINTS[0], [k]: ' ' }]), [`security: ${k}`]);
});

/* ---------- which baselines (AB-307) ---------- */

const heading = (name) => `## [${name}](https://example.org/x), version 1`;
const baselineFile = (...parts) => ['# Security baselines', '', ...parts.flat(), ''].join('\n');
const waiting = (name, ...more) => [heading(name), ...more, 'Not compared yet.', ''];
const on = { roles: ['security'] };

test('the baselines: there with a list in use, not needed with none, off with the specialist off', () => {
  const two = baselineFile(waiting('Parcel List'), 'Compared: 2026-01-02, by the security specialist.', '', heading('Till List'), '- T1.1 [Locks](https://example.org/t): covered. D1');
  const found = at('baselines', { ...on, baselines: two });
  assert.deepEqual(found, { state: 'there', note: 'In use: Parcel List, version 1; Till List, version 1. Not compared yet: 1.' });
  const none = at('baselines', { ...on, baselines: baselineFile('None.') });
  assert.deepEqual(none, { state: 'not-needed', none: true, note: 'docs/security-baselines.md says that this project uses none.' });
  const dropped = at('baselines', { ...on, baselines: baselineFile(heading('Till List'), 'No longer used since: 2026-01-02.', '- T1.1 [Locks](https://example.org/t): covered. D1') }, { answer: 'yes' });
  assert.deepEqual([dropped.state, dropped.note], ['not-needed', 'No baseline in docs/security-baselines.md is in use.']);
  const unfit = at('baselines', { ...on, baselines: baselineFile(heading('AI List'), 'Not compared: there is no AI model.') });
  assert.deepEqual(unfit, { state: 'not-needed', none: true, note: 'No baseline in docs/security-baselines.md is in use.' });
  assert.equal(at('baselines', { ...on, baselines: null }).state, 'not-set-up');
  assert.equal(at('baselines', { ...on, baselines: 'Nothing here\n' }).state, 'not-set-up');
  assert.deepEqual(at('baselines', { ...on, baselines: { unread: 'no answer' } }, { answer: 'yes' }), { state: 'unknown', note: 'no answer' });
  for (const answer of [null, 'yes']) assert.deepEqual(at('baselines', { baselines: two }, { answer }), { state: 'impossible', note: 'The security specialist is off.' });
  // A repository that was made public with the specialist on: the choice would be written there.
  for (const isPrivate of [false, undefined]) assert.deepEqual(at('baselines', { ...on, isPrivate, baselines: two }), { state: 'impossible', note: 'The repository is not private.' });
  assert.equal(at('baselines', { ...on, hasRepo: false, isPrivate: undefined, baselines: null }).state, 'not-set-up');
  assert.equal(at('baselines', { ...on, baselines: null }, { answer: 'yes' }).state, 'agreed');
});

test('the baselines are asked once as soon as the specialist is on, also with tickets and with a file, and after no answer again', () => {
  const file = baselineFile(waiting('Parcel List'));
  const ask = (answers, over = {}, more = {}) => ids({ reached: 'repository', hasTickets: true, answers, over: { ...on, ...over }, ...more });
  assert.deepEqual(ask({}), ['baselines']);
  assert.deepEqual(ask({}, { baselines: file }), ['baselines']);
  assert.deepEqual(ask({}, { baselines: baselineFile('None.') }), ['baselines']);
  for (const answer of ['yes', 'no', 'later']) assert.deepEqual(ask({ baselines: saved(answer, 'repository') }, { baselines: file }), []);
  // Also not in a project that got the questions at its start, where “later” does come back for other points.
  const begun = { tester: saved('no', 'start'), environments: saved('no', 'finished') };
  assert.deepEqual(ids({ reached: 'finished', hasTickets: true, answers: { ...begun, baselines: saved('later', 'repository') }, over: on }), []);
  assert.deepEqual(ask({}, { roles: [] }), []);
  assert.deepEqual(ask({}, { baselines: { unread: 'no answer' } }), []);
  // A broken answer is not "no answer".
  const { points } = setupOf({ facts: facts({ ...on, baselines: file }), reached: 'repository' });
  assert.deepEqual(toAsk({ points, broken: { baselines: 'broken' }, reached: 'repository', hasTickets: true }), []);
  // What it found is in the question.
  const [asked] = toAsk({ points, reached: 'repository', hasTickets: true });
  assert.equal(asked.ask, 'Which baselines does this project use? In use: Parcel List, version 1. Not compared yet: 1. Is that right?');
});

test('a new project is asked about the baselines right after the specialist, and “later” comes back there', () => {
  assert.deepEqual(ids({ reached: 'repository', over: on, answers: { security: saved('yes', 'start') } }), ['baselines', 'tester', 'language', 'designs', 'prototype']);
  assert.ok(ids({ reached: 'finished', over: on, answers: { baselines: saved('later', 'repository') } }).includes('baselines'));
});

/* ---------- GitHub that did not answer ---------- */

/** A `gh` of our own, first on the PATH: it answers from `answers.json` in its folder. Nothing reaches GitHub. */
async function standIn(answers = {}) {
  const bin = await temp();
  const state = join(bin, 'answers.json');
  const set = (next) => writeFile(state, JSON.stringify(next));
  await set(answers);
  await writeFile(join(bin, 'gh'), `#!${process.execPath}
const s = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(state)}, 'utf8'));
const a = process.argv.slice(2);
const fail = (why) => { console.error('gh: invented ' + why); process.exit(1); };
const say = (repository) => console.log(JSON.stringify({ data: { viewer: { __typename: 'User', login: 'invented' }, repository } }));
const query = a.find((x) => x.startsWith('query=')) ?? '';
require('node:fs').appendFileSync(${JSON.stringify(join(bin, 'asked'))}, JSON.stringify(query) + '\\n');
const blob = (text) => ({ oid: 'x', byteSize: s.releasesSize ?? text.length, isBinary: false, isTruncated: false, text });
const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
if (s.down) fail('HTTP 502');
else if (a[1]?.endsWith('/contents/docs/map.md')) fail('HTTP 404');
else if (query.includes('releases:')) s.releasesDown ? fail('HTTP 502') : say({ defaultBranchRef: { name: 'main' }, releases: s.releases ? blob(s.releases) : null });
else if (query.includes('adr:')) s.docsDown ? fail('HTTP 502') : say({ defaultBranchRef: { name: 'main' }, security: s.security ? blob('# Security') : null, baselines: s.baselines ? blob(s.baselines) : null, testdoc: s.testing && query.includes('docs/testing.md') ? { oid: 'x' } : null, conventions: s.conventions ? { ...blob(s.conventions), byteSize: s.conventionsSize ?? s.conventions.length } : null });
else if (query.includes('issues(')) say({ isPrivate: s.isPrivate !== false, issues: page(s.issues ?? []) });
else if (query.includes('pullRequests(')) say({ pullRequests: page([]) });
else fail('nothing');
`);
  await chmod(join(bin, 'gh'), 0o755);
  /** Every question asked so far. */
  const asked = () => callsIn(join(bin, 'asked'));
  return { path: `${bin}:${process.env.PATH}`, set, asked };
}

async function withPath(path, fn) {
  const old = process.env.PATH;
  process.env.PATH = path;
  try {
    return await fn();
  } finally {
    process.env.PATH = old;
  }
}

test('GitHub that does not answer for docs/releases.md is thrown; a document that is not there is not', async () => {
  const gh = await standIn({ releasesDown: true, docsDown: true });
  await withPath(gh.path, async () => {
    await assert.rejects(readReleases('o/r'), /could not be read/);
    await assert.rejects(readDocs('o/r'), /could not be read/);
    await gh.set({});
    assert.equal(await readReleases('o/r'), null);
    assert.deepEqual(await readDocs('o/r'), []);
  });
});

test('docs/conventions.md comes in the one question for the documents, and it gets no tab', async () => {
  const gh = await standIn({ security: true, conventions: conventions('- Language: English.') });
  await withPath(gh.path, async () => {
    const got = await readDocsAndFolder('o/r');
    assert.equal(got.conventions, conventions('- Language: English.'));
    assert.deepEqual(got.docs.map((t) => t.id), ['security']);
    const asked = await gh.asked();
    assert.equal(asked.length, 1);
    assert.match(asked[0], /adr:object.*security:object.*conventions:object\(expression:"HEAD:docs\/conventions\.md"\)/);
    await gh.set({});
    assert.equal((await readDocsAndFolder('o/r')).conventions, null);
    await gh.set({ conventions: 'x', conventionsSize: 200_001 });
    assert.match((await readDocsAndFolder('o/r')).conventions.unread, /docs\/conventions\.md is too large/);
  });
});

/* ---------- the command, in a copy of the board with invented projects ---------- */

async function board() {
  const dir = await temp();
  for (const name of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(root, name), join(dir, name), { recursive: true });
  const project = join(dir, 'shop-folder');
  await mkdir(join(project, 'sketches'), { recursive: true });
  await mkdir(join(project, 'proto'));
  const projects = [
    { id: 'shop', name: 'Shop', code: 'S1', repo: 'o/shop', dir: project, designs: 'sketches', roles: ['security'] },
    { id: 'idea', name: 'Idea', code: 'I1' },
    { id: 'plain', name: 'Plain', code: 'P1', repo: 'o/plain', dir: project, prototype: 'proto' },
    { id: 'moved', name: 'Moved', code: 'M1', dir: join(dir, 'not-there'), designs: 'sketches' },
  ];
  const config = JSON.stringify({ port: 4999, projects });
  await writeFile(join(dir, 'config.json'), config);
  return { dir, project, config };
}
const files = async (dir) => (await readdir(join(dir, 'data'), { recursive: true }).catch(() => [])).sort();
const cli = (dir, gh, ...args) => run(process.execPath, [join(dir, 'team.mjs'), 'setup', ...args], { env: { ...process.env, PATH: gh.path }, timeout: 30_000 }).then((r) => r.stdout);

test('looking at a project changes nothing: the same config.json and no new file in data/', async () => {
  const [{ dir, config }, gh] = [await board(), await standIn()];
  const shop = await cli(dir, gh, 'shop');
  const idea = await cli(dir, gh, 'idea');
  assert.match(shop, /^Shop: 2 of 9 set up\n/);
  assert.match(shop, /Security specialist \(security\): There\n {2}Someone who looks only at security.*\n {2}The first picture/);
  assert.match(shop, /Designs \(designs\): Not set up/);
  assert.match(shop, /Environments \(environments\): Comes later/);
  assert.match(idea, /^Idea: 1 of 8 set up\n/);
  assert.match(idea, /Security specialist \(security\): Comes later/);
  assert.equal(await readFile(join(dir, 'config.json'), 'utf8'), config);
  assert.deepEqual(await files(dir), []);
});

test('the command reads what is there: a sketch, a finished epic, the releases document, and says what GitHub did not give', async () => {
  const [{ dir, project }, gh] = [await board(), await standIn()];
  const epic = epicOf(2);
  await writeFile(join(project, 'sketches', 'a.html'), '<p>invented</p>');
  await gh.set({ issues: [epic, issue(2)], security: true, releases: releases('- `sandbox`: to try') });
  assert.match(await cli(dir, gh, 'shop'), /^Shop: 4 of 9 set up\n[\s\S]*Designs \(designs\): There[\s\S]*Environments \(environments\): There/);
  // The epic is finished, so environments without a document is due.
  await gh.set({ issues: [epic, issue(2)] });
  assert.match(await cli(dir, gh, 'shop'), /Environments \(environments\): Not set up/);
  await gh.set({ releasesDown: true, docsDown: true });
  const some = await cli(dir, gh, 'shop');
  assert.match(some, /^Shop: 3 of 9 set up, 5 not known\n/);
  assert.match(some, /Environments \(environments\): Not known/);
  assert.match(some, /Whether docs\/security\.md is there could not be read/);
  await gh.set({ down: true });
  assert.match(await cli(dir, gh, 'shop'), /Environments \(environments\): Not known\n.*\n {2}GitHub could not be read/);
});

const issue = (number, over) => ({ number, title: `T-${number} · Invented`, url: 'u', state: 'CLOSED', stateReason: 'COMPLETED', body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', closedAt: '2026-01-02T00:00:00Z', labels: { nodes: [] }, subIssues: { nodes: [] }, author: { __typename: 'User', login: 'invented' }, ...over });
const epicOf = (...numbers) => epicIn('o/shop', ...numbers);
const epicIn = (repo, ...numbers) => issue(1, { labels: { nodes: [{ name: 'epic' }] }, subIssues: { nodes: numbers.map((number) => ({ number, repository: { nameWithOwner: repo } })) } });

test('an epic is finished only when it has tickets and every one of them is done', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const environments = async (issues) => {
    await gh.set({ issues });
    return /Environments \(environments\): (.*)/.exec(await cli(dir, gh, 'shop'))[1];
  };
  assert.equal(await environments([epicOf(2, 3), issue(2), issue(3, { state: 'OPEN', stateReason: null, closedAt: null })]), 'Comes later');
  assert.equal(await environments([epicOf()]), 'Comes later');
  assert.equal(await environments([epicOf(2, 3), issue(2), issue(3)]), 'Not set up');
});

test('the command shows language and modules as the default branch has them, and not known without an answer', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const both = async () => {
    const out = await cli(dir, gh, 'shop');
    return ['language', 'modules'].map((id) => new RegExp(`\\(${id}\\): (.*)`).exec(out)[1]);
  };
  await gh.set({ conventions: conventions('- Language: English.', '- Modules: the menu.') });
  assert.deepEqual(await both(), ['There', 'There']);
  await gh.set({ conventions: conventions('- Modules: None.') });
  assert.deepEqual(await both(), ['Not set up', 'Not needed']);
  await gh.set({ docsDown: true });
  assert.deepEqual(await both(), ['Not known', 'Not known']);
  await gh.set({ down: true });
  assert.deepEqual(await both(), ['Not known', 'Not known']);
  await gh.set({ conventions: 'x', conventionsSize: 200_001 });
  assert.deepEqual(await both(), ['Not known', 'Not known']);
});

test('the command shows the tester while he is on, with what GitHub says about docs/testing.md', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const tester = async (id = 'shop') => /Tester \(tester\): .*\n.*(\n {2}.*)?/.exec(await cli(dir, gh, id))[0];
  assert.match(await tester(), /There\n.*\n {2}He starts once docs\/testing\.md is there/);
  assert.match(await tester('idea'), /There\n.*\n {2}He starts once/);
  await gh.set({ testing: true });
  assert.doesNotMatch(await tester(), /docs\/testing/);
  // The question for the documents failed: that says nothing about the file.
  await gh.set({ testing: true, docsDown: true });
  assert.match(await tester(), /There\n.*\n {2}Whether docs\/testing\.md is there could not be read/);
  await run(process.execPath, [join(dir, 'team.mjs'), 'role', 'shop', 'tester', 'off'], { env: { ...process.env, PATH: gh.path }, timeout: 30_000 });
  // Turning him off saves "no" (AB-214), so he is not something missing.
  assert.match(await tester(), /: Not needed/);
});

test('an approved brief reaches the start without a repository; a draft does not', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const briefs = join(dir, 'data', 'idea', 'briefs');
  await mkdir(briefs, { recursive: true });
  await writeFile(join(briefs, 'idea.md'), '# Idea\n\nStatus: draft\n');
  assert.match(await cli(dir, gh, 'idea'), /Security specialist \(security\): Comes later/);
  await writeFile(join(briefs, 'idea.md'), '# Idea\n\nStatus: approved\n');
  assert.match(await cli(dir, gh, 'idea'), /Security specialist \(security\): Not set up/);
});

test('a public repository and a named prototype reach the list, and a saved answer keeps the moment reached', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  await gh.set({ isPrivate: false, issues: [epicIn('o/plain', 2), issue(2)] });
  const plain = await cli(dir, gh, 'plain');
  assert.match(plain, /Security specialist \(security\): Can’t be here\n.*\n {2}The repository is not private\./);
  assert.match(plain, /Prototype \(prototype\): There/);
  await cli(dir, gh, 'plain', 'designs', 'later');
  assert.equal(JSON.parse(await readFile(join(dir, 'data', 'plain', 'setup', 'designs.json'), 'utf8')).moment, 'finished');
});

test('designs are found as the screen Designs finds them, and a folder that can’t be read is not known', async () => {
  const [{ dir, project }, gh] = [await board(), await standIn()];
  const designs = async (id = 'shop') => /Designs \(designs\): (.*)/.exec(await cli(dir, gh, id))[1];
  // Only sketches count.
  await writeFile(join(project, 'sketches', 'notes.txt'), 'invented');
  assert.equal(await designs(), 'Not set up');
  // Without anything in config.json: a folder under data/<project>/designs/.
  const own = join(dir, 'data', 'plain', 'designs', 'checkout');
  await mkdir(own, { recursive: true });
  await writeFile(join(own, 'a.html'), '<p>invented</p>');
  assert.equal(await designs('plain'), 'There');
  assert.equal(await designs('moved'), 'Not known');
  if (process.getuid?.() === 0) return; // root may read everything
  await chmod(join(project, 'sketches'), 0o000);
  try {
    assert.equal(await designs(), 'Not known');
  } finally {
    await chmod(join(project, 'sketches'), 0o755);
  }
});

test('GitHub down is said once, and a bug is not taken for GitHub trouble', async () => {
  const [{ dir }, gh] = [await board(), await standIn({ down: true })];
  assert.match(await cli(dir, gh, 'shop'), /Environments \(environments\): Not known\n.*\n {2}GitHub could not be read: gh: invented HTTP 502\n/);
  await gh.set({ issues: [{ number: 1 }] });
  await assert.rejects(cli(dir, gh, 'shop'), /TypeError|Cannot read properties/);
});

test('a releases document that is there but too large to read is not known', async () => {
  const [{ dir }, gh] = [await board(), await standIn({ releases: releases('- `sandbox`: to try'), releasesSize: 200_001, issues: [epicOf(2), issue(2)] })];
  assert.match(await cli(dir, gh, 'shop'), /Environments \(environments\): Not known\n.*\n {2}docs\/releases\.md is too large/);
});

test('the command saves and takes away an answer, turns nothing on, refuses what it does not know and says a broken file', async () => {
  const [{ dir, config }, gh] = [await board(), await standIn()];
  const file = join(dir, 'data', 'idea', 'setup', 'designs.json');
  assert.match(await cli(dir, gh, 'idea', 'designs', 'later'), /Saved .*\nDesigns \(designs\): Later/);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).moment, null);
  assert.match(await cli(dir, gh, 'idea', 'security', 'yes'), /Security specialist \(security\): Agreed, not there yet/);
  assert.match(await cli(dir, gh, 'idea', 'designs', 'open'), /taken away\.\nDesigns \(designs\): Comes later/);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  await assert.rejects(cli(dir, gh, 'idea', 'tests', 'yes'), /There is no point "tests"\. Choose from security, baselines, tester, language, designs, prototype, modules, environments, try-yourself\./);
  await assert.rejects(cli(dir, gh, 'idea', 'designs', 'maybe'), /yes, later, no or open, not "maybe"/);
  await assert.rejects(cli(dir, gh, 'idea', 'designs'), /yes, later, no or open/);
  await writeFile(file, '{ broken');
  assert.match(await cli(dir, gh, 'idea'), /Designs \(designs\): Not known\n.*\n {2}Your answer in data\/idea\/setup\/designs\.json could not be read/);
  assert.equal(await readFile(join(dir, 'config.json'), 'utf8'), config);
});

const team = (dir, gh, ...args) => run(process.execPath, [join(dir, 'team.mjs'), ...args], { env: { ...process.env, PATH: gh.path }, timeout: 30_000 }).then((r) => r.stdout);
const answer = async (dir, id, point, moment, what = 'later') => {
  await mkdir(join(dir, 'data', id, 'setup'), { recursive: true });
  await writeFile(join(dir, 'data', id, 'setup', `${point}.json`), JSON.stringify(saved(what, moment)));
};

test('open and status name what to ask a new project now, and open says what was agreed', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const briefs = join(dir, 'data', 'idea', 'briefs');
  await mkdir(briefs, { recursive: true });
  await writeFile(join(briefs, 'idea.md'), '# Idea\n\nStatus: draft\n');
  assert.match(await team(dir, gh, 'open', 'idea'), /^Set up: 1 of 8 set up\.$/m);
  assert.doesNotMatch(await team(dir, gh, 'status', 'idea'), /Set up/);
  await writeFile(join(briefs, 'idea.md'), '# Idea\n\nStatus: approved\n');
  const open = await team(dir, gh, 'open', 'idea');
  assert.match(open, /## Set up\n1 of 8 set up\. Ask now.*\n- Security specialist \(security\): Does someone.*\n {2}Advise yes when people sign in, pay or leave personal data\.\n {2}Yes: `node team\.mjs role I1 security on`[\s\S]*- Language \(language\): [\s\S]*Save every answer: node team\.mjs setup I1 <point> yes\|later\|no/);
  assert.doesNotMatch(open, /<project>/);
  const status = await team(dir, gh, 'status', 'idea');
  assert.match(status, /## Set up: ask the user now[^\n]*\n- Security specialist \(security\): [^\n]*\n- Language \(language\): /);
  assert.doesNotMatch(status, /Advise yes/);
  await team(dir, gh, 'setup', 'idea', 'security', 'yes');
  await team(dir, gh, 'setup', 'idea', 'language', 'no');
  const after = await team(dir, gh, 'open', 'idea');
  assert.match(after, /^Set up: 1 of 7 set up\. Agreed, not there yet: Security specialist \(security\)\. How: node team\.mjs setup I1$/m);
  assert.doesNotMatch(await team(dir, gh, 'status', 'idea'), /Set up/);
  assert.match(await team(dir, gh, 'setup', 'idea'), /Security specialist \(security\): Agreed, not there yet\n.*\n {2}Yes: `node team\.mjs role I1 security on`/);
});

test('the tester that is off is turned on by a yes, and open names an answer it can’t read', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  await team(dir, gh, 'role', 'shop', 'tester', 'off');
  await answer(dir, 'shop', 'tester', 'start', 'yes');
  assert.match(await team(dir, gh, 'setup', 'shop'), /Tester \(tester\): Agreed, not there yet\n.*\n {2}Yes: `node team\.mjs role S1 tester on`/);
  await writeFile(join(dir, 'data', 'shop', 'setup', 'language.json'), '{ broken');
  assert.match(await team(dir, gh, 'open', 'shop'), /^Your answer in data\/shop\/setup\/language\.json could not be read/m);
  // With a question to ask it is named too.
  await gh.set({ issues: [epicOf(2), issue(2)] });
  assert.match(await team(dir, gh, 'open', 'shop'), /## Set up\n[\s\S]*Environments[\s\S]*\nYour answer in data\/shop\/setup\/language\.json could not be read/);
});

test('the question, its answer and the board’s word for it: nothing but the answer is saved, and it holds no name', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  await gh.set({ baselines: '# Security baselines\n\n## [Parcel List](https://example.org/x), version 1\nNot compared yet.\n', issues: [epicOf(2), issue(2)] });
  assert.match(await team(dir, gh, 'status', 'shop'), /## Set up: ask the user now[^\n]*\n- Security baselines \(baselines\): Which baselines does this project use\? In use: Parcel List, version 1\. Not compared yet: 1\. Is that right\?/);
  await team(dir, gh, 'setup', 'shop', 'baselines', 'yes');
  const written = (await files(dir)).filter((f) => f.endsWith('.json') && !f.endsWith('last-status.json'));
  assert.deepEqual(written, [join('shop', 'setup', 'baselines.json')]);
  assert.doesNotMatch(await readFile(join(dir, 'data', 'shop', 'setup', 'baselines.json'), 'utf8'), /Parcel/);
  assert.doesNotMatch(await team(dir, gh, 'status', 'shop'), /ask the user now|Parcel/);
  // The file is what the board goes by, whatever the answer says.
  await answer(dir, 'shop', 'baselines', 'repository', 'no');
  assert.match(await team(dir, gh, 'setup', 'shop'), /Security baselines \(baselines\): There\n.*\n {2}In use: Parcel List/);
  // The brief of a comparison names what the file has, with either answer on this computer.
  await gh.set({ security: true, baselines: '# Security baselines\n\n## [Parcel List](https://example.org/x), version 1\nNot compared yet.\n' });
  const briefs = [];
  for (const said of ['no', 'later']) {
    await answer(dir, 'shop', 'baselines', 'repository', said);
    briefs.push(JSON.parse(await team(dir, gh, 'start', 'security', 'shop', 'baselines')).then.message);
  }
  assert.match(briefs[0], /on its default branch: Parcel List, version 1\./);
  assert.equal(briefs[1], briefs[0]);
  // Turning the specialist on, the answers and a merged choice ask the lead for nothing: no request, and no session is started.
  await team(dir, gh, 'role', 'shop', 'security', 'off');
  await team(dir, gh, 'role', 'shop', 'security', 'on');
  assert.deepEqual((await files(dir)).filter((f) => f.includes('requests')), []);
  // GitHub gives no documents: a comparison says that, and not that docs/security.md is missing.
  await gh.set({ docsDown: true });
  await assert.rejects(team(dir, gh, 'start', 'security', 'shop', 'baselines'), (e) => /on the default branch of Shop could not be read[\s\S]*Nothing is started/.test(e.stderr) && !/has no docs\/security\.md/.test(e.stderr));
  // An answer that can't be read is not "no answer": the question is not asked again.
  await gh.set({ baselines: '# Security baselines\n\nNone.\n', issues: [epicOf(2), issue(2)] });
  await writeFile(join(dir, 'data', 'shop', 'setup', 'baselines.json'), '{ broken');
  const unread = await team(dir, gh, 'open', 'shop');
  assert.match(unread, /Your answer in data\/shop\/setup\/baselines\.json could not be read/);
  assert.doesNotMatch(unread, /Which baselines does this project use/);
  // A file that is there and too large to read is not "no file".
  await gh.set({ baselines: 'x'.repeat(200_001) });
  assert.match(await team(dir, gh, 'setup', 'shop'), /Security baselines \(baselines\): Not known\n.*\n {2}docs\/security-baselines\.md is too large/);
  // Without the file the yes is agreed, not there.
  await gh.set({});
  await answer(dir, 'shop', 'baselines', 'repository', 'yes');
  assert.match(await team(dir, gh, 'setup', 'shop'), /Security baselines \(baselines\): Agreed, not there yet/);
});

test('a design put in the folder that open and setup name is found: a command takes the code, data/ the id', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  const named = async (...args) => /each design in (data\/\S+\/designs\/)/.exec(await team(dir, gh, ...args))[1];
  const asked = await named('open', 'plain');
  await answer(dir, 'plain', 'designs', 'repository', 'yes');
  assert.equal(await named('setup', 'plain'), asked);
  await mkdir(join(dir, asked, 'checkout'), { recursive: true });
  await writeFile(join(dir, asked, 'checkout', 'a.html'), '<p>invented</p>');
  assert.match(await team(dir, gh, 'setup', 'plain'), /Designs \(designs\): There/);
});

test('open and status say nothing to ask of a project that exists, and ask it about the end only after questions at its start', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  await gh.set({ issues: [epicOf(2), issue(2)] });
  // The specialist is on: the baselines are the one thing such a project is asked (AB-307).
  assert.match(await team(dir, gh, 'open', 'shop'), /Ask now.*\n- Security baselines \(baselines\)/);
  await answer(dir, 'shop', 'baselines', 'repository', 'later');
  for (const command of ['open', 'status']) assert.doesNotMatch(await team(dir, gh, command, 'shop'), /Ask now|ask the user now|Where does the product run/);
  const open = await team(dir, gh, 'open', 'shop');
  assert.match(open, /^Set up: \d of 9 set up\.$/m);
  assert.equal(open.match(/Set up/g).length, 1);
  await answer(dir, 'shop', 'designs', 'start', 'no');
  assert.match(await team(dir, gh, 'status', 'shop'), /## Set up: ask the user now[^\n]*\n- Environments \(environments\): Where does the product run for others, when does it roll out, and does someone work with it already\?/);
  const asked = await team(dir, gh, 'open', 'shop');
  assert.match(asked, /## Set up\n.*\n- Environments/);
  assert.equal(asked.match(/Where does the product run/g).length, 1);
});

/* ---------- the test that notices something new ---------- */

/** The names that are in the code, by kind. `code`: the text of src/, server.mjs and team.mjs; `roleTexts`: of team/roles/. */
function scan({ roles = [], code = [], roleTexts = [] }) {
  const found = (texts, ...patterns) => [...new Set(patterns.flatMap((re) => texts.flatMap((t) => [...t.matchAll(re)].map((m) => m[1]))))].sort();
  return {
    roles: [...roles].sort(),
    // Not `./project.mjs`: a file name is no setting.
    settings: found(code, /(?<![\w/-])project\??\.(?!mjs\b)([A-Za-z_]\w*)/g),
    documents: found([...code, ...roleTexts], /(?<![\w.-])(docs\/[\w-]+(?:\.[a-z]+)?)/g),
    data: found(
      code,
      /'data',\s*[\w.]+,\s*'([\w-]+(?:\.[a-z]+)?)'/g,
      /data\/(?:\$\{[\w.]+\}|<project>)\/([\w-]+(?:\.[a-z]+)?)/g,
      /(?:join\(data, '|\$\{data\}\/)([\w-]+(?:\.[a-z]+)?)/g,
    ),
  };
}

const WHAT = { roles: 'role', settings: 'setting of a project', documents: 'document', data: 'file or folder in data/<project>/' };
const listed = (kind) => [...POINTS.flatMap((p) => p.covers[kind]), ...Object.keys(NEVER_ASKED[kind])];

/** What is wrong: a name in the code that nothing covers, and a name in the list that the code no longer has (so a scan that finds nothing fails too). */
function problems(found) {
  return Object.keys(WHAT).flatMap((kind) => [
    ...found[kind].filter((n) => !listed(kind).includes(n)).map((n) => `New ${WHAT[kind]} "${n}". In src/setup-points.mjs, give it a point (name it in the \`covers.${kind}\` of one in POINTS) if a project has to set it up, otherwise a row in NEVER_ASKED.${kind} with the reason in a few words.`),
    ...listed(kind).filter((n) => !found[kind].includes(n)).map((n) => `The ${WHAT[kind]} "${n}" is in src/setup-points.mjs, but the scan does not find it in the code. Is it gone? Then take it off the list. Is it still there? Then the scan in test/setup-points.test.mjs has to see its new form.`),
  ]);
}

const read = (dir, ext) => readdirSync(join(root, dir), { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => [join(dir, f), readFileSync(join(root, dir, f), 'utf8')]);
const sources = () => ({
  roles: Object.keys(JSON.parse(readFileSync(join(root, 'team', 'settings.json'), 'utf8')).roles),
  // Without the list itself: its own words would make every name "found".
  code: [...read('src', '.mjs').filter(([f]) => !f.endsWith('setup-points.mjs')).map(([, t]) => t), ...['server.mjs', 'team.mjs'].map((f) => readFileSync(join(root, f), 'utf8'))],
  roleTexts: read(join('team', 'roles'), '.md').map(([, t]) => t),
});

test('every role, setting, document and folder in data/ belongs to a point or is never asked', () => {
  const wrong = problems(scan(sources()));
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('a new name from each source fails the check, with the name in the message', () => {
  const real = sources();
  const invented = [
    [{ roles: [...real.roles, 'gardener'] }, 'gardener'],
    [{ code: [...real.code, 'const x = project.watering;'] }, 'watering'],
    [{ code: [...real.code, 'const x = project?.watering;'] }, 'watering'],
    [{ code: [...real.code, "read('docs/garden.md')"] }, 'docs/garden.md'],
    [{ roleTexts: [...real.roleTexts, 'Read `docs/garden.md` first.'] }, 'docs/garden.md'],
    [{ code: [...real.code, "join(root, 'data', id, 'seeds')"] }, 'seeds'],
    [{ code: [...real.code, 'const file = `${root}/data/${project.id}/seeds/1.json`;'] }, 'seeds'],
    [{ code: [...real.code, "join(data, 'seeds')"] }, 'seeds'],
    [{ code: [...real.code, '// data/<project>/seeds/<n>.json'] }, 'seeds'],
  ];
  for (const [change, name] of invented) {
    const wrong = problems(scan({ ...real, ...change }));
    assert.equal(wrong.length, 1, `${name}: ${wrong.join('\n')}`);
    assert.match(wrong[0], new RegExp(`"${name}"\\..*NEVER_ASKED`));
  }
});

test('a scan that finds nothing fails too', () => {
  const wrong = problems(scan({}));
  assert.equal(wrong.length, Object.keys(WHAT).reduce((n, kind) => n + listed(kind).length, 0));
  assert.match(wrong[0], /does not find it/);
});

test('a role that is turned off takes the earlier yes back, and open and status no longer say it has to be arranged', async () => {
  const [{ dir }, gh] = [await board(), await standIn()];
  await answer(dir, 'idea', 'security', 'start', 'yes');
  await answer(dir, 'shop', 'tester', 'start', 'yes');
  await answer(dir, 'shop', 'security', 'start', 'later');
  assert.match(await team(dir, gh, 'open', 'idea'), /Agreed, not there yet: Security specialist/);
  await team(dir, gh, 'role', 'idea', 'security', 'off');
  await team(dir, gh, 'role', 'shop', 'tester', 'off');
  await team(dir, gh, 'role', 'shop', 'security', 'off');
  for (const command of ['open', 'status']) assert.doesNotMatch(await team(dir, gh, command, 'idea'), /Agreed, not there yet/);
  assert.match(await team(dir, gh, 'setup', 'idea'), /Security specialist \(security\): Not needed/);
  assert.match(await team(dir, gh, 'setup', 'shop'), /Tester \(tester\): Not needed/);
  // Any answer becomes "no" (AB-214), and the moment it was given at stays.
  const saved = async (id, point) => JSON.parse(await readFile(join(dir, 'data', id, 'setup', `${point}.json`), 'utf8'));
  assert.deepEqual([(await saved('shop', 'security')).answer, (await saved('idea', 'security')).moment], ['no', 'start']);
});

test('status reads the plan and a quiet architect from this computer before it says the architect can start', async () => {
  const [{ dir, project }, gh] = [await board(), await standIn()];
  const brief = join(dir, 'data', 'plain', 'briefs');
  const sessions = join(dir, 'sessions');
  await mkdir(brief, { recursive: true });
  await mkdir(sessions);
  await writeFile(join(brief, 'returns.md'), '# Returns\n\nStatus: approved\n\n## Why\nBecause\n');
  const status = () => run(process.execPath, [join(dir, 'team.mjs'), 'status', 'plain'], { env: { ...process.env, PATH: gh.path, AGENT_BOARD_SESSIONS: sessions }, timeout: 30_000 }).then((r) => r.stdout);
  await writeFile(join(sessions, 'local_a.json'), JSON.stringify({ sessionId: 'local_a', title: 'Plan: Returns', cwd: project, lastActivityAt: Date.now() - 3 * 86_400_000 }));
  assert.match(await status(), /Returns: approved by the user, it has no tickets yet: an architect is there, quiet for more than a day$/m);
  await mkdir(join(dir, 'data', 'plain', 'plans', 'returns'), { recursive: true });
  await writeFile(join(dir, 'data', 'plain', 'plans', 'returns', 'plan.md'), '# Plan\n');
  assert.match(await status(), /Returns: approved by the user, the plan is written and the tickets are not placed yet$/m);
});
