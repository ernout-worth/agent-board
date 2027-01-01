// The architect writes the stories of a prototype: `start architect <project> prototype-stories`. Everything here is invented.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { lastCommitOf } from '../src/prototype-git.mjs';
import { storiesJob } from '../src/prototype.mjs';
import { handoffName, startInstructions } from '../src/team.mjs';
import { fakeGh } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const run = promisify(execFile);
const source = new URL('..', import.meta.url);
const settings = { roles: { lead: { model: 'claude-opus-5-6', effort: 'high' }, architect: { model: 'claude-opus-5-6', effort: 'high' } } };
const demo = { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/invented/demo', prototype: 'proto' };
const commit = 'a'.repeat(40);
const job = { folder: '/invented/demo/proto', prefix: 'proto', commit, dirty: false, next: 1, previous: null };
const start = (over = {}, { project = demo, ...rest } = {}) => startInstructions({ role: 'architect', project, settings, boardDir: '/invented/board', target: { storiesJob: { ...job, ...over } }, ...rest });
const text = (over, rest) => start(over, rest).prompt;

test('the job names the folder, the commit, the next file, the form and the check, and changes nothing', () => {
  const r = start({ next: 3 });
  assert.equal(r.title, 'Prototype stories: Demo');
  assert.match(r.prompt, /"Stories from a prototype" in your role file\. Change nothing in the prototype or the project: no plan, no tickets, no branch, no commit and no pull request\./);
  assert.match(r.prompt, /the folder `proto\/` of the repository, on this computer `\/invented\/demo\/proto`/);
  assert.ok(r.prompt.includes(`Read it on commit \`${commit}\`, the last commit of that folder. Put that commit detached in your own working folder (\`git checkout --detach ${commit}\`)`));
  assert.ok(r.prompt.includes(`"commit": "${commit}"`));
  assert.match(r.prompt, /Form: `\/invented\/board\/team\/templates\/prototype-stories\.json`/);
  assert.match(r.prompt, /Write the stories to: `\/invented\/board\/data\/demo\/prototype\/stories\/3\.json`\. That is a new file/);
  assert.match(r.prompt, /in `\/invented\/board`: `node team\.mjs check-prototype demo`/);
  assert.match(r.prompt, /stay in `data\/` on this computer: never put them in a repository.*no secret, no name of a real person and no real data/);
  assert.match(r.prompt, /handoff: `\/invented\/board\/data\/demo\/handoffs\/prototype-stories\.md`/);
  assert.equal(handoffName({ role: 'architect', storiesJob: job }), 'prototype-stories');
  assert.match(r.prompt, /For what the product already has, look at the tickets, the map and the newest code of the default branch, not at the code as it was on that commit\./);
  assert.match(r.prompt, /one after another in one terminal that starts in the project's folder, `\/invented\/demo`, where the prototype is `proto\/`\. So only the first command goes to the folder of the prototype, and the ones after it carry on there\./);
  assert.doesNotMatch(r.prompt, /earlier version|not committed|not in Git|git worktree|copy outside/);
});

test('a handoff of an earlier time is read first', () => {
  const handoffs = [{ slug: 'prototype-stories', path: '/invented/board/data/demo/handoffs/prototype-stories.md' }];
  assert.match(text({}, { handoffs }), /Read them first:\n- `\/invented\/board\/data\/demo\/handoffs\/prototype-stories\.md`/);
});

test('without a repository the session runs in the project\'s folder, so the commit goes in a folder of its own', () => {
  const t = text({}, { project: { ...demo, repo: null } });
  assert.ok(t.includes(`git worktree add --detach <new folder> ${commit}`));
  assert.match(t, /and `git worktree remove <that folder>` when you are done\. If starting the prototype left files there and Git refuses, `--force` is fine for that folder of your own, and only for that one\)/);
  assert.doesNotMatch(t, /git checkout/);
});

test('a project without a prototype is refused', () => {
  const { prototype, ...without } = demo;
  assert.throws(() => start({}, { project: without }), /Demo has no folder for a prototype\. Name it first: node team\.mjs prototype demo <folder>/);
});

test('with an earlier version the ids and titles stay, and a version that is not right is named', () => {
  const t = text({ next: 3, previous: { n: 2, note: null } });
  assert.match(t, /earlier version: `\/invented\/board\/data\/demo\/prototype\/stories\/2\.json`\. Read it first\. The ids \(`P1`, `P2`\) and the titles stay, unless they are no longer right\. A story the prototype no longer has stays, with "gone": true, and a new one gets a higher number\./);
  assert.match(text({ next: 3, previous: { n: 1, note: '2.json is not right, so these are the stories of 1.json.' } }), /\n2\.json is not right/);
});

test('not in Git and not committed each have their own sentence', () => {
  const none = text({ commit: null });
  assert.match(none, /The folder is not in Git\. Read the folder itself, and put "commit": null in the stories\./);
  assert.match(none, /Do you start the prototype\? Then only in a copy outside the project's folder, never in the folder itself, and remove that copy afterwards\./);
  assert.doesNotMatch(none, /detach|not committed/);
  assert.match(text({ dirty: true }), /There are changes in that folder that are not committed\. They do not count/);
});

// What the three other jobs print, apart from this one.
const BEFORE = {
  map: "You are the architect for Demo (`example/demo`). Read these first and follow them:\n- `/invented/board/team/rules.md`\n- `/invented/board/team/roles/architect.md`\n- `/invented/board/team/pause.md`: before each step, run `node \"/invented/board/team.mjs\" next demo \"<what you do next>\"`\n\nWork in the language on the line `Language:` of `docs/conventions.md`; without that line, in the language the repository already uses for that kind of text; a document keeps its language until a ticket translates it as a whole.\n\nYour job now is only the map of the specs: \"The map\" in your role file. No plan, no tickets.\nFormat: `/invented/board/team/templates/map.md`\nA draft, if there is one: `/invented/board/data/demo/map.md`. Check every line of it against the repository's docs.\nWrite it as `docs/map.md` on a branch of its own.\nCheck it, in `/invented/board`: `node team.mjs map demo <the full path of your docs/map.md>`\nThe user said about commit, push and PR: \"<the user's go>\"\n\nBefore you stop, write your handoff: `/invented/board/data/demo/handoffs/map.md`, format `/invented/board/team/templates/handoff.md`",
  lookback: "You are the architect for Demo (`example/demo`). Read these first and follow them:\n- `/invented/board/team/rules.md`\n- `/invented/board/team/roles/architect.md`\n- `/invented/board/team/pause.md`: before each step, run `node \"/invented/board/team.mjs\" next demo \"<what you do next>\"`\n\nWork in the language on the line `Language:` of `docs/conventions.md`; without that line, in the language the repository already uses for that kind of text; a document keeps its language until a ticket translates it as a whole.\n\nYour job now is one look-back over what waits below: \"After a review\" in your role file. No plan, no tickets, and you change nothing in the repository: no code, no pull request, no issue. The one exception is the map of a finished plan, as \"After a review\" says.\nRead only the reports named here, not the older ones.\n\nPlans that are finished and have no look-back yet:\n- Till (till): all 2 tickets are closed\nThe user said about commit, push and PR: \"<the user's go>\" (only for a pull request that corrects the map)\n\nPoints without an outcome:\n- PR #5 (https://github.com/example/demo/pull/5), review report `/invented/board/data/demo/reviews/5.json`, \"Invented point\": important. Its outcome goes in the plan till.\n\nPoints per kind, in the last pull requests (and in the ten before):\n- no reports yet\n\nPlan till: outcomes `/invented/board/data/demo/plans/till/outcomes.json` (format `/invented/board/team/templates/outcomes.json`), look-back `/invented/board/data/demo/plans/till/lookback.md` (format `/invented/board/team/templates/lookback.md`). Check the outcomes, in `/invented/board`: `node team.mjs check-lookback demo till`\nThe agreements of the project: `docs/conventions.md` in `example/demo` (format `/invented/board/team/templates/conventions.md`). You propose; the lead asks the user.\nOutcomes, look-backs and drafts stay in the folder above on this computer, never in the repository. A ticket or an agreement for a public repository names no other project, quotes no report, and describes the work, not how to use a weak spot.\nPut under **Depends on:** in every ticket draft these lines. First `**Sensitive:** yes, <reason>` when \"Two lines in every ticket\" in your role file says the ticket is sensitive, otherwise `**Sensitive:** no`. A sensitive ticket waits for the user's own click, unless they let auto-merge take almost all tickets. Under it, only for very many files, `**Large:** yes, <reason>`. Then `**Touches:**` with the files it changes or creates, each between backticks, from the root of the repository. A whole folder ends in `/`. Paths only, no names of functions.\n\nThe user's non-negotiables. They always hold. If one can't be met, stop and ask:\n- Invented rule\n\nBefore you stop, write your handoff: `/invented/board/data/demo/handoffs/lookback.md`, format `/invented/board/team/templates/handoff.md`",
  brief: "You are the architect for Demo (`example/demo`). Read these first and follow them:\n- `/invented/board/team/rules.md`\n- `/invented/board/team/roles/architect.md`\n- `/invented/board/team/pause.md`: before each step, run `node \"/invented/board/team.mjs\" next demo \"<what you do next>\"`\n\nWork in the language on the line `Language:` of `docs/conventions.md`; without that line, in the language the repository already uses for that kind of text; a document keeps its language until a ticket translates it as a whole.\n\nBrief: `/invented/board/data/demo/briefs/till.md`\nWrite the plan and the tickets in: `/invented/board/data/demo/plans/till/`\nTicket format: `/invented/board/team/templates/ticket.md`\nMap of the specs: `docs/map.md`, with the files in `docs/map/` when there is that folder, format `/invented/board/team/templates/map.md`\nPut under **Depends on:** in every ticket these lines. First `**Sensitive:** yes, <reason>` when \"Two lines in every ticket\" in your role file says the ticket is sensitive, otherwise `**Sensitive:** no`. A sensitive ticket waits for the user's own click, unless they let auto-merge take almost all tickets. Under it, only for very many files, `**Large:** yes, <reason>`. Then `**Touches:**` with the files it changes or creates, each between backticks, from the root of the repository. A whole folder ends in `/`. Paths only, no names of functions.\n\nBefore you stop, write your handoff: `/invented/board/data/demo/handoffs/plan-till.md`, format `/invented/board/team/templates/handoff.md`\n\nThe user's non-negotiables. They always hold. If one can't be met, stop and ask:\n- Invented rule",
};

test('`map`, `lookback` and a brief give the same instructions as before', () => {
  const brief = { slug: 'till', name: 'Till', status: 'approved', path: '/invented/board/data/demo/briefs/till.md', body: '## Non-negotiables\n- Invented rule\n' };
  const other = (over) => startInstructions({ role: 'architect', project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/invented/demo', prototype: 'proto' }, settings, boardDir: '/invented/board', target: {}, isPrivate: true, ...over });
  const got = {
    map: other({ mapJob: true }),
    lookback: other({ lookbackJob: true, waiting: { unreadable: [], plans: [{ slug: 'till', name: 'Till', tickets: 2 }], points: [{ pr: 5, report: 'review', title: 'Invented point', important: true, comesBack: false, plan: 'till' }] }, briefs: [brief], stats: { kinds: [] } }),
    brief: other({ target: { brief } }),
  };
  assert.deepEqual(Object.fromEntries(Object.entries(got).map(([k, r]) => [k, r.prompt])), BEFORE);
  // Without a finished plan there is no map to correct, so a look-back asks for no go.
  const points = other({ lookbackJob: true, waiting: { unreadable: [], plans: [], points: [{ pr: 5, report: 'review', title: 'Invented point', important: true, plan: 'till' }] }, stats: { kinds: [] }, briefs: [] }).prompt;
  assert.doesNotMatch(points, /exception|<the user's go>/);
  assert.deepEqual(Object.fromEntries(Object.entries(got).map(([k, r]) => [k, r.title])), {"map": "Specs map: Demo", "lookback": "Look-back: Demo", "brief": "Plan: Till"});
});

// ---------- with a real repository in Git, and the command line ----------

/** A project in Git with a prototype, in a temporary folder. `under` puts the project in a folder of the repository. */
async function repository(t, { under = '' } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'prototype-job-'));
  t.after(() => removeTempDir(base));
  const top = join(base, 'repo');
  const dir = join(top, under);
  const git = (...args) => execFileSync('git', args, { cwd: top, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(base, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' } });
  const put = async (path, content = 'x') => {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), content);
  };
  const save = () => {
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
    return git('rev-parse', 'HEAD').trim();
  };
  await put('proto/index.html');
  git('init', '-q');
  return { base, dir, git, put, save };
}

test('the commit is the last one of the folder, and only what is in the folder makes it dirty', async (t) => {
  const { dir, put, save } = await repository(t, { under: 'app' });
  const first = save();
  await put('src/app.js');
  save();
  assert.deepEqual(await lastCommitOf(dir, 'proto'), { prefix: 'app/proto', commit: first, dirty: false });
  await put('src/app.js', 'changed');
  assert.equal((await lastCommitOf(dir, 'proto')).dirty, false);
  await put('proto/new.html');
  assert.deepEqual(await lastCommitOf(dir, 'proto'), { prefix: 'app/proto', commit: first, dirty: true });
});

test('a folder that was never committed is not in Git', async (t) => {
  const { dir, put, save } = await repository(t);
  save();
  await put('drafts/a.html');
  assert.deepEqual(await lastCommitOf(dir, 'drafts'), { prefix: 'drafts', commit: null, dirty: false });
});

test('a prototype that the project keeps as a repository of its own is refused', async (t) => {
  const { base, dir, git, put, save } = await repository(t);
  const inner = (...args) => git('-C', join(dir, 'proto'), ...args);
  inner('init', '-q');
  inner('add', '-A');
  inner('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
  await put('readme.txt');
  save();
  assert.deepEqual(await lastCommitOf(dir, 'proto'), { nested: true });
  await assert.rejects(storiesJob(base, { id: 'demo', name: 'Demo', dir, prototype: 'proto' }), /Demo, "proto", is a Git repository of its own inside the project/);
});

test('the user\'s own Git settings don\'t change the answer, and looking writes nothing', async (t) => {
  const { base, dir, git, put, save } = await repository(t);
  // A signed commit and `log.showSignature`: without care, the check of the signature ends up in front of the commit.
  const key = join(base, 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'invented', '-f', key]);
  await writeFile(join(base, 'signers'), `test@example.test ${await readFile(`${key}.pub`, 'utf8')}`);
  for (const [name, value] of [['gpg.format', 'ssh'], ['user.signingkey', key], ['commit.gpgsign', 'true'], ['gpg.ssh.allowedSignersFile', join(base, 'signers')], ['log.showSignature', 'true'], ['status.showUntrackedFiles', 'no']]) git('config', name, value);
  const commit = save();
  await put('proto/new.html');
  // The same file with another time: `git status` would write that into the index.
  await utimes(join(dir, 'proto', 'index.html'), new Date(0), new Date(0));
  const index = await readFile(join(dir, '.git', 'index'));
  assert.deepEqual(await lastCommitOf(dir, 'proto'), { prefix: 'proto', commit, dirty: true });
  assert.ok(index.equals(await readFile(join(dir, '.git', 'index'))), 'the index was written');
});

test('the next file comes after the highest one, also when that one is not right', async (t) => {
  const { base, dir, save } = await repository(t);
  const commit = save();
  const project = { id: 'demo', name: 'Demo', dir, prototype: 'proto' };
  const root = join(base, 'board');
  assert.deepEqual(await storiesJob(root, project), { folder: join(dir, 'proto'), prefix: 'proto', commit, dirty: false, next: 1, previous: null });
  const stories = join(root, 'data', 'demo', 'prototype', 'stories');
  await mkdir(stories, { recursive: true });
  await cp(new URL('team/templates/prototype-stories.json', source), join(stories, '1.json'));
  assert.deepEqual((await storiesJob(root, project)).previous, { n: 1, note: null });
  await writeFile(join(stories, '2.json'), '{}');
  const found = await storiesJob(root, project);
  assert.equal(found.next, 3);
  assert.equal(found.previous.n, 1);
  assert.match(found.previous.note, /2\.json is not right/);
  await assert.rejects(storiesJob(root, { ...project, prototype: 'gone' }), /has no folder "gone" on this computer/);
});

test('when Git can\'t be asked there is no job', async (t) => {
  const { base, dir, git, save } = await repository(t);
  save();
  git('update-ref', '-d', 'HEAD');
  await writeFile(join(dir, '.git', 'refs', 'heads', git('symbolic-ref', '--short', 'HEAD').trim()), '');
  await assert.rejects(storiesJob(base, { id: 'demo', name: 'Demo', dir, prototype: 'proto' }), /Git can't be asked about the prototype of Demo/);
});

test('`start architect <project> prototype-stories` runs from the command line and asks nothing of GitHub', async (t) => {
  const { dir, save } = await repository(t);
  const commit = save();
  const here = await mkdtemp(join(tmpdir(), 'prototype-start-'));
  t.after(() => removeTempDir(here));
  for (const path of ['team.mjs', 'src', 'public', 'package.json']) await cp(new URL(path, source), join(here, path), { recursive: true });
  await cp(new URL('team/', source), join(here, 'team'), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
  await writeFile(join(here, 'config.json'), JSON.stringify({ port: 4999, projects: [
    { id: 'shop', code: 'S2AB', name: 'Shop', repo: 'example/shop', dir, prototype: 'proto' },
    { id: 'idea', code: 'I2AB', name: 'Idea' },
  ] }));
  const gh = await fakeGh({ isPrivate: true });
  t.after(() => removeTempDir(gh.bin));
  const team = (id) => run(process.execPath, ['team.mjs', 'start', 'architect', id, 'prototype-stories', '--lead', 'claude-opus-5-6', 'high'], { cwd: here, env: { ...process.env, PATH: gh.path } });
  const out = JSON.parse((await team('S2AB')).stdout);
  assert.equal(out.title, 'Prototype stories: Shop');
  const said = out.then?.message ?? out.prompt;
  assert.ok(said.includes(`git checkout --detach ${commit}`));
  assert.match(said, /prototype\/stories\/1\.json/);
  assert.doesNotMatch(said, /You are muted|Read them first/);
  // What an earlier session left comes along. `--mute` is no option any more: it mutes nobody.
  await mkdir(join(here, 'data', 'shop', 'handoffs'), { recursive: true });
  await writeFile(join(here, 'data', 'shop', 'handoffs', 'prototype-stories.md'), '# invented');
  const again = JSON.parse((await run(process.execPath, ['team.mjs', 'start', 'architect', 'shop', 'prototype-stories', '--mute', '--lead', 'claude-fable-5-2', 'max'], { cwd: here, env: { ...process.env, PATH: gh.path } })).stdout);
  assert.doesNotMatch(again.prompt, /muted/);
  assert.match(again.prompt, /Read them first:\n- `[^`]*handoffs\/prototype-stories\.md`/);
  // As for every role: `--hard` needs a setting for it, and the architect has none.
  await assert.rejects(run(process.execPath, ['team.mjs', 'start', 'architect', 'shop', 'prototype-stories', '--hard'], { cwd: here, env: { ...process.env, PATH: gh.path } }), (e) => (assert.match(e.stderr, /"architect" has no "hard" setting/), true));
  await assert.rejects(team('idea'), (e) => (assert.match(e.stderr, /Idea has no folder for a prototype/), true));
  assert.deepEqual(await gh.calls(), []);
});

test('the roles and the README say how the stories are made', async () => {
  const read = (path) => readFile(new URL(path, source), 'utf8');
  const architect = (await read('team/roles/architect.md')).split('## Stories from a prototype')[1];
  for (const said of [/screen by screen/, /on a port of your own and with invented data/, /under `note`/, /Installing is a step of its own/, /deletes something, runs as administrator, runs something from the internet straight away or holds a secret/, /`port` only when the prototype has a fixed port/, /Loose screens/, /one to three tickets/, /"Not finished: …"/, /`all` only when you saw every line/, /`part`, with what is missing/, /no secret, no name of a real person and no real data/, /stay in `data\/` on this computer/, /\*\*Report:\*\*/]) assert.match(architect, said);
  const lead = (await read('team/roles/lead.md')).split('## A prototype')[1].split('\n## ')[0];
  for (const said of [/in which folder/, /node team\.mjs prototype /, /start architect <project> prototype-stories/, /Never put them in a repository/, /in a new version/, /is no ticket: it has no brief, plan, test or review/, /only with the user's go/]) assert.match(lead, said);
  assert.match(architect, /a working folder or a copy of your own outside the project's folder/);
  const pasted = /one after another in one terminal that starts in the project's folder, so only the first command goes to the folder of the prototype/;
  assert.match(architect, pasted);
  assert.match(await read('README.md'), pasted);
  // The example in the form is written that way: the first step goes to the folder, the next one carries on there.
  const { start: example } = JSON.parse(await read('team/templates/prototype-stories.json'));
  assert.deepEqual(example.steps.map((s) => s.command?.startsWith('cd ') ?? null), [true, false, null]);
  assert.equal((await read('README.md')).split('start architect web-shop prototype-stories').length, 3);
});

test('an update reads only what changed: both commits, the touched stories and the files, and without them everything', () => {
  const changed = { from: 'b'.repeat(40), to: commit, stories: ['P1', 'P4'], added: ['proto/new.js', 'proto/odd`\nname.js', 'proto/line\u2028break.js'], shared: [] };
  const t = text({ next: 2, previous: { n: 1, note: null }, changed });
  assert.ok(t.includes(`\`git diff ${'b'.repeat(40)} ${commit} -- ':(top,literal)proto/'\``));
  assert.match(t, /Stories that the change touches: P1, P4\. Changed files that belong to no story: `proto\/new\.js`, `proto\/odd\?\?name\.js`, `proto\/line\?break\.js`\. Changed files that many stories use: none\./);
  assert.match(t, /goes along unchanged, unless the user or the lead says it is not right/);
  const many = text({ changed: { ...changed, added: Array.from({ length: 42 }, (_, i) => `proto/${i}.js`) } });
  assert.match(many, /`proto\/39\.js` and 2 more\./);
  assert.doesNotMatch(text({ next: 2, previous: { n: 1, note: null } }), /git diff|what changed since/);
});

test('the command of an update shows the difference from any folder, also with a space in the name; without a commit everything is read', async (t) => {
  const { base, dir: repo, git, put, save } = await repository(t);
  const dir = join(repo, 'app');
  await put("app/my proto's/a.html");
  const from = save();
  await writeFile(join(dir, "my proto's", 'a.html'), 'else');
  const to = save();
  const project = { id: 'demo', name: 'Demo', dir, prototype: "my proto's" };
  const root = join(base, 'board');
  const stories = join(root, 'data', 'demo', 'prototype', 'stories');
  await mkdir(stories, { recursive: true });
  const first = JSON.parse(await readFile(new URL('team/templates/prototype-stories.json', source), 'utf8'));
  await writeFile(join(stories, '1.json'), JSON.stringify({ ...first, commit: from }));

  const found = await storiesJob(root, project);
  assert.equal(found.changed.from, from);
  const prompt = startInstructions({ role: 'architect', project, settings, boardDir: '/invented/board', target: { storiesJob: found } }).prompt;
  const command = /`(git diff [^`]+)`/.exec(prompt)[1];
  if (process.platform !== 'win32') assert.match(execFileSync('sh', ['-c', command], { cwd: dir, encoding: 'utf8' }), /\+else/);
  assert.ok(command.includes(`${from} ${to}`));

  git('rm', '-q', '-r', '--cached', "app/my proto's");
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-q', '-m', 'invented');
  const out = await storiesJob(root, project);
  assert.deepEqual([out.commit, out.changed], [null, undefined]);
});
