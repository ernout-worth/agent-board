// The screen Security: the attacks, their marks and the states of their measures. Every attack is one of an invented shop.
import assert from 'node:assert/strict';
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { specsHtml } from '../public/specs.js';
import { startInstructions } from '../src/team.mjs';
import { startServer } from './free-port.mjs';
import { askAbout, requestInstructions, requestsOnPage } from '../src/requests.mjs';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { measureState, parseSecurity } from '../public/security.js';
import { attackMark, inOrder, partRisks, securityHtml } from '../public/security-view.js';
import { demoProject } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const settings = (await import('../team/settings.json', { with: { type: 'json' } })).default;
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
  const card = (column, over = {}) => ({ number: 4, column, ...(column === 'done' && { pr: { state: 'MERGED' } }), ...over });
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

/* ---------- never safer than what is known ---------- */
const firstCount = (html) => /<ul class="facts">\s*<li[^>]*>([\s\S]*?)<\/li>/.exec(html)[1];

test('an attack nobody could rate is named with the first count and kept by the filter', () => {
  const unreadable = file(attack(1, 'very high', 'high', [loose]), attack(2, 'low', 'low', [built]));
  const old = file(attack(2, 'low', 'low', [built])).replace('## Sensitive data', '- Someone pays less. Against it: the server counts again.\n\n## Sensitive data');
  for (const text of [unreadable, old]) {
    const html = draw(data(text), ui({ show: 'high' }));
    assert.match(firstCount(html), /1 not estimated, may be high/);
    assert.doesNotMatch(firstCount(html), /0 high/);
    assert.match(html, /<h2>Not estimated <span class="count">1</);
    assert.match(html, /High, not fully covered <span class="count">1</);
    assert.match(html, /1 is not estimated and kept here, because it may be high/);
  }
  const both = draw(data(file(attack(1, 'huge', 'high', [loose]), attack(2, 'high', 'high', [loose]))));
  assert.match(firstCount(both), /1 high, not fully covered[\s\S]*1 not estimated, so it may be high/);
});

test('two levels that differ are no estimate, never the lower one', () => {
  const [risk] = risksOf(file(attack(1, 'low', 'high', [loose]).toSpliced(6, 0, '- Chance: high. Why.')));
  assert.equal(risk.chance, null);
  assert.equal(risk.impact.level, 'high');
});

test('a line that fell out of its attack still keeps that attack, and only that one, from being covered', () => {
  const one = attack(1, 'low', 'low', [built]).slice(0, -1);
  const two = attack(2, 'low', 'low', [built]);
  const marks = (text) => risksOf(text).filter((r) => r.number !== null && r.against === null).map((r) => [r.number, attackMark(r), r.unread > 0]);
  for (const after of [
    ['- Also the till. Against it: a lock.', '- Measure: not built yet'],
    ['#### Still to do', '- Measure: not built yet'],
    ['| Measure | not built yet |'],
  ]) assert.deepEqual(marks(file(one, after, [''], two)), [[1, 'partly', true], [2, 'covered', false]], after[0]);
  // Under a heading that is none of the four parts nothing is read, also not the next risk.
  assert.deepEqual(marks(file(one, ['## Still to do', '- Measure: not built yet', ''], two)), [[1, 'partly', true]]);
  assert.equal(attackMark(risksOf(file(attack(1, 'huge', 'low', [built])))[0]), 'partly');
  // The risks as the last part of the file: mistakes of the first are not counted at the last one.
  const last = ['# S', '', '## Risks and what we do about them', ...attack(1, 'low', 'low', [built]).toSpliced(7, 0, 'Loose one', 'Loose two'), ...two].join('\n');
  assert.deepEqual(marks(last), [[1, 'partly', true], [2, 'covered', false]]);
  // A part that is not on the map was read all the same.
  assert.equal(parseSecurity(file(attack(1, 'low', 'low', [built], 'Attic')), { parts: ['Cart'] }).risks[0].unread, 0);
});

test('a state that is written and not understood is "Not known": no button, and no ticket', async () => {
  const written = ['x [built]', 'x [done]', 'x [ticket 4]', 'x [built, seen 2026-03-05] [ticket #4]', 'x [built, seen 2026-03-05', 'x (built)', 'x built, seen 2026-03-05', 'x - `[ticket #4]`', 'x [done](https://example.com)', 'x\n[built, seen 2026-03-05]', 'x\n  - [built, seen 2026-03-05]'];
  for (const measure of written) {
    const text = file(attack(1, 'high', 'high', [measure]));
    const html = draw(data(text));
    assert.match(html, /Not known/, measure);
    assert.match(html, /The board could not read its state\./, measure);
    assert.doesNotMatch(html, /data-req|Not started|No ticket yet/, measure);
    const { docs } = data(text);
    const body = { kind: 'ticket', tab: 'security', risk: 1, measure: parseSecurity(text).risks[0].measures[0].text, version: 'v1' };
    await assert.rejects(click({ load: async () => ({ data: { docs, isPrivate: true, prs: [] } }) }, body).run, /could not read the state/, measure);
  }
  // Words that are no state stay a measure without a ticket.
  for (const measure of ['a test that tries what was built', 'see [the docs](https://example.com)']) assert.ok(!risksOf(file(attack(1, 'low', 'low', [measure])))[0].measures[0].odd, measure);
});

test('a ticket closed without a merge is never "Merged, not seen"', () => {
  for (const pr of [null, { state: 'CLOSED' }]) {
    const cards = [{ number: 4, column: 'done', key: 'S-4', pr }];
    assert.equal(measureState({ state: 'ticket', ticket: 4 }, cards).state, 'closed');
    const html = draw(data(file(attack(1, 'high', 'high', ['x [ticket #4] Proof: #4'])), { cards }));
    assert.match(html, /Closed, not seen/);
    assert.match(html, /1 closed without a merge, not seen/);
    assert.doesNotMatch(html, /Merged, not seen|merged and not seen/);
  }
});

test('the proof of a measure shows also before it is built, and one that only names the ticket does not', () => {
  const html = draw(data(file(attack(1, 'high', 'high', ['a lock Proof: ADR-5 and more', 'a key [ticket #3] Proof: file z', 'a bolt [ticket #4] Proof: #4'])), { cards: [{ number: 3, column: 'ready' }, { number: 4, column: 'ready' }] }));
  assert.match(html, /To be proven by: ADR-5 and more/);
  assert.match(html, /To be proven by: file z/);
  assert.equal(html.match(/To be proven by/g).length, 2);
});

test('"Asked" names the issue that holds the request', () => {
  const measure = 'a second look';
  const requests = [{ n: 1, kind: 'ticket', risk: 1, measure, state: 'new', issue: { number: 600, url: 'https://github.com/example/shop/issues/600' } }];
  const html = draw(data(file(attack(1, 'high', 'high', [measure, 'another'])), { requests }));
  assert.match(html, /<a href="https:\/\/github\.com\/example\/shop\/issues\/600"[^>]*>Issue #600<\/a> holds your request\./);
  assert.match(html, /Your request itself becomes an issue in the private repository at once\./);
});

/* ---------- connected to the page, the server and the lead ---------- */
test('HTML in the words of an attack is text on the page', () => {
  const bad = '<img src=x>';
  const text = file([`### Risk 1: A ${bad}.`, `- Who: B ${bad}`, `- Wants: C ${bad}`, `- Part: D ${bad}`, `- Chance: high. E ${bad}`, `- Impact: high. F ${bad}`, '- Estimated: 2026-03-04', `- Measure: G [built, seen 2026-03-05] Proof: H ${bad}`, `- Measure: I ${bad}`, '']);
  const html = draw(data(text));
  assert.doesNotMatch(html, /<img/);
  for (const letter of 'ABCDEFHI') assert.ok(html.includes(`${letter} &lt;img`), letter);
});

test('the block "Risks" is on the page of a module', () => {
  const map = '# Parts\n\n## Cart\nHolds.\n- place: middle, module\n';
  const d = { ...data(file(attack(1, 'high', 'high', [loose]))), id: 'shop', map: { text: map, base: null }, epics: [], chats: [], choices: [], briefs: [] };
  const lent = { ...ui(), ic: () => '', say: (t) => t, ago: () => 'now', requests: [] };
  const html = specsHtml(d, { project: 'shop', view: 'specs' }, 'cart', lent);
  assert.match(html, /id="page-risks"[\s\S]*Risk 1: Attack number 1\./);
  assert.match(html, /data-goto="page-risks"/);
});

test('no role is started for a ticket, and the lead and the issue get its own words', () => {
  const request = { n: 3, kind: 'ticket', tab: 'security', path: 'docs/security.md', title: 'Risk 1: a lock', text: 'Write a ticket for this measure.', risk: 1, measure: 'a lock', status: 'new' };
  assert.throws(() => startInstructions({ role: 'architect', project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/x' }, target: {}, request, settings, boardDir: '/b' }), /No role is started for it/);
  assert.match(requestBody({ repo: 'example/demo', request }), /make a ticket for a measure in the threat model[\s\S]*Write a ticket for this measure\.[\s\S]*Threat model: \[`docs\/security\.md`\]/);
  assert.match(requestInstructions({ project: { id: 'demo', repo: 'example/demo' }, request, boardDir: '/b' }).message, /This is not the go to place it/);
});

test('a click on Make ticket reaches the server, which makes the request', async () => {
  const copy = await mkdtemp(join(tmpdir(), 'agent-board-security-'));
  try {
    const here = fileURLToPath(new URL('..', import.meta.url));
    for (const f of ['server.mjs', 'package.json', 'src', 'public', join('test', 'demo.mjs'), join('test', 'demo-releases.mjs'), join('test', 'demo-prototype.mjs'), join('test', 'demo-team.mjs'), join('team', 'settings.json')]) await cp(join(here, f), join(copy, f), { recursive: true });
    const { port, server } = await startServer({ args: ['server.mjs', '--demo'], cwd: copy, env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1' } });
    const base = `http://127.0.0.1:${port}`;
    const get = async () => (await fetch(`${base}/api/projects/demo`)).json();
    const doc = (await get()).docs.find((t) => t.id === 'security').docs[0];
    const measure = parseSecurity(doc.text).risks.find((r) => r.number === 4).measures[0].text;
    const res = await fetch(`${base}/api/projects/demo/requests`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'ticket', tab: 'security', risk: 4, measure, version: doc.version }) });
    assert.equal(res.status, 200, await res.text());
    assert.deepEqual((await get()).requests.filter((r) => r.kind === 'ticket').map((r) => [r.risk, r.issue.number > 0]), [[4, true]]);
    server.kill();
  } finally {
    await removeTempDir(copy);
  }
});

test('the button sends the attack and the measure, and the filter keeps what was chosen', async () => {
  const listeners = {};
  const focused = [];
  const at = (id) => ({ addEventListener() {}, focus: () => focused.push(id) });
  const view = { addEventListener: (type, f) => (listeners[type] ??= []).push(f), querySelectorAll: () => [], querySelector: () => null };
  globalThis.document = { getElementById: (id) => (id === 'view' ? view : at(id)), addEventListener() {}, activeElement: null };
  globalThis.addEventListener = () => {};
  globalThis.location = { hash: '#/shop/security' };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const { drawDocs } = await import('../public/docs-tab.js');
  await import('../public/request-tab.js');
  const { state } = await import('../public/shared.js');
  state.projects = [{ id: 'shop' }];
  state.data = { ...data(NINE), id: 'shop' };
  const press = async (selector, button) => {
    listeners.click.forEach((f) => f({ target: { closest: (s) => (s === selector ? button : null) } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: true, json: async () => ({ message: 'Asked for.' }) });
  try {
    await press('[data-req]', { dataset: { req: 'ticket', tab: 'security', risk: '4', measure: 'a lock', version: 'v1', focus: 'measure-4-0' } });
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(sent, [['/api/projects/shop/requests', { kind: 'ticket', tab: 'security', risk: 4, measure: 'a lock', version: 'v1', text: '' }]]);
  assert.equal(focused.at(-1), 'measure-4-0');
  await press('[data-security-show]', { id: 'show-risks-high', dataset: { securityShow: 'high' }, hasAttribute: () => false });
  assert.match(drawDocs(state.data, { project: 'shop', view: 'security' }), /data-security-show="high" aria-pressed="true"/);
  assert.equal(focused.at(-1), 'show-risks-high');
});
