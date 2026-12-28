// The designs of a project: one folder with sketches is one design. Everything here is invented.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { designFile, readDesigns } from '../src/designs.mjs';

const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
globalThis.ResizeObserver ??= class {};
const { designHtml, designsHtml, screenOf } = await import('../public/designs.js');

const here = new URL('..', import.meta.url).pathname;

/** A folder with the given files, `{ 'a/b.html': text }`, removed after the test. */
async function folder(t, files) {
  const root = await mkdtemp(join(tmpdir(), 'board-designs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  return root;
}

const canvas = (boards, design) => JSON.stringify({ boards, design });
const files = (d) => d.screens.map((s) => s.file);

test('three folders give three designs, each with its screens in the order of its canvas.json', async (t) => {
  const own = await folder(t, {
    'Returns/a.html': 'a', 'Returns/b.html': 'b', 'Returns/c.html': 'c',
    'Returns/canvas.json': canvas({ 'c.html': { title: 'First', x: 0, y: 0, w: 390, h: 700 }, 'a.html': { x: 1, y: 0 }, 'b.html': { x: 0, y: 1 } }),
    'account/in.html': 'in',
    'account/canvas.json': canvas({}, { title: 'Signing in', brief: 'accounts', replaces: 'login' }),
    'checkout/pay.html': 'pay',
    'loose.html': 'a file beside the folders is no design',
  });
  const { designs, notices } = await readDesigns({ own, configured: null }, [{ slug: 'returns' }, { slug: 'other' }]);
  assert.deepEqual(notices, []);
  assert.deepEqual(designs.map((d) => [d.id, d.title, d.brief, d.replaces]), [['account', 'Signing in', 'accounts', 'login'], ['checkout', 'checkout', null, null], ['Returns', 'Returns', 'returns', null]]);
  assert.deepEqual(files(designs[2]), ['c.html', 'a.html', 'b.html']);
  assert.deepEqual(designs[2].screens[0], { key: 'Returns/c.html', file: 'c.html', title: 'First', w: 390, h: 700, x: 0, y: 0 });
});

test('one flat folder from config.json is one design, with the screens and addresses of before', async (t) => {
  const root = await folder(t, {
    'ux/home.dc.html': 'home', 'ux/cart.html': 'cart', 'ux/base.css': 'body {}', 'ux/assets/logo.svg': '<svg/>',
    'ux/canvas.json': canvas({ 'cart.html': { title: 'Cart', x: 1 } }),
  });
  const places = { own: join(root, 'none'), configured: join(root, 'ux') };
  const { designs } = await readDesigns(places);
  assert.equal(designs.length, 1);
  assert.equal(designs[0].id, 'ux');
  assert.deepEqual(designs[0].screens.map((s) => [s.key, s.title, s.w, s.h]), [['home.dc.html', 'home', 1440, 900], ['cart.html', 'Cart', 1440, 900]]);
  for (const path of ['home.dc.html', 'base.css', 'assets/logo.svg', 'ux/cart.html']) {
    const file = await designFile(places, path);
    assert.equal(await readFile(join(file.root, file.path), 'utf8'), await readFile(join(root, 'ux', path.replace(/^ux\//, '')), 'utf8'), path);
  }
});

test('every folder under the folder of config.json is a design of its own, and a folder reached both ways is one', async (t) => {
  const root = await folder(t, { 'own/all/x.html': 'x', 'own/all/sub/y.html': 'y', 'own/team/z.html': 'z', 'ux/top.html': 't', 'ux/team/w.html': 'w' });
  const both = await readDesigns({ own: join(root, 'own'), configured: join(root, 'own', 'all') });
  assert.deepEqual(both.designs.map((d) => [d.id, d.screens.map((s) => s.key)]), [['all', ['x.html']], ['sub', ['sub/y.html']], ['team', ['team/z.html']]]);
  // The same name in two places: two designs, each with its own id and its own files.
  const places = { own: join(root, 'own'), configured: join(root, 'ux') };
  const { designs } = await readDesigns(places);
  assert.deepEqual(designs.map((d) => [d.id, d.title, d.screens[0].key]), [['ux', 'ux', 'top.html'], ['all', 'all', 'all/x.html'], ['team', 'team', 'team/z.html'], ['team-2', 'team', 'team-2/w.html']]);
  assert.equal((await designFile(places, 'team-2/w.html')).path, 'w.html');
  assert.equal(await designFile(places, 'team/w.html'), null);
});

test('no canvas.json, a broken one or a folder without a sketch: the folder names the design, nothing fails, the empty one is left out', async (t) => {
  const own = await folder(t, {
    'plain/a.html': 'a',
    'broken/b.html': 'b', 'broken/canvas.json': '{ not json',
    'odd/c.html': 'c', 'odd/canvas.json': JSON.stringify({ boards: { 'c.html': { title: 7, w: 'wide', h: -1, x: null } }, design: { title: ['x'], brief: 4 } }),
    'null/d.html': 'd', 'null/canvas.json': 'null',
    'empty/notes.md': 'no sketch',
  });
  const { designs, notices } = await readDesigns({ own, configured: null });
  assert.deepEqual(designs.map((d) => [d.id, d.title, d.brief]), [['broken', 'broken', null], ['null', 'null', null], ['odd', 'odd', null], ['plain', 'plain', null]]);
  assert.deepEqual(designs[2].screens[0], { key: 'odd/c.html', file: 'c.html', title: 'c', w: 1440, h: 900, x: 0, y: 0 });
  assert.equal(notices.length, 1);
  assert.match(notices[0], /canvas\.json of the design broken can’t be read/);
  assert.deepEqual(await readDesigns({ own: join(own, 'none'), configured: join(own, 'none either') }), { designs: [], notices: [] });
});

// Without read rights needs a system that has them, and a user they hold for.
const noRights = process.platform === 'win32' || process.getuid?.() === 0;

test('a folder or canvas.json the board may not read is named, and the other designs stay', { skip: noRights }, async (t) => {
  const root = await folder(t, {
    'own/good/a.html': 'a', 'own/shut/b.html': 'b', 'own/bare/notes.md': 'no sketch', 'own/titled/c.html': 'c', 'own/titled/canvas.json': canvas({}, { title: 'Hidden' }),
    'own/listed/d.html': 'd', 'ux/flat.html': 'f', 'half/inner/e.html': 'e',
  });
  const locked = [['own/shut', 0o000], ['own/bare', 0o000], ['own/titled/canvas.json', 0o000], ['own/listed', 0o600], ['ux', 0o000], ['half', 0o600]];
  for (const [name, mode] of locked) await chmod(join(root, name), mode);
  // Registered after the folder's own removal, so it has to give the rights back before that can work.
  const open = async () => Promise.all(locked.map(([name]) => chmod(join(root, name), 0o700)));
  try {
    const places = { own: join(root, 'own'), configured: join(root, 'ux') };
    const { designs, notices } = await readDesigns(places);
    assert.deepEqual(designs.map((d) => [d.id, d.title]), [['good', 'good'], ['listed', 'listed'], ['titled', 'titled']]);
    for (const name of ['own/shut', 'own/bare', 'ux']) assert.equal(notices.filter((n) => n.includes(`${join(root, name)} can’t be read (EACCES)`)).length, 1, `${name}: ${notices.join(' | ')}`);
    assert.ok(notices.some((n) => /canvas\.json of the design titled can’t be read/.test(n)), notices.join(' | '));
    assert.equal((await designFile(places, 'good/a.html')).path, 'a.html');
    for (const path of ['shut/b.html', 'listed/d.html', 'flat.html']) assert.equal(await designFile(places, path), null, path);
    // A folder that may be listed but not entered: what is under it is named too.
    const half = await readDesigns({ own: places.own, configured: join(root, 'half') });
    assert.ok(half.notices.some((n) => n.includes(`${join(root, 'half', 'inner')} can’t be read`)), half.notices.join(' | '));
    assert.ok(half.designs.some((d) => d.id === 'good'));
  } finally {
    await open();
  }
});

test('an error nobody expects is passed on', async () => {
  await assert.rejects(readDesigns({ own: 'a\0b', configured: null }), { code: 'ERR_INVALID_ARG_VALUE' });
});

test('a path out of the folder of a design is refused, also by way of a link', async (t) => {
  const root = await folder(t, { 'secret/key.html': 'secret', 'secret/canvas.json': canvas({}, { title: 'Stolen' }), 'own/shop/a.html': 'a', 'own/other/b.html': 'b', 'ux/flat.html': 'f' });
  const own = join(root, 'own');
  await symlink(join(root, 'secret'), join(own, 'linked'));
  await symlink(join(root, 'secret'), join(own, 'shop', 'out'));
  await symlink(join(root, 'secret', 'key.html'), join(own, 'shop', 'stolen.html'));
  await symlink(join(root, 'secret', 'canvas.json'), join(own, 'shop', 'canvas.json'));
  await symlink(join(own, 'shop', 'a.html'), join(own, 'shop', 'same.html'));
  const places = { own, configured: join(root, 'ux') };
  const { designs } = await readDesigns(places);
  assert.deepEqual(designs.map((d) => [d.id, d.title, files(d)]), [['ux', 'ux', ['flat.html']], ['other', 'other', ['b.html']], ['shop', 'shop', ['a.html', 'same.html']]]);
  assert.equal((await designFile(places, 'shop/same.html')).path, 'a.html');
  const refused = [
    'shop/../other/b.html', 'shop/..', '../secret/key.html', 'shop/../../secret/key.html', '..', '', 'shop/', 'shop//a.html', 'shop/./a.html',
    'shop/..\\other\\b.html', 'shop\\a.html', 'shop/a.html\0.png', `${root}/secret/key.html`, '/etc/hosts',
    'shop/stolen.html', 'shop/out/key.html', 'linked/key.html', 'shop/nothing.html', 'shop/a.html/x',
  ];
  for (const path of refused) assert.equal(await designFile(places, path), null, JSON.stringify(path));
  assert.equal(await designFile({ own, configured: null }, 'flat.html'), null);
});

test('the tab shows each design with its name and sketches, and an address with a design opens its sketch', async (t) => {
  const own = await folder(t, { 'a & b #1?/x y%.html': 'x', 'other/x y%.html': 'y' });
  const { designs } = await readDesigns({ own, configured: null });
  const d = { id: 'shop', name: 'Shop', designs };
  const show = (item) => designsHtml(d, { project: 'shop', view: 'designs', item });
  const page = show('a & b #1?');
  for (const title of ['<strong>a &amp; b #1?</strong>', '<strong>other</strong>']) assert.ok(page.includes(title), title);
  assert.ok(page.includes('src="/designs/shop/a%20%26%20b%20%231%3F/x%20y%25.html"'), page);
  assert.ok(show('other').includes('href="#/shop/designs/other%2Fx%20y%25.html"'), show('other'));
  const open = screenOf(d, 'other/x y%.html');
  assert.ok(designHtml(open, d).includes('src="/designs/shop/other/x%20y%25.html"'));
});

test('a sketch opens in the panel of the tab, in whichever design it is', async (t) => {
  const own = await folder(t, { 'one/a.html': 'a', 'two/a.html': 'second' });
  const { designs } = await readDesigns({ own, configured: null });
  const panel = { open: false, innerHTML: '', scrollTop: 0, classList: { toggle() {} }, addEventListener() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [], showModal() { this.open = true; } };
  globalThis.document = { getElementById: (id) => (id === 'panel' ? panel : element()) };
  const { renderPanel } = await import('../public/panel.js');
  renderPanel({ id: 'shop', designs, cards: [], briefs: [] }, { project: 'shop', view: 'designs', item: 'two/a.html' });
  assert.ok(panel.open);
  assert.ok(panel.innerHTML.includes('src="/designs/shop/two/a.html"'), panel.innerHTML);
});

/** The path goes over the wire as written: `fetch` would tidy `..` away before the server sees it. */
const get = (port, path) =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers: { host: `localhost:${port}` } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject).end();
  });

test('the server finds the designs by itself and serves a sketch from its own folder only, with the strict rule', { timeout: 30_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-designs-server-'));
  let server;
  try {
    for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    const put = async (name, text) => {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    };
    await put('package.json', '{"type":"module"}');
    await put('data/shop/designs/returns/form.html', '<h1>Return form</h1>');
    await put('data/shop/briefs/returns.md', '# Returns\n');
    await put('data/shop/designs/returns/canvas.json', '{ not json');
    await put('data/shop/answers.html', 'not a sketch');
    await put('data/shop/designs/returns/proposal.md', '# Why returns\n');
    // A designer of the team at work: the design says so.
    await put('sessions/a/local_designer.json', JSON.stringify({ sessionId: 'local_designer', title: 'Design: Returns', cwd: join(root, 'shop'), isArchived: false }));
    await put('shop/ux/home.html', '<h1>Home</h1>');
    await put('secret.html', 'secret');
    await symlink(join(root), join(root, 'data/shop/designs/returns/up'));
    const port = 5900 + Math.floor(Math.random() * 700);
    await put('config.json', JSON.stringify({ port, refreshSeconds: 60, projects: [{ id: 'shop', name: 'Shop', dir: join(root, 'shop'), designs: 'ux' }, { id: 'blog', name: 'Blog', dir: join(root, 'blog') }] }));
    // The projects have no repository, so nothing asks GitHub. A gh that fails and writes down every call would show it.
    await put('bin/gh', `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, PORT: String(port), AGENT_BOARD_SESSIONS: join(root, 'sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    server = spawn('node', ['server.mjs'], { cwd: root, env });
    let stderr = '';
    server.stderr.on('data', (c) => (stderr += c));
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (c) => /Agent board:/.test(c) && resolve());
      server.on('close', () => reject(new Error(`the server stopped: ${stderr.trim() || '(nothing on stderr)'}`)));
    });
    const data = JSON.parse((await get(port, '/api/projects/shop')).body);
    assert.deepEqual(data.designs.map((d) => [d.id, d.brief, d.screens.map((s) => s.key)]), [['ux', null, ['home.html']], ['returns', 'returns', ['returns/form.html']]]);
    assert.deepEqual(data.designs.map((d) => [d.id, d.proposal, d.designer]), [['ux', null, false], ['returns', 'proposal.md', true]]);
    const proposal = await get(port, '/designs/shop/returns/proposal.md');
    assert.deepEqual([proposal.status, proposal.headers['content-type'], proposal.body], [200, 'text/plain; charset=utf-8', '# Why returns\n']);
    assert.ok(data.notices.some((n) => /canvas\.json of the design returns can’t be read/.test(n)), data.notices.join(' | '));
    const strict = "default-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'self'; sandbox";
    for (const [path, text] of [['/designs/shop/home.html', 'Home'], ['/designs/shop/returns/form.html', 'Return form']]) {
      const res = await get(port, path);
      assert.equal(res.status, 200, path);
      assert.match(res.body, new RegExp(text));
      assert.equal(res.headers['content-security-policy'], strict);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
    }
    const refused = [
      '/designs/shop/returns/..%2F..%2Fanswers.html', '/designs/shop/..%2F..%2Fsecret.html', '/designs/shop/returns/%2E%2E%2F%2E%2E%2Fanswers.html',
      '/designs/shop/returns/../../answers.html', '/designs/shop/returns/%2e%2e/%2e%2e/answers.html', `/designs/shop/${encodeURIComponent(join(root, 'secret.html'))}`,
      '/designs/shop/returns/up/secret.html', '/designs/shop/returns/..%5C..%5Canswers.html', '/designs/blog/home.html', '/designs/nobody/home.html',
    ];
    for (const path of refused) {
      const res = await get(port, path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(res.body, /secret|not a sketch/, path);
    }
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    if (server) {
      server.kill();
      await new Promise((resolve) => (server.exitCode !== null || server.signalCode !== null ? resolve() : server.once('close', resolve)));
    }
    await rm(root, { recursive: true, force: true });
  }
});
