// The small Markdown reader (public/markdown.js): a link it can't read never stops the page. All text here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdown } from '../public/markdown.js';

const base = 'https://github.com/o/r/blob/HEAD/';
const between = (link) => markdown(`Before.\n\n${link}\n\nAfter.`, 'o/r', { base });

test('a link that can’t be read as an address is its own text, and the rest is drawn', () => {
  for (const url of ['\\\\', '\\\\\\', '\\\\[', '\\\\?x', '\\\\host:x', 'http://[', 'https://']) {
    assert.equal(between(`[odd](${url})`), '<p>Before.</p>\n<p>odd</p>\n<p>After.</p>', url);
  }
});

test('a link that can be read is followed, and what was refused stays refused', () => {
  const link = (href, words) => `<p><a href="${href}" target="_blank" rel="noopener noreferrer">${words}</a></p>`;
  assert.match(between('[a](docs/a.md)'), new RegExp(link(`${base}docs/a.md`, 'a')));
  // The address stays as it was written.
  assert.match(between('[b](https://Example.test)'), new RegExp(link('https://Example.test', 'b')));
  for (const url of ['javascript:x', 'file:///x', '//example.test', '#top']) assert.match(between(`[odd](${url})`), /<p>odd<\/p>/, url);
  assert.doesNotMatch(between('[<b>x</b>](\\\\)'), /<b>/);
});
