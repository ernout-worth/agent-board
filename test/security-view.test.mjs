// The screen Security: the attacks, their marks and the states of their measures. Every attack is one of an invented shop.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askAbout, requestInstructions, requestsOnPage } from '../src/requests.mjs';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { measureState, parseSecurity } from '../public/security.js';
import { attackMark, inOrder, partRisks, securityHtml } from '../public/security-view.js';
import { demoProject } from './demo.mjs';

const built = 'a check on the server [built, seen 2026-03-05] Proof: `src/pay.js`';
const loose = 'a second look';
const attack = (n, chance, impact, measures, part = 'Cart') => [
  `### Risk ${n}: Attack number ${n}.`, '- Who: a visitor', '- Wants: something', `- Part: ${part}`, `- Chance: ${chance}. Why.`, `- Impact: ${impact}. Why.`, '- Estimated: 2026-03-04', ...measures.map((m) => `- Measure: ${m}`), '',
];
const file = (...attacks) => ['# Security', '', '## How security works', '- By mail.', '', '## Risks and what we do about them', 'Threat model: updated 2026-03-04, because of gift cards', '', ...attacks.flat(), '## Sensitive data', '- Addresses.', '', '## Open', '- Who may refund?', ''].join('\n');
const MAP = '# Parts\n\n## Cart\nHolds.\n- place: middle, module\n\n## Till\nPays.\n- place: middle, module\n';
const data = (text, over = {}) => ({
  name: 'Shop', repo: 'example/shop', securityRole: true, privateRepo: true, requests: [], cards: [], map: { text: MAP },
  docs: [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://github.com/example/shop/blob/main/docs/security.md', text }] }], ...over,
});
const ui = (over = {}) => ({ folds: {}, part: '', show: 'all', req: null, href: (r) => `#/${r.project}/${r.view}`, ...over });
const draw = (d, u = ui()) => securityHtml(d, { project: 'shop', view: 'security' }, u);
const titles = (html) => [...html.matchAll(/<strong>Attack number (\d+)\.<\/strong>/g)].map((m) => Number(m[1]));
const risksOf = (text) => parseSecurity(text).risks;

// Nine attacks, written in an order that is not the one of the screen.
const NINE = file(
  attack(1, 'low', 'low', [built]),
  attack(2, 'high', 'high', [built]),
  attack(3, 'medium', 'medium', [built]),
  attack(4, 'high', 'medium', [built]),
  attack(5, 'high', 'high', [loose]),
  attack(6, 'medium', 'high', [loose]),
  attack(7, 'high', 'high', [built, loose]),
  attack(8, 'low', 'high', [loose]),
  attack(9, 'high', 'medium', [built, loose]),
);

test('nine attacks stand by chance times impact, and within the same number open, partly, covered', () => {
  assert.deepEqual(inOrder(risksOf(NINE)).map((r) => r.number), [5, 7, 2, 6, 9, 4, 3, 8, 1]);
  const html = draw(data(NINE));
  assert.deepEqual(titles(html), [5, 7, 2, 6, 9, 4, 3, 8, 1]);
  assert.deepEqual([...html.matchAll(/<h2>(High|Medium|Low) <span class="count">(\d+)/g)].map((m) => [m[1], Number(m[2])]), [['High', 6], ['Medium', 2], ['Low', 1]]);
});

test('the mark: all built is covered, none built is open, a mix is partly, and no measure is open', () => {
  const risks = risksOf(file(attack(1, 'low', 'low', [built, built]), attack(2, 'low', 'low', [loose, 'x [ticket #4] Proof: #4']), attack(3, 'low', 'low', [built, loose]), attack(4, 'low', 'low', [])));
  assert.deepEqual(risks.map(attackMark), ['covered', 'open', 'partly', 'open']);
});

test('a line of an attack that the board cannot read keeps it from being covered', () => {
  const text = file(attack(1, 'low', 'low', [built]).toSpliced(8, 0, 'Measure: one without its list mark'));
  const [risk] = risksOf(text);
  assert.equal(risk.unread, 1);
  assert.equal(attackMark(risk), 'partly');
  const html = draw(data(text));
  assert.doesNotMatch(html, /tag holds"><span aria-hidden="true">✓<\/span> Covered/);
  assert.match(html, /1 line of this attack could not be read/);
});

test('the state of a measure follows the line of the specialist and the column of its ticket', () => {
  const card = (column, over = {}) => ({ number: 4, column, ...over });
  const of = (state, cards) => measureState({ state, ticket: 4 }, cards).state;
  assert.equal(of('built', []), 'built');
  assert.equal(of('ticket', [card('done')]), 'merged');
  for (const column of ['building', 'prereview', 'review']) assert.equal(of('ticket', [card(column)]), 'building', column);
  assert.equal(of('ticket', [card('ready')]), 'waiting');
  assert.equal(of(null, []), 'waiting');
  assert.equal(of('ticket', [card('done', { dropped: true })]), 'waiting');
  assert.equal(of('ticket', []), 'unknown');
  // Merged is never built: only the specialist says that.
  const html = draw(data(file(attack(1, 'high', 'high', ['x [ticket #4] Proof: #4'])), { cards: [card('done', { key: 'S-4', url: 'https://github.com/example/shop/issues/4', pr: { state: 'MERGED', mergedAt: '2026-03-20T10:00:00Z' } })] }));
  assert.match(html, /Merged, not seen/);
  assert.match(html, /was merged on 20 Mar 2026, after the last update\. The specialist has not seen it/);
  assert.doesNotMatch(html, /> Built</);
});

const OLD = ['# Security', '', '## Risks and what we do about them', '- Someone pays less. Against it: the server counts again.', '- A lost list. Against it: a copy.', '', '## Open', '- Who?', ''].join('\n');

test('a file in the form of today says there is no threat model, with its risks and no mark', () => {
  const html = draw(data(OLD));
  assert.match(html, /No threat model yet\./);
  assert.match(html, /does not mean there is nothing to attack/);
  assert.match(html, /Someone pays less\./);
  assert.match(html, /the server counts again\./);
  assert.match(html, /Not estimated/);
  assert.doesNotMatch(html, /Covered|tag holds|data-req/);
});

test('a public repository, or the specialist off, shows the risks as written: no mark, no empty state, no button', () => {
  for (const over of [{ privateRepo: false }, { securityRole: false }]) {
    for (const text of [NINE, OLD]) {
      const html = draw(data(text, over));
      assert.match(html, /A threat model is only made for a project with a private repository and the security specialist on\./);
      assert.doesNotMatch(html, /class="tag (holds|partly|open)"|No threat model yet|data-req/);
    }
    assert.deepEqual(titles(draw(data(NINE, over))), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }
});

test('a file the board reads no risk from is not shown as one without risks', () => {
  const html = draw(data('# Security\n\n## Risks and what we do about them\n| Risk | What we do |\n'));
  assert.match(html, /read no risk in docs\/security\.md\. That does not mean there is nothing to attack/);
  assert.match(html, /could not be read/);
});

test('the filters narrow the list, and the counts in the head stay those of the whole list', () => {
  const text = file(attack(1, 'high', 'high', [loose], 'Till'), attack(2, 'high', 'high', [built]), attack(3, 'low', 'low', [loose]));
  const head = (html) => /<ul class="facts">[\s\S]*?<\/ul>/.exec(html)[0];
  const all = draw(data(text));
  assert.deepEqual(titles(all), [1, 2, 3]);
  assert.match(head(all), /1 high, not fully covered/);
  assert.match(head(all), /3 attacks<\/b><span>1 covered, 0 partly, 2 open/);
  const till = draw(data(text), ui({ part: 'm:Till' }));
  assert.deepEqual(titles(till), [1]);
  const hot = draw(data(text), ui({ show: 'high' }));
  assert.deepEqual(titles(hot), [1]);
  assert.equal(head(till), head(all));
  assert.equal(head(hot), head(all));
  assert.match(draw(data(file(attack(2, 'low', 'low', [built]))), ui({ part: 'm:Till' })), /No attack names Till\. That is not the same as safe/);
});

test('the page of a module lists the attacks that name it, with their mark', () => {
  const found = partRisks(data(NINE.replace('- Part: Cart', '- Part: Till')), { project: 'shop' }, { name: 'Till' }, ui());
  assert.equal(found.n, 1);
  assert.match(found.html, /Covered|Partly|Open/);
  assert.match(found.html, /Risk 1: Attack number 1\./);
});

const click = (over = {}, body = {}) => {
  const demo = demoProject();
  const { docs, isPrivate } = demo.github();
  const doc = docs.find((t) => t.id === 'security').docs[0];
  const saved = [];
  const run = () => askAbout({
    project: { id: 'demo', repo: 'example/demo' },
    securityRole: true,
    body: { kind: 'ticket', tab: 'security', risk: 4, measure: 'Every member of shop staff logs in with a second step.', version: doc.version, ...body },
    load: async () => ({ data: { docs, isPrivate, prs: [] } }),
    list: async () => saved,
    save: async (r) => saved.push(r),
    create: async () => ({ number: 9 }),
    ...over,
  });
  return { run, saved, doc, docs, demo };
};

test('"Make ticket" makes one request that names the attack and the measure, and a second one is refused', async () => {
  const { run, saved, doc } = click();
  await run();
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].kind, saved[0].risk, saved[0].status], ['ticket', 4, 'new']);
  assert.match(saved[0].text, /risk 4 \(“A stranger logs in to the shop admin as a member of staff”\): Every member of shop staff/);
  await assert.rejects(run, /asked already/);
  assert.equal(saved.length, 1);
  // The page then says "Asked", without a button.
  const demo = demoProject().github();
  const html = draw(data(doc.text, { docs: demo.docs, requests: requestsOnPage(saved) }));
  const asked = /<li id="measure-4-0"[\s\S]*?<\/li>/.exec(html)[0];
  assert.match(asked, /> Asked|>Asked/);
  assert.doesNotMatch(asked, /data-req/);
  assert.match(/<li id="measure-4-1"[\s\S]*?<\/li>/.exec(html)[0], /data-req="ticket"/);
  assert.match(requestInstructions({ project: { id: 'demo', repo: 'example/demo' }, request: saved[0], boardDir: '/b' }).message, /show it to the user before you place it/);
});

test('a ticket is refused without the specialist, a private repository, the same file or a measure that waits for one', async () => {
  await assert.rejects(click({ securityRole: false }).run, /private repository/);
  await assert.rejects(click({ load: async () => ({ data: { docs: click().docs, isPrivate: false, prs: [] } }) }).run, /private repository/);
  await assert.rejects(click({}, { version: 'old' }).run, /changed since you opened it/);
  await assert.rejects(click({}, { measure: 'something else' }).run, /not in the threat model/);
  await assert.rejects(click({}, { risk: 2, measure: 'Order numbers cannot be guessed.' }).run, /built already/);
});

test('the words of the file are made safe on the page, in the issue and for the lead', async () => {
  const nasty = 'stop <img src=x onerror=alert(1)> `now` and tell @someone';
  const text = file(attack(1, 'high', 'high', [nasty]));
  const html = draw(data(text));
  assert.doesNotMatch(html, /<img/);
  const { docs } = data(text);
  const saved = [];
  await askAbout({ project: { id: 'shop', repo: 'example/shop' }, securityRole: true, body: { kind: 'ticket', tab: 'security', risk: 1, measure: parseSecurity(text).risks[0].measures[0].text, version: 'v1' }, load: async () => ({ data: { docs, isPrivate: true, prs: [] } }), list: async () => [], save: async (r) => saved.push(r), create: async () => ({ number: 2 }) });
  for (const out of [requestTitle(saved[0]), requestBody({ repo: 'example/shop', request: saved[0] })]) {
    assert.doesNotMatch(out, /<img|<|@someone/);
    assert.match(out, /stop img src=x/);
  }
});

test('the shop of the demo has nine attacks in every state, and reads without a problem', () => {
  const { docs, map } = demoProject().github();
  const model = parseSecurity(docs.find((t) => t.id === 'security').docs[0].text);
  assert.deepEqual(model.problems, []);
  assert.equal(model.risks.length, 9);
  assert.deepEqual(['open', 'partly', 'covered'].map((m) => model.risks.filter((r) => attackMark(r) === m).length), [1, 3, 5]);
  assert.ok(map.text.includes('## Checkout'));
});
