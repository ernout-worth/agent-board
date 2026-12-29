// "Where does it run?" of one part: its place, what comes from and goes to another place, and what the map does not
// say. Invented maps only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { draw } from '../public/drawing.js';
import { inReading } from '../public/drawing-view.js';
import { linesOf, setOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';
import { runsOfPart } from '../public/part-runs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const mapOf = (...parts) => `# When someone orders\n1. **Fill.** A pick goes in.\n\n# Parts\n\n${parts.join('\n')}`;
const TEXT = mapOf(
  part('Office', 'place: middle'),
  part('Till', 'place: in Office', 'runs: Web server', 'to Stock: the sale', 'to Till: a retry', 'to Bank: the amount', 'from Kiosk: a pick'),
  part('Stock', 'place: in Office', 'runs: web server', 'to Till: the count'),
  part('Mail', 'place: in Office', 'runs: Web server'),
  part('Kiosk', 'place: in Office', 'runs: Shop floor'),
  part('Scanner', 'place: in Office', 'to Till: a code'),
  part('Alone', 'place: middle', 'runs: <b>Attic</b>'),
  part('Bank', 'place: right, outside'),
);
const MAP = parseMap(TEXT);
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, say: (t) => t, folds: {}, requests: [] };
const page = (slug, text = TEXT) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'runs', part: slug } });
const words = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const order = (map) => inReading(draw(map, { name: 'X' }));

test('for every part with a place, its place holds exactly the parts with it, and each of its lines is told once', () => {
  for (const p of MAP.parts.filter((x) => x.runs && setOf(MAP, x.slug).size === 1)) {
    const r = runsOfPart(MAP, p.slug, order(MAP));
    assert.deepEqual([p.slug, ...r.here.map((b) => b.near)].sort(), MAP.parts.filter((x) => x.runs === p.runs).map((x) => x.slug).sort(), p.name);
    const told = [...r.here.flatMap((b) => b.lines), ...r.self, ...[...r.from, ...r.to].flatMap((g) => g.blocks.flatMap((b) => b.lines)), ...r.outside.flatMap((b) => b.lines)];
    assert.deepEqual(told.map((l) => MAP.links.indexOf(l.link)).sort(), linesOf(MAP, p.slug).map((l) => MAP.links.indexOf(l.link)).sort(), p.name);
    for (const g of r.from) assert.ok(g.blocks.every((b) => b.lines.every((l) => l.gives) && MAP.parts.find((x) => x.slug === b.near).runs === g.place), p.name);
    for (const g of r.to) assert.ok(g.blocks.every((b) => b.lines.every((l) => !l.gives) && g.place !== p.runs), p.name);
  }
});

test('one part shows its place, what it talks to there, other places, an unknown place and the outside', () => {
  const html = page('till');
  const said = words(html);
  assert.match(said, /From another place .*Web server Till and 2 other parts run here .*To another place/);
  assert.match(html, /pr-part pr-near"><button[^>]*data-choose-part="stock"/);
  assert.match(html, /<li class="pr-part"><button[^>]*data-choose-part="mail"/);
  assert.match(said, /Stock gets the sale gives the count/);
  assert.match(said, /to itself a retry/);
  assert.match(said, /From another place Shop floor Kiosk gives a pick Place not known Scanner gives a code/);
  assert.match(said, /To another place Nothing goes to another place\./);
  assert.match(said, /It also talks to Bank , outside\./);
  assert.match(html, /data-specs-go="view=io"/);
  // The other way round, what the part gives to another place stands on the right.
  assert.match(words(page('kiosk')), /From another place Nothing comes from another place\..*To another place Web server Till gets a pick/);
});

test('the only part on its place, a group, a part outside and a part without a place each say so', () => {
  const alone = words(page('alone'));
  assert.match(alone, /only Alone runs here/);
  assert.match(alone, /It talks to no other part here\./);
  const group = words(page('office'));
  assert.match(group, /Office does not run in one place: 4 of its 5 parts are on 2 places; of 1 the map does not say it\./);
  assert.match(group, /Web server 3 parts of Office .*Shop floor 1 part of Office .*Not known 1 part of Office Scanner/);
  assert.match(words(page('bank')), /Stands outside X, so it does not run on a place of ours\./);
  const unknown = words(page('scanner'));
  assert.match(unknown, /Not known The map does not say where Scanner runs.*add one line under Scanner .*- runs: Web server .*You don’t have to do anything/);
  assert.doesNotMatch(unknown, /run here/);
  // No part has a place at all: the same words.
  assert.match(words(page('till', TEXT.replace(/- runs: .*\n/g, ''))), /The map does not say where Till runs/);
});

test('a place is shown as text', () => {
  assert.doesNotMatch(page('alone'), /<b>Attic/);
  assert.match(page('alone'), /&lt;b&gt;Attic&lt;\/b&gt;/);
});

test('a group of one part, and a group whose parts have no place, are said rightly', () => {
  const one = mapOf(part('Office', 'place: middle'), part('Till', 'place: in Office', 'runs: Desk'));
  assert.match(words(page('office', one)), /Its one part runs on Desk\./);
  const none = mapOf(part('Office', 'place: middle'), part('Till', 'place: in Office'), part('Store', 'place: middle', 'runs: Desk'));
  assert.match(words(page('office', none)), /Not known The map does not say where the parts of Office run/);
  assert.doesNotMatch(words(page('office', none)), /0 places/);
});

test('a group with one known place and a part without one is not said to run on more than one', () => {
  const text = mapOf(part('Office', 'place: middle'), part('Till', 'place: in Office', 'runs: Desk'), part('Stock', 'place: in Office'));
  assert.match(words(page('office', text)), /1 of its 2 parts runs on Desk; of 1 the map does not say it\./);
  assert.doesNotMatch(words(page('office', text)), /does not run in one place/);
});
