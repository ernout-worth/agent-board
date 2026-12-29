// What the tab Designs shows: every design in one list and one open beside it. Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { designFile, readDesigns, withDesigner } from '../src/designs.mjs';
import { removeTempDir } from './temp-dir.mjs';

// Every element by its id, with what listens on it, so a test can type in the page.
const elements = {};
const element = (id) => (elements[id] ??= { heard: {}, addEventListener(type, fn) { (this.heard[type] ??= []).push(fn); }, querySelectorAll: () => [], querySelector: () => null });
globalThis.document = { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { designFor, designsViewHtml, groupsOf } = await import('../public/designs-view.js');

const screen = (id, file, title) => ({ key: `${id}/${file}`, file, title, w: 390, h: 700, x: 0, y: 0 });
const design = (id, more = {}) => ({ id, title: id, brief: null, replaces: null, proposal: null, changedAt: null, screens: [screen(id, 'a.html', 'First'), screen(id, 'b.html', 'Second')], ...more });
const card = (number, column, more = {}) => ({ id: `issue-${number}`, number, key: `LS-${number}`, name: `Ticket ${number}`, body: '', column, epic: 8, ...more });
const columns = [{ id: 'ready', title: 'Ready' }, { id: 'review', title: 'Your review' }, { id: 'done', title: 'Done' }];
const brief = (slug, epic, more = {}) => ({ slug, name: slug[0].toUpperCase() + slug.slice(1), status: 'approved', epic, body: '', files: [], ...more });

const project = (designs, more = {}) => ({
  id: 'shop', name: 'Shop', columns, designs,
  briefs: [brief('delivery', 8), brief('filters', 9)],
  epics: [{ number: 8, groups: [] }, { number: 9, groups: [] }],
  cards: [card(1, 'review'), card(2, 'ready'), card(3, 'done'), card(4, 'done', { epic: 9 })],
  ...more,
});
const open = (d, item) => designsViewHtml(d, { project: 'shop', view: 'designs', item });
/** The list as [group, titles], in the order on the page. */
const listOf = (d) => groupsOf(d).map((g) => [g.name, g.rows.map((f) => f.design.id)]);
/** The part of the page that holds the open design. */
const openPart = (html) => html.slice(html.indexOf('<section class="design-open"'));

test('the designs come in their groups; a replaced one and one whose tickets are all done stand under Earlier', () => {
  const d = project([
    design('basket', { designer: true }),
    design('delivery', { brief: 'delivery' }),
    design('old-delivery', { designer: true }),
    design('filters', { brief: 'Filters' }),
    design('loose'),
    design('next', { brief: 'delivery', replaces: 'Old-Delivery' }),
  ]);
  assert.deepEqual(listOf(d), [['With the team', ['basket']], ['Approved', ['delivery', 'next']], ['No status yet', ['loose']], ['Earlier', ['old-delivery', 'filters']]]);
  const html = open(d);
  const inOrder = ['With the team <span class="count">1</span>', 'Approved <span class="count">2</span>', 'No status yet <span class="count">1</span>', '<details data-fold-id="designs/earlier"><summary id="design-earlier">Earlier <span class="count">2</span>'];
  const places = inOrder.map((words) => html.indexOf(words));
  assert.ok(places.every((at, i) => at > (places[i - 1] ?? -1)), `${places} ${html}`);
  assert.match(html, /2 screens · replaced by next</);
  assert.match(html, /2 screens · built, its ticket is done</);
  assert.match(html, /2 screens · 1 of 3 tickets done</);
  // Without an item the first of the list is open; an earlier one that is open unfolds Earlier.
  assert.equal(designFor(d).id, 'basket');
  assert.match(open(d, 'filters'), /<details data-fold-id="designs\/earlier" open>/);
  assert.equal(designFor(d, 'filters/b.html').id, 'filters');
  assert.equal(designFor(d, 'brief:next').id, 'next');
  assert.equal(designFor(d, 'proposal:loose').id, 'loose');
  assert.equal(designFor(d, 'gone').id, 'basket');
});

test('the open design shows its brief, its tickets per column and what it replaces', () => {
  const d = project([design('delivery', { brief: 'delivery', replaces: 'first', proposal: 'proposal.md', changedAt: new Date(Date.now() - 7200_000).toISOString() }), design('first', { title: 'The first try' })], {
    map: { text: '# Parts\n\n## Shop\nSells.\n- place: middle, module\n\n## Stock\nCounts.\n- place: in Shop, module\n' },
    cards: [card(1, 'review', { name: 'Show the day in the Shop' }), card(2, 'ready'), card(3, 'done')],
  });
  const html = openPart(open(d, 'delivery'));
  assert.match(html, /Drawn for the brief <a id="design-brief" href="#\/shop\/designs\/brief%3Adelivery">Delivery<\/a>/);
  assert.match(html, /<span class="tag holds"><span aria-hidden="true">✓<\/span> Approved<\/span><span class="tag part">Shop<\/span><span class="muted">2 screens · changed 2 h ago/);
  assert.ok(!html.includes('>Stock<'), 'a module nothing names has no tag');
  // In the order of the board's columns, each ticket with a way to it.
  assert.match(html, /<li class="lbl">Ready<\/li>[\s\S]*LS-2<[\s\S]*<li class="lbl">Your review<\/li>[\s\S]*LS-1<[\s\S]*<li class="lbl">Done<\/li>[\s\S]*LS-3</);
  for (const key of ['LS-1', 'LS-2', 'LS-3']) assert.equal(html.split(`>${key}<`).length, 2, `${key} stands once`);
  assert.match(html, /href="#\/shop\/board\/issue-1"/);
  assert.match(html, /data-show-epic="8" href="#\/shop\/board"/);
  assert.match(html, /<h4>Replaces<\/h4><p><a id="design-replaces" href="#\/shop\/designs\/first">The first try<\/a>/);
  assert.match(html, /href="#\/shop\/designs\/proposal%3Adelivery">Read the proposal</);
  assert.match(html, /1 · First<[\s\S]*2 · Second</);
});

test('a design without a brief shows no brief, no tickets and nothing it replaces, and says so', () => {
  const html = openPart(open(project([design('loose')]), 'loose'));
  assert.match(html, /Not drawn for a brief/);
  assert.match(html, /Nothing is linked to this design: no brief and no tickets\./);
  for (const word of ['<h4>Brief', 'Tickets</h4>', 'Replaces', 'ticket-states', 'Show them on Board', 'Read the proposal']) assert.ok(!html.includes(word), word);
});

test('what the board does not have is said, not left out', () => {
  const html = openPart(open(project([design('x', { brief: 'nowhere', replaces: 'gone' })]), 'x'));
  assert.match(html, /Drawn for the brief nowhere, which the board does not have/);
  assert.match(html, /gone <span class="muted">· there is no design with this name/);
  const unread = openPart(open(project([design('x', { brief: 'delivery' })], { cards: [] }), 'x'));
  assert.match(unread, /The board found no tickets of its epic, #8\./);
});

/** A folder with the given files, removed after the test. */
async function folder(t, files) {
  const root = await mkdtemp(join(tmpdir(), 'board-designs-view-'));
  t.after(() => removeTempDir(root));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(root, name, '..'), { recursive: true });
    await writeFile(join(root, name), text);
  }
  return root;
}

test('one flat folder gives one row and the same screens as before', async (t) => {
  const root = await folder(t, {
    'ux/home.html': 'home', 'ux/cart.html': 'cart', 'ux/voorstel.md': '# Why', 'ux/aaa.txt': 'notes',
    'ux/canvas.json': JSON.stringify({ boards: { 'cart.html': { title: 'Cart', x: 1 } } }),
  });
  const { designs } = await readDesigns({ own: join(root, 'none'), configured: join(root, 'ux') });
  assert.equal(designs[0].proposal, 'voorstel.md');
  assert.ok(Date.parse(designs[0].changedAt) > Date.now() - 60_000);
  const html = open({ ...project(designs), briefs: [] });
  assert.equal(html.match(/id="design-row-/g).length, 1);
  assert.deepEqual([...html.matchAll(/<span class="name">([^<]*)/g)].map((m) => m[1]), ['1 · home', '2 · Cart']);
  assert.deepEqual([...html.matchAll(/<iframe[^>]*src="([^"]*)"/g)].map((m) => m[1]), ['/designs/shop/home.html', '/designs/shop/cart.html']);
  const file = await designFile({ own: join(root, 'none'), configured: join(root, 'ux') }, 'ux/voorstel.md');
  assert.equal(file.path, 'voorstel.md');
});

test('a proposal that was changed is read again, also when no sketch changed', async (t) => {
  globalThis.ResizeObserver ??= class {};
  const { designPanelHtml } = await import('../public/designs.js');
  const root = await folder(t, { 'own/shop/a.html': 'a', 'own/shop/proposal.md': 'one' });
  const read = async () => (await readDesigns({ own: join(root, 'own'), configured: null })).designs;
  const asked = [];
  const before = globalThis.fetch;
  globalThis.fetch = (url) => (asked.push(url), new Promise(() => {}));
  t.after(() => (globalThis.fetch = before));

  const first = await read();
  designPanelHtml({ ...project(first), id: 'p' }, 'proposal:shop');
  await utimes(join(root, 'own', 'shop', 'proposal.md'), new Date(), new Date(Date.now() + 60_000));
  const second = await read();
  assert.equal(second[0].changedAt, first[0].changedAt);
  designPanelHtml({ ...project(second), id: 'p' }, 'proposal:shop');
  assert.equal(asked.length, 2);
});

test('a text file that leads elsewhere is not a proposal, and takes no design away', async (t) => {
  const root = await folder(t, { 'own/shop/a.html': 'a', 'secret.md': 'secret' });
  await symlink(join(root, 'secret.md'), join(root, 'own', 'shop', 'proposal.md'));
  const { designs } = await readDesigns({ own: join(root, 'own'), configured: null });
  assert.deepEqual(designs.map((d) => [d.id, d.proposal]), [['shop', null]]);
});

test('a designer works on a design when a session that is not archived is called after it', () => {
  const designs = [design('returns', { brief: 'Returns' }), design('ab-12'), design('gifts'), design('quiet')];
  const sessions = [
    { title: 'Design: Sending back', isArchived: false },
    { title: 'Design: AB-12 · Wrapping paper', isArchived: false },
    { title: 'Design: gifts', isArchived: true },
    { title: 'AB-3: quiet', isArchived: false },
  ];
  const found = withDesigner(designs, [{ slug: 'returns', name: 'Sending back' }], sessions);
  assert.deepEqual(found.map((x) => [x.id, x.designer]), [['returns', true], ['ab-12', true], ['gifts', false], ['quiet', false]]);
});

test('a brief with a name longer than the title can hold still finds its designer', () => {
  const name = 'A customer can send back every single thing they ever ordered';
  const sessions = [{ title: `Design: ${name}`.slice(0, 59), isArchived: false }];
  assert.equal(withDesigner([design('returns', { brief: 'returns' })], [{ slug: 'returns', name }], sessions)[0].designer, true);
});

test('Find a design is there with more than eight, finds a title under Earlier and makes titles safe', () => {
  const many = Array.from({ length: 7 }, (_, i) => design(`d${i}`));
  const old = design('old', { title: 'Old "checkout" <b>' });
  const d = project([...many, old, design('new', { replaces: 'old' })]);
  assert.ok(!open(project([...many, old])).includes('design-find'));
  const all = open(d, 'old');
  assert.match(all, /id="design-find" placeholder="Find a design"/);
  assert.ok(!all.includes('<b>'), all);
  assert.ok(all.includes('<strong>Old &quot;checkout&quot; &lt;b&gt;</strong>'), all);
  const html = designsViewHtml(d, { project: 'shop', view: 'designs' }, { query: ' CHECKOUT ' });
  const rows = html.slice(html.indexOf('id="design-rows"'), html.indexOf('</nav>'));
  assert.match(rows, /<details open><summary id="design-earlier">Earlier <span class="count">1/);
  assert.deepEqual([...rows.matchAll(/<strong>([^<]*)/g)].map((m) => m[1]), ['Old &quot;checkout&quot; &lt;b&gt;']);
  assert.match(designsViewHtml(d, { project: 'shop', view: 'designs' }, { query: '"><i>' }), /value="&quot;&gt;&lt;i&gt;"[\s\S]*No design has that in its title\./);
});

test('a sketch in the panel has the one before and the next; a brief and a proposal keep their design', async () => {
  globalThis.ResizeObserver ??= class {};
  const { closesTo, designPanelHtml } = await import('../public/designs.js');
  const d = project([design('delivery', { brief: 'delivery', title: '<i>' })]);
  const first = designPanelHtml(d, 'delivery/a.html');
  assert.match(first, /&lt;i&gt; · screen 1 of 2/);
  assert.match(first, /id="screen-prev" aria-disabled="true"/);
  assert.match(first, /id="screen-next" data-screen="delivery\/b\.html"/);
  assert.match(designPanelHtml(d, 'delivery/b.html'), /id="screen-prev" data-screen="delivery\/a\.html"[\s\S]*id="screen-next" aria-disabled/);
  assert.equal(designPanelHtml(d, 'delivery'), '');
  assert.equal(designPanelHtml(d, 'proposal:delivery'), '');
  assert.equal(designPanelHtml(d, 'nonsense'), '');
  assert.match(designPanelHtml(d, 'brief:delivery'), /<h2 id="panel-title">Delivery<\/h2>/);
  for (const item of ['delivery/b.html', 'brief:delivery', 'proposal:delivery']) assert.equal(closesTo(d, item), 'delivery', item);
});

test('the page gives the tab its address without the item: the design in the address is still the one that opens', async (t) => {
  globalThis.ResizeObserver ??= class {};
  const { designsHtml } = await import('../public/designs.js');
  const { state } = await import('../public/shared.js');
  const d = { ...project([design('first', { designer: true }), design('second')]), id: 'p' };
  Object.assign(state, { projects: [{ id: 'p' }], data: d });
  globalThis.location = { hash: '#/p/designs/second' };
  t.after(() => delete globalThis.location);
  assert.match(designsHtml(d, { project: 'p', view: 'designs' }), /<h2 id="design-title" tabindex="-1">second</);
});

test('typing under Find a design draws the rows again, and only those of this project keep the word', async (t) => {
  globalThis.ResizeObserver ??= class {};
  globalThis.location = { hash: '#/p/designs' };
  t.after(() => delete globalThis.location);
  const { designsHtml } = await import('../public/designs.js');
  const { state } = await import('../public/shared.js');
  const d = { ...project(Array.from({ length: 9 }, (_, i) => design(`subject${i}`))), id: 'p' };
  Object.assign(state, { projects: [{ id: 'p' }], data: d });
  for (const listener of element('view').heard.input) listener({ target: { id: 'design-find', value: 'subject7', closest: () => null } });
  assert.deepEqual([...element('design-rows').innerHTML.matchAll(/<strong>([^<]*)/g)].map((m) => m[1]), ['subject7']);
  const r = { project: 'p', view: 'designs', item: 'subject0' };
  assert.match(designsHtml(d, r), /value="subject7"/);
  assert.match(designsHtml({ ...d, id: 'other' }, r), /value=""/);
});
