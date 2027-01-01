// Where the line of the prototype stands on Home. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelector: () => null };
globalThis.localStorage = { getItem: () => '{}', setItem() {} };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { homeHtml } = await import('../public/home.js');

const story = (state) => ({ state });
const view = { epics: [{ stories: [story('built'), story('todo')] }], built: 1, total: 2, unread: false, asOf: null, note: null };
const project = (over = {}) => ({ id: 'shop', name: 'Shop', repo: 'example/shop', cards: [], briefs: [], epics: [], plans: [], chats: [], choices: [], requests: [], problems: [], notices: [], docs: [], columns: [], reviewStats: { prs: [] }, readme: null, prototype: 'prototype', prototypeView: view, ...over });
const ticket = { id: '1', number: 1, key: 'SH-1', name: 'Ticket 1', column: 'building', epic: 9, waitsOn: [], together: [], sessions: [], turn: { who: null } };
const epics = [{ number: 9, name: 'Orders', body: 'All about orders.', groups: [{ name: null, items: [{ number: 1, state: 'OPEN' }] }] }];
const draw = (d) => homeHtml(d, { project: 'shop', view: 'home' });
const LINE = /<a class="pt-total" [^>]*href="#\/shop\/prototype"><strong>Prototype<\/strong>[^]*?50%, 1 of 2 stories built[^]*?<\/a>/g;
const lines = (html) => html.match(LINE)?.length ?? 0;

test('the line stands first in the block of the epics, above them', () => {
  const html = draw(project({ cards: [ticket], epics }));
  assert.equal(lines(html), 1);
  assert.match(html, /<h2>How far each epic is<\/h2>\s*<p class="legend muted">[^]*?<\/p>\s*<a class="pt-total" style="[^"]*border-bottom[^"]*"[^]*?<\/a>\s*<ul class="parts"><li>/);
});

test('without that block the line stands by itself, also for a project that is still starting', () => {
  const running = draw(project());
  assert.doesNotMatch(running, /How far each epic is/);
  assert.equal(lines(running), 1);
  assert.match(running, /<section class="t"><a class="pt-total" style="color:inherit;text-decoration:none" /);
  const starting = draw(project({ repo: null, steps: [{ id: 'brief', now: 'the brief', short: 'Brief', text: 'Write it.', current: true }] }));
  assert.equal(lines(starting), 1);
  assert.match(starting, /<div class="fits"><section class="t"><a class="pt-total" /);
});

test('a project without a prototype has no line and no empty block for it', () => {
  for (const more of [{}, { cards: [ticket], epics }, { steps: [{ id: 'brief', now: 'the brief', short: 'Brief', text: 'Write it.', current: true }] }]) {
    const html = draw(project({ ...more, prototype: null, prototypeView: null }));
    assert.doesNotMatch(html, /Prototype|<section class="t"><\/section>|<div class="fits"><section class="t">/);
  }
});

test('a release that failed adds one line to Home and changes no count of what waits for the user', () => {
  const releases = (state) => ({ environments: [{ name: 'sandbox', kind: 'sandbox', rows: [], auto: { on: true }, report: { release: { state, since: '2026-03-05T07:04:00Z', quiet: false }, readAt: 0, error: null } }] });
  const [without, withIt] = ['done', 'failed'].map((state) => draw(project({ releases: releases(state) })));
  const line = withIt.match(/<p class="home-says">.*?<\/p>/)?.[0];
  assert.ok(line, 'the line is on Home');
  assert.equal(withIt.replace(line, ''), without);
});
