import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMarksHtml, waitsLineHtml } from '../public/decision.js';
import { markHtml, partTagHtml } from '../public/marks.js';

test('every kind gives its class, its words and its sign', () => {
  const sign = (s) => `<span aria-hidden="true">${s}</span> `;
  const kinds = { you: ['waits'], holds: ['holds', '✓'], making: ['making'], open: ['open', '✕'], partly: ['partly', '◐'], later: ['later'], turn: ['turn'] };
  for (const [kind, [cls, s]] of Object.entries(kinds)) {
    assert.equal(markHtml(kind, 'Some words'), `<span class="tag ${cls}">${s ? sign(s) : ''}Some words</span>`, kind);
  }
});

test('the words of a mark are not read as HTML', () => {
  assert.equal(markHtml('later', 'Waits on <b> & "x"'), '<span class="tag later">Waits on &lt;b&gt; &amp; &quot;x&quot;</span>');
});

test('a kind that does not exist throws', () => {
  for (const kind of ['amber', 'constructor', undefined]) assert.throws(() => markHtml(kind, 'x'), /No mark of the kind/);
});

test('the line about waiting on another ticket is drawn as later, not as waiting for you', () => {
  const html = waitsLineHtml({ waitsOn: [{ ref: '#3', key: 'A-3' }] }, () => null);
  assert.match(html, /<span class="tag later">Waits on<\/span>/);
  assert.doesNotMatch(html, /tag waits/);
});

test('an open mark is amber only where the user is asked', () => {
  assert.match(openMarksHtml({ leftOpen: true, column: 'building' }), /tag later">PR merged, issue still open/);
  for (const mark of ['wontClose', 'closedOpenPr']) {
    assert.match(openMarksHtml({ [mark]: true, column: 'review' }), /tag waits/, mark);
    assert.match(openMarksHtml({ [mark]: true, column: 'prereview' }), /tag later/, mark);
  }
});

test('the part of the product is a tag of its own, with its name made safe', () => {
  assert.equal(partTagHtml('Shop & <Till>'), '<span class="tag part">Shop &amp; &lt;Till&gt;</span>');
});
