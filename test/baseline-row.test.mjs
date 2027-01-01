// The row of one baseline on Security, what is behind it, and every state it can have. Every list and item is invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { countsOf, ORDER, parseBaselines } from '../public/baselines.js';
import { baselinesFact, baselinesHtml, baselinesOf } from '../public/baselines-view.js';

const DAY = 'Compared: 2026-03-10, by the security specialist.';
const item = (code, said, name = `Name ${code}`) => `- ${code} [${name}](https://example.test/${code}): ${said}`;
const list = (name, edition, ...lines) => [`## [${name}](https://example.test/list), ${edition}`, ...lines, ''];
const file = (...parts) => ['# Security baselines', '', ...parts.flat(), ''].join('\n');
const gaps = (...lines) => ['## Gaps', ...lines];
const RISKS = [{ number: 1, title: 'Someone guesses', measures: [], against: null }];
const data = (text, over = {}) => ({ name: 'Shop', securityRole: true, privateRepo: true, cards: [], baselines: text === null ? null : { url: 'https://example.test/file', text }, ...over });
// A fixed day, so that a term does not pass while nobody changes a test.
const NOW = Date.parse('2026-03-20T12:00:00');
const draw = (text, over, folds = {}) => { const d = data(text, over); return baselinesHtml(d, baselinesOf(d, RISKS, NOW), { folds }); };
const box = (text, over) => { const d = data(text, over); return baselinesFact(baselinesOf(d, RISKS, NOW)); };
const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** The rows, each from its heading up to what is behind it. */
const rowsOf = (html) => [...html.matchAll(/<details class="b-card[^>]*><summary>([\s\S]*?)<\/summary><div class="b-in">/g)].map((m) => m[1]);
const row = (html, i = 0) => rowsOf(html)[i];
/** What is behind the first row. */
const inside = (html) => /<div class="b-in">([\s\S]*?)<\/details>(?:<details class="b-card|<div class="b-empty|<\/div>(?:<h3>Where|<details class="past|<\/section>))/.exec(html)?.[1] ?? '';
const squaresOf = (html) => [...(/<span class="sq" aria-hidden="true">([\s\S]*?)<\/span>/.exec(html)?.[1] ?? '').matchAll(/class="q (\w+)"/g)].map((m) => m[1]);
const countsIn = (html) => [...(/<span class="cnt">([\s\S]*?)<\/span> (?:<span class="b-foot"|<\/span>|$)/.exec(`${html} `)?.[1] ?? html).matchAll(/<\/i><\/span>([^<]*)<\/span>/g)].map((m) => m[1]);
const gapOf = (html) => /<ul class="gaps"><li>([\s\S]*?)<\/li>/.exec(html)[1];
const SQUARE = { gap: 'gap', partly: 'partly', 'not looked at': 'nl', null: 'unk', covered: 'cov', 'arranged elsewhere': 'else', 'does not apply': 'na' };

const EVERY = ['does not apply. No till.', 'arranged elsewhere. The bank', 'covered. Risk 1', 'whatever', 'not looked at', 'partly', 'gap'];
const every = file(DAY, list('One', 'version 1.0', ...EVERY.map((s, i) => item(`A${i}`, s))), gaps('- Open. Items: A6. Follow-up: no risk yet'));

test('a row says the name, the edition, the number of items, a square for each, the counts in words and the date, in the one order', () => {
  const html = row(draw(every));
  assert.deepEqual(squaresOf(html), ORDER.map((o) => SQUARE[o]));
  assert.equal(words(html).replace('? ', '').replace('? ', ''), 'One version 1.0 · 7 items 1 gap 1 partly 1 not looked at 1 not known 1 covered 1 arranged elsewhere 1 does not apply Compared on 10 Mar 2026 2 need a ticket');
  assert.match(html, /<i class="q unk">\?<\/i>/);
  // What is open stands out in the words as well.
  assert.deepEqual([...html.matchAll(/<span class="open">.*?<\/span>(\d [^<]*)</g)].map((m) => m[1]), ['1 gap', '1 partly', '1 not looked at', '1 not known']);
  // An outcome that no item has is not there.
  const few = row(draw(file(DAY, list('One', 'edition 2026', item('A1', 'does not apply. No.'), item('A2', 'does not apply. No.'), item('A3', 'covered. Risk 1')))));
  assert.deepEqual([squaresOf(few), countsIn(few)], [['cov', 'na', 'na'], ['1 covered', '2 do not apply']]);
});

test('a screen reader skips every square, and no link or button stands in a line that opens something', () => {
  const html = draw(every, { cards: [{ number: 3, key: 'S-3', url: 'https://example.test/3', sensitive: true, pr: { state: 'MERGED', mergedAt: '2026-03-12T12:00:00Z' } }] });
  assert.ok(html.includes('class="q '));
  // Every square is in an element that is hidden from it.
  assert.doesNotMatch(html.replace(/<span[^>]*aria-hidden="true">(?:<i class="q \w+">\??<\/i>)+<\/span>/g, ''), /class="q /);
  const lines = [...html.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map((m) => m[1]);
  assert.ok(lines.length >= 5);
  for (const line of lines) assert.doesNotMatch(line, /<a |<button/);
});

test('168 items: the counts of the row, of its groups and of the squares agree', () => {
  const saidOf = (i) => EVERY[(i * 5 + (i % 11)) % 7];
  const items = Array.from({ length: 168 }, (_, i) => [...(i % 42 ? [] : [`### Group ${i / 42 + 1}`]), item(`5.${i}`, saidOf(i))]).flat();
  const text = file(DAY, list('Long', 'version 1.0', ...items));
  const html = draw(text);
  const groups = [...html.matchAll(/<details class="g"[^>]*><summary>([\s\S]*?)<\/summary>/g)].map((m) => m[1]);
  const all = squaresOf(row(html));
  assert.deepEqual([all.length, groups.length], [168, 4]);
  const tally = (squares) => Object.fromEntries(ORDER.map((o) => [o, squares.filter((s) => s === SQUARE[o]).length]));
  assert.deepEqual(tally(groups.flatMap(squaresOf)), tally(all));
  const inWords = (part) => countsIn(part).map((c) => Number(c.split(' ')[0]));
  assert.deepEqual(inWords(row(html)), countsOf(parseBaselines(text).lists[0].items).map((c) => c.n));
  assert.deepEqual(inWords(row(html)), Object.values(tally(all)).filter(Boolean));
  for (const g of groups) {
    assert.equal(inWords(g).reduce((a, n) => a + n, 0), 42);
    assert.deepEqual(inWords(g), Object.values(tally(squaresOf(g))).filter(Boolean));
  }
  // Every item is behind the row, once.
  assert.equal([...html.matchAll(/<span class="code">/g)].length, 168);
});

test('behind the row what is open stands first and in sight, and the rest is folded', () => {
  const html = inside(draw(every));
  const at = (code) => html.indexOf(`<span class="code">${code}</span>`);
  const order = ['A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] > 0 && at('A3') < html.indexOf('<details class="sub"'));
  for (const code of ['A2', 'A1', 'A0']) assert.ok(at(code) > html.indexOf('<details class="sub"'), code);
  assert.doesNotMatch(html, /<details class="sub"[^>]* open/);
  assert.match(html, /href="https:\/\/example\.test\/list"[^>]*>Open the list<\/a><\/p><\/div>$/);
  // Without groups there is no heading of one.
  assert.doesNotMatch(html, /class="g"|groups?</);
  // What was opened stays open when the page is drawn again.
  assert.match(draw(every, {}, { 'security:baseline-0:cov': true }), /data-fold-id="security:baseline-0:cov" open/);
});

test('what is arranged elsewhere is folded per place, the same only when the text is exactly the same, with its date', () => {
  const html = draw(file(DAY, list('One', 'version 1',
    item('A1', 'arranged elsewhere. Contract. Until: 2027-07-01.'), item('A2', 'arranged elsewhere. contract. Until: 2027-07-01.'), item('A3', 'arranged elsewhere. Contract. Until: 2027-03-01.'),
    item('A4', 'arranged elsewhere. The bank. Check again: every 1 month, it has no end.'), item('A5', 'arranged elsewhere. The host. Until: 2028-01-01.'), item('A6', 'arranged elsewhere. The host. Until: 2028-01-01.'),
    item('A7', 'arranged elsewhere. The owner. Check again: every 1 month, x.'), item('A8', 'arranged elsewhere. The owner. Until: 2028-01-01.'))));
  const places = [...html.matchAll(/<summary><strong>([^<]*)<\/strong> <span class="count">(\d+)<\/span> <span class="muted">([^<]*)<\/span>/g)].map((m) => m.slice(1));
  assert.deepEqual(places, [['Contract', '2', 'the first until 1 Mar 2027'], ['contract', '1', 'until 1 Jul 2027'], ['The bank', '1', ''], ['The host', '2', 'until 1 Jan 2028'], ['The owner', '2', 'the first until 1 Jan 2028']]);
  assert.match(html, /in 5 places\. The board did not see it itself: the file says so\./);
  assert.match(html, /<span>The bank<\/span><span>Every month, next on 10 Apr 2026: it has no end\.<\/span>/);
  assert.match(html, /<span>Contract<\/span><span>Until 1 Jul 2027\.<\/span>/);
  // Never green, never counted as covered and never a gap.
  assert.doesNotMatch(html, /tag holds"[^>]*>(?:(?!<\/li>).)*(?:Name A\d)|q cov"><\/i><\/span>\d|q gap"><\/i><\/span>\d/);
  assert.match(box(file(DAY, list('One', 'version 1', item('A1', 'arranged elsewhere. Contract')))), /<b>0 gaps<\/b><span>against 1 baseline, compared on 10 Mar 2026\. 1 arranged elsewhere\./);
});

test('an item says what it hangs on, when it was checked and when it has to be again', () => {
  const html = draw(file(DAY, list('One', 'version 1',
    item('A1', 'covered. Risk 1, `src/a_b*.mjs`, `test/<b>.mjs`. Checked: 2026-05-05. Check again: every 6 months, people come and go.'),
    item('A2', 'not looked at'), item('A3', 'partly'), item('A4', 'partly. Checked: soon.'), item('A5', 'does not apply. No till.'))));
  const of = (code) => new RegExp(`<li>(?:(?!</li>).)*<span class="code">${code}</span>.*?</li>`).exec(html)[0];
  assert.match(of('A1'), /data-open-attack="risk-1">Risk 1<\/button>, <code>src\/a_b\*\.mjs<\/code>, <code>test\/&lt;b&gt;\.mjs<\/code>/);
  assert.match(of('A1'), /Every 6 months, next on 5 Nov 2026: people come and go\.<\/span><\/span><span class="at">Checked 5 May 2026</);
  assert.match(of('A2'), /class="at">Never checked</);
  assert.match(of('A3'), /class="on"><span><span class="tag later">Needs a ticket<\/span><\/span><\/span><span class="at">Checked 10 Mar 2026</);
  assert.match(of('A4'), /class="at">Not known when it was checked</);
  assert.match(of('A5'), /<span class="tag apart"><span aria-hidden="true">–<\/span> Does not apply<\/span>.*No till\./);
});

test('the sensitive changes are counted from the date of each baseline', () => {
  const merged = (number, day) => ({ number, key: `S-${number}`, url: 'https://example.test/t', sensitive: true, pr: { state: 'MERGED', mergedAt: `${day}T12:00:00Z` } });
  const cards = [merged(1, '2026-02-10'), merged(2, '2026-03-10'), merged(3, '2026-04-10')];
  const old = list('Old', 'version 1', 'Compared: 2026-01-01.', item('A1', 'partly'));
  const html = draw(file(old, list('New', 'version 1', 'Compared: 2026-03-10.', item('B1', 'partly')), list('Gone', 'version 1', 'Compared: 2026-03-10.', 'No longer used since: 2026-03-15.', item('C1', 'partly'))), { cards });
  assert.match(row(html, 0), /3 sensitive changes since/);
  assert.match(row(html, 1), /1 sensitive change since.*1 sensitive change that day/);
  assert.match(html, /S-1<\/a>, <a[^>]*>S-2<\/a> and <a[^>]*>S-3<\/a> are marked sensitive and were merged after 1 Jan 2026\. The comparison does not cover them\./);
  // One that does not count any more has nothing to be behind on.
  assert.doesNotMatch(row(html, 2), /sensitive change/);
  assert.equal([...html.matchAll(/class="since"/g)].length, 3);
});

test('who compared stands once when it is the same, and with each baseline when it is not', () => {
  const two = (a, b) => draw(file(list('One', 'version 1', a, item('A1', 'partly')), list('Two', 'version 1', b, item('B1', 'partly'))));
  const same = two('Compared: 2026-03-10, by Kim.', 'Compared: 2026-03-11, by Kim.');
  assert.match(same, /<span class="muted">By Kim · <a/);
  assert.doesNotMatch(row(same), /Kim/);
  const other = two('Compared: 2026-03-10, by Kim.', 'Compared: 2026-03-11.');
  assert.match(row(other, 0), /Compared on 10 Mar 2026 by Kim</);
  assert.match(row(other, 1), /Compared on 11 Mar 2026; the file does not say by whom</);
  assert.match(other, /<span class="muted"><a[^>]*>Open the comparison/);
});

const OLD = list('A list', 'edition 2021', DAY, item('A05', 'gap'), item('A06', 'covered. Risk 1'));
const OLD_GAP = '- Old thing. Items: A list 2021 A05. Follow-up: no risk yet';

test('state: a newer edition that is not compared yet, and the old one that still counts', () => {
  const text = file(list('A list', 'edition 2025', 'Replaces: edition 2021.', 'Not compared yet.'), OLD, gaps(OLD_GAP));
  const html = draw(text);
  assert.match(html, /<div class="b-empty"><p class="b-name"><strong><a[^>]*>A list<\/a><\/strong> <span class="muted">edition 2025<\/span> <span class="tag later">Not compared yet<\/span><\/p><p>This is the newer one\. Until it is compared, edition 2021 still counts at the top of this screen\.<\/p>/);
  assert.match(row(html), /Newer: edition 2025, not compared yet/);
  assert.doesNotMatch(html, /Replaced|could not be read/);
  assert.match(box(text), /<b>1 gap<\/b><span>against 1 baseline, compared on 10 Mar 2026\. A list, edition 2025 is not compared yet, so A list, edition 2021 still counts\. <button/);
  // Nothing still counts when the old one was dropped or never compared, and a newer one that does not fit is not on its way.
  const newer = list('A list', 'edition 2025', 'Replaces: edition 2021.', 'Not compared yet.');
  for (const old of [['No longer used since: 2026-04-05.', DAY, item('A05', 'partly')], ['Not compared yet.']]) {
    const alone = file(newer, list('A list', 'edition 2021', ...old), list('Other', 'version 1', DAY, item('B1', 'partly')));
    assert.match(draw(alone), /edition 2025<\/span>[\s\S]*?<p>Nobody has laid Shop next to this list\./);
    assert.doesNotMatch(draw(alone) + box(alone), /still counts/);
  }
  assert.doesNotMatch(row(draw(file(OLD, list('A list', 'edition 2025', 'Replaces: edition 2021.', 'Not compared: no till.')))), /Newer/);
  // With two that replace it, the one that was compared is named.
  const both = draw(file(OLD, list('B list', 'version 1', 'Replaces: A list, edition 2021.', DAY, item('B1', 'partly')), list('A list', 'edition 2025', 'Replaces: edition 2021.', 'Not compared yet.')));
  assert.match(both, /Replaced by B list, version 1</);
});

test('state: a replaced edition and one no longer used are folded, drawn the same, and count nowhere', () => {
  const text = file(OLD, list('A list', 'edition 2023', 'Replaces: edition 2021.', 'Not compared yet.'), list('B list', 'version 9', 'Replaces: A list, edition 2023.', DAY, item('B1', 'partly')),
    list('Gone', 'version 1', 'No longer used since: 2026-04-05.', DAY, item('C1', 'gap')), gaps(OLD_GAP, '- Gone. Items: C1. Follow-up: the organisation'));
  const html = draw(text);
  const [now, past] = html.split('Where the gaps are');
  assert.equal(rowsOf(now).length, 1);
  assert.equal([...past.matchAll(/<details class="b-card b-old"/g)].length, 2);
  assert.doesNotMatch(now, /A list|Gone/);
  assert.match(past, /<details class="past"[^>]*><summary><h3>Replaced editions <span class="count">2<\/span><\/h3>[\s\S]*<details class="past"[^>]*><summary><h3>No longer used <span class="count">1<\/span>/);
  const old = rowsOf(past);
  // It was replaced by the one that counts now, over the one between that nobody compared.
  assert.match(old[0], /Last compared on 10 Mar 2026<\/span> <span class="tag apart"><span aria-hidden="true">–<\/span> Replaced by B list, version 9</);
  assert.match(old[1], /Last compared on 10 Mar 2026<\/span> <span class="tag apart"><span aria-hidden="true">–<\/span> No longer used since 5 Apr 2026</);
  assert.match(past, /edition 2023<\/span> <span class="tag apart">[^<]*<span[^>]*>–<\/span> Replaced by B list, version 9<\/span><\/p><p>It was never compared\./);
  assert.equal([...past.matchAll(/Its last comparison\. It does not count any more/g)].length, 2);
  // What was compared stays readable.
  assert.match(past, /Name A05[\s\S]*Name C1/);
  assert.match(html, /The file names no gap/);
  assert.match(box(text), /<b>0 gaps<\/b><span>against 1 baseline, compared on 10 Mar 2026\. 1 partly\. </);
});

test('state: one not compared yet beside others, and a file with only headings', () => {
  const text = file(list('One', 'version 1', DAY, item('A1', 'partly')), list('Two', 'version 1', 'Not compared yet.'), list('Three', 'version 1', 'Not compared yet.'));
  assert.match(draw(text), /Two<\/a><\/strong> <span class="muted">version 1<\/span> <span class="tag later">Not compared yet<\/span><\/p><p>Nobody has laid Shop next to this list\. That does not mean all is fine\. Ask the lead to start the comparison\./);
  assert.doesNotMatch(box(file(DAY, list('One', 'version 1', item('A1', 'partly'), item('A2', 'gap')))), /partly/);
  assert.match(box(text), /1 partly\. Two and Three are not compared yet\./);
  const bare = file(DAY, list('One', 'version 1'), list('Two', 'version 1'));
  assert.equal([...draw(bare).matchAll(/<div class="b-empty">[\s\S]*?Not compared yet/g)].length, 2);
  assert.doesNotMatch(draw(bare), /Where the gaps are|0 gaps|The file has no date/);
  assert.match(box(bare), /class="unknown"><b>Not compared<\/b><span>Not compared with a baseline\. One and Two are not compared yet\./);
  // One with only items that nobody looked at is not compared either, and keeps its row.
  const later = draw(file(DAY, list('One', 'version 1', item('A1', 'partly')), list('Two', 'version 1', item('B1', 'not looked at'))));
  assert.match(row(later, 1), /1 not looked at.*<span class="b-foot"><span class="tag later">Not compared yet<\/span><\/span>/);
});

test('state: no comparison at all, and a project that uses no baseline', () => {
  assert.match(draw(null), /Not compared yet\.<\/strong>\s*<p>Nobody has laid Shop next to a baseline\. That does not mean all is fine/);
  assert.match(box(null), /<b>Not compared<\/b><span>Not compared with a baseline\. </);
  const none = '# Security baselines\n\nNone.\n';
  assert.match(draw(none), /<strong>This project uses no baseline\.<\/strong><p>That does not mean all is fine\. Tell the lead when that changes\.<\/p>/);
  assert.doesNotMatch(draw(none), /Where the gaps are|What the six|Not compared/);
  assert.equal(box(none), '');
  // What it used before stays readable, and a line that can't be read is said.
  const before = file('None.', list('Gone', 'version 1', 'No longer used since: 2026-04-05.', DAY, item('C1', 'gap')));
  assert.match(draw(before), /uses no baseline[\s\S]*No longer used <span class="count">1<[\s\S]*Name C1/);
  assert.equal(box(before), '');
  assert.match(draw(file('None.', list('Two', 'version 1', 'Not compared: no till.'))), /uses no baseline[\s\S]*Not used[\s\S]*no till\./);
  assert.match(box('None.\nsomething else\n'), /class="unknown"><b>Not compared<\/b>.*1 line of the comparison could not be read\./);
});

test('state: a line that could not be read, and one that is not used', () => {
  const html = draw(file(DAY, list('One', 'version 1', item('A1', 'covered. Risk 1'), item('A2', 'partly and gap')), list('Two', 'version 1', 'Not compared: no till.')));
  assert.match(html, /1 line of the comparison could not be read\.[\s\S]*Line 6: The outcome of A2 is one of/);
  assert.deepEqual([squaresOf(row(html)), countsIn(row(html))], [['unk', 'cov'], ['1 not known', '1 covered']]);
  assert.match(html, /<div class="b-empty"><p class="b-name"><strong><a[^>]*>Two<\/a><\/strong> <span class="muted">version 1<\/span> <span class="tag later">Not used<\/span><\/p><p>no till\.<\/p><\/div>/);
  const undated = draw(file(list('One', 'version 1', item('A1', 'partly'))));
  assert.match(row(undated), /The file does not say when it was compared/);
  const part = file(list('One', 'version 1', DAY, item('A1', 'partly')), list('Two', 'version 1', item('B1', 'partly')));
  assert.match(box(part), /against 2 baselines, compared on 10 Mar 2026\. 1 without a date\./);
  // Not used without a reason, with items all the same, and with a heading that has no link.
  assert.match(draw(file(DAY, list('One', 'version 1', 'Not compared: '))), /The file does not say why\./);
  const both = draw(file(DAY, '## Only a name', 'Not compared: no till.', item('A1', 'partly'), 'Compared: 2026-01-01.', '### Empty'));
  assert.match(both, /The file also says this list is not compared: no till\./);
  assert.doesNotMatch(both, /Open the list|class="g"/);
  assert.match(gapOf(draw(file(DAY, list('One', 'version 1', item('A1', 'partly')), gaps('- Open. Items: . Follow-up: no risk yet')))), /tag open/);
});

test('state: nothing open is said, and that it is not the same as safe', () => {
  const text = (...items) => file(list('One', 'version 1', DAY, ...items));
  assert.match(draw(text(item('A1', 'covered. Risk 1'), item('A2', 'arranged elsewhere. The bank'))), /<strong>The specialist found nothing open on 10 Mar 2026\.<\/strong> That is not the same as safe: it says what was seen that day, and 1 item is arranged elsewhere, which the board did not see itself\./);
  assert.match(draw(text(item('A1', 'covered. Risk 1'))), /it says what was seen that day\.<\/p>/);
  for (const open of ['gap', 'partly', 'not looked at', 'hm']) assert.doesNotMatch(draw(text(item('A1', 'covered. Risk 1'), item('A2', open))), /found nothing open/, open);
});

test('a gap for the organisation counts as a gap everywhere, stands last, and says no risk and no ticket', () => {
  const text = file(DAY, list('One', 'version 1', item('A1', 'gap'), item('A2', 'gap'), item('A3', 'gap')), gaps('- Policy. Items: A1. Follow-up: the organisation.', '- Software. Items: A2. Follow-up: no risk yet'));
  const html = draw(text);
  const [software, loose, organisation, ...more] = [.../<ul class="gaps">([\s\S]*?)<\/ul>/.exec(html)[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.equal(more.length, 0);
  assert.match(software, /Software\.[\s\S]*No risk yet[\s\S]*Needs a ticket/);
  assert.match(loose, /No line under “Gaps”/);
  assert.match(organisation, /tag open[\s\S]*Policy\.[\s\S]*<span class="goes"><span>For the organisation, not for the software<\/span><\/span>/);
  assert.doesNotMatch(organisation, /No risk yet|Needs a ticket/);
  assert.match(html, /Where the gaps are <span class="count">3<\/span> <span class="muted">· 1 for the organisation\.<\/span>/);
  assert.deepEqual(countsIn(row(html)), ['3 gaps']);
  assert.match(box(text), /<b>3 gaps<\/b><span>against 1 baseline, compared on 10 Mar 2026\. 1 gap is for the organisation\./);
});

test('one missing thing that three baselines ask for is one gap, and names each of them', () => {
  const one = (name, day, code) => list(name, 'version 1', `Compared: ${day}.`, item(code, 'gap'));
  const text = file(one('One', '2026-03-10', 'A1'), one('Two', '2026-01-02', 'A1'), one('Three', '2026-02-02', 'C1'), gaps('- Open. Items: One A1, Two A1, C1. Follow-up: no risk yet'));
  assert.match(box(text), /<b>1 gap<\/b><span>against 3 baselines, the oldest compared on 2 Jan 2026\./);
  assert.match(words(draw(text)), /Asked by One A1 Name A1 · Two A1 Name A1 · Three C1 Name C1/);
  assert.match(draw(text), /One line can answer more than one baseline\./);
  // A code that fits two is not chosen: both stay gaps, and the line says so.
  const unclear = draw(text.replace('One A1, Two A1', 'A1'));
  assert.match(unclear, /A1 \(an item of more than one baseline\)/);
  assert.equal([...unclear.matchAll(/class="from"/g)].length, 1);
  // The edition stands with it only when two that count have the same name.
  const twins = draw(file(OLD, list('A list', 'edition 2025', 'Replaces: edition 2021.', item('A05', 'not looked at')), gaps(OLD_GAP)));
  assert.match(words(twins), /Asked by A list 2021 A05 Name A05/);
  // What an edition asks that does not count any more is left out of a gap that stays.
  const done = draw(file(OLD, list('A list', 'edition 2025', 'Replaces: edition 2021.', DAY, item('A05', 'gap')), gaps('- Both. Items: A list 2021 A05, A list 2025 A05. Follow-up: no risk yet')));
  assert.match(words(done), /Asked by A05 Name A05 No risk yet/);
});

test('no score, no percentage and no word that all is fine, in any state', () => {
  for (const text of [null, every, 'None.', file(OLD, list('A list', 'edition 2025', 'Replaces: edition 2021.', DAY, item('A05', 'covered. Risk 1'))), file(DAY, list('One', 'version 1'))]) {
    const said = words(draw(text) + box(text));
    assert.doesNotMatch(said.replaceAll('does not mean all is fine', '').replaceAll('not the same as safe', '').replaceAll('no seal and no score', '').replaceAll('says nothing about how safe it is', ''), /%|\bscore\b|\bfine\b|\bsafe\b|\bsecure\b|all good|meets|complies|compliant|per ?cent/i);
  }
});

test('a name, a group, a place and a reason with HTML in them are text, and only an https address is a link', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = draw(file(`## [${bad}](http://example.test/list), version 1`, `Compared: 2026-03-10, by ${bad}.`, `### ${bad}`,
    item('A1', `arranged elsewhere. ${bad} [here](javascript:alert)`, bad), item('A2', `does not apply. ${bad}`), item('A3', `partly. Check again: every 2 months, ${bad}.`), `- A4 [Plain](http://example.test/x): partly`, item('A5', `partly. \`${bad}/a.mjs\``), '',
    list('Gone', 'version 1', `Not compared: ${bad}`)));
  assert.doesNotMatch(html, /<img|href="(?!https:\/\/)|javascript:/);
  assert.ok([...html.matchAll(/&lt;img/g)].length >= 7);
  const two = draw(file(list('One', 'version 1', `Compared: 2026-03-10, by ${bad}.`, item('A1', 'partly')), list('Two', 'version 1', DAY, item('B1', 'partly'))));
  assert.match(row(two), /by &lt;img/);
});

test('what the six outcomes mean is behind one click, with every mark', () => {
  const html = /<details class="words"[^>]*>[\s\S]*?<\/details>/.exec(draw(every))[0];
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.deepEqual([...html.matchAll(/<span class="tag (\w+)">/g)].map((m) => m[1]), ['open', 'partly', 'later', 'holds', 'elsewhere', 'apart']);
});

test('a line of a baseline that was not understood: it never says that nothing is open, nor that nobody compared it', () => {
  const ONE = list('One', 'version 1.0', item('A1', 'covered. Risk 1'));
  assert.match(words(draw(file(DAY, ONE))), /The specialist found nothing open/);
  for (const line of ['- A2 gap', 'A2 is a gap']) {
    const html = words(draw(file(DAY, list('One', 'version 1.0', line, '', item('A1', 'covered. Risk 1')))));
    assert.doesNotMatch(html, /found nothing open/, line);
    assert.match(html, /1 line of the comparison could not be read/, line);
  }
  // Another baseline is not touched by it.
  assert.match(words(draw(file(DAY, ONE, list('Two', 'version 1.0', '- A2 gap')))), /found nothing open/);

  const none = file(DAY, ONE, list('Two', 'version 1.0', '- A2 gap', '- A3 gap'));
  assert.match(words(draw(none)), /Two version 1.0 Not known if it was compared 2 lines of this baseline could not be read, and nothing else is in it\./);
  assert.doesNotMatch(words(draw(none)), /Nobody has laid|Not compared yet/);
  assert.match(words(box(none)), /Two could not be read\./);
  assert.doesNotMatch(words(box(none)), /not compared yet/);
});

test('an item without a readable outcome is no proof that nobody compared the baseline', () => {
  const text = file(DAY, list('One', 'version 1.0', item('A1', 'covered. Risk 1')), list('Two', 'version 1.0', item('B1', 'whatever')));
  assert.match(words(row(draw(text), 1)), /Not known if it was compared/);
  // A gap names the only item, and it says covered: the day in the file is not that of a comparison the board can read.
  const named = file(DAY, list('One', 'version 1.0', item('A1', 'covered. Risk 1')), gaps('- Open. Items: A1. Follow-up: no risk yet'));
  assert.match(words(box(named)), /1 gap against the baselines\. One could not be read\./);
  assert.match(words(draw(named)), /Not known if it was compared\. No outcome in it could be read\./);
  assert.doesNotMatch(words(draw(named)), /Not compared yet|Compared on/);
  const newer = file(DAY, list('One', 'version 1.0', item('A1', 'covered. Risk 1')), list('One', 'version 2.0', 'Replaces: version 1.0.', item('A1', 'whatever')));
  assert.match(words(row(draw(newer))), /Newer: version 2.0, could not be read/);
  assert.match(words(box(newer)), /One, version 2.0 could not be read, so One, version 1.0 still counts\./);
});

test('every rule in baselines.css holds inside the block only: the file is loaded on every screen', async () => {
  const css = (await readFile(new URL('../public/baselines.css', import.meta.url), 'utf8')).replace(/\/\*[^]*?\*\//g, '');
  // What stands before each "{", without the lines that only say when their rules hold.
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@')).flatMap((s) => s.split(',').map((x) => x.trim()));
  assert.ok(selectors.length > 60);
  assert.deepEqual(selectors.filter((s) => !/^\.baselines(?![\w-])/.test(s)), []);
});

test('an item with an outcome that was not read does not say that it was checked on the day of the comparison', () => {
  const text = file(DAY, list('One', 'version 1.0', item('A1', 'partly'), item('A2', 'not looked'), item('A3', 'not looked. Checked: 2026-01-05.')));
  const { items } = parseBaselines(text).lists[0];
  assert.deepEqual(items.map((x) => [x.outcome, x.checked]), [['partly', '2026-03-10'], [null, null], [null, '2026-01-05']]);
  assert.match(words(draw(text)), /A2 Name A2 not looked Not known when it was checked/);
});

// What is being done about a gap or a partly covered item (AB-345).
const ticket = (number, column = 'ready', more = {}) => ({ number, key: `S-${number}`, name: `Invented work ${number}`, url: `https://example.test/t${number}`, column, pr: null, ...more });
const CARDS = [ticket(1), ticket(2, 'building'), ticket(3, 'done', { pr: { state: 'MERGED', mergedAt: '2026-03-01T12:00:00Z' } }), ticket(4, 'done', { dropped: true }), ticket(5, 'done')];
const measure = (state, number) => ({ state, ...(number && { ticket: number }) });
const attack = (number, ...measures) => ({ number, title: `Attack ${number}`, measures, against: null });
const ATTACKS = [attack(1, measure('ticket', 2), measure('built')), attack(2, measure('ticket', 1), measure(null)), attack(3, measure(null)), attack(4, measure('built'), measure('built')), attack(5), attack(6, measure('ticket', 4))];
const about = (said, lines = [], { cards = CARDS, risks = ATTACKS } = {}) => {
  const d = data(file(DAY, list('One', 'version 1', item('A1', said)), lines.length ? gaps(...lines) : []), { cards });
  const html = baselinesHtml(d, baselinesOf(d, risks, NOW), { folds: {} });
  return { html, at: /<span class="on">([\s\S]*?)<\/span><span class="at">/.exec(html)[1] };
};
const needs = (html) => html.includes('>Needs a ticket</span>');

test('at a gap each ticket says where it stands, and "Needs a ticket" only when none runs (AB-345)', () => {
  for (const [number, said, marked] of [[1, 'Not started.', false], [2, 'Being built.', false], [3, 'Merged, not seen yet.', false], [4, 'Dropped, so nothing is being built.', true], [5, 'Closed, not seen.', true], [9, 'Not on the board.', false]]) {
    const { at } = about(`gap. Ticket #${number}`);
    assert.ok(words(at).includes(`${number === 9 ? '#9' : `S-${number} Invented work ${number}`} ${said}`), `${number}: ${words(at)}`);
    assert.equal(needs(at), marked, said);
  }
  // A running one among others is enough.
  assert.equal(needs(about('gap. Ticket #4, ticket #2').at), false);
  assert.match(about('gap. Ticket #4').at, /Needs a ticket[\s\S]*<a href="https:\/\/example\.test\/t4"[^>]*>S-4<\/a>/);
});

test('at an item a risk says how many measures are built and where their tickets stand (AB-345)', () => {
  const with_ = about('partly. Risk 1').at;
  assert.match(words(with_), /Risk 1 Attack 1 1 of 2 measures built\. S-2 Being built\./);
  assert.match(with_, /data-open-attack="risk-1"/);
  assert.equal(needs(with_), false);
  assert.match(words(about('gap. Risk 2').at), /0 of 2 measures built, 1 without a ticket\. S-1 Not started\./);
  assert.equal(needs(about('gap. Risk 2').at), false);
  for (const [n, said] of [[3, 'none started, no ticket yet'], [4, '2 of 2 measures built'], [5, 'No measure named'], [6, 'S-4 Dropped']]) {
    const { at } = about(`gap. Risk ${n}`);
    assert.ok(words(at).includes(said), words(at));
    assert.equal(needs(at), true, said);
  }
  // Of an attack that could not be read the board can't say that nothing runs.
  assert.equal(needs(about('gap. Risk 8').at), false);
  assert.equal(needs(about('gap. Risk 3', [], { risks: null }).at), false);
  assert.equal(needs(about('gap. Risk 3', [], { risks: [{ ...attack(3), unread: true }] }).at), false);
  // One ticket for two measures is named once.
  const twice = words(about('gap. Risk 1', [], { risks: [attack(1, measure('ticket', 2), measure('ticket', 2))] }).at);
  assert.equal(twice.split('S-2').length, 2, twice);
});

test('nothing at all needs a ticket, what stands only under "Gaps" counts, and a covered item says nothing (AB-345)', () => {
  assert.match(about('gap').at, /^<span><span class="tag later">Needs a ticket<\/span><\/span>$/);
  assert.equal(needs(about('partly').at), true);
  const line = (follow) => [`- Missing. Items: A1. Follow-up: ${follow}`];
  assert.match(words(about('gap', line('ticket #2')).at), /^S-2 Invented work 2 Being built\.$/);
  assert.match(words(about('gap', line('Risk 1')).at), /^Risk 1 Attack 1 1 of 2 measures built\. S-2 Being built\.$/);
  assert.equal(words(about('gap', line('the organisation')).at), 'For the organisation. No ticket needed.');
  assert.equal(needs(about('gap', [...line('the organisation'), ...line('no risk yet')]).at), true, 'one line is for the software');
  for (const said of ['covered. Ticket #4', 'not looked at', 'does not apply. No till.', 'arranged elsewhere. The bank']) assert.doesNotMatch(about(said).at, /ticket needed|Needs a ticket|Invented work/i, said);
});

test('the gaps block marks a line by the same rule, also by what stands at its item (AB-345)', () => {
  const lines = ['- Missing. Items: A1. Follow-up: no risk yet'];
  const of = (said, more) => gapOf(about(said, more ?? lines).html);
  assert.equal(needs(of('gap')), true);
  assert.equal(needs(of('gap. Ticket #2')), false);
  assert.equal(needs(of('gap. Ticket #4')), true);
  assert.equal(needs(of('gap', ['- Missing. Items: A1. Follow-up: Risk 4'])), true, 'every measure is built');
  assert.equal(needs(of('gap', ['- Missing. Items: A1. Follow-up: Risk 1'])), false, 'a measure of the risk on the line runs');
  assert.equal(needs(of('gap', ['- Missing. Items: A1. Follow-up: ticket #9'])), false);
});

test('a folded baseline and each group say how many need a ticket, and a replaced one says nothing (AB-345)', () => {
  const groups = ['### Doors', item('A1', 'gap'), item('A2', 'partly'), item('A3', 'gap. Ticket #2'), '### Windows', item('B1', 'partly'), item('B2', 'covered. Risk 1'), '### Roof', item('C1', 'covered. Risk 1')];
  const html = draw(file(DAY, list('One', 'version 1', ...groups)), { cards: CARDS });
  assert.match(words(row(html)), /3 need a ticket$/);
  const of = [...html.matchAll(/<details class="g"[^>]*><summary>([\s\S]*?)<\/summary>/g)].map((m) => words(m[1]));
  assert.match(of[0], /2 need a ticket$/);
  assert.match(of[1], /1 needs a ticket$/);
  assert.doesNotMatch(of[2], /ticket/);
  const gone = draw(file(DAY, list('One', 'version 1', 'No longer used since: 2026-03-01.', '### Doors', item('A1', 'gap'))));
  assert.doesNotMatch(gone, /needs? a ticket/i);
  const replaced = draw(file(DAY, list('Old', 'edition 2021', item('A1', 'gap')), list('Old', 'edition 2025', 'Replaces: edition 2021.', item('B1', 'covered. Risk 1'))));
  assert.doesNotMatch(replaced, /needs? a ticket/i);
});

test('the name of a ticket and of an attack at an item are text (AB-345)', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const { html, at } = about('gap. Ticket #1, Risk 1', [], { cards: [ticket(1, 'ready', { key: bad, name: bad, url: 'javascript:alert(1)' })], risks: [{ ...attack(1), title: bad }] });
  assert.doesNotMatch(html, /<img|javascript:/);
  assert.equal([...at.matchAll(/&lt;img/g)].length, 4);
});

test('an item under a line for the organisation and one for the software without a ticket needs a ticket, and counts (AB-345)', () => {
  const { html, at } = about('gap', ['- Policy. Items: A1. Follow-up: the organisation.', '- Software. Items: A1. Follow-up: no risk yet']);
  assert.equal(needs(at), true);
  assert.match(words(row(html)), /1 needs a ticket$/);
});

test('a ticket of a measure that is not on the board gets no mark and no count, and is said to be unknown (AB-345)', () => {
  const risks = [attack(1, measure('ticket', 9), measure(null))];
  const { html, at } = about('gap', ['- Missing. Items: A1. Follow-up: Risk 1'], { risks });
  assert.doesNotMatch(html, /needs? a ticket/i);
  assert.match(words(at), /#9 Not on the board\./);
  assert.match(words(gapOf(html)), /#9 Not on the board\./);
  // The gaps block names no other ticket of an attack.
  assert.doesNotMatch(words(gapOf(about('gap', ['- Missing. Items: A1. Follow-up: Risk 1']).html)), /S-2/);
});
