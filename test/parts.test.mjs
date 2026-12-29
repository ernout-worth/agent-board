import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { docsHtml } from '../public/docs.js';
import { parseMap } from '../public/map.js';
import { shortOf } from '../src/short.mjs';
import { choiceFor, inChoice, mapWithModules, partsOf, partTagsHtml } from '../public/parts.js';

const MAP = `# Parts

## Shop
Sells.
- place: middle

## Checkout
Takes payment.
- place: in Shop, module

## Cart
Holds.
- place: in Shop, module

## Catalogue
Products.
- place: in Shop, module

## Accounts
Signs in.
- place: in Shop, module

## Mail
Sends.
- place: in Shop, module
`;
const map = parseMap(MAP);
const doc = (head) => `# A rule\n\nStatus: Accepted\n${head}\n\nThe text.`;
const none = { parts: [], whole: false, unknown: [] };

test('the Part line: one part, two parts, the whole product, case, and a part that is no module', () => {
  assert.deepEqual(partsOf(doc('Part: Checkout'), map), { ...none, parts: ['Checkout'] });
  assert.deepEqual(partsOf(doc('Part: Checkout, Cart'), map), { ...none, parts: ['Checkout', 'Cart'] });
  assert.deepEqual(partsOf(doc('Part: Whole product'), map), { ...none, whole: true });
  assert.deepEqual(partsOf(doc('part: cHeCkOuT, whole PRODUCT'), map), { parts: ['Checkout'], whole: true, unknown: [] });
  assert.deepEqual(partsOf(doc('Part: Shop'), map), { ...none, parts: ['Shop'] });
  for (const line of ['- **Part:** Cart', '> Part: Cart', '* Part: Cart.', '**Part:** Cart.']) assert.deepEqual(partsOf(doc(line), map), { ...none, parts: ['Cart'] }, line);
  assert.deepEqual(partsOf(doc('- Part: Checkout., Whole product.'), map), { parts: ['Checkout'], whole: true, unknown: [] });
  assert.deepEqual(partsOf('Intro.\n\n**Depends on:** #1\n**Part:** Cart\n**Sensitive:** no\n\n## What to build', map), { ...none, parts: ['Cart'] });
});

test('no line, or a name that is not on the map, is never turned into a part', () => {
  assert.deepEqual(partsOf(doc(''), map), none);
  assert.deepEqual(partsOf('**Part:**\n', map), none);
  assert.deepEqual(partsOf(null, map), none);
  assert.deepEqual(partsOf(doc('Part: Chekout'), map), { ...none, unknown: ['Chekout'] });
});

test('a line under a heading, in code or in a comment does not count', () => {
  assert.deepEqual(partsOf('# T\n\n## How\nPart: Cart\n', map), none);
  assert.deepEqual(partsOf('# T\n\n```\nPart: Cart\n```\n<!-- Part: Cart -->\n', map), none);
});

test('nothing is taken from a title, a folder, an epic or a file name', () => {
  assert.deepEqual(partsOf('# Checkout: Cart\n\nThe Checkout and the Cart.', map), none);
  const issue = (number, title, over = {}) => ({ number, title, url: 'u', state: 'OPEN', stateReason: null, body: '', labels: [], updatedAt: '2026-01-02T00:00:00Z', closedAt: null, createdAt: '2026-01-01T00:00:00Z', ...over });
  const epic = issue(1, 'Checkout', { labels: ['epic'], body: '## Cart\n- [ ] #2' });
  const { cards } = buildBoard({ repo: 'o/r', issues: [epic, issue(2, 'CART-2 · Checkout')], prs: [], sessions: [], reports: {}, mapText: MAP });
  assert.deepEqual(cards[0].parts, none);
});

test('a ticket has parts only on a project with modules on its map', () => {
  const issues = [{ number: 2, title: 'A-2 · x', url: 'u', state: 'OPEN', body: '**Part:** Cart', labels: [], updatedAt: '2026-01-02T00:00:00Z' }];
  const build = (mapText) => buildBoard({ repo: 'o/r', issues, prs: [], sessions: [], reports: {}, mapText }).cards[0];
  assert.deepEqual(build(MAP).parts, { ...none, parts: ['Cart'] });
  assert.ok(!('parts' in build(MAP.replaceAll(', module', ''))));
  assert.ok(!('parts' in build(null)));
});

/* ---------- the page ---------- */
const file = (name, head) => ({ name, path: `docs/adr/${name}`, version: 'v', title: name, status: 'Accepted', statusKind: 'holds', summary: 'Text.', text: doc(head), url: 'u' });
const tab = (heads) => ({ id: 'adr', name: 'ADR', docs: heads.map((h, i) => file(`000${i + 1}-x.md`, h)), groups: null });
const d = (mapText) => ({ name: 'Demo', repo: 'o/r', map: mapText == null ? null : { text: mapText } });
const ui = (part = '') => ({ ic: () => '', href: (r) => `#/${r.project}/${r.view}/${r.item}`, ago: () => '', folds: {}, requests: [], req: null, part });
const page = (heads, part, mapText = MAP) => docsHtml(d(mapText), { project: 'demo' }, tab(heads), null, '', ui(part));
const options = (html) => [...(/<select id="part-filter">(.*?)<\/select>/.exec(html)?.[1].matchAll(/>([^<]+)<\/option>/g) ?? [])].map((m) => m[1]);
const shown = (html) => [...html.matchAll(/<strong><a href="[^"]*"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);

test('the filter lists the modules in the order of the map', () => {
  assert.deepEqual(options(page(['Part: Cart'])), ['All parts', 'Checkout', 'Cart', 'Catalogue', 'Accounts', 'Mail', 'Whole product']);
});

test('“Other parts” and “No part yet” are there only when something falls under them, or is chosen', () => {
  assert.deepEqual(options(page(['Part: Shop', ''])).slice(-2), ['Other parts', 'No part yet']);
  assert.deepEqual(options(page(['Part: Cart'], 'none')).at(-1), 'No part yet');
  assert.ok(!options(page(['Part: Cart'])).includes('No part yet'));
});

test('a module shows its own cards, and says how many hold for the whole product', () => {
  const heads = ['Part: Checkout', 'Part: Whole product', 'Part: Cart', 'Part: Checkout, Whole product'];
  const html = page(heads, 'm:Checkout');
  assert.deepEqual(shown(html), ['0001-x.md', '0004-x.md']);
  assert.match(html, /Showing Checkout only\. <button[^>]*data-part-show="">Show all parts/);
  assert.match(html, /1 more holds for the whole product\. <button[^>]*data-part-show="whole">Show/);
  assert.deepEqual(shown(page(heads, 'whole')), ['0002-x.md', '0004-x.md']);
  assert.deepEqual(shown(page(heads, 'm:Gone')), shown(page(heads, '')));
  assert.deepEqual(shown(page(['Part: Shop', '', 'Part: Cart'], 'other')), ['0001-x.md']);
  assert.deepEqual(shown(page(['Part: Shop', '', 'Part: Chekout'], 'none')), ['0002-x.md', '0003-x.md']);
});

test('a card with five parts shows two tags and “+3”; opened, it shows all', () => {
  const heads = ['Part: Checkout, Cart, Catalogue, Accounts, Mail'];
  const html = page(heads, '');
  assert.equal(html.match(/class="tag part"/g).length, 2);
  assert.ok(html.includes('<span class="muted">+3</span>'));
  const t = tab(heads);
  const open = docsHtml(d(MAP), { project: 'demo' }, t, t.docs[0].name, '', ui());
  assert.equal(open.match(/class="tag part"/g).length, 5);
  assert.ok(open.includes('<a class="part-link" href="#/demo/specs/checkout">'));
});

test('a name that is not on the map: “No part yet”, and the card says which', () => {
  const html = page(['Part: Chekout'], '');
  assert.ok(html.includes('No part yet'));
  assert.ok(html.includes('Not on the map: Chekout'));
  assert.equal(partTagsHtml(null), '');
});

test('a project without modules, or without a map, has no filter, no tag and no “No part yet”', () => {
  const heads = ['Part: Checkout', ''];
  const plain = page(heads, 'm:Checkout', null);
  assert.doesNotMatch(plain, /part-filter|tag part|No part yet|data-part-show/);
  assert.equal(page(heads, 'm:Checkout', MAP.replaceAll(', module', '')), plain);
  assert.deepEqual(shown(plain), ['0001-x.md', '0002-x.md']);
  assert.equal(mapWithModules(''), null);
});

test('a group that was folded stands open while a module is chosen', () => {
  const t = { ...tab(['Part: Cart']), groups: [{ name: 'Money', docs: ['0001-x.md'] }] };
  const draw = (part) => docsHtml(d(MAP), { project: 'demo' }, t, null, '', { ...ui(part), folds: { 'docs:adr:Money': false } });
  assert.doesNotMatch(draw(''), /<details class="docs-group"[^>]* open>/);
  assert.match(draw('m:Cart'), /<details class="docs-group" open>/);
});

test('Security has no tag, no mark and no button, with or without a short version', () => {
  for (const text of ['# Security\n\nPart: Cart\n\nHow it works.', '# Security\n\nPart: Cart\n\n## In short\nNo passwords are kept.\n\n## More\nx']) {
    const doc = { ...file('security.md', ''), path: 'docs/security.md', text, short: shortOf(text) };
    const html = docsHtml(d(MAP), { project: 'demo' }, { id: 'security', name: 'Security', single: true, docs: [doc] }, null, '', ui());
    assert.match(html, /docs\/security\.md/);
    assert.doesNotMatch(html, /tag part|tag later|part-filter|data-req="short"|short-version|No short version|Check the short text/);
  }
});

test('the tags have a class that Home does not use for its list of parts', () => {
  const classOf = (p) => /^<span class="([^"]+)"/.exec(partTagsHtml(p))[1];
  const cls = classOf(none);
  assert.equal(classOf({ ...none, parts: ['Cart'] }), cls);
  const source = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');
  assert.ok(source('home-blocks.js').includes('class="parts"'));
  assert.ok(!source('home-blocks.js').includes(`class="${cls}"`));
  // One rule of its own, next to the one in the head of a card: nothing else in the styles sets this class.
  assert.equal(source('style.css').match(new RegExp(`(^|\\})\\s*\\.${cls}(?![\\w-])`, 'gm'))?.length, 1);
  assert.doesNotMatch(source('style.css'), /\.parts \{ display: inline-flex/);
});

test('a document that could not be read falls under no part', () => {
  const unread = { ...tab(['Part: Cart', '']), docs: [file('0001-x.md', 'Part: Cart'), { ...file('0002-x.md', ''), text: null }] };
  const choose = (part) => shown(docsHtml(d(MAP), { project: 'demo' }, unread, null, '', ui(part)));
  assert.deepEqual([choose(''), choose('none')], [['0001-x.md', '0002-x.md'], []]);
  assert.ok(!options(docsHtml(d(MAP), { project: 'demo' }, unread, null, '', ui())).includes('No part yet'));
  assert.equal(inChoice(null, '', []), true);
  assert.equal(inChoice(null, 'none', []), false);
  assert.equal(choiceFor('m:Cart', ['Cart']), 'm:Cart');
  assert.equal(choiceFor('m:Cart', ['Mail']), '');
});

test('a choice is kept per project and holds on every screen with the filter', async () => {
  const listeners = {};
  const kept = new Map();
  const nothing = { addEventListener() {}, focus() {} };
  const view = { addEventListener: (type, f) => (listeners[type] ??= []).push(f), querySelectorAll: () => [] };
  globalThis.document = { getElementById: (id) => (id === 'view' ? view : nothing), addEventListener() {}, activeElement: null };
  globalThis.addEventListener = () => {};
  globalThis.location = { hash: '#/demo/adr' };
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const { drawDocs } = await import('../public/docs-tab.js');
  const { state } = await import('../public/shared.js');
  state.projects = [{ id: 'demo' }, { id: 'other' }];
  const data = (id) => ({ ...d(MAP), id, docs: [tab(['Part: Cart']), { ...tab(['Part: Cart']), id: 'design' }] });
  state.data = data('demo');
  listeners.change.forEach((f) => f({ target: { id: 'part-filter', value: 'm:Cart' } }));
  assert.equal(kept.get('part:demo'), 'm:Cart');
  const selected = (project, v) => /<option value="([^"]*)" selected>/.exec(drawDocs(data(project), { project, view: v }))?.[1];
  assert.equal(selected('demo', 'design'), 'm:Cart');
  assert.equal(selected('other', 'adr'), '');
  const button = { dataset: { partShow: '' } };
  listeners.click.forEach((f) => f({ target: { closest: (s) => (s === '[data-part-show]' ? button : null) } }));
  assert.equal(selected('demo', 'adr'), '');
});

test('the text of an opened document does not say the Part line again, also as a point in a list', () => {
  const text = '# A rule\n\n- **Part:** Cart\n\nWhy it is so.\n\n## In short\nOne rule.\n\n## More\nx';
  const docs = [{ ...file('0001-x.md', ''), text, short: shortOf(text) }];
  const html = docsHtml(d(MAP), { project: 'demo' }, { id: 'adr', name: 'ADR', docs, groups: null }, '0001-x.md', '', ui());
  const rest = html.slice(html.indexOf('class="doc-rest"'), html.indexOf('Read the whole file'));
  assert.match(rest, /Why it is so/);
  assert.doesNotMatch(rest, /Part:/);
});

test('a long word in the title of an opened document breaks, so a narrow screen does not scroll sideways', () => {
  assert.match(readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'), /^\.docs h1 \{[^}]*overflow-wrap: anywhere;/m);
});

test('the panel of a ticket shows every part it names', async () => {
  const { ticketHtml } = await import('../public/ticket.js');
  const { state } = await import('../public/shared.js');
  const issues = [{ number: 2, title: 'A-2 · x', url: 'u', state: 'OPEN', body: '**Part:** Cart, Checkout, Mail', labels: [], updatedAt: '2026-01-02T00:00:00Z' }];
  const board = buildBoard({ repo: 'o/r', issues, prs: [], sessions: [], reports: {}, mapText: MAP });
  state.data = { id: 'demo', name: 'Demo', repo: 'o/r', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] };
  const card = board.cards[0];
  const html = ticketHtml(card, state.data, { project: 'demo', view: 'board', item: card.id });
  assert.equal(html.match(/class="tag part"/g).length, 3);
});
