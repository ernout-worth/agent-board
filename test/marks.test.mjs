import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openMarksHtml, waitsLineHtml } from '../public/decision.js';
import { markHtml, partTagHtml } from '../public/marks.js';

test('every kind gives its class, its words and its sign', () => {
  const sign = (s) => `<span aria-hidden="true">${s}</span> `;
  const kinds = { you: ['waits'], holds: ['holds', '✓'], making: ['making'], open: ['open', '✕'], partly: ['partly', '◐'], later: ['later'], turn: ['turn'], elsewhere: ['elsewhere', '↗'], apart: ['apart', '–'] };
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

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
const bodyOf = (selector) => {
  const rule = rules.find((r) => r.selector === selector);
  assert.ok(rule, `style.css has no rule "${selector}"`);
  return rule.body;
};
const varsOf = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));

test('no rule in style.css gives a question the blue of a ticket that is being made', () => {
  const blue = /--blue|#d3e5f4|#b5d3ea/i;
  assert.match(bodyOf('.state-prereview, .state-building, .tag.making'), blue);
  for (const r of rules.filter((x) => /sev-question/.test(x.selector))) assert.doesNotMatch(r.body, blue, r.selector);
});

const luminance = (hex) => {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  assert.match(h, /^[0-9a-f]{6}$/i, `not a solid colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('the outline of a mark is at least 3 to 1 against every tinted tile, light and dark', () => {
  for (const selector of ['.tag.later', '.tag.turn', '.tag.elsewhere', '.tag.part']) assert.match(bodyOf(selector), /border: 1px \w+ var\(--edge\)/, selector);
  // The first `:root` is the light one, the second the one in `prefers-color-scheme: dark`.
  const [light, over] = rules.filter((r) => r.selector === ':root').map((r) => varsOf(r.body));
  const dark = { ...light, ...over };
  assert.notEqual(dark['--amber-bg'], light['--amber-bg']);
  const tone = varsOf(bodyOf('.tone'));
  const map = { ...tone, ...varsOf(bodyOf('.m-page .tone')) };
  // Every tile that has the class `tone` in a page: its rule, and the colours that hold on it. `.t` is the tile of Home with nothing tinted over it.
  const tiles = { '.t': tone, '.t.why': tone, '.goal': tone, '.ask': tone, '.must': tone, '.m-open': { ...map, ...varsOf(bodyOf('.m-open.tone')) } };
  for (const [mode, root] of [['light', light], ['dark', dark]]) {
    for (const [selector, own] of Object.entries(tiles)) {
      const vars = { ...root, ...own };
      const solid = (value) => (value.startsWith('var(') ? solid(vars[value.slice(4, -1)]) : value);
      const background = bodyOf(selector).match(/background: ([^;}]+)/)[1].trim();
      const ratio = contrast(solid(vars['--edge']), solid(background));
      assert.ok(ratio >= 3, `${selector} in ${mode}: ${ratio.toFixed(2)} to 1`);
    }
  }
});

test('a square of a baseline is at least 3 to 1 against its card and the ground, and the words on its mark 4.5 to 1, light and dark', () => {
  const [light, over] = rules.filter((r) => r.selector === ':root').map((r) => varsOf(r.body));
  const dark = { ...light, ...over };
  assert.notEqual(dark['--red-mark'], light['--red-mark']);
  const squares = readFileSync(new URL('../public/baselines.css', import.meta.url), 'utf8');
  for (const [kind, token] of Object.entries({ gap: 'red-mark', partly: 'ink', nl: 'ink', unk: 'ink', cov: 'green-mark', else: 'edge', na: 'edge' })) {
    assert.match(squares, new RegExp(`\\.q\\.${kind} \\{[^}]*var\\(--${token}\\)`), kind);
    for (const [mode, vars] of Object.entries({ light, dark })) {
      for (const under of ['--paper', '--ground']) {
        const ratio = contrast(vars[`--${token}`], vars[under]);
        assert.ok(ratio >= 3, `${kind} on ${under} in ${mode}: ${ratio.toFixed(2)} to 1`);
      }
    }
  }
  // "Does not apply" has the neutral tag of every mark without a colour, "Arranged elsewhere" only an outline.
  assert.ok(!rules.some((r) => r.selector.includes('.tag.apart')));
  for (const [mode, vars] of Object.entries({ light, dark })) {
    for (const [text, under] of [['--red', '--red-bg'], ['--green', '--green-bg'], ['--ink', '--tag'], ['--ink', '--paper'], ['--ink', '--ground']]) {
      const ratio = contrast(vars[text], vars[under]);
      assert.ok(ratio >= 4.5, `${text} on ${under} in ${mode}: ${ratio.toFixed(2)} to 1`);
    }
  }
});
