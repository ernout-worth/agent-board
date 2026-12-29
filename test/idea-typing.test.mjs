import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildFeedback } from '../src/feedback.mjs';
import { ideaArgs } from '../src/github.mjs';
import { readIdeaRequests, writeIdeaRequest } from '../src/idea-requests.mjs';
import { cleanIdea, ideaBlocks, ideaTitle, MAX_IDEA } from '../src/ideas.mjs';
import { addHtml, inputHtml } from '../public/input.js';
import { demoProject } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

test('the gh calls: label create idea, then issue create with title, text and label only', () => {
  const a = ideaArgs({ repo: 'o/mine', isPrivate: true, text: '  Show earlier orders\n\nOf the same customer.  ' });
  assert.deepEqual(a.label, ['label', 'create', 'idea', '--repo', 'o/mine', '--description', 'An idea, typed on the agent board']);
  assert.deepEqual(a.issue, ['issue', 'create', '--repo', 'o/mine', '--title', 'Show earlier orders', '--body', 'Show earlier orders\n\nOf the same customer.', '--label', 'idea']);
});

test('a long first line is cut at a word, with an ellipsis, and stays within 100 characters', () => {
  const long = `${'word '.repeat(30)}end`;
  const title = ideaTitle(long);
  assert.ok(title.length <= 100);
  assert.ok(title.endsWith('word…'));
  assert.equal(ideaTitle('a   b\tc'), 'a b c');
  assert.equal(ideaTitle('x'.repeat(100)), 'x'.repeat(100));
  assert.equal(ideaTitle('x'.repeat(150)), `${'x'.repeat(99)}…`);
});

test('the function that makes the gh arguments refuses a repository that is public or not known', () => {
  for (const isPrivate of [false, undefined, null, 'true']) assert.throws(() => ideaArgs({ repo: 'o/r', isPrivate, text: 'An idea' }), /not private/);
  assert.match(ideaBlocks(false), /not private/);
  assert.match(ideaBlocks(undefined), /not private/);
  assert.equal(ideaBlocks(true), null);
});

test('empty text and text over 2000 characters are refused with the reason', () => {
  for (const t of ['', '   \n ', undefined, 5]) assert.throws(() => cleanIdea(t), /Type the idea/);
  assert.throws(() => cleanIdea('x'.repeat(MAX_IDEA + 1)), /under 2000 characters. It is 2001 now/);
  assert.equal(cleanIdea('x'.repeat(MAX_IDEA)).length, MAX_IDEA);
  assert.throws(() => ideaArgs({ repo: 'o/r', isPrivate: true, text: ' ' }), /Type the idea/);
});

test('a request for the lead is written and read again, and no half file is left behind', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-ideas-'));
  try {
    assert.deepEqual(await readIdeaRequests(root, 'demo'), {});
    await writeIdeaRequest(root, 'demo', { number: 31, title: 'Gift wrapping', url: 'https://github.com/example/demo/issues/31' });
    const found = await readIdeaRequests(root, 'demo');
    assert.deepEqual(Object.keys(found), ['31']);
    assert.deepEqual({ ...found[31], requestedAt: null }, { number: 31, title: 'Gift wrapping', url: 'https://github.com/example/demo/issues/31', requestedAt: null, status: 'new' });
    assert.ok(!Number.isNaN(Date.parse(found[31].requestedAt)));
    assert.deepEqual(await readdir(join(root, 'data', 'demo', 'ideas')), ['31.json']);
  } finally {
    await removeTempDir(root);
  }
});

test('in the demo a typed idea starts under No epic, and twenty seconds later it is under the epic', () => {
  const d = demoProject();
  const mine = () => buildFeedback({ issues: d.github().issues, isPrivate: true, epics: [{ number: 8, name: 'E · Release', url: 'u', state: 'OPEN' }] }).items.filter((x) => x.source === 'user');
  const added = () => mine().find((x) => x.name === 'Offer a gift card');
  const before = mine().length;
  assert.match(d.addIdea('Offer a gift card'), /^Added/);
  assert.equal(added().epic, null);
  assert.equal(mine().length, before + 1);
  const real = Date.now;
  Date.now = () => real() + 21_000;
  try {
    assert.equal(added().epic.number, 8);
  } finally {
    Date.now = real;
  }
});

const page = (f, more) => inputHtml({ repo: 'example/demo', name: 'Demo' }, { project: 'demo', view: 'feedback' }, f, null, {}, { href: () => '#', ic: () => '', ago: () => 'then', ...more });

test('without anything one line says how to add the first, with the button and no bar of zeros', () => {
  const html = page(buildFeedback({ issues: [], isPrivate: true }));
  assert.match(html, /Nothing here yet\. Write your first idea with “Add”\. Reports from the app of Demo come here by themselves\./);
  assert.match(html, /data-in-add>Add<\/button>/);
  assert.doesNotMatch(html, /data-in-kind|class="seg"/);
});

test('the panel keeps what was typed, shows a refusal, and cannot be pressed twice', () => {
  const html = addHtml({ kind: 'bug', text: 'Half <b>done</b>', part: '', error: 'Type the idea first.', busy: true });
  assert.match(html, /<textarea[^>]*maxlength="2000"[^>]*>Half &lt;b&gt;done&lt;\/b&gt;<\/textarea>/);
  assert.match(html, /role="alert"><strong>This was not added\.<\/strong> Type the idea first\. Your text is still here\./);
  assert.match(html, /<button type="submit" id="add-send" disabled>Adding…/);
  assert.match(html, /id="add-kind-bug" value="bug" checked disabled/);
  assert.match(html, /This goes to GitHub, as an issue in this project's private repository\. Write no names\./);
});

test('the answer after adding is on the page above the list, also when the lead was not told', () => {
  const f = buildFeedback({ issues: [], isPrivate: true });
  const notice = 'Added on GitHub, but the lead was not told. Tell the lead.';
  assert.match(page(f, { notice }), /<p class="notice" role="status">Added on GitHub, but the lead was not told\. Tell the lead\.<\/p>/);
  assert.doesNotMatch(page(f), /class="notice"/);
});
