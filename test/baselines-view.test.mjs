// The block "Compared with the baselines" on Security. Every item and gap is one of an invented shop.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changedSince, changedThatDay } from '../public/baseline-row.js';
import { securityHtml } from '../public/security-view.js';
import { buildBoard } from '../src/board.mjs';
import { readFiles } from '../src/project.mjs';
import { fakeGitHub } from './fake-gh.mjs';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const item = (code, name, said, url = `https://example.test/${code}`) => `- ${code} [${name}](${url}): ${said}`;
const comparison = ({ compared = 'Compared: 2026-03-10, by the security specialist.', items, gaps = [], more = [] } = {}) => [
  '# Security baselines', '', compared, '',
  '## [Invented Web List](https://example.test/web), edition 2025', ...(items ?? [
    item('A1', 'Access', 'covered. Risk 1'),
    item('A2', 'Settings', 'partly. Decision 1'),
    item('A3', 'Sign-in', 'gap. Risk 2'),
    item('A4', 'Logging', 'gap'),
    item('A5', 'Fetching', 'does not apply. It fetches nothing.'),
    item('A6', 'Supply', 'not looked at'),
    item('A7', 'Stock', 'not looked at'),
    item('A8', 'Limits', 'gap. Ticket #7'),
  ]), '',
  '## [Invented Model List](https://example.test/model), edition 2026', 'Not compared: the shop works with no model.', '', ...more,
  '## Gaps', ...gaps, '',
].join('\n');
const GAPS = [
  '- Staff sign in with a password only. Items: A3. Follow-up: Risk 2',
  '- Nothing limits how often someone tries. Items: A8. Follow-up: ticket #7',
  '- Nobody is warned. Items: A4. Follow-up: no risk yet',
];
const RISKS = ['# Security', '', '## Risks and what we do about them', 'Threat model: updated 2026-03-04, because of gift cards', '',
  ...[1, 2].flatMap((n) => [`### Risk ${n}: Attack number ${n}.`, '- Who: a visitor', '- Wants: something', '- Part: Whole product', '- Chance: high. Why.', '- Impact: high. Why.', '- Estimated: 2026-03-04', '- Measure: a check', ''])].join('\n');
const doc = (text) => ({ name: 'security-baselines.md', path: 'docs/security-baselines.md', version: 'b1', url: 'https://github.com/example/shop/blob/main/docs/security-baselines.md', text });
const card = (number, more = {}) => ({ number, key: `S-${number}`, name: `Ticket ${number}`, url: `https://github.com/example/shop/issues/${number}`, column: 'ready', pr: null, otherPrs: [], ...more });
const data = (text, over = {}) => ({
  name: 'Shop', repo: 'example/shop', securityRole: true, privateRepo: true, requests: [], cards: [card(7)], map: null,
  docs: [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://github.com/example/shop/blob/main/docs/security.md', text: RISKS }] }],
  baselines: text === null ? null : doc(text), ...over,
});
const draw = (d) => securityHtml(d, { project: 'shop', view: 'security' }, { folds: {}, part: '', show: 'all', req: null, now: Date.parse('2026-03-20T12:00:00'), href: (r) => `#/${r.project}/${r.view}` });
/** The block alone, without the list of attacks and the row of counts. */
const block = (d) => /<section class="baselines"[\s\S]*<\/section>/.exec(draw(d))?.[0] ?? '';
const fact = (d) => /<li[^>]*><b>[^<]*<\/b><span>[^\n]*?security-baselines[^\n]*?<\/li>/.exec(draw(d))?.[0] ?? '';
/** The counts in words of the first row in this markup, and of what stands after it. */
const countsIn = (html) => [...html.matchAll(/<span(?: class="open")?><span aria-hidden="true"><i class="q \w+">\??<\/i><\/span>([^<]*)<\/span>/g)].map((m) => m[1]);
const gapsOf = (html) => [...(/<ul class="gaps">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '').matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);

test('the gaps stand under the baselines, each with the items that ask for it and its risk, ticket or "No risk yet"', () => {
  const html = block(data(comparison({ gaps: GAPS })));
  assert.ok(html.indexOf('class="b-list"') > 0 && html.indexOf('class="b-list"') < html.indexOf('Where the gaps are'));
  const [signIn, limits, warned, ...more] = gapsOf(html);
  assert.equal(more.length, 0);
  assert.match(signIn, /Staff sign in with a password only\./);
  assert.match(signIn, /Asked by <a href="https:\/\/example\.test\/A3"[^>]*>A3 Sign-in<\/a>/);
  assert.match(signIn, /data-open-attack="risk-2">Risk 2<\/button> Attack number 2\. <span class="muted">1 measure, none started, no ticket yet\.<\/span>/);
  assert.doesNotMatch(signIn, /No risk yet/);
  assert.match(signIn, /Needs a ticket/);
  assert.match(limits, /No risk yet/);
  assert.match(limits, />S-7<\/a> Ticket 7 <span class="muted">Not started\./);
  assert.doesNotMatch(limits, /Needs a ticket/);
  assert.match(warned, /No risk yet/);
  assert.match(warned, /Needs a ticket/);
  // The attack the gap points at is on the screen under that id.
  assert.match(draw(data(comparison({ gaps: GAPS }))), /<summary id="risk-2">/);
});

test('an item that is a gap without a line under "Gaps" is a gap all the same', () => {
  const d = data(comparison({ gaps: GAPS.slice(0, 2) }));
  assert.equal(gapsOf(block(d)).length, 3);
  assert.match(gapsOf(block(d))[2], /No line under “Gaps” says what is missing\.[\s\S]*A4 Logging/);
  assert.match(fact(d), /<b>3 gaps, 2 not looked at<\/b>/);
});

test('a ticket of a gap that was dropped or is not on the board is never shown as on its way', () => {
  const gaps = gapsOf(block(data(comparison({ gaps: GAPS }), { cards: [card(7, { dropped: true, column: 'done' })] })));
  assert.match(gaps[1], /Dropped, so nothing is being built\./);
  assert.match(gapsOf(block(data(comparison({ gaps: GAPS }), { cards: [] })))[1], /#7 <span class="muted">Not on the board\./);
});

test('per list the counts per outcome are right, "Not looked at" is counted and shown, and a list that is not used says why', () => {
  const d = data(comparison({ gaps: GAPS }));
  const html = block(d);
  assert.deepEqual(countsIn(html), ['3 gaps', '1 partly', '2 not looked at', '1 covered', '1 does not apply']);
  assert.equal([...html.matchAll(/<li><span class="tag later">Not looked at<\/span><span><a /g)].length, 2);
  assert.match(html, /<strong><a[^>]*>Invented Model List<\/a><\/strong> <span class="muted">edition 2026<\/span> <span class="tag later">Not used<\/span><\/p><p>the shop works with no model\./);
  assert.match(fact(d), /<b>3 gaps, 2 not looked at<\/b><span>against 1 baseline, compared on 10 Mar 2026\./);
  assert.match(html, /Compared on 10 Mar 2026<\/span>/);
  assert.match(html, /By the security specialist · <a href="https:\/\/github\.com\/example\/shop\/blob\/main\/docs\/security-baselines\.md"/);
});

test('"changes since" counts only tickets marked sensitive that were merged after the date, and is left out when there are none', () => {
  const merged = (mergedAt) => ({ state: 'MERGED', mergedAt, url: 'https://github.com/example/shop/pull/1' });
  const cards = [
    card(1, { sensitive: true, pr: merged('2026-03-11T09:00:00Z') }),
    card(2, { sensitive: true, pr: merged('2026-03-10T12:00:00Z') }), // the day itself is not after it
    card(3, { sensitive: false, pr: merged('2026-03-20T09:00:00Z') }),
    card(4, { sensitive: true, pr: { state: 'OPEN' } }),
    card(5, { sensitive: true, pr: { state: 'OPEN' }, otherPrs: [merged('2026-03-12T09:00:00Z')] }),
    card(6, { sensitive: true, pr: merged('2026-03-01T09:00:00Z') }),
  ];
  assert.deepEqual(changedSince(cards, '2026-03-10').map((c) => c.number), [1, 5]);
  const html = block(data(comparison({ gaps: GAPS }), { cards }));
  assert.match(html, /2 sensitive changes since[\s\S]*>S-1<\/a> and <a[^>]*>S-5<\/a> are marked sensitive and were merged after 10 Mar 2026\. The comparison does not cover them\./);
  assert.doesNotMatch(block(data(comparison({ gaps: GAPS }), { cards: [cards[2], cards[5]] })), /class="since"/);
});

test('a sensitive change merged on the day of the comparison is named apart: it may or may not be in it', () => {
  const merged = (mergedAt) => ({ state: 'MERGED', mergedAt });
  const cards = [
    card(1, { sensitive: true, pr: merged('2026-03-10T12:00:00Z') }),
    card(2, { sensitive: false, pr: merged('2026-03-10T12:00:00Z') }),
    // One merge that day and one later: the later one says it, once.
    card(3, { sensitive: true, pr: merged('2026-03-10T12:00:00Z'), otherPrs: [merged('2026-03-12T12:00:00Z')] }),
    card(4, { sensitive: true, pr: merged('2026-03-09T12:00:00Z') }),
  ];
  assert.deepEqual(changedThatDay(cards, '2026-03-10').map((c) => c.number), [1]);
  const html = block(data(comparison({ gaps: GAPS }), { cards }));
  assert.match(html, /1 sensitive change that day<\/span><span><a[^>]*>S-1<\/a> is marked sensitive and was merged on 10 Mar 2026, the day of the comparison itself\. It may or may not be in the comparison\./);
  assert.match(html, /1 sensitive change since[\s\S]*>S-3<\/a>/);
  // With nothing later, that day is still said.
  assert.match(block(data(comparison({ gaps: GAPS }), { cards: [cards[0]] })), /sensitive change that day/);
});

test('the day of a merge is the day where the board runs, not the one of UTC', (t) => {
  const before = process.env.TZ;
  process.env.TZ = 'Europe/Amsterdam';
  t.after(() => (before === undefined ? delete process.env.TZ : (process.env.TZ = before)));
  // 23:30 in UTC on the day of the comparison is half past midnight on the next day in the Netherlands.
  const cards = [card(1, { sensitive: true, pr: { state: 'MERGED', mergedAt: '2026-03-10T23:30:00Z' } })];
  assert.deepEqual(changedSince(cards, '2026-03-10').map((c) => c.number), [1]);
  assert.deepEqual(changedThatDay(cards, '2026-03-10'), []);
});

test('the board keeps the day a second pull request of a ticket was merged', () => {
  const pull = (number, more) => ({ number, title: `S-1 · Try ${number}`, url: 'u', body: '', branch: `b${number}`, headSha: 'a', closes: [1], checks: [], state: 'MERGED', mergedAt: '2026-03-12T09:00:00Z', updatedAt: '2026-03-12T09:00:00Z', ...more });
  const [c] = buildBoard({ repo: 'example/shop', issues: [{ number: 1, title: 'S-1 · One', url: 'u', state: 'OPEN', body: '**Sensitive:** yes', labels: [], subIssues: [] }], prs: [pull(2), pull(3, { state: 'OPEN', mergedAt: null })], sessions: [], reports: {} }).cards;
  assert.deepEqual(changedSince([c], '2026-03-10').map((x) => x.number), [1]);
});

test('no file gives "Not compared yet" and no mark that says covered', () => {
  const d = data(null);
  assert.match(block(d), /Not compared yet\.[\s\S]*does not mean all is fine/);
  assert.doesNotMatch(block(d), /class="tag|✓|Covered/);
  assert.match(fact(d), /<li class="unknown"><b>Not compared<\/b><span>Not compared with a baseline\./);
});

test('a project without the specialist, or with a public repository, gives no block and no line about it', () => {
  for (const over of [{ securityRole: false }, { privateRepo: false }]) {
    const html = draw(data(comparison({ gaps: GAPS }), over));
    assert.ok(html.includes('Attack number 1'));
    assert.doesNotMatch(html, /baselines/i);
    // Also not when docs/security.md cannot be read.
    const unread = data(comparison({ gaps: GAPS }), { ...over, docs: [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://example.test/s', text: null }] }] });
    assert.doesNotMatch(draw(unread), /baselines/i);
  }
});

test('the block and its count also stand without a threat model, and the block when docs/security.md cannot be read', () => {
  const risks = (text) => ({ docs: [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://example.test/s', text }] }] });
  const old = data(comparison({ gaps: GAPS }), risks('# Security\n\n## Risks and what we do about them\n- Someone guesses. Against it: a wait.\n'));
  assert.match(draw(old), /No threat model yet/);
  assert.match(fact(old), /3 gaps/);
  assert.equal(gapsOf(block(old)).length, 3);
  const unread = data(comparison({ gaps: GAPS }), risks(null));
  assert.equal(gapsOf(block(unread)).length, 3);
  assert.doesNotMatch(block(unread), /not in docs\/security\.md|could not be read/);
});

test('lines the board does not understand are counted, with a link to the file, and what was read is shown', () => {
  const d = data(comparison({ gaps: [...GAPS, 'a gap without its list mark'], items: [item('A1', 'Access', 'covered'), item('A2', 'Settings', 'covered and gap'), '- nonsense', item('A3', 'Sign-in', 'gap'), item('A4', 'x', 'gap'), item('A8', 'y', 'gap')] }));
  const html = block(d);
  assert.match(html, /<strong>3 lines of the comparison could not be read\.<\/strong>[\s\S]*docs\/security-baselines\.md"[^>]*>Open the file/);
  assert.deepEqual(countsIn(html), ['3 gaps', '1 not known', '1 covered']);
  assert.match(fact(d), /1 item without a readable outcome\. 3 lines of the comparison could not be read\./);
});

test('a file that is too large, has no date or has nothing looked at is never shown as compared without gaps', () => {
  const large = data('', { baselines: doc(null) });
  assert.match(block(large), /could not be read/);
  assert.match(fact(large), /Baselines not read/);
  assert.doesNotMatch(block(large), /Not compared yet/);
  for (const text of [comparison({ compared: '', items: [item('A1', 'Access', 'covered')] }), comparison({ items: [item('A1', 'Access', 'not looked at')] })]) {
    assert.match(block(data(text)), /Not compared yet/);
    assert.match(fact(data(text)), /<b>Not compared<\/b>/);
    assert.doesNotMatch(draw(data(text)), /0 gaps|names no gap/);
  }
  // Gaps written down stay in sight, also without a date.
  const undated = data(comparison({ compared: '', gaps: GAPS }));
  assert.equal(gapsOf(block(undated)).length, 3);
  assert.match(fact(undated), /3 gaps.*the file does not say when it was compared/);
});

test('names and links from the file are made safe: no HTML, and only an https address opens', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = block(data(comparison({
    compared: `Compared: 2026-03-10, by ${bad}.`,
    items: [item('A1', `${bad}"q`, 'covered', 'http://example.test/plain'), item('A2', 'Ok', `does not apply. ${bad} [here](javascript:alert)`), item('A3', 'Quote', 'gap', 'https://example.test/a"onmouseover="x')],
    gaps: [`- ${bad} [click](javascript:alert) Items: A3. Follow-up: no risk yet`],
    more: [`## [${bad}](http://example.test/list), edition 1`, `Not compared: ${bad}`, ''],
  })));
  assert.doesNotMatch(html, /<img|href="(?!https:\/\/)|"onmouseover="|javascript:/);
  assert.match(html, /&lt;img/);
});

test('GitHub: the comparison and docs/conventions.md are read with the documents, in one question, and give no tab', async (t) => {
  const fake = await fakeGitHub();
  const old = process.env.PATH;
  process.env.PATH = fake.path;
  t.after(async () => {
    process.env.PATH = old;
    await removeTempDir(fake.bin);
  });
  const repo = { repo: 'o/r', account: 'invented' };
  assert.equal((await readFiles(repo)).baselines, null);
  const calls = (await fake.counted()).length;
  await fake.set({ baselines: comparison(), conventions: '# How we work' });
  const got = await readFiles(repo);
  assert.equal(got.conventions, '# How we work');
  const asked = (await fake.counted()).map((c) => c.a.join(' ')).filter((c) => c.includes('security-baselines.md') || c.includes('conventions.md'));
  assert.equal(asked.length, 2); // one for each of the two readings
  assert.ok(asked.every((q) => q.includes('HEAD:docs/security-baselines.md') && q.includes('HEAD:docs/conventions.md') && q.includes('HEAD:docs/adr')));
  assert.equal((await fake.counted()).length, calls * 2);
  assert.equal(got.baselines.text, comparison());
  assert.equal(got.baselines.url, 'https://github.com/o/r/blob/main/docs/security-baselines.md');
  assert.deepEqual(got.docs, []);
});

test('the server sends the comparison to the page: the shop has one, the second project none', async (t) => {
  const { port, server } = await startServer({ args: ['server.mjs', '--demo'], cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, AGENT_BOARD_DEMO_STILL: '1' } });
  t.after(() => server.kill());
  const of = async (id) => (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json();
  const shop = block(await of('demo'));
  assert.equal(gapsOf(shop).length, 5);
  assert.match(gapsOf(shop)[4], /For the organisation, not for the software/);
  assert.match(shop, /1 sensitive change since/);
  assert.deepEqual(countsIn(shop).slice(0, 4), ['2 gaps', '3 partly', '1 waits for your answer', '4 covered']);
  assert.match(shop, /168 items/);
  assert.match(shop, /Replaced editions <span class="count">1<[\s\S]*No longer used <span class="count">1</);
  assert.match(shop, /Parcel Safety List[^\n]*?Not compared yet/);
  for (const outcome of ['Covered', 'Partly covered', 'Gap', 'Does not apply', 'Not looked at', 'Arranged elsewhere']) assert.ok(shop.includes(`${outcome}</span><span><a `), outcome);
  assert.match(shop, /Not used/);
  assert.doesNotMatch(shop, /could not be read/);
  assert.match(block(await of('greenhouse')), /Not compared yet/);
});

test('the row of counts gives no number of gaps when none was read and a part of the file was not', () => {
  const unread = data(comparison({ items: [item('A2', 'Settings', 'partly')], gaps: ['- Something is missing. Items: A2.'] }));
  assert.match(fact(unread), /<li class="unknown"><b>No gap read<\/b>/);
  const unknown = data(comparison({ items: [item('A1', 'Access', 'covered'), item('A2', 'Settings', 'maybe')] }));
  assert.match(fact(unknown), /<b>No gap read<\/b>/);
  assert.match(fact(data(comparison({ items: [item('A1', 'Access', 'covered')] }))), /<b>0 gaps<\/b>/);
});

test('the bold line says what was not looked at, and never "0 gaps" beside it', () => {
  const unlooked = Array.from({ length: 40 }, (_, i) => item(`B${i}`, 'Later', 'not looked at'));
  const d = data(comparison({ items: [item('A1', 'Access', 'covered'), ...unlooked] }));
  assert.match(fact(d), /<li class="unknown"><b>No gap found, 40 not looked at<\/b>/);
  const part = data(comparison({ items: [item('A1', 'Access', 'covered'), item('A2', 'Settings', 'maybe'), item('B1', 'Later', 'not looked at')] }));
  assert.match(fact(part), /<b>No gap read, 1 not looked at<\/b>/);
});

test('a gap is only marked partly covered when every item it names is in the file and is partly covered', () => {
  const of = (items) => gapsOf(block(data(comparison({ items: [item('A2', 'Settings', 'partly')], gaps: [`- Something. Items: ${items}. Follow-up: no risk yet`] }))))[0];
  assert.match(of('A2'), /Partly covered/);
  assert.match(of('A2, A99'), /class="tag open"/);
  assert.match(of('A2, A99'), /A99 \(not an item in this file\)/);
});

test('a "#" number after a risk is a ticket, not one more risk', () => {
  const html = block(data(comparison({ items: [item('A1', 'Access', 'covered. Risks 1 and 2, #7')] })));
  assert.match(html, /data-open-attack="risk-1">Risks 1<\/button> and <button[^>]*data-open-attack="risk-2">2<\/button>, <a href="[^"]*issues\/7"[^>]*>S-7<\/a>/);
});

test('a gap says what is built against its risk', () => {
  const risks = RISKS.replace('- Measure: a check', '- Measure: a check [built, seen 2026-03-04]\n- Measure: a second look');
  const d = data(comparison({ gaps: ['- Staff. Items: A3. Follow-up: Risk 1'] }), { docs: [{ id: 'security', docs: [{ name: 'security.md', path: 'docs/security.md', version: 'v1', url: 'https://example.test/s', text: risks }] }] });
  assert.match(gapsOf(block(d))[0], /1 of 2 measures built, 1 without a ticket\./);
});
