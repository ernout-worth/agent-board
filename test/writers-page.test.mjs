// The fold "From someone else" under the columns (AB-332). Every account is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardViewHtml, othersHtml } from '../public/board-view.js';

const NOW = Date.parse('2026-06-02T10:00:00Z');
const other = (number, over = {}) => ({ number, kind: 'issue', title: `Invented ${number}`, account: 'a-visitor', unknown: false, createdAt: '2026-06-01T10:00:00Z', url: `https://example.test/${number}`, ...over });

test('nothing from someone else: no fold', () => {
  assert.equal(othersHtml([], {}, NOW), '');
  assert.equal(othersHtml(undefined, {}, NOW), '');
});

test('one row: title, account, kind, since when and a link, closed at first and with nothing that asks for you', () => {
  const html = othersHtml([other(12)], {}, NOW);
  assert.match(html, /<details class="others" data-fold-id="board\/others"><summary>From someone else \(1\)<\/summary>/);
  assert.match(html, /The team doesn’t start these, and the board doesn’t merge them\. Do you want one\? Tell the lead\./);
  assert.match(html, /Invented 12/);
  assert.match(html, /Issue by <span class="other-account">a-visitor<\/span>, since 1 Jun \d\d:00/);
  assert.match(html, /<a href="https:\/\/example\.test\/12" target="_blank" rel="noopener">#12 on GitHub/);
  assert.doesNotMatch(html, /\btag you\b|Not known/);
});

test('several rows, open when you opened it, and not known says so', () => {
  const html = othersHtml([other(12), other(14, { kind: 'pr', account: null, unknown: true })], { 'board/others': true }, NOW);
  assert.match(html, /data-fold-id="board\/others" open><summary>From someone else \(2\)/);
  assert.equal(html.match(/<li>/g).length, 2);
  assert.match(html, /Pull request by an unknown account/);
  assert.match(html, /tag later[^>]*>[^<]*(<[^>]*>)*Not known/);
});

test('title and account are only ever text', () => {
  const html = othersHtml([other(12, { title: '<img src=x onerror=alert(1)> "quoted"', account: '<b>bold</b>', url: 'https://example.test/"><script>' })], {}, NOW);
  assert.doesNotMatch(html, /<img|<b>|<script>/);
  assert.match(html, /&lt;img src=x/);
  assert.match(html, /&lt;b&gt;bold/);
});

test('the board puts the fold under the columns', () => {
  const d = { columns: [{ id: 'ready', title: 'Ready', hint: '' }], cards: [], epics: [], briefs: [], others: [other(12)] };
  const html = boardViewHtml(d, { project: 'p', view: 'board' }, { now: NOW });
  assert.ok(html.indexOf('class="board') < html.indexOf('class="others"'));
});
