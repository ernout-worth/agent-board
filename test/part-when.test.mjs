// "What happens when?" of one part in the middle: its rows, and what each says. Invented maps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { setOf } from '../public/specs-panel.js';
import { specsHtml } from '../public/specs.js';

const part = (name, ...lines) => `## ${name}\nThe ${name} does its thing.\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
const flowOf = (title, ids) => `# ${title}\n${ids.map((id) => `${id}. **Do ${id}.** Text of ${id}.`).join('\n')}\n`;
const mapOf = (flows, parts) => `${flows.join('\n')}\n# Parts\n\n${parts.join('\n')}`;
const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view].join('/')}${r.query ? `?${new URLSearchParams(r.query)}` : ''}`, say: (t) => t, folds: {}, requests: [] };
const page = (text, at) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], cards: [], docs: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, at: { view: 'when', ...at } });
// The rows of one part, per flow: what stands before, in the middle and after in each.
const flowsOf = (html) => html.split('<li class="pw-flow">').slice(1).map((flow) => ({
  title: />([^<]*)<\/button><\/h3>/.exec(flow)[1],
  does: /<p class="pw-mid pw-does">([^<]*)</.exec(flow)[1],
  rows: flow.split('<li class="pw-row">').slice(1).map((row) => {
    const [before, rest] = row.split('<div class="pw-mid">');
    const [mid, after] = [rest.slice(0, rest.lastIndexOf('<', rest.indexOf('class="pw-after'))), rest.slice(rest.indexOf('class="pw-after'))];
    const number = (piece) => Number(/<span class="m-no" aria-hidden="true">(\d+)</.exec(piece)?.[1]) || null;
    return { before: number(before), own: [...mid.matchAll(/<span class="m-no" aria-hidden="true">(\d+)</g)].map((m) => Number(m[1])), after: number(after), html: { before, mid, after } };
  }),
}));
const seen = (html) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('for every part and group of the invented maps its rows hold exactly the steps it does, each once, between the right steps', () => {
  for (const file of ['./busy-map.md', './large-map.md']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    const map = parseMap(text);
    let checked = 0;
    for (const p of map.parts) {
      const set = setOf(map, p.slug);
      // Worked out here again: a `steps:` line, else whoever gets the first line of the step.
      const does = (step) => {
        const listed = map.parts.filter((x) => x.steps.includes(step.id));
        return listed.length ? listed.some((x) => set.has(x.slug)) : set.has(map.links.find((l) => l.step === step.id)?.to);
      };
      const shown = new Map(flowsOf(page(text, { part: p.slug })).map((f) => [f.title, f.rows]));
      for (const flow of map.flows) {
        const mine = flow.steps.flatMap((s, at) => (does(s) ? [at + 1] : []));
        const rows = shown.get(flow.title) ?? [];
        assert.deepEqual(rows.flatMap((r) => r.own), mine, `${file} ${p.name} ${flow.title}`);
        for (const r of rows.filter((x) => x.own.length)) {
          assert.equal(r.before, r.own[0] > 1 ? r.own[0] - 1 : null, `${p.name} before`);
          assert.equal(r.after, r.own.at(-1) < flow.steps.length ? r.own.at(-1) + 1 : null, `${p.name} after`);
          checked++;
        }
      }
    }
    assert.ok(checked > 5, `${file}: ${checked} rows`);
  }
});

const SIX = mapOf([flowOf('Order', [1, 2, 3, 4, 5, 6])], [
  part('Cart', 'place: middle', 'steps: 1, 2, 3'), part('Till', 'place: middle', 'steps: 4'),
  part('Desk', 'place: middle', 'steps: 5'), part('Post', 'place: middle', 'steps: 6'),
]);

test('steps in a row are one row, three separate moments are three, and the ends of a flow say so', () => {
  const [together] = flowsOf(page(SIX, { part: 'cart' }));
  assert.deepEqual(together.rows.map((r) => r.own), [[1, 2, 3]]);
  assert.equal(together.does, 'Does 3 steps');
  assert.match(seen(together.rows[0].html.before), /The process starts here/);
  assert.equal(together.rows[0].after, 4);
  const apart = SIX.replace('steps: 1, 2, 3', 'steps: 1, 3, 5').replace('steps: 4', 'steps: 2, 4').replace('steps: 5', 'steps: 6').replace('- steps: 6\n', '\n');
  const [three] = flowsOf(page(apart, { part: 'cart' }));
  assert.deepEqual(three.rows.map((r) => r.own), [[1], [3], [5]]);
  assert.equal(three.does, 'Does 3 steps, at 3 moments');
  const [last] = flowsOf(page(SIX, { part: 'post' }));
  assert.match(seen(last.rows[0].html.after), /The process ends here/);
  assert.doesNotMatch(seen(last.rows[0].html.before), /starts here/);
});

test('up to three steps in a row show their text, more show only names, and ten show ten names', () => {
  assert.match(page(SIX, { part: 'cart' }), /Text of 3\./);
  const ids = Array.from({ length: 10 }, (_, i) => i + 1);
  const ten = page(mapOf([flowOf('Order', ids)], [part('Cart', 'place: middle', `steps: ${ids.join(', ')}`)]), { part: 'cart' });
  const [flow] = flowsOf(ten);
  assert.deepEqual(flow.rows.map((r) => r.own), [ids]);
  for (const id of ids) assert.match(flow.rows[0].html.mid, new RegExp(`>Do ${id}\\.</button>`));
  assert.doesNotMatch(ten, /Text of|\+\d/);
  const four = page(mapOf([flowOf('Order', [1, 2, 3, 4])], [part('Cart', 'place: middle', 'steps: 1, 2, 3, 4')]), { part: 'cart' });
  assert.doesNotMatch(four, /Text of/);
});

test('a screen reader hears before, the own steps and after, each with "Step 3 of 8"', () => {
  const [flow] = flowsOf(page(SIX, { part: 'till' }));
  const { before, mid, after } = flow.rows[0].html;
  assert.match(before, /<span class="visually-hidden">Before: <\/span><span class="pw-label" aria-hidden="true">Before<\/span><span class="visually-hidden">Step 3 of 6: <\/span>/);
  assert.match(mid, /<span class="visually-hidden">Step 4 of 6: <\/span>/);
  assert.match(after, /<span class="visually-hidden">After: <\/span><span class="pw-label" aria-hidden="true">After<\/span><span class="visually-hidden">Step 5 of 6: <\/span>/);
});

const LINES = mapOf([flowOf('Order', [1, 2, 3])], [
  part('Reader', 'place: left, outside', 'to Search: a title [1]', 'to Search: a card number [2]'),
  part('Search', 'place: middle', 'to Reader: what was found [1]'),
  part('Lonely', 'place: middle'),
]);

test('a part that does no step shows each step once, with all its lines of that step', () => {
  const [flow] = flowsOf(page(LINES, { part: 'reader' }));
  assert.equal(flow.does, 'Does no step itself');
  // Step 1 is both before and after it: it stands in the part. Step 2 it only gives to.
  assert.deepEqual(flow.rows.map((r) => [r.before, r.own, r.after]), [[null, [1], null], [null, [], 2]]);
  assert.match(seen(flow.rows[0].html.mid), /Do 1\. by Search This step goes past Reader\. Gives Search: a title Gets from Search: what was found/);
  assert.equal(seen(flow.rows[1].html.mid), 'Gives Search: a card number');
  assert.match(flow.rows[1].html.after, /<span class="pw-label" aria-hidden="true">At step<\/span>/);
  const [gets] = flowsOf(page(mapOf([flowOf('Order', [1])], [part('Till', 'place: middle'), part('Shop', 'place: middle', 'steps: 1'), part('Cart', 'place: middle', 'to Till: what was picked [1]')]), { part: 'till' }));
  assert.deepEqual(gets.rows.map((r) => [r.before, r.own, r.after]), [[1, [], null]]);
});

test('a row names the other end of its line, also when another part does the step', () => {
  const map = mapOf([flowOf('Order', [1])], [
    part('Till', 'place: middle', 'to Bank: the amount [1]', 'from Cart: what was picked [1]'),
    part('Shop', 'place: middle', 'steps: 1'), part('Cart', 'place: middle'), part('Bank', 'place: middle'),
  ]);
  const [flow] = flowsOf(page(map, { part: 'till' }));
  assert.equal(flow.rows.length, 1);
  assert.match(seen(flow.rows[0].html.mid), /Gives Bank: the amount Gets from Cart: what was picked/);
  assert.match(flow.rows[0].html.mid, />Shop</);
});

test('a step with no part and a part in no flow say so', () => {
  assert.match(page(LINES, { part: 'search' }), /class="pw-by"><span class="mark m-later">Part not known<\/span>|pw-by">[^<]*<[^>]*>Part not known/);
  assert.match(page(LINES, { part: 'lonely' }), /It takes part in no flow on the map\..*you don’t have to do anything/s);
  assert.match(page('# Parts\n\n## A\nx\n- place: middle\n', { part: 'a' }), /The map has no flows yet/);
});

test('the step before and after says which part does it, and that part comes in the middle at that step', () => {
  const [flow] = flowsOf(page(SIX, { part: 'till' }));
  assert.match(flow.rows[0].html.before, /<span class="muted">by<\/span> <button [^>]*data-specs-go="part=cart&amp;view=when&amp;flow=order&amp;step=do-3" data-focus="chosen-step">Cart</);
  assert.match(flow.rows[0].html.after, /part=desk&amp;view=when&amp;flow=order&amp;step=do-5/);
});

test('the name of the flow and an own step open the whole flow with the part marked, and the step asked for stands out', () => {
  const html = page(SIX, { part: 'till', flow: 'order', step: 'do-4' });
  assert.equal(html.match(/data-specs-go="view=when&amp;mark=till&amp;flow=order" data-focus="flow-title"/g).length, 2);
  assert.match(html, /<li class="pw-on" id="chosen-step" tabindex="-1" aria-current="step">.*?Do 4\./s);
  assert.doesNotMatch(page(SIX, { part: 'till' }), /pw-on|id="chosen-step"/);
});

test('a group has the steps of everything in it, each with the part that does it', () => {
  const group = mapOf([flowOf('Order', [1, 2, 3])], [part('Shop', 'place: middle'), part('Cart', 'place: in Shop', 'steps: 1'), part('Till', 'place: in Shop', 'steps: 2'), part('Post', 'place: middle', 'steps: 3')]);
  const [flow] = flowsOf(page(group, { part: 'shop' }));
  assert.deepEqual(flow.rows.map((r) => r.own), [[1, 2]]);
  assert.deepEqual([...flow.rows[0].html.mid.matchAll(/<span class="muted">by<\/span> ([^<]+)</g)].map((m) => m[1]), ['Cart', 'Till']);
});

test('names and texts of the map are escaped', () => {
  const sharp = mapOf(['# <u>Order</u>\n1. **<i>one</i>** a <b>x</b>.\n2. **Two.** b\n'], [part('A<b', 'place: middle', 'steps: 1'), part('C<d', 'place: middle', 'steps: 2'), part('E<f', 'place: middle', 'to C<d: <s>y</s> [1]')]);
  for (const slug of ['a-b', 'c-d', 'e-f']) assert.doesNotMatch(page(sharp, { part: slug }).split('<div class="pw">')[1].split('</section>')[0], /A<b|C<d|E<f|<u>|<i>one|<b>x|<s>y/, slug);
});
