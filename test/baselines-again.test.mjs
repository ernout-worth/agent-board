import assert from 'node:assert/strict';
import { test } from 'node:test';
import './no-github.mjs';
import { againOf, dueOf, localDay, termDue } from '../public/baselines-again.js';
import { parseBaselines } from '../public/baselines.js';
import { baselinesFact, baselinesHtml, baselinesOf } from '../public/baselines-view.js';
import { waitingOf } from '../public/decision.js';
import { countOf } from '../public/overview.js';
import { requestsOnItems } from '../public/request.js';
import { changesOf, summaryOf, trendsOf, versionOf } from '../src/baseline-history.mjs';

const line = (code, rest) => `- ${code} [Item ${code}](https://example.test/${code}): ${rest}`;
const read = (...items) => parseBaselines(['Compared: 2026-08-28, by the security specialist.', '', '## [List](https://example.test/list), version 1.3', '', ...items].join('\n'));
const one = (rest) => read(line('5.01.01', rest)).lists[0].items[0];

test('a term is past from the day it is due, counted from the last check of the item', () => {
  const item = one('covered. Risk 1. Checked: 2026-09-15. Check again: every 3 months, people leave.');
  assert.deepEqual(['2026-12-14', '2026-12-15', '2026-12-16'].map((today) => dueOf(item, today).past), [false, true, true]);
  assert.equal(dueOf(item, '2027-01-01').on, '2026-12-15');
});

test('without a check of its own a term counts from the date of its baseline', () => {
  const item = one('partly. Risk 1. Check again: every 3 months, people leave.');
  assert.equal(dueOf(item, '2026-11-27').past, false);
  assert.deepEqual(dueOf(item, '2026-11-28'), { on: '2026-11-28', term: '2026-11-28', ends: null, past: true });
});

test('a month that is too short gives its last day, also around a leap year', () => {
  assert.equal(termDue('2026-11-30', 3), '2027-02-28');
  assert.equal(termDue('2027-11-30', 3), '2028-02-29');
  assert.equal(termDue('2028-02-29', 12), '2029-02-28');
  assert.equal(termDue('2028-01-31', 1), '2028-02-29');
  assert.equal(termDue('2026-12-31', 2), '2027-02-28');
  assert.equal(termDue('2026-08-28', 999999999), null);
});

test('an end is past on the day after it', () => {
  const item = one('arranged elsewhere. The hosting party. Until: 2026-11-30.');
  assert.deepEqual(['2026-11-29', '2026-11-30', '2026-12-01'].map((today) => dueOf(item, today).past), [false, false, true]);
  assert.equal(one('arranged elsewhere. The hosting party. Until: 2026-12-31.').until, '2026-12-31');
  assert.equal(dueOf(one('arranged elsewhere. The hosting party. Until: 2026-12-31.'), '2027-01-01').on, '2027-01-01');
});

test('with an end and a term the first of the two counts', () => {
  const item = one('arranged elsewhere. The hosting party. Until: 2027-07-01. Check again: every 3 months, it is young.');
  assert.deepEqual(dueOf(item, '2026-11-28'), { on: '2026-11-28', term: '2026-11-28', ends: '2027-07-02', past: true });
});

test('what was not looked at, or has no outcome that was read, has no date that can pass', () => {
  assert.equal(dueOf(one('not looked at. Check again: every 3 months, x.'), '2030-01-01'), null);
  // Also with a day of a check on it, which the reader leaves off: what was not looked at was never checked.
  assert.equal(dueOf({ outcome: 'not looked at', term: { months: 3 }, checked: '2026-01-01', until: null }, '2030-01-01'), null);
  assert.equal(dueOf(one('something else. Checked: 2026-01-01. Check again: every 3 months, x.'), '2030-01-01'), null);
  assert.equal(dueOf(one('covered. Risk 1.'), '2030-01-01'), null);
  assert.equal(dueOf(one('covered. Risk 1. Checked: soon. Check again: every 3 months, x.'), '2030-01-01'), null);
});

test('a baseline that does not count has nothing to check again', () => {
  const item = line('5.01.01', 'covered. Risk 1. Check again: every 3 months, x.');
  const model = parseBaselines([
    'Compared: 2026-01-01, by the security specialist.', '',
    '## [List](https://example.test/list), version 1', '', item, '',
    '## [List](https://example.test/list), version 2', 'Replaces: version 1.', '', item, '',
    '## [Old](https://example.test/old), version 1', 'No longer used since: 2026-06-01.', '', item,
  ].join('\n'));
  assert.deepEqual(model.lists.map((l) => againOf(l, '2027-01-01').past.length), [0, 1, 0]);
  assert.equal(againOf(model.lists[0], '2026-02-01').next, null);
});

test('of one baseline: what is past, what comes first and what was checked again since', () => {
  const [list] = read(
    line('5.01.01', 'covered. Risk 1. Checked: 2026-08-28. Check again: every 3 months, x.'),
    line('5.01.02', 'covered. Risk 1. Checked: 2027-01-04. Check again: every 3 months, x.'),
    line('5.01.03', 'covered. Risk 1. Checked: 2027-01-02. Check again: every 2 months, x.'),
    line('5.01.04', 'covered. Risk 1.'),
  ).lists;
  const again = againOf(list, '2027-01-10');
  assert.deepEqual(again.past.map((x) => x.code), ['5.01.01']);
  assert.equal(again.next, '2027-03-02');
  assert.deepEqual([again.again.map((x) => x.code), again.last], [['5.01.02', '5.01.03'], '2027-01-04']);
});

test('the day is that of the computer the board runs on', () => {
  const before = process.env.TZ;
  const time = '2026-12-31T23:30:00Z';
  try {
    process.env.TZ = 'Pacific/Auckland';
    assert.equal(localDay(time), '2027-01-01');
    process.env.TZ = 'America/Lima';
    assert.equal(localDay(time), '2026-12-31');
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

const PAST = 'Checked: 2026-08-28. Check again: every 3 months, people leave.';
const FILE = ['Compared: 2026-08-28, by the security specialist.', '', '## [List](https://example.test/list), version 1.3', '',
  line('5.01.01', `covered. Risk 1. ${PAST}`), line('5.01.02', `partly. Risk 1. ${PAST}`),
  line('5.23.01', 'arranged elsewhere. Cloud agreement. Until: 2026-11-30.'), line('5.24.01', 'covered. Risk 1. Checked: 2026-12-20. Check again: every 6 months, x.')].join('\n');
const NOW = Date.parse('2027-01-01T12:00:00');
const page = (requests = [], text = FILE) => ({ name: 'Shop', securityRole: true, privateRepo: true, cards: [], chats: [], choices: [], briefs: [], requests, baselines: { text, version: 'b1', url: 'https://example.test/file' } });
const draw = (d, req = null) => baselinesHtml(d, baselinesOf(d, [1], NOW), { folds: {}, req });
const asked = (state, codes, over = {}) => ({ n: 1, kind: 'check', baseline: 'List', edition: '1.3', codes, state, at: '2026-12-31T10:00:00', pr: null, ...over });
const ALL = ['5.01.01', '5.01.02', '5.23.01'];
const rowOf = (html, code) => new RegExp(`<li id="again-0-${code.replaceAll('.', '\\.')}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';
const top = (html) => /<div class="due-head">[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
const amber = (html) => [...html.matchAll(/class="(?:tag waits|notice)[^"]*"/g)].length;

test('a row says how many are past, with a dotted square for each, and the list of them comes first with a button each', () => {
  const html = draw(page());
  assert.match(html, /<span class="tag later">3 to check again<\/span>/);
  assert.doesNotMatch(/<details class="b-card[^>]*><summary>[\s\S]*?<\/summary>/.exec(html)[0], /First to check again/);
  assert.equal([.../<details class="b-card[^>]*><summary>[\s\S]*?<\/summary>/.exec(html)[0].matchAll(/<i class="q \w+ due">/g)].length, 3);
  assert.match(top(html), /To check again <span class="count">3<\/span><\/h3><button type="button" data-req="check" data-baseline="List" data-edition="1\.3" data-codes="5\.01\.01,5\.01\.02,5\.23\.01" data-version="b1" data-focus="again-0">Ask to check these 3 again/);
  assert.match(html, /uses tokens, so it waits for your click/);
  assert.match(rowOf(html, '5.01.01'), /Checked 28 Aug 2026, every 3 months\. Past since 28 Nov 2026\.[\s\S]*data-codes="5\.01\.01"[^>]*>Ask to check again/);
  assert.match(rowOf(html, '5.23.01'), /Cloud agreement\. Ended on 30 Nov 2026\./);
  assert.equal(rowOf(html, '5.24.01'), '');
  assert.match(html, /Every 3 months, past since 28 Nov 2026: people leave\./);
  assert.match(html, /Every 6 months, next on 20 Jun 2027: x\./);
  assert.equal(amber(html), 0);
});

test('when nothing is past the row names the first date that comes, and with one item past there is only its button', () => {
  const quiet = draw(page([], FILE.replace(/every 3 months/g, 'every 6 months').replace('Until: 2026-11-30.', 'Until: 2027-07-01.')));
  assert.match(quiet, /<span>First to check again on 28 Feb 2027<\/span>/);
  assert.doesNotMatch(quiet, /to check again<\/span>|data-req="check"|due-head/);
  const one = draw(page([], FILE.replace(/every 3 months/g, 'every 6 months')));
  assert.equal([...one.matchAll(/data-req="check"/g)].length, 1);
  assert.doesNotMatch(top(one), /<button/);
});

test('after the click the items say where they stand, and only "Waits for you" is amber', () => {
  const all = draw(page([asked('new', ALL)]));
  assert.match(all, /You asked on 31 Dec 2026 to check these 3 again\. The lead starts the security specialist/);
  assert.match(all, /<span class="tag turn">3 asked<\/span>/);
  assert.equal([...all.matchAll(/<span class="tag turn">Asked<\/span>/g)].length, 3);
  assert.doesNotMatch(all, /data-req="check"/);
  assert.equal(amber(all), 0);

  const one = draw(page([asked('new', ['5.23.01'])]));
  assert.match(top(one), /Ask to check the other 2 again/);
  assert.match(rowOf(one, '5.23.01'), /Ended on 30 Nov 2026\. You asked on 31 Dec 2026\./);
  assert.doesNotMatch(rowOf(one, '5.01.01'), /You asked/);

  const busy = draw(page([asked('taken', ['5.01.01']), asked('pr', ['5.01.02'], { n: 2, pr: { number: 212, url: 'https://example.test/pull/212' } })]));
  assert.match(rowOf(busy, '5.01.01'), /The security specialist is checking it\.[\s\S]*<span class="tag making">Being checked/);
  assert.match(rowOf(busy, '5.01.02'), /The answer is in <a href="https:\/\/example\.test\/pull\/212"[^>]*>PR #212<\/a>\. It counts once you merge it\.[\s\S]*<span class="tag waits">Waits for you/);
  assert.equal(amber(busy), 1);
});

test('closed without a merge or not saved: it says so and the button is back; a refused click says why where it was made', () => {
  const closed = draw(page([asked('closed', ['5.01.01'])]));
  assert.match(rowOf(closed, '5.01.01'), /closed without merging, so nothing changed\.[\s\S]*Ask to check again/);
  const row = draw(page(), { kind: 'check', focus: 'again-0-5.01.01', error: 'The request could not be saved on this computer.' });
  assert.match(rowOf(row, '5.01.01'), /<span class="refused" role="alert">The request could not be saved on this computer\.<\/span>[\s\S]*data-req="check"/);
  assert.doesNotMatch(rowOf(row, '5.01.02'), /could not be saved/);
  const all = draw(page(), { kind: 'check', focus: 'again-0', error: 'Nothing was asked: <b>off</b>.' });
  assert.match(all, /<\/div><span class="refused" role="alert">Nothing was asked: &lt;b&gt;off&lt;\/b&gt;\.<\/span>/);
  assert.equal(amber(row) + amber(all), 0);
  // Refused in another project: its places are named alike.
  assert.doesNotMatch(draw({ ...page(), id: 'shop' }, { kind: 'check', project: 'other', focus: 'again-0', error: 'Nothing was asked.' }), /class="refused"/);
  assert.match(draw(page(), { kind: 'check', focus: 'again-0', busy: true }), /data-focus="again-0" disabled>/);
});

test('a check after the comparison is named with its day, and the items past are counted in the box at the top', () => {
  const after = FILE.replace('partly. Risk 1. Checked: 2026-08-28.', 'partly. Risk 1. Checked: 2027-01-01.');
  assert.match(draw(page([], after)), /<span>2 checked again since, last on 1 Jan 2027<\/span> <span class="tag later">2 to check again<\/span>/);
  const box = baselinesFact(baselinesOf(page(), [1], NOW));
  assert.match(box, /3 to check again\./);
  assert.doesNotMatch(box, /class="asks"/);
});

test('items to check again are in no count of what waits for you, on Home, Overview or Security', () => {
  for (const requests of [[], [asked('new', ALL)], [asked('taken', ALL)]]) {
    assert.deepEqual(waitingOf(page(requests)), []);
    assert.equal(countOf(page(requests)), 0);
  }
  assert.doesNotMatch(baselinesFact(baselinesOf(page(), [1], NOW)), /waits|for you/i);
});

test('after a merged check the comparison keeps its date, and the trend counts the item that changed', () => {
  const merged = FILE.replace(line('5.01.01', `covered. Risk 1. ${PAST}`), line('5.01.01', 'partly. Risk 1. Checked: 2027-01-04. Check again: every 3 months, people leave.'));
  const now = parseBaselines(merged);
  assert.equal(now.lists[0].compared, '2026-08-28');
  assert.equal(againOf(now.lists[0], '2027-01-10').last, '2027-01-04');
  // The trend is against the comparison before: a check changes no date, so what it found is counted with that comparison.
  const older = [FILE, FILE.replace('Compared: 2026-08-28', 'Compared: 2026-05-04')].map(versionOf);
  assert.equal(trendsOf(parseBaselines(FILE), older)[0].state, 'same');
  const [trend] = trendsOf(now, older);
  assert.equal(trend.since, '2026-05-04');
  assert.deepEqual([trend.state, trend.counts.back, trend.counts.forward], ['changed', 1, 0]);
});

test('a term without a day of its own is only said', () => {
  const html = draw(page([], `${FILE}\n${line('5.25.01', 'not looked at. Check again: every 12 months, new staff.')}`));
  assert.match(html, /<span>Check again every 12 months: new staff\.<\/span>/);
});

test('the click is sent with the codes; a refused one is said without reading the page again', async () => {
  const listeners = [];
  const focused = [];
  const element = (id) => ({ addEventListener: (type, f) => id === 'view' && type === 'click' && listeners.push(f), focus: () => focused.push(id), querySelectorAll: () => [], querySelector: () => null, textContent: '' });
  const elements = new Map();
  globalThis.document = { getElementById: (id) => elements.get(id) ?? elements.set(id, element(id)).get(id), addEventListener() {}, activeElement: null };
  const { requestDraft } = await import('../public/request-tab.js');
  const { hooks, state } = await import('../public/shared.js');
  let read = 0;
  hooks.load = async () => read++;
  state.data = { id: 'shop' };
  const button = { dataset: { req: 'check', baseline: 'List', edition: '1.3', codes: '5.01.01,5.01.02', version: 'b1', focus: 'again-0' } };
  const sent = [];
  const press = async (answer) => {
    sent.length = 0;
    globalThis.fetch = async (url, options) => (sent.push([url, options?.body && JSON.parse(options.body)]), answer);
    listeners.forEach((f) => f({ target: { closest: (s) => (s === '[data-req]' ? button : null) } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  await press({ ok: false, text: async () => 'Nothing was asked: the comparison changed.' });
  assert.deepEqual(sent, [['/api/projects/shop/requests', { kind: 'check', tab: 'security', baseline: 'List', edition: '1.3', codes: ['5.01.01', '5.01.02'], version: 'b1', text: '' }]]);
  assert.deepEqual([requestDraft().error, requestDraft().project, focused.at(-1)], ['Nothing was asked: the comparison changed.', 'shop', 'again-0']);
  assert.equal(read, 0);
  await press({ ok: true, json: async () => ({ message: 'Asked.' }) });
  assert.deepEqual([read, requestDraft()], [1, null]);
});

test('the latest request for a code speaks for it, and only one of the same edition', () => {
  const request = (n, over) => ({ n, kind: 'check', baseline: 'List', edition: '1.3', codes: ['a'], ...over });
  assert.equal(requestsOnItems([request(2), request(1)], 'List', '1.3').get('a').n, 2);
  assert.equal(requestsOnItems([request(1, { edition: '1.2' }), request(2, { baseline: 'Other' })], 'List', '1.3').size, 0);
});

test('a group and a place count what is past, and an end that is over says so', () => {
  const text = FILE.replace('version 1.3\n', 'version 1.3\n\n### Access\n');
  const html = draw(page([], text));
  assert.match(html, /<details class="g"[\s\S]*?<i class="q cov due"[\s\S]*?3 to check again[\s\S]*?<\/summary>/);
  assert.match(html, /<strong>Cloud agreement<\/strong> <span class="count">1<\/span> <span class="tag later">1 to check again<\/span> <span class="muted">ended on 30 Nov 2026/);
  // In the list itself too, not only in the block at the top.
  assert.match(html.split('class="due-head"')[1].split('<details class="g"')[1], /<span>Ended on 30 Nov 2026\.<\/span>/);
  assert.match(draw(page([], text.replace('Until: 2026-11-30', 'Until: 2027-01-01'))), /<span class="count">1<\/span>\s+<span class="muted">until 1 Jan 2027/);
});

test('what is past is counted in the box also when nothing is compared', () => {
  const text = FILE.replace(/covered|partly|arranged elsewhere/g, 'not looked at');
  assert.doesNotMatch(baselinesFact(baselinesOf(page([], text), [1], NOW)), /to check again/);
  const one = `${text}\n${line('5.26.01', `covered. Risk 1. ${PAST}`)}`.replace('Compared: 2026-08-28, by the security specialist.', '');
  assert.match(baselinesFact(baselinesOf(page([], one), [1], NOW)), /1 to check again/);
});

test('a place which is over does not count as to check again in a list that was replaced', () => {
  const text = FILE.replace('## [List](https://example.test/list), version 1.3', '## [List](https://example.test/list), version 1.3').replace(/$/, '\n\n## [List](https://example.test/list), version 2\nCompared: 2026-12-30, by the security specialist.\nReplaces: version 1.3.\n\n- 5.01.01 [New](https://example.test/n): covered. Risk 1.');
  assert.doesNotMatch(draw(page([], text)), /Cloud agreement<\/strong> <span class="count">1<\/span> <span class="tag later">/);
  assert.match(draw(page([], text)), /Cloud agreement<\/strong> <span class="count">1<\/span> <span class="muted">until 30 Nov 2026/);
});
