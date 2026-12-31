// The large jobs of the security specialist have a model of their own (AB-277). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { settingsProblems, startInstructions } from '../src/team.mjs';
import { board } from './board-on-fake.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const shipped = JSON.parse(await read('team/settings.json'));
// Invented settings, each job another one, so that none can pass for another.
const ORDINARY = { model: 'claude-sonnet-5-6', effort: 'medium' };
const JOBS = { baselines: { model: 'claude-fable-5-2', effort: 'high' }, 'threat-model': { model: 'claude-opus-5-6', effort: 'xhigh' }, first: { model: 'claude-fable-5-2', effort: 'low' } };
const TOP = { model: 'claude-fable-5-2', effort: 'max' };
const withJobs = (jobs) => ({ roles: { lead: TOP, security: { ...ORDINARY, perProject: true, ...(jobs !== undefined && { jobs }) } } });

const project = { id: 'p', name: 'Invented', repo: 'o/r', roles: ['security'] };
const pr = { number: 5, url: 'https://example.test/pull/5', headSha: '5'.repeat(40) };
const card = { id: '1', number: 1, key: 'A-1', name: 'One', url: 'https://example.test/1', pr, reportCurrent: true, dependsOn: [] };
const brief = { slug: 'x', name: 'X', status: 'approved', path: '/board/data/p/briefs/x.md', body: '' };
const WORK = {
  baselines: { target: { baselines: true }, securityDoc: true, baselinesFile: { there: true, text: '# Security baselines\n\n## [Parcel List](https://example.org/x), version 1\nNot compared yet.\n' } },
  'threat-model': { target: { threatModel: true }, securityDoc: true },
  first: { target: {} },
  plan: { target: { brief }, plan: {}, securityDoc: true },
  change: { target: { card }, securityDoc: true },
};
const start = (work, settings, over = {}) => startInstructions({ role: 'security', project, settings, boardDir: '/board', ...WORK[work], ...over });
const setting = ({ model, effort }) => ({ model, effort });

test('each large job starts on its own model and effort, a plan and a pull request on those of the role', () => {
  for (const job of Object.keys(JOBS)) assert.deepEqual(setting(start(job, withJobs(JOBS))), JOBS[job], job);
  for (const work of ['plan', 'change']) assert.deepEqual(setting(start(work, withJobs(JOBS))), ORDINARY, work);
});

test('a job without a setting of its own runs on that of the role', () => {
  for (const jobs of [undefined, {}]) for (const work of Object.keys(WORK)) assert.deepEqual(setting(start(work, withJobs(jobs))), ORDINARY, work);
  const one = withJobs({ baselines: JOBS.baselines });
  assert.deepEqual(setting(start('baselines', one)), JOBS.baselines);
  for (const work of ['threat-model', 'first', 'plan', 'change']) assert.deepEqual(setting(start(work, one)), ORDINARY, work);
});

test('a wrong model, effort or name of a job is named', () => {
  const problems = (jobs) => settingsProblems(withJobs(jobs));
  assert.deepEqual(problems(JOBS), []);
  assert.deepEqual(problems(undefined), []);
  assert.deepEqual(problems({ first: { model: 'gpt', effort: 'high' } }), ['security (first): unknown model "gpt"']);
  assert.deepEqual(problems({ first: { model: 'claude-fable-5-2', effort: 'huge' } }), ['security (first): effort must be one of low, medium, high, xhigh, max']);
  assert.deepEqual(problems({ threatmodel: JOBS.first }), ['security: unknown job "threatmodel". Choose from baselines, threat-model, first']);
  // Odd shapes are named too, and never thrown over.
  for (const jobs of [null, 'first', [JOBS.first], 3]) assert.deepEqual(problems(jobs), ['security: "jobs" must have a model and an effort for each job by name']);
  for (const own of [null, 'claude-fable-5-2', {}]) assert.equal(problems({ first: own }).length, 2, JSON.stringify(own));
  assert.deepEqual(settingsProblems({ roles: { coder: { ...ORDINARY, jobs: { first: JOBS.first } } } }), ['coder: unknown job "first". This role has no jobs with a setting of their own']);
});

test('with a lighter lead the session waits to be raised, with a lead on the same model it does not', () => {
  const lead = { model: 'claude-opus-5-6', effort: 'high' };
  const raised = start('baselines', withJobs(JOBS), { lead });
  assert.equal(raised.raise, true);
  assert.deepEqual(setting(raised), lead);
  assert.equal(raised.then.model, 'claude-fable-5-2');
  assert.match(raised.tell, /It should run on claude-fable-5-2 with effort high/);
  const same = start('baselines', withJobs(JOBS), { lead: JOBS.baselines });
  assert.equal(same.raise, false);
  assert.equal('then' in same, false);
});

test('what is printed says on what the job goes on when its model can’t be used', () => {
  for (const lead of [TOP, { model: 'claude-opus-5-6', effort: 'high' }]) {
    const r = start('baselines', withJobs(JOBS), { lead });
    assert.deepEqual(r.ordinary, ORDINARY);
    assert.match(r.then?.message ?? r.prompt, /which model did the work\. What that model declines is `not looked at`/);
  }
  for (const r of [start('plan', withJobs(JOBS)), start('baselines', withJobs({}))]) {
    assert.equal('ordinary' in r, false);
    assert.doesNotMatch(r.prompt, /which model did the work/);
  }
});

test('the settings of the team put the three jobs on Fable, and leave the role as it was', () => {
  assert.deepEqual(settingsProblems(shipped), []);
  assert.deepEqual(shipped.roles.security.jobs, Object.fromEntries(Object.keys(JOBS).map((j) => [j, { model: 'claude-fable-5-2', effort: 'high' }])));
  assert.deepEqual(setting(start('change', shipped)), { model: 'claude-opus-5-6', effort: 'high' });
});

test('from the command line: the stronger model for the first job, and nothing starts with a wrong setting', async (t) => {
  const b = await board(t, { start: { issues: [], prs: [] }, roles: ['security'] });
  await b.fake.set({ isPrivate: true });
  const run = async () => JSON.parse((await promisify(execFile)(process.execPath, ['team.mjs', 'start', 'security', 'p', '--lead', 'claude-opus-5-6', 'high'], { cwd: b.dir, env: b.env })).stdout);
  const r = await run();
  assert.deepEqual([r.raise, r.then.model, r.ordinary], [true, 'claude-fable-5-2', { model: 'claude-opus-5-6', effort: 'high' }]);
  const wrong = structuredClone(shipped);
  wrong.roles.security.jobs.first.model = 'gpt';
  await writeFile(join(b.dir, 'team', 'settings.json'), JSON.stringify(wrong));
  await assert.rejects(run(), /team\/settings\.json: security \(first\): unknown model "gpt"/);
});

test('the lead and the specialist say the same about a model that can’t be used', async () => {
  const [lead, security] = await Promise.all(['lead', 'security'].map((role) => read(`team/roles/${role}.md`)));
  for (const role of [lead, security]) {
    assert.match(role, /the user's plan does not have it, the user says no[^,]*, or the model declines the work/);
    assert.match(role, /`not looked at`/);
    assert.match(role, /which model did the work/);
  }
  assert.match(security, /^## When the model declines$/m);
  // In each question for the go of such a job, and only as long as the settings have it so.
  assert.equal(lead.match(/in the same question that it runs on a stronger model, which costs more, if `jobs` in `team\/settings\.json` has it so/g)?.length, 3);
  assert.match(lead, /Did the user take the job out of `jobs`[^.]*\? Then it runs on the ordinary setting, and you say nothing about cost/);
});
