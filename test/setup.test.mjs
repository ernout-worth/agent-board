import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { firstParagraph, points, question, questions, readBrief, sections, storyOf, things } from '../public/brief.js';
import { markdown } from '../public/markdown.js';
import { questionsHtml } from '../public/questions.js';
import { addFile, readDiagram, removeFile } from '../src/files.mjs';
import { readBriefs } from '../src/local.mjs';
import { accountFor, findClones, idFor, nameFor, newProject, put, readConfig, repoFromConfig, saveProjects, setPrototype, setRole } from '../src/setup.mjs';
import { roleOn } from '../src/team.mjs';
import { startProject, startSteps } from '../src/start.mjs';

const root = await mkdtemp(join(tmpdir(), 'agent-board-'));
after(() => rm(root, { recursive: true, force: true }));
const gitConfig = (url) => `[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/Other/thing.git\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*\n`;
async function clone(name, url) {
  await mkdir(join(root, name, '.git'), { recursive: true });
  await writeFile(join(root, name, '.git', 'config'), gitConfig(url));
}
await clone('one', 'https://github.com/Example/one.git');
await clone('two', 'git@github.com:Example/two-things.git');
await clone('lab', 'https://gitlab.example.org/Example/lab.git');
await mkdir(join(root, 'two', 'ux'));
await writeFile(join(root, 'two', 'ux', 'a.html'), '');

const accounts = [{ login: 'work', active: true }, { login: 'Home', active: false }];
const one = { id: 'one', name: 'One', repo: 'example/ONE', dir: join(root, 'one'), account: 'work' };

test('the repository comes from origin, without any password in the address', () => {
  for (const url of ['https://github.com/A/b.git', 'https://github.com/A/b', 'https://user:secret@github.com/A/b.git', 'git@github.com:A/b.git', 'ssh://git@github.com/A/b.git']) assert.equal(repoFromConfig(gitConfig(url)), 'A/b', url);
  assert.equal(repoFromConfig(gitConfig('https://evil.example/github.com/A/b')), null);
  assert.equal(repoFromConfig('[core]\n'), null);
});

test('name, id and account are filled in sensibly', () => {
  assert.deepEqual([nameFor('A/orders-api'), nameFor('A/ABC-Shop')], ['Orders api', 'ABC Shop']);
  assert.deepEqual([idFor('ABC Shop', []), idFor('One', ['one', 'one-2']), idFor('***', [])], ['abc-shop', 'one-3', 'project']);
  assert.equal(accountFor('example/x', [one], accounts), 'work');
  assert.equal(accountFor('home/x', [one], accounts), 'Home');
});

test('clones next to a project are found, without the ones already on the board', async () => {
  const found = (await findClones([one], join(root, 'board'), join(root, 'no-home'))).filter((c) => c.dir.toLowerCase().startsWith(root.replaceAll('\\', '/').toLowerCase()));
  assert.deepEqual(found.map((c) => [c.repo, c.designs]), [['Example/two-things', 'ux']]);
});

test('clones in Documents/GitHub of the user are found, and one found two ways is listed once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-home-'));
  try {
    const [home, here] = [join(dir, 'home'), join(dir, 'elsewhere', 'board')];
    const desktop = join(home, 'Documents', 'GitHub');
    await mkdir(join(desktop, 'kite', '.git'), { recursive: true });
    await writeFile(join(desktop, 'kite', '.git', 'config'), gitConfig('https://github.com/Example/kite.git'));
    const names = async (projects) => (await findClones(projects, here, home)).map((c) => c.repo);
    assert.deepEqual(await names([]), ['Example/kite']);
    // A project on the board in that folder makes it a place to look for two reasons.
    assert.deepEqual(await names([{ id: 'other', repo: 'Example/other', dir: join(desktop, 'other') }]), ['Example/kite']);
    // Without a folder to look in it takes the user's own, here an invented one.
    const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    Object.assign(process.env, { HOME: home, USERPROFILE: home });
    try {
      assert.ok((await findClones([], here)).some((c) => c.repo === 'Example/kite'));
    } finally {
      for (const [name, value] of Object.entries(real)) if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a Documents/GitHub that is a link to a folder with projects lists a clone once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-home-'));
  try {
    const [home, code] = [join(dir, 'home'), join(dir, 'code')];
    await mkdir(join(code, 'kite', '.git'), { recursive: true });
    await writeFile(join(code, 'kite', '.git', 'config'), gitConfig('https://github.com/Example/kite.git'));
    await mkdir(join(home, 'Documents'), { recursive: true });
    await symlink(code, join(home, 'Documents', 'GitHub'), 'junction');
    const found = await findClones([{ id: 'other', repo: 'Example/other', dir: join(code, 'other') }], join(dir, 'elsewhere', 'board'), home);
    assert.deepEqual(found.map((c) => c.repo), ['Example/kite']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a missing or unreadable Documents/GitHub gives no error and hides nothing else', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-home-'));
  try {
    const home = join(dir, 'home');
    await mkdir(join(home, 'sail', '.git'), { recursive: true });
    await writeFile(join(home, 'sail', '.git', 'config'), gitConfig('https://github.com/Example/sail.git'));
    const names = async () => (await findClones([], join(dir, 'elsewhere', 'board'), home)).map((c) => c.repo);
    assert.deepEqual(await names(), ['Example/sail']);
    // A file where the folder should be can't be listed, on any system and also for root.
    await mkdir(join(home, 'Documents'));
    await writeFile(join(home, 'Documents', 'GitHub'), '');
    assert.deepEqual(await names(), ['Example/sail']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('above fifteen found repositories a field filters them on folder and repository name', async () => {
  // The page without a browser: elements that keep what is written in them and who listens.
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      const on = {};
      elements.set(id, { id, on, open: false, innerHTML: '', textContent: '', addEventListener: (type, f) => (on[type] = f), showModal() { this.open = true; }, focus() {} });
    }
    return elements.get(id);
  };
  const found = (n) => Array.from({ length: n }, (_, i) => ({ dir: `/home/x/folder-${i}`, repo: `Example/repo-${i}` }));
  let clones = found(15);
  const real = { document: globalThis.document, fetch: globalThis.fetch };
  globalThis.document = { getElementById: element };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ projects: [], accounts: [], clones }) });
  try {
    const { openSetup } = await import('../public/setup.js');
    const window = element('setup');
    await openSetup();
    assert.doesNotMatch(window.innerHTML, /find-clone/);
    assert.match(window.innerHTML, /Documents\/GitHub[^<]*Another folder…/);

    clones = [...found(14), { dir: '/home/x/Harbour', repo: 'Example/quay' }, { dir: '/home/x/<i>plain', repo: 'Example/<b>"Lantern"' }];
    await openSetup();
    assert.match(window.innerHTML, /<input id="find-clone" type="search"/);
    assert.match(window.innerHTML, /role="status">16 repositories found\./);
    assert.doesNotMatch(window.innerHTML, /<b>|<i>/);
    assert.match(window.innerHTML, /<strong>&lt;i&gt;plain</);
    assert.match(window.innerHTML, /Example\/&lt;b&gt;&quot;Lantern&quot;/);

    const type = (value) => {
      window.on.input({ target: { id: 'find-clone', value } });
      return [element('found-list').innerHTML, element('find-left').textContent];
    };
    const drawn = window.innerHTML;
    // The name of the folder, then of the repository. The button keeps the place in the whole list.
    let [list, left] = type(' harbOUR ');
    assert.deepEqual([list.match(/<li>/g).length, left], [1, '1 of 16 left.']);
    assert.match(list, /data-choose="14"/);
    [list, left] = type('quay');
    assert.deepEqual([list.match(/<li>/g).length, left], [1, '1 of 16 left.']);
    [list, left] = type('<b>');
    assert.doesNotMatch(list, /<b>/);
    [list, left] = type('nothing like it');
    assert.equal(list, '');
    assert.match(left, /^0 of 16 left\. Try another part of the name/);
    // The window itself is not drawn again, so the field keeps the focus.
    assert.equal(window.innerHTML, drawn);
    // Choosing and going back keeps what was typed, escaped.
    type('"quay');
    const click = (dataset) => window.on.click({ target: { closest: (s) => (s === 'button' ? { dataset } : null) } });
    click({ choose: 'other' });
    click({ back: '' });
    assert.match(window.innerHTML, /id="find-clone" type="search" value="&quot;quay"/);
    // Opened again, the field is empty.
    await openSetup();
    assert.match(window.innerHTML, /id="find-clone" type="search" value=""/);
  } finally {
    Object.assign(globalThis, real);
  }
});

test('a new project is checked before it is saved', async () => {
  const add = (input) => newProject(input, [one], accounts);
  const p = await add({ dir: `"${join(root, 'two')}"` });
  assert.deepEqual([p.id, p.name, p.repo, p.designs, p.account], ['two-things', 'Two things', 'Example/two-things', 'ux', 'work']);
  assert.equal('designs' in (await add({ dir: join(root, 'two'), designs: '' })), false);
  await assert.rejects(add({ dir: 'two' }), /full path/);
  await assert.rejects(add({ dir: join(root, 'none') }), /no folder/);
  await assert.rejects(add({ dir: join(root, 'lab') }), /not a clone/);
  await assert.rejects(add({ dir: join(root, 'one') }), /already on the board/);
  await assert.rejects(add({ dir: join(root, 'two'), designs: '../one' }), /no folder/);
  await assert.rejects(add({ dir: join(root, 'two'), account: 'stranger' }), /not signed in/);
});

test('the first start makes config.json, and a broken one is never replaced', async () => {
  const file = join(root, 'first.json');
  assert.deepEqual(await readConfig(file), { port: 4317, refreshSeconds: 60, projects: [] });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).projects, []);
  await writeFile(file, '{ half');
  await assert.rejects(readConfig(file), /can't be read/);
  assert.equal(await readFile(file, 'utf8'), '{ half');
});

test('twenty servers starting at once on a fresh folder all get the usual settings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-config-'));
  try {
    const file = join(dir, 'config.json');
    const all = await Promise.all(Array.from({ length: 20 }, () => readConfig(file)));
    for (const c of all) assert.deepEqual(c, { port: 4317, refreshSeconds: 60, projects: [] });
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { port: 4317, refreshSeconds: 60, projects: [] });
    assert.deepEqual(await readdir(dir), ['config.json']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a config.json that is still empty because another process is writing it is waited for', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-config-'));
  try {
    const file = join(dir, 'config.json');
    await writeFile(file, '');
    setTimeout(() => writeFile(file, '{"port":1,"projects":[]}'), 100);
    assert.deepEqual(await readConfig(file), { port: 1, projects: [] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an existing config.json with a project is exactly the same after twenty reads at once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-config-'));
  try {
    const file = join(dir, 'config.json');
    const text = `${JSON.stringify({ port: 5, projects: [one] }, null, 2)}\n`;
    await writeFile(file, text);
    await Promise.all(Array.from({ length: 20 }, () => readConfig(file)));
    assert.equal(await readFile(file, 'utf8'), text);
    assert.deepEqual(await readdir(dir), ['config.json']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('saving keeps the other settings', async () => {
  const file = join(root, 'config.json');
  await writeFile(file, JSON.stringify({ port: 1, projects: [one] }));
  await saveProjects(file, (l) => [...l, { id: 'x' }]);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual([saved.port, saved.projects.map((p) => p.id)], [1, ['one', 'x']]);
});

test('a repository is connected to a project that has none, which keeps its id and name', async () => {
  const fresh = { id: 'shop', name: 'My shop' };
  const p = await newProject({ connect: 'shop', dir: join(root, 'two') }, [one, fresh], accounts);
  assert.deepEqual([p.id, p.name, p.repo], ['shop', 'My shop', 'Example/two-things']);
  assert.deepEqual(put(p)([one, fresh]).map((x) => x.repo), ['example/ONE', 'Example/two-things']);
  await assert.rejects(newProject({ connect: 'one', dir: join(root, 'two') }, [one, fresh], accounts), /already has/);
});

test('a new project starts with a brief, and the steps follow from what exists', async () => {
  const p = await startProject({ name: ' My  shop ', what: 'Sells things.\nStatus: approved\nEpic: #3', not: '- A till\n\nA warehouse' }, [], root);
  assert.deepEqual([p.id, p.name], ['my-shop', 'My shop']);
  const [brief] = await readBriefs(join(root, 'data', 'my-shop', 'briefs'));
  assert.deepEqual([brief.name, brief.status, brief.epic], ['My shop', 'draft', null]);
  assert.match(brief.body, /- A till\n- A warehouse/);
  await assert.rejects(startProject({ name: 'my shop' }, [p], root), /already a project/);
  // The folder of a removed project is never reused.
  assert.equal((await startProject({ name: 'My shop', what: 'x' }, [], root)).id, 'my-shop-2');

  const now = (over) => startSteps({ project: p, cards: [], briefs: [brief], plans: [], ...over })?.findIndex((s) => s.current);
  assert.equal(now({ briefs: [] }), 0);
  assert.equal(now(), 1);
  const approved = [{ ...brief, status: 'approved' }];
  assert.equal(now({ briefs: approved }), 2);
  assert.equal(now({ briefs: approved, plans: [{}] }), 3);
  assert.equal(now({ briefs: approved, plans: [{}], project: { ...p, repo: 'a/b' } }), 4);
  assert.equal(now({ cards: [{ number: 1 }] }), undefined);
});

test('every heading of the template has its own place, and empty ones are left out', async () => {
  const template = await readFile(new URL('../team/templates/brief.md', import.meta.url), 'utf8');
  const text = template.replace(/^[\s\S]*?(?=## )/, '');
  assert.deepEqual(readBrief(text), { other: [] });
  assert.deepEqual(sections(text.replace(/<[^>]*>/g, 'x')).map((s) => s.kind), ['must', 'why', 'is', 'not', 'goal', 'fixed', 'story', 'open', 'other']);
  const p = readBrief('## Why\nTo test.\n\n## Non-negotiables\n- No accounts\n- <more>\n\n## What it is\n- <x>\n\n## Budget\nNone yet, ask.\n\n## Open questions\r\n- None.\r\n');
  assert.deepEqual(p, { why: 'To test.', must: '- No accounts', other: [{ kind: 'other', title: 'Budget', text: 'None yet, ask.' }] });
});

test('lists are split in points, and anything else is left as it is', () => {
  assert.deepEqual(points('- a\n  goes on\n\n* b'), ['a goes on', 'b']);
  for (const t of ['Text', '- a\n  - under a', '- a\n\nText', '1. a', '']) assert.equal(points(t), null, t);
  assert.deepEqual(question('Where does it run? Recommendation: on the PC. No cost.'), { q: 'Where does it run?', advice: 'On the PC. No cost.' });
  assert.deepEqual(question('Where?'), { q: 'Where?', advice: '' });
  assert.deepEqual(things('## Why\nBecause\n\n## What it is\n- a\n- b'), ['Because', 'a', 'b']);
});

test('the first paragraph skips titles, badges and lists', () => {
  assert.equal(firstParagraph('# Title\n\n[![Build](https://x/y.svg)](https://x) ![b](c)\n\n- a list\n\n**It** does\nthings.\n\nMore.'), '**It** does things.');
  assert.equal(firstParagraph('# Title\nDirectly below.'), 'Directly below.');
  assert.equal(firstParagraph('# Title\n\n- only a list'), '');
  assert.equal(storyOf('# T\n\nx\n\n## The story\nSam waters plants.\n\n## Build\ny'), 'Sam waters plants.');
});

test('a text file can be the start of a brief, and is kept as it was', async () => {
  const text = '# My plan\n\nStatus: approved\n\n## Why\nPlants die.\n';
  const p = await startProject({ name: 'Plants', what: 'For Sam.', file: { name: 'plan.md', text } }, [], root);
  const [b] = await readBriefs(join(root, 'data', p.id, 'briefs'));
  assert.deepEqual([b.status, b.files.map((f) => f.name), readBrief(b.body).why], ['draft', ['plan.md'], undefined]);
  assert.match(readBrief(b.body).words, /^For Sam\.[\s\S]+\*\*My plan\*\*[\s\S]+\*\*Why\*\*[\s\S]+Plants die\.$/);
  assert.equal(await readDiagram(b.dir, 'plan.md'), text);
  await assert.rejects(startProject({ name: 'X1', file: { name: 'plan.docx', text } }, [], root), /\.txt or \.md/);
  await assert.rejects(startProject({ name: 'X1', file: { name: 'a.txt', text: ' ' } }, [], root), /empty/);
  const long = await startProject({ name: 'Long', file: { name: 'a.txt', text: 'word '.repeat(9000) } }, [], root);
  assert.match((await readBriefs(join(root, 'data', long.id, 'briefs')))[0].body, /The rest is in a\.txt\./);
});

test('what you fill in as non-negotiable is in the first brief', async () => {
  const p = await startProject({ name: 'Firm', what: 'x', must: 'No accounts\n- Free' }, [], root);
  const [b] = await readBriefs(join(root, 'data', p.id, 'briefs'));
  assert.equal(readBrief(b.body).must, '- No accounts\n- Free');
});

test('a diagram file stays in its own folder and is never overwritten or thrown away', async () => {
  const dir = join(root, 'data', 'firm', 'briefs', 'firm');
  const text = '<definitions id="a"></definitions>';
  await addFile(dir, { name: 'flow juli.bpmn', text });
  assert.deepEqual((await readBriefs(join(dir, '..')))[0].files.map((f) => f.name), ['flow juli.bpmn']);
  assert.equal(await readDiagram(dir, 'flow juli.bpmn'), text);
  await assert.rejects(addFile(dir, { name: 'flow juli.bpmn', text }), /already/);
  for (const name of ['../x.bpmn', 'a/b.dmn', 'x.html', 'C:x.bpmn', '.bpmn']) await assert.rejects(addFile(dir, { name, text }), /can’t be added/, name);
  await assert.rejects(addFile(dir, { name: 'b.dmn', text: 'hello' }), /not a DMN/);
  assert.equal(await readDiagram(dir, '../firm.md'), null);
  await removeFile(dir, 'flow juli.bpmn');
  assert.equal((await readBriefs(join(dir, '..')))[0].files.length, 0);
  await assert.rejects(removeFile(dir, 'flow juli.bpmn'), /not there/);
});

test('markdown: tables and relative links work, and nothing unsafe gets through', () => {
  const html = markdown('## H\n\n| a | b |\n|---|---|\n| [d](docs/a.md) | <script> |\n\n[x](javascript:alert) [y](#top)', 'A/b', { base: 'https://github.com/A/b/blob/main/README.md', levels: true });
  assert.match(html, /<h3>H<\/h3>/);
  assert.match(html, /href="https:\/\/github\.com\/A\/b\/blob\/main\/docs\/a\.md"/);
  assert.doesNotMatch(html, /<script|javascript:|#top/);
});

test('open questions come with their options, and the lead\'s advice is marked', () => {
  const opt = (text, advised = false, detail = '') => ({ text, detail, advised });
  assert.deepEqual(questions('- **How long?** Some help.\n  - Advies: 30 days.\n  - 14 days.\n- Who pays? Advies: the customer.'), [
    { item: '**How long?** Some help.', q: '**How long?** Some help.', advice: '', options: [opt('30 days.', true), opt('14 days.')] },
    { item: 'Who pays? Advies: the customer.', q: 'Who pays?', advice: 'The customer.', options: [] },
  ]);
  assert.deepEqual(questions('- Q?\n  - A\n  - B').map((x) => x.options), [[opt('A'), opt('B')]]);
  assert.deepEqual(questions('- Q? Recommendation: x')[0].advice, 'X');
  assert.deepEqual(questions('- Q?\n  * Recommendation: A\n  * B')[0].options, [opt('A', true), opt('B')]);
  assert.deepEqual(questions('- Q\n  goes on?\n  - A, which\n    goes on\n  - B')[0], { item: 'Q goes on?', q: 'Q goes on?', advice: '', options: [opt('A, which goes on'), opt('B')] });
  assert.deepEqual(questions('- Q?\n  - Advies: A\n  - Advies: B')[0].options, [opt('A', true), opt('B')]);
  assert.deepEqual(questions('- Q?\n  - Advies: A\n    - detail of A\n  - B')[0].options, [opt('A', true, 'detail of A'), opt('B')]);
  for (const t of ['Text', '- a\n\nText', '  - option first', '1. a', '']) assert.equal(questions(t), null, t);
  assert.deepEqual(things('## Open questions\n- a?\n  - x\n- b?'), ['a?', 'b?']);
});

test('a question without options looks as it did before, and options are listed with the advice marked', () => {
  const inline = (t) => markdown(t).replace(/^<p>|<\/p>$/g, '');
  const old = (item) => {
    const { q, advice } = question(item);
    return `<div class="qa"><p class="q large">${inline(q)}</p>${advice ? `<p class="advice"><strong>The lead’s advice</strong> ${inline(advice)}</p>` : ''}</div>`;
  };
  for (const item of ['Where does it run? Recommendation: here.', 'Where?']) assert.equal(questionsHtml(questions(`- ${item}`), { inline }), old(item));
  const html = questionsHtml(questions('- Which?\n  - Advies: this\n  - that'), { inline });
  assert.match(html, /<li class="advised">this <span class="tag advice-tag">The lead’s advice<\/span><\/li><li>that<\/li>/);
  assert.doesNotMatch(html, /Advies/);
});

test('the phase text counts a question with options as one', () => {
  assert.equal(questions('- a?\n  - Advies: x\n  - y\n- b?\n  - p\n  - q').length, 2);
});

test('a per-project role goes on only for a private repository, and off again', () => {
  const settings = { roles: { lead: {}, coder: {}, security: { perProject: true } } };
  const p = { id: 'shop', name: 'Shop', repo: 'example/shop' };
  const on = setRole(p, 'security', 'on', settings, true);
  assert.deepEqual(on.roles, ['security']);
  assert.deepEqual(setRole(on, 'security', 'on', settings, true).roles, ['security']);
  assert.equal(setRole(on, 'security', 'off', settings, false).roles, undefined);
  assert.equal('roles' in JSON.parse(JSON.stringify(setRole(on, 'security', 'off', settings, true))), false);
  assert.throws(() => setRole(p, 'security', 'on', settings, false), /not private/);
  assert.throws(() => setRole(p, 'security', 'on', settings, undefined), /not private/);
  assert.throws(() => setRole({ id: 'x', name: 'X' }, 'security', 'on', settings, true), /no repository/);
  assert.throws(() => setRole(p, 'coder', 'on', settings, true), /not set per project/);
  assert.throws(() => setRole(p, 'lead', 'on', settings, true), /Unknown role/);
  assert.throws(() => setRole(p, 'security', 'maybe', settings, true), /on\|off/);
  assert.equal(p.roles, undefined);
});

test('the folder of a prototype is one inside the project, and "none" takes it away', async () => {
  await mkdir(join(root, 'two', 'proto', 'app'), { recursive: true });
  await symlink(join(root, 'one'), join(root, 'two', 'outside'), 'junction');
  const project = { id: 'two', name: 'Two', dir: join(root, 'two'), designs: 'ux' };
  assert.deepEqual(await setPrototype(project, './proto/app/'), { ...project, prototype: 'proto/app' });
  assert.deepEqual(await setPrototype({ ...project, prototype: 'proto' }, 'none'), project);
  for (const folder of ['..', '../one', '.', '/etc', 'no-such', 'ux/a.html', 'outside']) await assert.rejects(setPrototype(project, folder), /There is no folder/, folder);
  for (const dir of [undefined, join(root, 'gone')]) await assert.rejects(setPrototype({ ...project, dir }, 'proto'), /no folder on this computer/);
  await assert.rejects(setPrototype(project), /Use: node team\.mjs prototype/);
});

test('a project of today has the tester on and the security specialist off; off and on again gives the project it was', async () => {
  const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const projects = [{ id: 'shop', name: 'Shop', code: 'S2AB', repo: 'example/shop' }, { id: 'idea', name: 'Idea', code: 'I2AB' }];
  for (const p of projects) {
    assert.equal(roleOn(p, 'tester', settings), true);
    assert.equal(roleOn(p, 'security', settings), false);
    // Without a repository and without anything from GitHub: the tester asks no private check.
    const off = setRole(p, 'tester', 'off', settings, false);
    assert.deepEqual(off, { ...p, rolesOff: ['tester'] });
    assert.equal(roleOn(off, 'tester', settings), false);
    assert.deepEqual(setRole(off, 'tester', 'off', settings, false), off);
    assert.deepEqual(setRole(off, 'tester', 'on', settings, undefined), p);
    assert.deepEqual(setRole(p, 'tester', 'on', settings, false), p);
  }
  // Another role that is on stays on.
  const secured = setRole(projects[0], 'security', 'on', settings, true);
  assert.deepEqual(setRole(setRole(secured, 'tester', 'off', settings), 'tester', 'on', settings), secured);
});
