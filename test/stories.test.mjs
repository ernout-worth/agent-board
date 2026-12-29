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
  const [a, b, c] = [card(1, 'ready'), card(2, 'ready'), card(3, 'done')];
  // Two epics with the same name, and a finished one, which stands in the fold.
  const d = project({ cards: [a, b, c], epics: [epic(90, 'Ordering', [a]), epic(91, 'Ordering', [b]), epic(92, 'Paying', [c])] });
  assert.deepEqual(asked(d), [['Ordering', 'epic-90'], ['Ordering', 'epic-91'], ['Paying', 'epic-92']]);
  assert.match(epicsHtml(d, R), /<details class="rest"[^]*data-want-spot="epic-92"/);
  for (const [id, own] of [['epic-90', a], ['epic-91', b], ['epic-92', c]]) assert.match(under(d, id), new RegExp(`>${own.key}<`));
});

test('a project without epics: "All tickets" asks for the place "All stories"', () => {
  const d = project({ cards: [card(1, 'ready')] });
  assert.deepEqual(asked(d), [['All tickets', 'epic-none']]);
  assert.match(under(d, 'epic-none'), />All stories<\/h2>/);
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
  assert.match(html, /1 of 1 stories done/);
  assert.match(html, /<select id="part-filter">/);
  assert.match(html, /class="tag part">Cart</);
  assert.match(html, /This filter hides 1 ticket that waits for you:<\/strong> SH-2\./);
  // A brief without a number is never on Stories, so the filter does not hide it there.
  const brief = { id: 'brief-x', number: null, key: null, name: 'Returns', column: 'brief' };
  const also = storiesHtml({ ...d, cards: [...d.cards, brief], briefs: [{ slug: 'x', status: 'draft', body: '## Why\n\nx' }] }, r, 'm:Cart');
  assert.match(also, /This filter hides 1 ticket that waits/);
  assert.match(storiesHtml(d, r, ''), />SH-2<[^]*1 of 2 stories done|1 of 2 stories done[^]*>SH-2</);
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
  assert.match(draw(), /<h2 id="epic-90" tabindex="-1">Ordering<\/h2><p>No stories in this part\./);
  // Reached: the spot is gone, and a redraw keeps the heading for as long as the address is this one.
  spot.id = null;
  assert.match(draw(), /id="epic-90"/);
  globalThis.location.hash = '#/shop/board';
  assert.doesNotMatch(draw(), /id="epic-90"/);
  globalThis.location.hash = '#/shop/stories';
  Object.assign(spot, { id: 'epic-none', address: '#/shop/stories' });
  assert.match(draw(), /id="epic-none"[^>]*>Not in an epic<\/h2><p>No stories in this part\./);
  spot.id = null;
  delete globalThis.location;
});
