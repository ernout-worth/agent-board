// "Where does it run?" of the whole product: places in the drawing, only the lines between two known places, and the
// panel with the places. Invented maps only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { specsHtml } from '../public/specs.js';
import { choiceIn, moved } from '../public/specs-views.js';
import { crosses, unplacedLines } from '../public/view-runs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => `# When someone orders\n1. **Fill.** A pick goes in.\n\n# Parts\n\n${parts.join('\n')}`;
const TEXT = mapOf(
  part('Office', 'place: middle', 'runs: Web server'),
  part('Till', 'place: in Office', 'to Stock: the sale', 'to Store: the row', 'to Scanner: a code', 'to Bank: the amount'),
  part('Stock', 'place: in Office'),
  part('Store', 'place: middle', 'runs: Database'),
  part('Scanner', 'place: middle'),
  part('Bank', 'place: right, outside'),
);
const MAP = parseMap(TEXT);
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (at = {}, text = TEXT) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'runs', ...at } });
const words = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const drawn = (html) => [...html.matchAll(/class="d-road ([^"]*)" data-ends="([^"]+)"/g)].map((m) => m[2].split(' ').sort().join('-')).sort();
const note = (html, slug) => words(new RegExp(`id="part-${slug}".*?</button>`, 's').exec(html)[0]);

test('only lines between two different known places are drawn, and an unknown end is named in the panel', () => {
  const html = page();
  assert.deepEqual(drawn(html), ['store-till']);
  assert.deepEqual(unplacedLines(MAP), [['Till', 'Scanner']]);
  assert.match(words(html), /So these lines are not drawn here: Till – Scanner\. You find them in “What is it made of\?”/);
  assert.match(words(html), /2 places and 1 line between them/);
  // Every line of the map is still in words.
  assert.match(html, /<summary>All 4 lines in words<\/summary>/);
  assert.equal(crosses(MAP, { a: 'till', b: 'stock' }), false);
  assert.equal(crosses(MAP, { a: 'till', b: 'bank' }), false);
});

test('each part says its place or that it is not known, a part in another has its place from it', () => {
  const html = page();
  for (const [slug, said] of [['office', 'Web server'], ['till', 'Web server'], ['store', 'Database'], ['scanner', 'Not known']]) assert.ok(note(html, slug).includes(said), slug);
  // The frame says it on its edge, where it can be seen.
  assert.match(html, /<span class="d-edge"> Web server<\/span>/);
  assert.match(words(html), /Web server 3 parts Office Stock Till/);
  const every = page({}, TEXT.replace('## Scanner\nThe Scanner does its thing.\n- place: middle', '## Scanner\nThe Scanner does its thing.\n- place: middle\n- runs: Desk'));
  assert.doesNotMatch(words(every), /Not known/);
  assert.match(words(every), /3 places/);
  const none = words(page({}, TEXT.replace(/- runs: .*\n/g, '')));
  assert.match(none, /Not known The map does not say where the parts run, so the board draws no places and no lines\..*add one line under a part .*You don’t have to do anything/);
});

test('a chosen place stands in the address and its parts and lines stand out', () => {
  const html = page({ place: 'Database' });
  assert.match(html, /data-specs-go="place=" data-focus="specs-place-1" aria-pressed="true">Database/);
  assert.match(html, /data-specs-go="place=Web\+server"[^>]*aria-pressed="false"/);
  assert.match(html, /d-road d-strong" data-ends="(till store|store till)"/);
  assert.match(html, /d-box d-part d-near" type="button" id="part-store"/);
  assert.match(html, /d-box d-part d-calm" type="button" id="part-scanner"/);
  assert.equal(choiceIn(MAP, { view: 'runs', place: 'Database' }).place, 'Database');
  assert.equal(choiceIn(MAP, { view: 'runs', place: 'Elsewhere' }).place, undefined);
  assert.equal(choiceIn(MAP, { view: 'made', place: 'Database' }).place, undefined);
  assert.equal(moved({ view: 'runs' }, { place: 'Database' }).place, 'Database');
  assert.equal(moved({ view: 'runs', place: 'Database' }, { flow: 'x' }).place, 'Database');
  for (const change of [{ place: '' }, { view: 'made' }, { part: 'till' }, { mark: 'till' }, { line: 'a.b' }]) assert.equal(moved({ view: 'runs', place: 'Database' }, change).place, undefined);
});

test('a line you ask to see is drawn, also inside one place', () => {
  assert.deepEqual(drawn(page({ line: 'till.stock' })), ['stock-till', 'store-till']);
});

test('a mark leaves the places where they are, and a long place keeps its start in a small frame', () => {
  const marked = page({ mark: 'till' });
  assert.match(words(marked), /Where it runs 2 places/);
  assert.doesNotMatch(marked, /class="d-panel s-panel"/);
  const one = mapOf(part('Office', 'place: middle', 'runs: The server of the whole office'), part('Till', 'place: in Office'));
  const long = page({}, one);
  assert.match(long, /<span class="d-edge"> <span aria-hidden="true">The server of…<\/span><\/span><span class="visually-hidden">The server of the whole office<\/span>/);
});

test('the sentence above counts lines, and is what the numbers on the arrows add up to', () => {
  const lines = ['to Store: the row', 'to Store: the receipt', 'from Store: the count', 'to Desk: a note'];
  const text = (...till) => mapOf(part('Office', 'place: middle', 'runs: Web server'), part('Till', ...till, ...lines), part('Store', 'place: middle', 'runs: Database'), part('Desk', 'place: middle', 'runs: Desk'));
  const sum = (html) => {
    const numbers = [...html.matchAll(/<li class=""[^>]*><span aria-hidden="true">(\d+)</g)].map((m) => Number(m[1]));
    return numbers.reduce((a, b) => a + b, drawn(html).length - numbers.length);
  };
  const grouped = page({}, text('place: in Office'));
  assert.match(words(grouped), /3 places and 4 lines between them/);
  assert.equal(sum(grouped), 4);
  // Without a group the drawing has no numbers: there an arrow is one line, as in "What is it made of?".
  const plain = page({}, text('place: middle', 'runs: Web server'));
  assert.match(words(plain), /3 places and 2 lines between them/);
  assert.equal(sum(plain), 2);
  assert.match(words(page({ view: 'made' }, text('place: middle', 'runs: Web server'))), /4 parts and the 2 lines between them/);
});
