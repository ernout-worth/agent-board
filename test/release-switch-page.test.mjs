// The block "By itself" on the card (AB-313): every picture of sketch 2 and the four cards of sketch 1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goneText, releaseSwitchClick, releaseSwitchKey, releaseSwitchHtml, switchState, timeHint } from '../public/release-switch.js';
import { envCardsHtml } from '../public/releases-view.js';
import { state } from '../public/shared.js';

const now = new Date(2026, 4, 4, 14, 0).getTime();
const env = (auto = {}, name = 'test') => ({ name, rows: [], auto: { show: 'switch', on: false, at: '07:00', since: null, built: true, why: null, says: null, failed: null, waits: 0, ...auto } });
const idle = { asking: null, editing: null, typed: null, busy: null, error: null, said: null };
const html = (auto, ui = {}) => releaseSwitchHtml(env(auto), { ...idle, ...ui }, now);
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const on = { on: true, since: new Date(2026, 4, 4, 14, 0).toISOString(), waits: 8, next: new Date(2026, 4, 5, 7, 0).toISOString() };

test('picture 1: off, with a button that is not pressed', () => {
  assert.match(html(), /<button type="button" class="quiet" id="rs-test-switch" data-rs="switch" data-env="test" aria-pressed="false">Release by itself: off<\/button>/);
  assert.match(text(html()), /By itself Release by itself: off Turn it on to release every day at a time you choose, and to get the button “Release now”\./);
});

test('picture 2: the question, with the words of the sketch, and the keyboard goes to it and not to "Turn on"', () => {
  const h = html({ waits: 8 }, { asking: 'test' });
  for (const words of ['Let test release by itself?', 'When: once a day, at a moment the lead finds good, and when you click “Release now”. Only when there is something new, the tests pass and the project is not on pause.',
    'Who does it: the lead, in the project’s own way and with its own checks. Where releasing is done with a pull request, the lead may merge that one without your click. The board only says when.', 'What you may notice: it can change while you are testing, and a new version can change or remove test data. The lead says so here first when that is known.',
    'What it costs: some tokens for each release.', '8 tickets wait now. They go at the first moment, not at once.',
    'This is a brake against mistakes, not a lock: only your click here moves the switch, but the board can’t stop a release that someone starts outside it.', 'Turn on', 'Cancel']) assert.ok(text(h).includes(words), words);
  assert.match(h, /class="confirm" id="rs-test-ask"[^>]*tabindex="-1"/);
  assert.match(h, /aria-pressed="false" aria-expanded="true"/);
  assert.match(h, /id="rs-test-time"[^>]*value="07:00"/);
  assert.match(html({}, { asking: 'test', typed: '1' }), /value="1"/, 'a time that is half typed stays');
});

test('picture 3: on since when, the time, the next moment and what waits', () => {
  const byNow = (more = {}) => ({ hold: null, at: '07:00', next: on.next, reports: true, checks: 'pass', waits: 8, ...more });
  const card = (view, ui = {}) => releaseSwitchHtml({ ...env(on), byNow: view }, { ...idle, ...ui }, now);
  const h = card(byNow());
  assert.match(h, /aria-pressed="true">Release by itself: on since 14:00</);
  assert.match(text(h), /Every day at 07:00 Change the time Next: tomorrow at 07:00, with what is new by then\. 8 tickets wait now\. Release now A brake against mistakes, not a lock\./);
  assert.match(text(card(byNow({ next: new Date(2026, 4, 4, 18, 0).toISOString() }))), /Next: today at 18:00/);
  assert.doesNotMatch(card(byNow(), { editing: 'test' }), /Next:|Release now/, 'not while the time is changed');
  assert.match(card(byNow(), { busy: 'test' }), /data-rs="release"[^>]*disabled/);
  assert.doesNotMatch(html(on), /Release now/, 'nothing where the board says nothing of it');
});

test('picture 4: changing the time says whether today has passed', () => {
  const h = html(on, { editing: 'test', typed: '12:30' });
  assert.match(text(h), /Every day at Save Cancel The time of this computer\. 12:30 has passed today, so the first time is tomorrow\./);
  assert.match(h, /id="rs-test-time"[^>]*value="12:30"/);
  assert.equal(timeHint('15:00', now), 'The time of this computer. The first time is today at 15:00.');
  assert.equal(timeHint('14:00', now), 'The time of this computer. 14:00 has passed today, so the first time is tomorrow.');
  assert.match(timeHint('7', now), /Write it as 07:00/);
});

test('picture 5: after turning it off nothing is asked, and only a release that is going on is said to go on', () => {
  assert.match(text(html({}, { said: { env: 'test', going: true } })), /Release by itself: off Nothing new is asked from now on\. The release that is going on goes on\./);
  assert.doesNotMatch(text(html({}, { said: { env: 'test', going: false } })), /goes on\./);
});

test('picture 6: the board turned it off, with the reason and "OK"', () => {
  const h = html({ says: 'outside' });
  assert.match(text(h), /Release by itself was turned off: its file was changed outside the board\. Turn it on again if you want it\. OK/);
  assert.match(h, /data-rs="ok"/);
  for (const why of ['production', 'unknown', 'around', 'unclear', 'nopath', 'unfollowable']) assert.match(html({ why }), /Release by itself was turned off: [^<]+<\/p><p><button[^>]*data-rs="ok"/, why);
  for (const says of ['record', 'unread']) assert.match(html({ says }), /role="alert"/, says);
});

test('picture 7: a click that did not arrive says so on the card', () => {
  const h = html({}, { error: { env: 'test', text: 'The switch did not move: the board could not write it down (EACCES). Try again.' } });
  assert.match(h, /<p class="notice" role="alert">The switch did not move: the board could not write it down \(EACCES\)\. Try again\.<\/p>/);
});

test('the other cards of sketch 1: never for production, kind not known, and why there is no switch', () => {
  assert.match(text(html({ show: 'never' })), /By itself Never\. An environment for customers has no switch: a release here is always your own step\./);
  assert.match(text(html({ show: 'unknown' })), /Kind not known\. docs\/releases\.md does not say what kind of environment this is, so it counts as production: no switch\. Is it only for testing\? Ask the lead to write that down there\./);
  assert.match(text(html({ show: 'around', with: 'winkel' })), /No switch\. The path of this environment is the same as, inside or around that of winkel/);
  assert.match(text(html({ show: 'unfollowable' })), /names no path and no reports for it/);
  for (const show of ['never', 'unknown', 'around', 'nopath', 'unfollowable']) assert.doesNotMatch(html({ show }), /data-rs="switch"/, show);
  assert.equal(html({ show: null }), '', 'a project with only production sees nothing new');
});

test('not built yet: the switch says "Coming later" and can’t be clicked', () => {
  assert.match(html({ built: false }), /disabled aria-describedby="rs-test-later" aria-pressed="false">Release by itself: off<\/button> <span class="muted later-word" id="rs-test-later">Coming later/);
});

test('a returned environment says why it is off', () => {
  assert.match(html({ why: 'gone' }), /did not name this environment for a while/);
});

test('the block stands above everything on the card, and a gone environment has a sentence with "OK"', () => {
  const rel = { environments: [env(on, 'sand')], switchNotes: ['old <one>'], branch: 'main' };
  const h = envCardsHtml({ id: 'p', columns: [] }, rel, { ui: { now } });
  assert.ok(h.indexOf('By itself') < h.indexOf('Latest build'));
  assert.ok(h.includes(goneText('old &lt;one&gt;')));
  assert.equal(switchState('another').asking, null);
});

test('a click on a switch that is off asks first, a double click on "Turn on" answers nothing, and off asks nothing', async (t) => {
  const sent = [];
  const before = [globalThis.location, globalThis.document, globalThis.fetch];
  t.after(() => [globalThis.location, globalThis.document, globalThis.fetch] = before);
  globalThis.location = { hash: '#/p/releases' };
  globalThis.document = { getElementById: () => null };
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: true, json: async () => ({ message: 'Done.' }) });
  const one = env();
  Object.assign(state, { projects: [{ id: 'p' }], data: { id: 'p', releases: { environments: [one] } } });
  const click = (rs, detail = 1) => releaseSwitchClick({ detail, target: { closest: () => ({ dataset: { rs, env: 'test' } }) } });
  await click('switch');
  assert.deepEqual([sent.length, switchState('p').asking], [0, 'test']);
  await click('yes', 2);
  assert.equal(sent.length, 0);
  await click('yes');
  assert.deepEqual(sent, [['/api/projects/p/release-switch', { environment: 'test', on: true, at: '07:00' }]]);
  one.auto.on = true;
  await click('switch');
  assert.deepEqual(sent[1][1], { environment: 'test', on: false });
  assert.ok(switchState('p').said, 'it was on: the card says that nothing new is asked');
  one.auto.on = false;
  await click('ok');
  assert.equal(switchState('p').said, null, '"OK" on a sentence is no turning off');
  // A question that is left open takes no Escape on another screen.
  await click('switch');
  let used = 0;
  const escape = () => releaseSwitchKey({ key: 'Escape', preventDefault: () => used++, target: {} });
  Object.assign(state, { data: { ...state.data, repo: 'o/r' } });
  globalThis.location = { hash: '#/p/board' };
  escape();
  assert.deepEqual([used, switchState('p').asking], [0, 'test']);
  globalThis.location = { hash: '#/p/releases' };
  escape();
  assert.deepEqual([used, switchState('p').asking], [1, null]);
});

test('a name with < in it stays text, in the question and under "No switch"', () => {
  const asked = releaseSwitchHtml({ ...env(), name: '<b>' }, { ...switchState('p'), asking: '<b>' });
  const barred = html({ show: 'unclear', with: '<i>' });
  for (const out of [asked, barred]) assert.doesNotMatch(out, /<[bi]>/);
  assert.match(asked, /&lt;b&gt;/);
  assert.match(barred, /can’t read the path of <code>&lt;i&gt;<\/code>/);
});
