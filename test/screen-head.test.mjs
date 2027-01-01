import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenHeadHtml } from '../public/screen-head.js';
import { specsHtml } from '../public/specs.js';

const HEADS = {
  adr: ['ADR', 'Each card is one decision about how X is built. The agents read the whole file behind it before they build, and the reviewer checks every pull request against it.', 'Source: the files in docs/adr/.'],
  design: ['Design system', 'Each card is one rule for how X looks and behaves on the screen. The designer and the coders read the whole file before they draw or build.', 'Source: docs/design/.'],
  security: ['Security', 'What can go wrong in X and what is done against it, written by the security specialist. The agents build against it; you decide what changes.', 'Source: docs/security.md.'],
  specs: ['Specs', 'How X works, in one drawing of the whole product and views that each answer one question. A click puts a part in the middle. The agents read the whole map behind it before they plan and build.', 'Source: every view is drawn from docs/map.md; “What it is” and the story come from the README.'],
};

test('each screen under Context has its title, two sentences with the name of the project made safe, and its source', () => {
  const safe = '&lt;b&gt;&quot;Shop&quot; &amp; co&lt;/b&gt;';
  for (const [screen, [title, sentences, source]] of Object.entries(HEADS)) {
    const html = screenHeadHtml(screen, { name: '<b>"Shop" & co</b>' });
    assert.equal(html, `<header class="screen-head"><h1>${title}</h1><p>${sentences.replace('X', () => safe)}</p><p class="muted">${source}</p></header>`, screen);
  }
});

test('a screen without a text gives nothing', () => {
  for (const screen of ['home', 'board', 'constructor', '', undefined]) assert.equal(screenHeadHtml(screen, { name: 'X' }), '', String(screen));
});

test('Specs starts with the head, with a map, without one and when it could not be read', () => {
  const ui = { ic: () => '', href: () => '#', say: () => '', folds: {} };
  const map = { text: '# When\n1. **Go.** Something.\n\n# Parts\n\n## Shop\nSells.\n- place: middle\n' };
  for (const d of [{ name: 'Shop', map }, { name: 'Shop' }, { name: 'Shop', mapUnread: 'no' }]) {
    const html = specsHtml(d, { project: 'demo' }, null, ui);
    assert.match(html, /^<div class="m-(page|empty)"><header class="screen-head"><h1>Specs<\/h1>/);
    assert.equal(html.match(/<h1/g).length, 1);
  }
});

test('Per plan on Team has its head', () => {
  assert.equal(screenHeadHtml('plans', { name: 'X' }), '<header class="screen-head"><h1>Team</h1><p>One plan at a time: its numbers, next to what the architect learned from it. Plans differ in size, so the board does not compare them.</p><p class="muted">Source: the plans and look-backs on this computer.</p></header>');
});
