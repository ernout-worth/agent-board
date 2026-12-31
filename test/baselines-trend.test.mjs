// What changed since the comparison before, as Security shows it (AB-308): every state in its own words. Every list and item is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBaselines } from '../public/baselines.js';
import { trendFoldHtml, trendSideHtml } from '../public/baselines-trend.js';
import { baselinesHtml, baselinesOf } from '../public/baselines-view.js';
import { LOOKS_BACK, NOT_READ, summaryOf, trendsOf } from '../src/baseline-history.mjs';

const compared = (date) => `Compared: ${date}, by the security specialist.`;
const item = (code, said, name = `Name ${code}`) => `- ${code} [${name}](https://example.test/${code}): ${said}`;
const list = (date, ...items) => ['## [Shop List](https://example.test/list), version 1.0', date ? compared(date) : 'Not compared yet.', ...items, ''];
const file = (...parts) => ['# Security baselines', '', ...parts.flat(), ''].join('\n');
const older = (text) => ({ lists: summaryOf(parseBaselines(text)) });
/** The one baseline of `now` against the versions before it, newest first. */
const trendOf = (now, before, more) => trendsOf(parseBaselines(now), before, { more })[0];
const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const side = (trend) => words(trendSideHtml(trend));
const fold = (trend) => words(trendFoldHtml(trend, 'x', { folds: {} }));

const FIRST = file(list('2026-01-10', item('A1', 'gap'), item('A2', 'covered'), item('A3', 'not looked at'), item('A4', 'gap'), item('A5', 'covered', 'Old name of five'), item('A6', 'partly')));
const BEFORE = file(list('2026-05-04', item('A1', 'gap. `src/old-note.mjs`'), item('A2', 'covered'), item('A3', 'not looked at'), item('A4', 'gap'), item('A5', 'covered', 'Old name of five'), item('A6', 'gap')));
const NOW = file(list('2026-08-28', item('A1', 'covered'), item('A2', 'gap'), item('A3', 'partly'), item('A4', 'arranged elsewhere. Handbook of the owners.'), item('A6', 'gap'), item('A7', 'covered')),
  ['## Gaps', '- Nobody is warned. Items: A2. Follow-up: no risk yet']);
const changed = () => trendOf(NOW, [older(BEFORE), older(FIRST)]);

test('beside the row: since when, what went forward and back, and apart from those what is neither', () => {
  assert.equal(side(changed()), 'Since 4 May 2026 ↑ 1 went forward ↓ 1 went back 1 newly known 1 moved to arranged elsewhere 2 other changes');
});

test('the arrows are there for the eye only, and neither is coloured by a mark', () => {
  assert.match(trendSideHtml(changed()), /<span aria-hidden="true">↑<\/span>/);
  assert.doesNotMatch(trendSideHtml(changed()), /class="tag/);
});

test('each state says it in its own words, and only a comparison before gives a fold', () => {
  const cases = [
    [{ state: 'reading' }, 'The trend is being read.'],
    [{ state: 'unknown', why: NOT_READ }, `Trend not known ${NOT_READ}`],
    [{ state: 'unknown', why: LOOKS_BACK }, `Trend not known ${LOOKS_BACK}`],
    [{ state: 'once' }, 'No trend yet Compared once. The next comparison gives a trend.'],
    [null, ''],
  ];
  for (const [trend, said] of cases) {
    assert.equal(side(trend), said);
    assert.equal(fold(trend), '');
  }
  const same = trendOf(file(list('2026-05-04', item('A1', 'gap'))), [older(file(list('2026-01-10', item('A1', 'gap'))))]);
  assert.equal(side(same), 'Since 10 Jan 2026 Nothing changed');
  assert.equal(fold(same), 'What changed since 10 Jan 2026 nothing changed Comparisons before 10 Jan 2026 The first comparison');
});

test('a version that can’t be read gives "Trend not known", also when an older one can be read', () => {
  for (const [version, why] of [[{ why: 'An older version is not text.' }, 'An older version is not text.'], [{ why: NOT_READ }, NOT_READ]]) {
    const trend = trendOf(NOW, [version, older(FIRST)]);
    assert.equal(side(trend), `Trend not known ${why}`);
  }
});

test('the fold: what went back first, each with what it was and became, and the words of its gap', () => {
  const said = fold(changed());
  assert.match(said, /^What changed since 4 May 2026 1 forward, 1 back, 4 not better or worse /);
  assert.ok(said.indexOf('Went back 1') < said.indexOf('Went forward 1'));
  assert.ok(said.indexOf('Went forward 1') < said.indexOf('Not better or worse: these say more about what we know than about how safe it is.'));
  assert.match(said, /A2 Name A2 Nobody is warned\. ✓ Covered → became ✕ Gap/);
  assert.match(said, /A1 Name A1 ✕ Gap → became ✓ Covered/);
  assert.match(said, /Newly known 1 not looked at before A3 Name A3 Not looked at → became ◐ Partly covered/);
  assert.match(said, /Moved to arranged elsewhere 1 A4 Name A4 Handbook of the owners ✕ Gap → became ↗ Arranged elsewhere/);
  assert.match(said, /Other changes 2 /);
  assert.match(said, /A7 Name A7 New item → became ✓ Covered/);
  // Nothing adds forward and back up to one number.
  assert.doesNotMatch(said + side(changed()), /score|total|%|\bbetter:/i);
});

test('an item that is gone shows its code and says so: no word of an older text reaches the page', () => {
  const html = trendFoldHtml(changed(), 'x', { folds: {} });
  assert.match(words(html), /A5 No longer in the baseline ✓ Covered → became Removed/);
  assert.doesNotMatch(html, /Old name of five|old-note/);
});

test('what could not be read is said apart, also a line that has no item to show', () => {
  const now = file(list('2026-05-04', item('A1', 'whatever'), item('A2', 'covered'), '- this line is broken'));
  const trend = trendOf(now, [older(file(list('2026-01-10', item('A1', 'gap'), item('A2', 'covered'), item('A3', 'partly'))))]);
  assert.match(side(trend), /↑ 0 went forward ↓ 0 went back 2 not known, so not compared/);
  assert.match(fold(trend), /0 forward, 0 back, 2 not known Not known, so not compared 2 /);
  assert.match(fold(trend), /A3 Not among the items that could be read ◐ Partly covered → became Not known/);
  assert.match(fold(trend), /A1 Name A1 ✕ Gap → became Not known/);
  const lines = trendOf(file(list('2026-05-04', item('A1', 'gap'), '- broken', '- broken too')), [older(file(list('2026-01-10', item('A1', 'gap'))))]);
  assert.match(fold(lines), /Not known, so not compared 2 also lines that could not be read Comparisons before/);
});

test('the comparisons before stand at the bottom with their counts, the first as the first', () => {
  assert.match(fold(changed()), /Comparisons before 4 May 2026 1 went back 10 Jan 2026 The first comparison$/);
  const stopped = trendOf(NOW, [older(BEFORE), { why: 'An older version is too large to read.' }]);
  assert.match(fold(stopped), /Comparisons before 4 May 2026 Not known\. An older version is too large to read\.$/);
  const reading = trendOf(NOW, [older(BEFORE), { reading: true }]);
  assert.match(fold(reading), /Comparisons before 4 May 2026 Being read$/);
});

test('HTML in a name, a gap, a place or a reason is text, and only an https link is a link', () => {
  const now = file(list('2026-05-04', item('A1', 'gap', '<img src=x>'), item('A2', 'arranged elsewhere. <b>Here</b>.', 'Two')), ['## Gaps', '- <script>y</script>. Items: A1. Follow-up: no risk yet']);
  const trend = trendOf(now, [older(file(list('2026-01-10', item('A1', 'covered'), item('A2', 'gap'))))]);
  const html = trendFoldHtml(trend, 'x', { folds: {} }) + trendSideHtml({ state: 'unknown', why: '<i>why</i>' });
  assert.doesNotMatch(html, /<img|<script|<b>Here|<i>why|href="javascript/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;b&gt;Here/);
  const odd = { kind: 'back', code: 'A1', from: 'covered', to: 'gap', name: 'One', url: 'javascript:alert(1)' };
  assert.doesNotMatch(trendFoldHtml({ ...trend, items: [odd] }, 'x', { folds: {} }), /href=/);
});

test('the fold stays open across a redraw', () => {
  assert.match(trendFoldHtml(changed(), 'x', { folds: { 'x:changed': true } }), /data-fold-id="x:changed" open>/);
  assert.doesNotMatch(trendFoldHtml(changed(), 'x', { folds: {} }), /x:changed" open/);
});

// The block as a whole.
const draw = (text, lists, version = 'v1') => {
  const d = { name: 'Shop', securityRole: true, privateRepo: true, cards: [], baselines: { url: 'https://example.test/file', version: 'v1', text, ...(lists && { trends: { version, lists } }) } };
  return baselinesHtml(d, baselinesOf(d, []), { folds: {} });
};

test('a baseline has its trend beside its row and its fold above its items, also when it was replaced', () => {
  const text = file(
    ['## [Shop List](https://example.test/list), version 2.0', 'Replaces: version 1.0.', compared('2026-08-28'), item('A1', 'covered'), ''],
    list('2026-05-04', item('A1', 'partly')),
  );
  const lists = trendsOf(parseBaselines(text), [older(file(list('2026-01-10', item('A1', 'gap'))))]);
  assert.deepEqual(lists.map((t) => t.state), ['once', 'changed']);
  const html = draw(text, lists);
  const [now, past] = html.split('Replaced editions');
  assert.match(words(now), /No trend yet/);
  assert.match(past, /<span class="tr">[^]*?<\/summary><div class="b-in">[^]*?What changed since 10 Jan 2026[^]*?<ul class="r">/);
  assert.ok(past.indexOf('What changed since') < past.indexOf('<span class="code">A1</span> Name A1</a></span><span class="on">'));
});

test('a baseline that was never compared has no line about a trend, and a trend of another text is not shown', () => {
  const never = file(list(null, item('A1', 'not looked at')));
  assert.doesNotMatch(draw(never, trendsOf(parseBaselines(never), [])), /class="tr"|trend/i);
  const text = file(list('2026-05-04', item('A1', 'gap')));
  const lists = trendsOf(parseBaselines(text), []);
  assert.match(draw(text, lists), /No trend yet/);
  assert.doesNotMatch(draw(text, lists, 'another'), /class="tr"|trend/i);
  assert.doesNotMatch(draw(text), /class="tr"|trend/i);
});

test('a list that is replaced or no longer used promises no next comparison', () => {
  assert.equal(words(trendSideHtml({ state: 'once' }, true)), 'No trend Compared once.');
  const closed = file(list('2026-05-04', item('A1', 'gap')).toSpliced(2, 0, 'No longer used since: 2026-06-01.'));
  const html = words(draw(closed, [{ state: 'once' }]));
  assert.match(html, /No trend Compared once\./);
  assert.doesNotMatch(html, /next comparison/);
});
