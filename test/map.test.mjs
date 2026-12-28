import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { asQuestion, layout, modulesOf, parseMap } from '../public/map.js';
import { specsHtml } from '../public/specs.js';
import { fixInstructions, reviewedInstructions, reviewedSignal } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { readBriefs } from '../src/local.mjs';
import { mapOf } from '../src/project.mjs';
import { findProject, newCode, newProject, withCodes } from '../src/setup.mjs';
import { renameProject, startProject, startSteps } from '../src/start.mjs';
import { openText, startInstructions } from '../src/team.mjs';
import { demoProject, issue, pull } from './demo.mjs';

const root = await mkdtemp(join(tmpdir(), 'agent-board-'));
after(() => rm(root, { recursive: true, force: true }));
const template = await readFile(new URL('../team/templates/map.md', import.meta.url), 'utf8');
const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const ui = { ic: () => '', href: (r) => `#/${r.view}/${r.item ?? ''}`, say: (t) => `<pre>${t}</pre>`, folds: {} };
const page = (text, item = null) => specsHtml({ id: 'x', code: 'K7QF', name: 'X', repo: 'a/b', epics: [], map: text && { text, base: 'https://github.com/a/b/blob/HEAD/docs/map.md', draft: true } }, { project: 'x', view: 'specs' }, item, ui);

test('the template is a map without mistakes', () => {
  const map = parseMap(template);
  assert.deepEqual(map.problems, []);
  assert.deepEqual([map.flows.length, map.parts.length, map.links.length, map.decisions.length, map.proposed.length, map.withdrawn.length, map.questions.length], [2, 5, 3, 1, 1, 1, 3]);
  assert.deepEqual(map.questions[2].options.map((o) => [o.text, o.advised]), [['30 days.', true], ['14 days, what the law asks.', false]]);
  assert.equal(map.parts[2].parent, 'our-part');
  assert.deepEqual(parseMap(template.replaceAll('\n', '\r\n')).problems, []);
});

const named = (map) => modulesOf(map).map((m) => [m.part.name, m.parent?.name ?? null]);

test('a module is a part marked with the word, in the order of the map, with the part it stands in', () => {
  const map = parseMap('# Parts\n## Lemon Shop\n- place: middle\n## Till\n- place: in Lemon Shop, module\n## Rights check\n- place: in Lemon Shop\n## Stock\n- place: middle, Module\n## Labels\n- place: in Lemon Shop\n- place: module');
  assert.deepEqual(map.problems, []);
  assert.deepEqual(named(map), [['Till', 'Lemon Shop'], ['Stock', null], ['Labels', 'Lemon Shop']]);
  assert.equal(map.parts[2].module, false);
  const unmarked = parseMap('# Parts\n## Lemon Shop\n- place: middle\n## Till\n- place: in Lemon Shop');
  assert.deepEqual([unmarked.problems, modulesOf(unmarked)], [[], []]);
});

test('only the word "module" counts', () => {
  const inside = parseMap('# Parts\n## Module Shop\n- place: middle\n## Till\n- place: in Module Shop');
  assert.deepEqual([inside.problems, modulesOf(inside)], [[], []]);
  assert.equal(inside.parts[1].parent, 'module-shop');
  const plural = parseMap('# Parts\n## Till\n- place: middle, modules');
  assert.deepEqual([plural.problems.map((p) => p.line), modulesOf(plural)], [[3], []]);
});

test('a part that is outside is no module, and the rest of the map still reads', () => {
  for (const place of ['- place: left, outside, module', '- place: left, module, outside', '- place: left, module\n- place: outside']) {
    const map = parseMap(`# Parts\n## Supplier\n${place}\n## Till\n- place: middle, module\n- from Supplier: lemons`);
    assert.deepEqual(map.problems, [{ line: 2 + place.split('\n').length, text: '"Supplier" is outside, so it is no module of the product.' }]);
    assert.deepEqual([named(map), map.links.length], [[['Till', null]], 1]);
  }
});

test('the template shows two modules and a part inside the same part that is none', () => {
  const map = parseMap(template);
  assert.deepEqual(map.problems, []);
  assert.deepEqual(named(map), [['Orders', 'Our part'], ['Payments', 'Our part']]);
  assert.deepEqual(map.parts.filter((p) => p.parent === 'our-part' && !p.module).map((p) => p.name), ['Who may do what']);
  for (const { part } of modulesOf(map)) {
    assert.ok(part.does.length && part.never.length && part.technical.length, part.name);
    assert.ok(map.links.some((l) => l.from === part.slug || l.to === part.slug), part.name);
  }
});

test('a decision with the number of its ticket, a letter after it, and not at the bottom is right', () => {
  const map = parseMap('# Parts\n## Till\n- place: middle\n## Stock\n- place: right\n# Decisions\n- D76 Till: Twice? No.\n- D76b Till: Later? Yes.\n- D80 Till: Open? Yes.\n- D12 Stock: Full? No.\n# Open questions\n- Till: Why? [D76b]');
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.decisions.map((d) => d.id), ['d76', 'd76b', 'd80', 'd12']);
});

test('a mistake is reported with its line, and the rest is still there', () => {
  const map = parseMap('# Go\n1. **A.** b\n1. **C.** d\nloose\n# Parts\n## One\n- place: up\n- form Two: x\n- to Nobody: x [9]\n## Two\n- place: right\n- steps: 7\n# Decisions\n- One: no number\n# Open questions\n- One: Why? [0009]\n- Three: Why?');
  assert.deepEqual(map.problems.map((p) => p.line), [3, 4, 6, 7, 8, 9, 12, 14, 16, 17]);
  assert.deepEqual([map.parts.map((p) => p.place), map.questions.length], [['middle', 'right'], 2]);
  assert.match(page('# Parts\n## One\n- place: up'), /Line 3: &quot;up&quot; is not a place/);
});

test('a link that is not between neighbours is listed instead of lost', () => {
  const map = parseMap('# Parts\n## L\n- place: left\n- to C: far\n- to A: near\n- to A: near too\n## A\n- place: middle\n- to B: down\n- to C: skips\n## In\n- place: in A\n- from L: inside\n## B\n- place: middle\n- to A: up\n## C\n- place: middle');
  assert.deepEqual(map.problems, []);
  const { bands, other } = layout(map);
  assert.deepEqual(bands[0].left[0].wires.map((x) => x.text), ['near', 'near too', 'inside']);
  assert.deepEqual(bands[0].down.map((x) => [x.text, x.isDown]), [['down', true], ['up', false]]);
  assert.deepEqual(other.map((x) => x.text), ['far', 'skips']);
});

test('a decision is a question with an answer, and text can not add its own HTML', () => {
  assert.deepEqual(asQuestion('Twice? No. Never.'), { q: 'Twice?', a: 'No. Never.' });
  assert.deepEqual(asQuestion('It is so.'), { q: '', a: 'It is so.' });
  const html = page(template.replace('What it does, in one sentence.', '<img src=x onerror=alert(1)> [a](spec.md)'), 'our-part');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /blob\/HEAD\/docs\/adr\/0001-name\.md/);
  assert.match(html, /What it will never do/);
  // A part is a link, so a link in its text is plain there.
  assert.doesNotMatch(html, /<a class="m-hit"(?:(?!<\/a>)[\s\S])*<a /);
  assert.match(page(null), /\/team K7QF make the specs map/);
});

test('the map in the repository comes before the draft', () => {
  assert.equal(mapOf({ repo: 'a/b' }, { text: 'r', url: 'u' }, 'd').text, 'r');
  assert.deepEqual([mapOf({ repo: 'a/b' }, null, 'd').draft, mapOf({}, null, 'd').base, mapOf({}, null, null)], [true, null, null]);
});

test('every project has a code that stays, and is found by it', async () => {
  for (let i = 0; i < 200; i++) assert.match(newCode([]), /^[A-HJKMNP-Z][2-9][A-HJKMNP-Z2-9]{2}$/);
  const list = withCodes([{ id: 'a', code: 'K7QF' }, { id: 'b' }, { id: 'c' }]);
  assert.equal(list[0].code, 'K7QF');
  assert.equal(new Set(list.map((p) => p.code)).size, 3);
  assert.deepEqual([findProject(list, 'k7qf').id, findProject(list, 'B').id, findProject(list, 'zz'), findProject(list, undefined)], ['a', 'b', undefined, undefined]);
  await assert.rejects(newProject({ connect: 'a', dir: root }, list, []), /not a clone/);
});

test('a project can start with nothing, and gets its name later', async () => {
  const p = await startProject({}, [], root);
  assert.deepEqual([p.id, p.name], [p.code.toLowerCase(), `Project ${p.code}`]);
  const dir = join(root, 'data', p.id, 'briefs');
  const steps = async () => startSteps({ project: p, cards: [], briefs: await readBriefs(dir), plans: [] }).find((s) => s.current);
  assert.deepEqual([(await steps()).id, (await steps()).say], ['describe', `/team ${p.code}`]);
  const named = await renameProject(p, ' Reading  club ', [p], root);
  assert.deepEqual([named.name, named.code, (await readBriefs(dir))[0].name], ['Reading club', p.code, 'Reading club']);
  await assert.rejects(renameProject(p, 'Taken', [p, { id: 'q', name: 'taken' }], root), /already/);
  const file = join(dir, `${p.id}.md`);
  await writeFile(file, (await readFile(file, 'utf8')).replace('<What should it be, for whom, and why?>', 'A club.'));
  assert.equal((await steps()).id, 'brief');
});

test('everyone reads and writes handoffs, except the reviewer', () => {
  const { cards } = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One', { state: 'CLOSED' }), issue(2, 'A-2 · Two', { body: 'Depends on: #1' }), issue(3, 'A-3 · Three')], prs: [pull(5, 'A-2 · Two', { closes: [2] })], sessions: [], reports: {} });
  const card = cards.find((c) => c.key === 'A-2');
  const parent = { slug: 'x', name: 'X', status: 'approved', path: 'C:/b/x.md', dir: 'C:/b/x', files: [{ name: 'old.md' }], body: '## Non-negotiables\n- Free' };
  const handoffs = ['a-1', 'a-2', 'a-2-design', 'a-3', 'plan-x', 'lead'].map((slug) => ({ slug, path: `H/${slug}.md` }));
  const start = (role, target) => {
    const s = startInstructions({ role, project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: 'C:/demo' }, settings, boardDir: 'C:/b', parent, handoffs, target });
    return s.then?.message ?? s.prompt;
  };
  const coder = start('coder', { card });
  assert.deepEqual([...coder.matchAll(/H\/([\w-]+)\.md/g)].map((m) => m[1]), ['a-1', 'a-2', 'a-2-design', 'plan-x']);
  assert.match(coder, /write your handoff: `C:\/b\/data\/demo\/handoffs\/a-2\.md`/);
  assert.match(start('architect', { brief: parent }), /handoffs\/plan-x\.md/);
  assert.match(start('designer', { card }), /handoffs\/a-2-design\.md/);
  const reviewer = start('reviewer', { card });
  assert.doesNotMatch(reviewer, /handoff|H\/|x\.md|old\.md/);
  assert.match(reviewer, /- Free$/);
});

test('"My review is done" reaches the lead, keeps the ticket in place and never means merge', () => {
  const pr = pull(5, 'A-1 · One', { closes: [1] });
  const report = { headSha: pr.headSha, findings: [] };
  const fix = reviewedSignal(pr);
  const [card] = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr], sessions: [], reports: { 5: report }, fixes: { 5: fix } }).cards;
  assert.equal(card.column, 'review');
  const todo = reviewedInstructions({ project: { id: 'demo' }, card, fix });
  assert.deepEqual([todo.kind, todo.to, todo.after], ['reviewed', null, 'node team.mjs fix-sent demo 5']);
  assert.match(todo.message, /not a go to merge/);
  assert.throws(() => reviewedSignal({ ...pr, state: 'MERGED' }), /no longer open/);
  assert.equal(typeof fixInstructions, 'function');
});

test('opening a project says where it stands and what the last lead left', () => {
  const p = { id: 'k7qf', code: 'K7QF', name: 'X' };
  const steps = startSteps({ project: p, cards: [], briefs: [], plans: [] });
  const text = (lead) => openText({ project: p, steps, briefs: [], plans: [], lead, status: '', boardDir: 'C:/b' });
  assert.match(text(null), /\[now\] Describe[\s\S]+Start at the beginning/);
  assert.match(text('Ask about the name.'), /last lead\nAsk about the name\./);
});

test('the demo has a map without mistakes', () => {
  assert.deepEqual(parseMap(demoProject().github().map.text).problems, []);
});

test('a map can have a Withdrawn list; a number is there once in all three lists; a question may point to a withdrawn decision', () => {
  const head = '# Parts\n## One\n- place: middle\n';
  const map = parseMap(`${head}# Decisions\n- [0001](adr/0001-a.md) One: Twice? No. Never.\n# Withdrawn\n- 0003 One: Old? Yes. Ingetrokken op 2026-12-01: it no longer holds.\n# Open questions\n- One: Still? [0003]`);
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.withdrawn.map((d) => [d.id, d.q, d.parts]), [['0003', 'Old?', ['one']]]);
  assert.equal(map.withdrawn[0].raw, '- 0003 One: Old? Yes. Ingetrokken op 2026-12-01: it no longer holds.');
  assert.equal(map.decisions[0].raw, '- [0001](adr/0001-a.md) One: Twice? No. Never.');
  const twice = (a, b) => parseMap(`${head}${a}\n${b}`).problems.map((p) => p.text);
  assert.deepEqual(twice('# Decisions\n- 0001 One: A? B.', '# Withdrawn\n- 0001 One: A? B.'), ['Decision 0001 is there twice.']);
  assert.deepEqual(twice('# Proposed\n- 0001 One: A? B.', '# Withdrawn\n- 0001 One: A? B.'), ['Decision 0001 is there twice.']);
  assert.deepEqual(twice('# Withdrawn\n- 0001 One: A? B.', '# Withdrawn\n- 0001 One: C? D.'), ['Decision 0001 is there twice.']);
  assert.deepEqual(parseMap(`${head}# Withdrawn\nloose`).problems.map((p) => p.line), [5]);
  // A map without the heading reads as before.
  const plain = parseMap(`${head}# Decisions\n- 0001 One: A? B.`);
  assert.deepEqual([plain.problems, plain.withdrawn], [[], []]);
});

test('the Specs tab shows Withdrawn (n) folded, without buttons, and remembers it', () => {
  const text = '# Parts\n## One\n- place: middle\n# Decisions\n- 0001 One: Twice? No.\n# Withdrawn\n- 0003 One: Old? Yes. Ingetrokken op 2026-12-01: it no longer holds.\n- 0004 One: Older? Yes.';
  const html = page(text);
  assert.match(html, /<details class="rest m-withdrawn" data-fold-id="specs\/withdrawn"><summary>Withdrawn \(2\)<\/summary>[\s\S]*Ingetrokken op 2026-12-01: it no longer holds\./);
  assert.match(specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, { ...ui, folds: { 'specs/withdrawn': true } }), /data-fold-id="specs\/withdrawn" open>/);
  assert.doesNotMatch(page('# Parts\n## One\n- place: middle\n# Decisions\n- 0001 One: Twice? No.'), /Withdrawn \(/);
  // No buttons unless the page lends what they need.
  assert.doesNotMatch(html, /data-req/);
});

test('an open question with numbered answers has them as options, and a line it cannot read is reported with its number', () => {
  const head = '# Parts\n## One\n- place: middle\n# Open questions\n';
  const numbered = parseMap(`${head}- One: How long? [brief]\n  1. 30 days.\n  2) 14 days.\n    - the law asks it\n  - Or never.\n- One: Next?`);
  assert.deepEqual(numbered.problems, []);
  assert.deepEqual(numbered.questions[0].options.map((o) => [o.text, o.detail]), [['30 days.', ''], ['14 days.', 'the law asks it'], ['Or never.', '']]);
  assert.equal(numbered.questions[0].text, 'How long?');
  const lettered = parseMap(`${head}- One: How long?\n  a) 30 days.\n  b) 14 days.`);
  assert.deepEqual(lettered.problems.map((p) => p.line), [6, 7]);
  assert.match(lettered.problems[0].text, /not understood/);
});
