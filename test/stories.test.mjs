// Stories as a place to land: every row of "How far each epic is" asks for the heading of its epic. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { epicsHtml } from '../public/home-blocks.js';
import { spot } from '../public/shared.js';
import { storiesHtml } from '../public/stories.js';

const R = { project: 'shop', view: 'home' };
const card = (number, column) => ({ id: `${number}`, number, key: `SH-${number}`, name: `Ticket ${number}`, column });
const epic = (number, name, cards) => ({ number, key: null, name, body: '', url: 'https://github.com/example/shop/issues/1', groups: [{ title: 'Stories', items: cards.map((c) => ({ number: c.number, state: c.column === 'done' ? 'CLOSED' : 'OPEN' })) }] });
const project = (over) => ({ id: 'shop', columns: [{ id: 'ready', title: 'Ready' }, { id: 'done', title: 'Done' }], cards: [], epics: [], ...over });

/** The rows of Home, as [name, the place it asks for]. */
const asked = (d) => [...epicsHtml(d, R).matchAll(/<li><a href="#\/shop\/stories" data-want-spot="([^"]*)"><strong>([^<]*)/g)].map((m) => [m[2], m[1]]);
/** What stands on Stories under the heading with this id; the heading can take the focus. */
const under = (d, id) => {
  const sections = storiesHtml(d, { project: 'shop', view: 'stories' }).split('<section class="epic">').filter((s) => s.includes(`<h2 id="${id}" tabindex="-1">`));
  assert.equal(sections.length, 1, `one heading with id ${id}`);
  return sections[0];
};

test('every row of "How far each epic is", open and finished, asks for the heading of its own epic', () => {
  const [a, b, c] = [card(1, 'ready'), card(2, 'ready'), { ...card(3, 'done'), movedAt: new Date().toISOString() }];
  // Two epics with the same name, and a finished one, which stands in the fold.
  const d = project({ cards: [a, b, c], epics: [epic(90, 'Ordering', [a]), epic(91, 'Ordering', [b]), epic(92, 'Paying', [c])] });
  assert.deepEqual(asked(d), [['Ordering', 'epic-90'], ['Ordering', 'epic-91'], ['Paying', 'epic-92']]);
  assert.match(epicsHtml(d, R), /<details class="rest"[^]*data-want-spot="epic-92"/);
  for (const [id, own] of [['epic-90', a], ['epic-91', b], ['epic-92', c]]) assert.match(under(d, id), new RegExp(`>${own.key}<`));
});

test('a project without epics: "All tickets" asks for the place "All tickets"', () => {
  const d = project({ cards: [card(1, 'ready')] });
  assert.deepEqual(asked(d), [['All tickets', 'epic-none']]);
  assert.match(under(d, 'epic-none'), />All tickets<\/h2>/);
});

test('what is in no epic has a place of its own too', () => {
  const [a, loose] = [card(1, 'ready'), card(2, 'ready')];
  assert.match(under(project({ cards: [a, loose], epics: [epic(90, 'Ordering', [a])] }), 'epic-none'), />Not in an epic<\/h2>/);
});

test('the filter Part narrows Stories the same way, counts what it shows and says what waits for you out of sight', () => {
  const map = { text: '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n\n## Mail\nSends.\n- place: in Shop, module\n' };
  const parts = (...names) => ({ parts: names, whole: false, unknown: [] });
  const [a, b] = [{ ...card(1, 'done'), parts: parts('Cart') }, { ...card(2, 'review'), parts: parts('Mail'), movedAt: '2026-05-01T00:00:00Z' }];
  const d = project({ map, cards: [a, b], epics: [epic(90, 'Ordering', [a, b]), epic(91, 'Paying', [b])], briefs: [], choices: [], chats: [] });
  const r = { project: 'shop', view: 'stories' };
  const html = storiesHtml(d, r, 'm:Cart');
  assert.match(html, />SH-1</);
  assert.doesNotMatch(html, />SH-2<|Paying/);
  assert.match(html, /1 of 1 tickets done/);
  assert.match(html, /<select id="part-filter">/);
  assert.match(html, /class="tag part">Cart</);
  assert.match(html, /This filter hides 1 ticket that waits for you:<\/strong> SH-2\./);
  // A brief without a number is never on Stories, so the filter does not hide it there.
  const brief = { id: 'brief-x', number: null, key: null, name: 'Returns', column: 'brief' };
  const also = storiesHtml({ ...d, cards: [...d.cards, brief], briefs: [{ slug: 'x', status: 'draft', body: '## Why\n\nx' }] }, r, 'm:Cart');
  assert.match(also, /This filter hides 1 ticket that waits/);
  assert.match(storiesHtml(d, r, ''), />SH-2<[^]*1 of 2 tickets done|1 of 2 tickets done[^]*>SH-2</);
  assert.doesNotMatch(storiesHtml({ ...d, map: undefined }, r, 'm:Cart'), /part-filter|tag part/);
});

test('the epic a link asked for keeps its heading when the part leaves it no stories', () => {
  const map = { text: '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n\n## Mail\nSends.\n- place: in Shop, module\n' };
  const a = { ...card(1, 'ready'), parts: { parts: ['Cart'], whole: false, unknown: [] } };
  const d = project({ map, cards: [a], epics: [epic(90, 'Ordering', [a])], briefs: [], choices: [], chats: [] });
  const r = { project: 'shop', view: 'stories' };
  const draw = () => storiesHtml(d, r, 'm:Mail');
  assert.doesNotMatch(draw(), /id="epic-90"/);
  globalThis.location = { hash: '#/shop/stories' };
  Object.assign(spot, { id: 'epic-90', address: '#/shop/stories' });
  assert.match(draw(), /<h2 id="epic-90" tabindex="-1">Ordering<\/h2><p>No tickets in this part\./);
  // Reached: the spot is gone, and a redraw keeps the heading for as long as the address is this one.
  spot.id = null;
  assert.match(draw(), /id="epic-90"/);
  globalThis.location.hash = '#/shop/board';
  assert.doesNotMatch(draw(), /id="epic-90"/);
  globalThis.location.hash = '#/shop/stories';
  Object.assign(spot, { id: 'epic-none', address: '#/shop/stories' });
  assert.match(draw(), /id="epic-none"[^>]*>Not in an epic<\/h2><p>No tickets in this part\./);
  spot.id = null;
  delete globalThis.location;
});

/* Finished epics (AB-339). */

const NOW = Date.parse('2026-05-10T12:00:00Z');
const old = (number, movedAt = '2026-05-07T12:00:00Z') => ({ ...card(number, 'done'), epic: 92, movedAt });
const open = { ...card(1, 'ready'), epic: 90 };
const shop = (done = [old(3)], cards = [open]) => project({ cards: [...cards, ...done], epics: [...(cards.length ? [epic(90, 'Ordering', cards)] : []), epic(92, 'Paying', done)] });
const drawn = (d) => storiesHtml(d, { project: 'shop', view: 'stories' }, '', NOW);
const box = (html) => /<input type="checkbox" id="finished-epics"( checked)?> Show finished epics \((\d+)\)/.exec(html);
/** With these folds kept in the browser. */
const keeping = (folds, fn) => {
  globalThis.localStorage = { getItem: (key) => (key === 'lanes:shop' ? JSON.stringify(folds) : null) };
  try {
    return fn();
  } finally {
    delete globalThis.localStorage;
  }
};

test('Stories leaves a finished epic out, and the tick box above the list counts it', () => {
  const html = drawn(shop());
  assert.doesNotMatch(html, />Paying<|>SH-3</);
  assert.match(html, />Ordering</);
  assert.equal(box(html)[2], '1');
  assert.equal(box(html)[1], undefined);
  assert.ok(html.indexOf('finished-epics') < html.indexOf('<section'));
});

test('ticked, the finished epic is on Stories again, in its usual place', () => {
  const html = keeping({ 'board/finished': true }, () => drawn(shop()));
  assert.equal(box(html)[1], ' checked');
  assert.ok(html.indexOf('>Ordering<') < html.indexOf('>Paying<'));
});

test('an epic with a ticket of yesterday stays on Stories, and there is no tick box', () => {
  const html = drawn(shop([old(3), old(4, '2026-05-09T12:00:00Z')]));
  assert.match(html, />Paying</);
  assert.equal(box(html), null);
});

test('a link to a finished epic shows it on Stories while the box is off', () => {
  globalThis.location = { hash: '#/shop/stories' };
  Object.assign(spot, { id: 'epic-92', address: '#/shop/stories' });
  try {
    const html = drawn(shop());
    assert.match(html, /<h2 id="epic-92"[^]*>SH-3</);
    assert.equal(box(html)[1], undefined);
  } finally {
    Object.assign(spot, { id: null, address: null });
    delete globalThis.location;
  }
});

test('with only finished epics Stories lists them, without a tick box; tickets in no epic stay', () => {
  const only = drawn(shop([old(3)], []));
  assert.match(only, />Paying</);
  assert.equal(box(only), null);
  const loose = drawn({ ...shop([old(3)], []), cards: [old(3), { ...old(5), epic: null }] });
  assert.match(loose, />Not in an epic<[^]*>SH-5</);
  assert.doesNotMatch(loose, />Paying</);
  assert.equal(box(loose)[2], '1');
});

test('with a part chosen Stories hides no finished epic', () => {
  const map = { text: '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n' };
  const cart = (c) => ({ ...c, parts: { parts: ['Cart'], whole: false, unknown: [] } });
  const d = { ...shop([cart(old(3))], [cart(open)]), map, briefs: [], choices: [], chats: [] };
  const html = storiesHtml(d, { project: 'shop', view: 'stories' }, 'm:Cart', NOW);
  assert.match(html, />Paying<[^]*>SH-3</);
  assert.equal(box(html), null);
});
