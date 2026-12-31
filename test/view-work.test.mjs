// "Where is the work?" and the line above a part in the middle: counted as on Home, and never "no work" for what could
// not be read. Invented data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitingOf } from '../public/decision.js';
import { parseMap } from '../public/map.js';
import { specsHtml } from '../public/specs.js';
import { workOf } from '../public/view-work.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (module) => `# When someone orders\n1. **Fill.** A pick goes in.\n\n# Parts\n\n${[
  part('Till', `place: middle${module}`), part('Stock', `place: middle${module}`), part('Mail', `place: middle${module}`), part('Post', `place: middle${module}`),
].join('\n')}\n# Open questions\n- Till: Which <coins>?\n  - Recommendation: All.\n  - Few.\n- Till: Without options?\n`;
const TEXT = mapOf(', module');
const card = (id, column, parts, over = {}) => ({ id, key: id.toUpperCase(), name: `Title of ${id}`, column, parts: { parts, whole: false, unknown: [] }, ...over });
const CARDS = [
  card('a', 'review', ['Till'], { name: 'A <script> title' }),
  card('b', 'building', ['Till']),
  card('c', 'done', ['Stock']), card('d', 'done', ['Stock']),
  card('e', 'ready', []),
  card('f', 'review', ['Till'], { advisedWait: { reason: 'later' } }),
  card('g', 'review', ['Mail'], { together: [{ id: 'h' }] }),
  card('h', 'review', ['Post'], { together: [{ id: 'g' }] }),
];
const project = (over = {}) => ({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: CARDS, docs: [], briefs: [], problems: [], map: { text: TEXT, base: null }, ...over });
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (d, at) => specsHtml(d, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'work', ...at } });
const words = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const block = (html, slug) => words(new RegExp(`id="part-${slug}".*?</button>`, 's').exec(html)[0]);
const above = (html) => words(/<div class="pr-above">.*?<\/div>/s.exec(html)[0]);
const panelOf = (html) => /<aside class="d-panel pr-panel".*?<\/aside>/s.exec(html)[0];

test('what waits for you at a part is what Home has for it, and a ticket that waits is not being made', () => {
  const d = project();
  const work = workOf(d, parseMap(TEXT));
  const home = (name) => waitingOf(d).filter((x) => x.card && [x.card, ...CARDS.filter((c) => x.card.together?.some((t) => t.id === c.id))].some((c) => c.parts.parts.includes(name)));
  for (const [slug, name] of [['till', 'Till'], ['stock', 'Stock'], ['mail', 'Mail'], ['post', 'Post']]) assert.deepEqual(work.of(slug).waiting.map((c) => c.id), home(name).map((x) => x.card.id), name);
  // Built together is one row on Home, and it counts for the part of each.
  assert.equal(work.of('post').waiting.length, 1);
  assert.equal(work.of('post').making.length, 0);
  assert.deepEqual(work.of('till').waiting.map((c) => c.id), ['a']);
  assert.deepEqual(work.of('till').making.map((c) => c.id), ['b', 'f']);
  assert.equal(work.of('till').questions.length, waitingOf(d).at(-1).specs);
});

test('each block says its work, the panel lists what waits first, and titles and questions are text', () => {
  const html = page(project());
  assert.match(block(html, 'till'), /1 question for you 1 ticket for you 2 being made/);
  assert.match(block(html, 'stock'), /All 2 tickets done/);
  assert.match(block(html, 'mail'), /1 ticket for you/);
  assert.doesNotMatch(html, /class="d-road/);
  const panel = panelOf(html);
  assert.match(panel, /data-goto="still-open" data-goto-q="Till: Which &lt;coins&gt;\?"/);
  assert.match(words(panel), /Which &lt;coins&gt;\? waits for you A A &lt;script&gt; title waits for you B Title of b being made/);
  assert.match(panel, /href="#\/x\/home\/a"/);
  assert.match(words(panel), /1 open ticket names no part\. See Board/);
  assert.doesNotMatch(html, /<script>/);
  const calm = page(project({ cards: [], map: { text: TEXT.split('# Open')[0], base: null } }));
  assert.match(block(calm, 'stock'), /No ticket or question/);
  assert.match(words(panelOf(calm)), /No ticket or question is waiting/);
});

test('above a part stands the same count, with the way to the question and to the tickets', () => {
  const html = page(project(), { view: 'io', part: 'till' });
  assert.match(above(html), /1 question waits for you Which &lt;coins&gt;\? 1 ticket waits for you 2 tickets being made/);
  assert.match(html, /id="specs-ask-above" data-goto="still-open"/);
  assert.match(html, /href="#\/x\/specs\/till" data-want-spot="page-work"/);
  assert.match(above(page(project(), { view: 'runs', part: 'stock' })), /No question and no ticket going on/);
});

test('what could not be read is not known, never no work, and a map without modules says so', () => {
  const unread = project({ cards: [], problems: ['GitHub did not answer.'], map: { text: TEXT.split('# Open')[0], base: null } });
  const html = page(unread);
  assert.match(block(html, 'stock'), /Not known/);
  assert.doesNotMatch(words(html), /No ticket or question|tickets done|No question and no ticket/);
  assert.match(words(panelOf(html)), /could not read everything/);
  assert.match(above(page(unread, { view: 'io', part: 'till' })), /Not known The board could not read everything/);
  assert.doesNotMatch(above(page(unread, { view: 'io', part: 'till' })), /No question/);
  const plain = project({ cards: CARDS.map(({ parts, ...c }) => c), map: { text: mapOf(''), base: null } });
  const loose = page(plain);
  assert.match(words(panelOf(loose)), /The map names no modules, so the board does not know which ticket is about which part\./);
  assert.match(panelOf(loose), /Which &lt;coins&gt;/);
  assert.doesNotMatch(words(loose), /tickets? names? no part|No ticket or question/);
  assert.match(block(loose, 'stock'), /Tickets not known/);
  assert.match(above(page(plain, { view: 'io', part: 'stock' })), /Not known The map names no modules/);
});

test('no mark or shown line takes the place of the work, and this view draws no line', () => {
  const d = project({ map: { text: TEXT.replace('- place: middle, module\n', '- place: middle, module\n- to Stock: a count\n'), base: null } });
  for (const at of [{ mark: 'till' }, { line: 'till.stock' }]) {
    const html = page(d, at);
    assert.match(html, /class="d-panel pr-panel"/);
    assert.doesNotMatch(html, /class="d-panel s-panel"|class="d-road/);
  }
});

test('a block too small for all its marks shows that it waits for you', () => {
  const many = ['Till', 'Stock'].reduce((text, n) => text.replace(`## ${n}\n`, `## ${n} of the longest possible name for a part\n`), TEXT).replace('- Till: Which', '- Till of the longest possible name for a part: Which').replace('- Till: Without', '- Till of the longest possible name for a part: Without');
  const long = 'Till of the longest possible name for a part';
  const html = page(project({ map: { text: many, base: null }, cards: CARDS.map((c) => ({ ...c, parts: { ...c.parts, parts: c.parts.parts.map((p) => (p === 'Till' ? long : p)) } })) }));
  const button = new RegExp('id="part-till-of-the-longest-possible-name-for-a-part".*?</button>', 's').exec(html)[0];
  assert.match(button, /<span aria-hidden="true"><span class="tag waits">Waits for you<\/span><\/span><\/span>/);
  assert.match(words(button), /1 question for you 1 ticket for you 2 being made/);
});

test('a ticket for the whole product is not one that names no part', () => {
  const whole = card('w', 'ready', [], { parts: { parts: [], whole: true, unknown: [] } });
  assert.equal(workOf(project({ cards: [...CARDS, whole] }), parseMap(TEXT)).loose, 1);
});

test('a question you answered no longer counts, as on Home, and the words do not say there is none', () => {
  const requests = [{ n: 1, kind: 'answer', tab: 'specs', question: 'Till: Which <coins>?', state: 'taken' }];
  const d = project({ cards: [], requests });
  assert.equal(workOf(d, parseMap(TEXT)).of('till').questions.length, 0);
  assert.equal(waitingOf(d).length, 0);
  const specs = (at) => specsHtml(d, { project: 'x', view: 'specs' }, null, { ...ui, requests, at });
  assert.match(block(specs({ view: 'work' }), 'till'), /Nothing waits for you/);
  assert.match(above(specs({ view: 'io', part: 'till' })), /Nothing waits for you here, and no ticket is going on/);
  assert.doesNotMatch(above(specs({ view: 'io', part: 'till' })), /No question/);
  assert.match(above(specs({ view: 'io', part: 'stock' })), /No question and no ticket going on/);
});

test('a narrow group with a longer name still shows what waits in it, and the whole sentence is read', () => {
  // The frame of the group is as narrow as one block, and its name takes that one line.
  const map = (name) => `# Parts\n\n${part(name, 'place: middle, module')}\n${part('Till', `place: in ${name}`)}\n${['A', 'B', 'C', 'D', 'E', 'F'].map((n) => part(`Part ${n}`, 'place: middle', 'to Till: x')).join('\n')}`;
  const group = (name, cards) => /<li class="d-holder"><button.*?<\/button>/s.exec(page(project({ cards, map: { text: map(name), base: null } })))[0];
  const edge = (html) => words(/<span class="d-edge.*$/s.exec(html)?.[0].replace(/<span class="visually-hidden">.*$/s, '') ?? '').trim();
  const waiting = (name) => [card('a', 'review', [name]), card('b', 'building', [name])];
  assert.equal(edge(group('Desk', waiting('Desk'))), 'Waits for you');
  const long = group('Orders and stock', waiting('Orders and stock'));
  assert.equal(edge(long), 'For you');
  assert.match(long, /<span class="d-edge d-low" style="--x:[\d.]+px;--y:[\d.]+px"> <span aria-hidden="true">/);
  assert.match(long, /<span class="visually-hidden"><span class="tag waits">1 ticket for you<\/span> <span class="tag making">1 being made<\/span><\/span>/);
  assert.equal(edge(group('Orders and stock', [card('b', 'building', ['Orders and stock'])])), 'Making');
});
