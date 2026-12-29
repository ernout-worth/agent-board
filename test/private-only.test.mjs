import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { privateOnly } from '../src/private-only.mjs';
import { addIdea, addRequestIssue, decideFeedback, ideaToTicket } from '../src/github.mjs';
import { askAbout } from '../src/requests.mjs';
import { setRole } from '../src/setup.mjs';
import { readProject } from '../src/project.mjs';
import { privateRole, roleOn, startInstructions } from '../src/team.mjs';
import { sortIdeaArgs } from '../src/actions.mjs';
import { buildFeedback, feedbackBlocks } from '../src/feedback.mjs';
import { fakeGh } from './fake-gh.mjs';

const run = promisify(execFile);
const ACTIONS = ['feedback', 'idea', 'idea-ticket', 'request', 'role'];
const who = { name: 'Demo', role: 'security' };

test('only `true` passes the check; anything else gets the sentence of that action', () => {
  for (const action of ACTIONS) {
    assert.equal(privateOnly(true, action, who), null);
    for (const value of [false, undefined, null, 'true', 1, {}, [], 'yes']) assert.match(privateOnly(value, action, who), /not private/, `${action} ${JSON.stringify(value)}`);
  }
  assert.match(privateOnly(false, 'feedback'), /does not handle reports/);
  assert.match(privateOnly(false, 'idea'), /does not send ideas/);
  assert.match(privateOnly(false, 'idea-ticket'), /does not change ideas/);
  assert.match(privateOnly(false, 'request'), /makes no issue/);
  assert.equal(privateOnly(undefined, 'role', who), 'The repository of Demo is not private, or GitHub did not say so. The security only works for a private repository.');
  assert.throws(() => privateOnly(true, 'anything else'), /does not know/);
});

test('every place that writes asks the check: the same sentence comes back, and nothing goes to GitHub', async () => {
  const fake = await fakeGh({ isPrivate: false });
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  try {
    const project = { repo: 'o/r', name: 'Demo' };
    const idea = { number: 3, title: 'An idea', labels: ['idea'], state: 'OPEN' };
    for (const value of [false, undefined, null, 'true']) {
      await assert.rejects(addIdea(project, { isPrivate: value, text: 'x' }), new RegExp(privateOnly(value, 'idea')));
      await assert.rejects(addRequestIssue(project, { isPrivate: value, request: { kind: 'change', title: 't', text: 'x', path: 'p' } }), new RegExp(privateOnly(value, 'request')));
      await assert.rejects(ideaToTicket(project, { isPrivate: value, issue: idea }), new RegExp(privateOnly(value, 'idea-ticket')));
      await assert.rejects(decideFeedback(project, { isPrivate: value, number: 4, action: 'accept', title: 't', labels: ['feedback'] }), new RegExp(privateOnly(value, 'feedback')));
      assert.throws(() => sortIdeaArgs({ repo: 'o/r', isPrivate: value, issues: [idea], number: 3, epic: 'none' }), new RegExp(privateOnly(value, 'idea')));
      assert.throws(() => setRole({ id: 'd', name: 'Demo', repo: 'o/r' }, 'security', 'on', { roles: { security: { perProject: true } } }, value), new RegExp(privateOnly(value, 'role', who)));
      assert.equal(feedbackBlocks('accept', { number: 4, labels: ['feedback'], state: 'OPEN' }, value), privateOnly(value, 'feedback'));
      assert.equal(buildFeedback({ issues: [{ number: 4, labels: ['feedback'], title: 'x', state: 'OPEN' }], isPrivate: value }), null);
    }
    assert.deepEqual(await fake.calls(), []);
  } finally {
    process.env.PATH = was;
  }
});

test('a request on a public repository makes no issue and no call to GitHub; a private one is told the value GitHub gave', async () => {
  const fake = await fakeGh({ isPrivate: false });
  const was = process.env.PATH;
  process.env.PATH = fake.path;
  try {
    const project = { id: 'd', repo: 'o/r', name: 'Demo' };
    const doc = { name: '0001.md', path: 'docs/adr/0001.md', version: 'v1', title: '0001', status: 'Accepted', summary: null, text: '# x', url: 'https://example.test/x' };
    const body = { kind: 'change', tab: 'adr', path: doc.path, version: 'v1', text: 'Use the phone number too.' };
    const go = (isPrivate, over = {}) => {
      const saved = [];
      const seen = [];
      return askAbout({
        project, body, list: async () => [], save: async (r) => saved.push(r),
        load: async () => ({ data: { docs: [{ id: 'adr', name: 'ADR', docs: [doc] }], prs: [], isPrivate } }),
        // The real caller: what the server's `create` does, with the value it is handed.
        create: async (request, value) => { seen.push(value); return addRequestIssue(project, { isPrivate: value, request }); },
        ...over,
      }).then((answer) => ({ answer, saved, seen }));
    };
    for (const value of [false, undefined, null, 'true']) {
      const { answer, saved, seen } = await go(value);
      assert.match(answer.message, /^Asked for\. The lead hears it\.$/);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].issue, null);
      assert.deepEqual(seen, []);
    }
    assert.deepEqual(await fake.calls(), []);
    // A value of `true` from GitHub is passed on to the call that makes the issue, and only then.
    const priv = await fakeGh({ isPrivate: true });
    process.env.PATH = priv.path;
    const { answer, seen } = await go(true);
    assert.deepEqual(seen, [true]);
    assert.match(answer.message, /Issue #7 is made/);
    assert.deepEqual((await priv.calls()).map((c) => c.slice(0, 2).join(' ')), ['label create', 'issue create']);
  } finally {
    process.env.PATH = was;
  }
});

test('nothing in the code fills in the private value itself', async () => {
  const here = new URL('..', import.meta.url).pathname;
  const files = [join(here, 'server.mjs'), join(here, 'team.mjs'), ...(await readdir(join(here, 'src'))).map((f) => join(here, 'src', f))];
  for (const f of files) assert.doesNotMatch(await readFile(f, 'utf8'), /isPrivate:\s*true|isPrivate\s*=\s*true/, f);
});

test('`start security` asks GitHub again, and refuses a repository that GitHub does not call private', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'start-security-'));
  const was = process.env.PATH;
  try {
    await cp(new URL('../team/', import.meta.url), join(dir, 'team'), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), join(dir, f), { recursive: true });
    const config = (repo) => writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'on', name: 'On', code: 'N2AB', ...(repo ? { repo } : {}), roles: ['security'] }] }));
    const start = (fake) => run('node', ['team.mjs', 'start', 'security', 'on'], { cwd: dir, env: { ...process.env, PATH: fake.path } });
    await config('o/r');
    // GitHub (the stand-in) says public: refused with the sentence of turning it on, and only reads were asked.
    const open = await fakeGh({ isPrivate: false });
    await assert.rejects(start(open), (e) => /The repository of On is not private, or GitHub did not say so\. The security only works for a private repository\./.test(e.stderr));
    assert.ok((await open.calls()).every((c) => c[0] === 'api'));
    // The same for a repository that gives no answer.
    const silent = await fakeGh({ isPrivate: undefined });
    await assert.rejects(start(silent), /not private, or GitHub did not say so/);
    // Without a repository it refuses too.
    await config(null);
    await assert.rejects(start(open), /has no repository yet/);
    // Private: it starts.
    await config('o/r');
    const priv = await fakeGh({ isPrivate: true });
    assert.equal(JSON.parse((await start(priv)).stdout).title, 'Security: On');
    // Also when the settings left out `perProject`, GitHub is asked first.
    const file = join(dir, 'team', 'settings.json');
    const settings = JSON.parse(await readFile(file, 'utf8'));
    delete settings.roles.security.perProject;
    await writeFile(file, JSON.stringify(settings));
    await assert.rejects(start(await fakeGh({ isPrivate: false })), /not private, or GitHub did not say so/);
    // `role security on` asks GitHub too: refused for a public repository, done for a private one.
    await cp(new URL('../team/settings.json', import.meta.url), file);
    const turnOn = (fake) => run('node', ['team.mjs', 'role', 'on', 'security', 'on'], { cwd: dir, env: { ...process.env, PATH: fake.path } });
    await assert.rejects(turnOn(await fakeGh({ isPrivate: false })), /not private, or GitHub did not say so/);
    assert.match((await turnOn(await fakeGh({ isPrivate: true }))).stdout, /The security is on for On\./);
  } finally {
    process.env.PATH = was;
    await rm(dir, { recursive: true, force: true });
  }
});

test('the security specialist stays behind the private check, also when the settings leave something out or say too much', async () => {
  const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
  assert.equal('anyRepository' in settings.roles.security, false, 'the security specialist never has anyRepository');
  assert.equal('default' in settings.roles.security, false);
  assert.equal(privateRole('security', settings), true);
  assert.equal(privateRole('tester', settings), false);

  const project = { id: 'd', name: 'Demo', repo: 'o/r' };
  const wrong = [settings.roles.security, { perProject: true }, { perProject: true, default: 'on' }, { perProject: true, anyRepository: true }, { perProject: true, default: 'on', anyRepository: true }];
  // A role that comes later asks the check too, unless it says `"anyRepository": true` itself.
  const later = [{ perProject: true }, { perProject: true, default: 'on' }, { perProject: true, anyRepository: 'yes' }, { perProject: true, anyRepository: false }];
  for (const [role, variants] of [['security', wrong], ['gardener', later]]) {
    for (const one of variants) {
      const own = { roles: { [role]: one } };
      assert.equal(roleOn(project, role, own), false, `${role} ${JSON.stringify(one)}`);
      for (const value of [false, undefined, null, 'true']) {
        assert.throws(() => setRole(project, role, 'on', own, value), new RegExp(privateOnly(value, 'role', { name: 'Demo', role })), `${role} ${JSON.stringify(one)} ${value}`);
      }
      assert.throws(() => setRole({ id: 'd', name: 'Demo' }, role, 'on', own, true), /no repository/);
      assert.deepEqual(setRole(project, role, 'on', own, true).roles, [role]);
    }
  }
  // Without `perProject` it can't be turned on, and starting it still needs it on for the project.
  for (const one of [{ model: 'sonnet', effort: 'low' }, {}]) {
    const own = { roles: { lead: { model: 'opus', effort: 'high' }, security: one } };
    assert.throws(() => setRole(project, 'security', 'on', own, false), /not set per project/);
    assert.throws(() => startInstructions({ role: 'security', project, target: {}, settings: { roles: { ...own.roles, security: { model: 'sonnet', effort: 'low', ...one } } }, boardDir: '/board' }), /not on/);
  }
  // The reading of a project says the same, here one without a repository, so nothing goes to GitHub.
  const root = await mkdtemp(join(tmpdir(), 'role-'));
  try {
    assert.equal((await readProject({ id: 'd', name: 'Demo', dir: root, roles: ['security'] }, root)).securityRole, true);
    assert.equal((await readProject({ id: 'd', name: 'Demo', dir: root }, root)).securityRole, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  // What a project lists as off is off.
  assert.equal(roleOn({ ...project, roles: ['security'], rolesOff: ['security'] }, 'security', settings), false);
});
