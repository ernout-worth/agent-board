// What the card says of a release that was asked (AB-314): the pictures of the sketches. Everything is invented.
import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseBlockHtml, releaseLines, releaseNowHtml } from '../public/release-block.js';

const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).toISOString();
const now = Date.parse(at(3, 14, 20));
const ticketLink = (t) => `<a href="#">${t.key} ${t.name}</a>`;
const record = { n: 1, by: 'you', at: at(3, 14, 20), tickets: [{ number: 80, key: 'LS-80', name: 'Hide what is sold out' }] };
const block = (stage, more = {}, { reports = true, report = null, row, release } = {}) =>
  releaseBlockHtml(report, { now, ticketLink, ask: { record: { ...record, ...more }, progress: { stage, row, release }, reports } });
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('asked, by you, by the lead and late by the daily moment', () => {
  assert.equal(text(block('asked')), 'This release Asked Asked at 14:20 by you. The lead picks it up. Not begun yet 1 ticket goes along. LS-80 Hide what is sold out');
  assert.match(text(block('asked', { by: 'lead', reason: 'The epic is finished.' })), /by the lead: “The epic is finished\.”\. Not begun yet/);
  assert.match(text(block('asked', { by: 'daily', at: at(3, 9, 12), moment: at(3, 7), late: true })), /Asked at 09:12 by the daily moment of 07:00: the board was not running then/);
  assert.match(text(block('asked', { at: at(2, 7) })), /Asked yesterday at 07:00 by you/);
  assert.match(text(block('asked', {}, { reports: false })), /does not report how far a release is, so the next thing you see here is that it was merged/);
});

test('asked and not begun: with the lead’s reason, without one, and without reports', () => {
  const early = { at: at(3, 12, 20), by: 'daily' };
  assert.match(text(block('not-begun', { ...early, note: 'The build machine is busy.' })), /Asked, not begun Asked at 12:20 by the daily moment, 2 hours ago\. The lead: “The build machine is busy\.” The board has heard nothing from the project yet/);
  assert.match(text(block('not-begun', early)), /2 hours ago\. The lead has not said why\. Is a session of the lead open\?/);
  assert.match(text(block('not-begun', early, { reports: false })), /2 hours ago, and no build was merged since\. This project does not report how far a release is/);
});

test('asked and GitHub not read: the card says so, and not that the project said nothing', () => {
  const report = { release: null, readAt: at(3, 14), error: 'no answer' };
  for (const stage of ['asked', 'not-begun']) {
    assert.equal(text(block(stage, {}, { report })), 'This release GitHub could not say how the release is now. What stands here was read today at 14:00. Asked Asked at 14:20 by you. Whether it has begun, the board does not know 1 ticket goes along. LS-80 Hide what is sold out', stage);
  }
});

test('merged without reports, and withdrawn', () => {
  const merged = text(block('merged', { by: 'daily', at: at(3, 7) }, { reports: false, row: { at: at(3, 7, 2) } }));
  assert.match(merged, /^The last release ✓ Merged Today at 07:02\. Whether it is there, the board does not know: this project does not report that\. Asked at 07:00 by the daily moment 1 ticket went along\./);
  assert.match(text(block('withdrawn')), /^The last release Withdrawn The switch was turned off before it began, so the ask was withdrawn\. Asked at 14:20 by you$/);
  assert.doesNotMatch(text(block('asked', { tickets: null })), /ticket/i, 'with no earlier release none are named');
});

test('begun: what the project reports, with who asked, or that the board did not', () => {
  const release = { id: 9, state: 'going', since: at(3, 14, 18), lastWord: at(3, 14, 18), spoke: true, began: at(3, 14, 18), tookMinutes: null, quiet: false, description: null, logUrl: null };
  const report = { release, readAt: now, error: null, takes: 30, takesNamed: true, along: null, commit: 'a'.repeat(40) };
  assert.match(text(block('begun', { note: 'On it.' }, { report, release: { databaseId: 9 } })), /The lead: “On it\.” Asked at 14:20 by you · began at 14:18/);
  assert.match(text(block('begun', {}, { report, release: { databaseId: 8 } })), /Not asked by the board/);
  assert.match(text(releaseBlockHtml(report, { now, ticketLink, ask: { record: undefined, progress: { stage: null }, reports: true } })), /Not asked by the board/);
  assert.doesNotMatch(text(releaseBlockHtml(report, { now, ticketLink })), /asked/i, 'where the board asks nothing it says nothing');
});

test('every text from outside is shown as text', () => {
  const html = block('not-begun', { note: '<img src=x>', reason: '<b>' });
  assert.doesNotMatch(html, /<img|<b>/);
  // The lead's reason stands at "asked".
  const reason = block('asked', { by: 'lead', reason: '<b>' });
  assert.match(reason, /&lt;b&gt;/);
  assert.doesNotMatch(reason, /<b>/);
  const button = releaseNowHtml('<b>', view({ notice: '<img src=x>' }), { now });
  assert.match(button, /data-env="&lt;b&gt;"/);
  assert.doesNotMatch(button, /<img|<b>/);
});

const view = (more = {}) => ({ hold: null, at: '07:00', next: at(4, 7), reports: true, checks: 'pass', ...more });
const now7 = (more, busy) => releaseNowHtml('sandbox', view(more), { now, busy });
const held = (hold, result = 'held') => ({ hold, moment: { moment: at(3, 7), result, why: hold, until: at(3, 9) } });

test('the button: there when nothing holds, grey with the reason tied to it when something does', () => {
  assert.match(now7(), /<button type="button" class="quiet" id="rs-sandbox-release" data-rs="release" data-env="sandbox">Release now<\/button>/);
  assert.equal(text(now7()), 'Next: tomorrow at 07:00, with what is new by then. Release now');
  const grey = now7({ hold: 'busy' });
  assert.match(grey, /<p id="rs-sandbox-why">/);
  assert.match(grey, / disabled aria-describedby="rs-sandbox-why">Release now/);
  assert.match(now7({}, true), / disabled>Release now/);
});

test('each reason in the words of the sketches', () => {
  const says = (more) => text(now7(more));
  assert.match(says({ hold: 'busy' }), /One release at a time\. The button comes back when this one is done\./);
  assert.match(says({ hold: 'busy', reports: false }), /when this one is merged/);
  assert.match(says({ hold: 'paused' }), /On pause: nothing is asked, also not at 07:00\. It goes on at the first daily moment after Play\./);
  assert.match(says(held('nothing')), /Nothing new since the last release, so nothing went today at 07:00\. Next: tomorrow at 07:00\./);
  assert.match(says({ hold: 'nothing' }), /^Nothing new since the last release\. Next/);
  assert.match(says({ ...held('fails'), checksUrl: 'https://example.com/checks' }), /✕ Tests fail Nothing went today at 07:00, because the tests of the main branch fail\. Next try: tomorrow at 07:00\. The button comes back as soon as they pass\. See the tests/);
  assert.doesNotMatch(now7({ hold: 'fails', checksUrl: 'javascript:alert(1)' }), /<a /);
  assert.match(says(held('tests-unknown')), /Tests not known Nothing went today at 07:00: GitHub could not say whether the tests pass\./);
  assert.match(says(held('news-unknown')), /Not known What is new could not be read from GitHub, so nothing went today at 07:00\./);
  assert.match(text(releaseNowHtml('sandbox', view(held('running', 'waiting')), { now: Date.parse(at(3, 8)) })), /Tests still running .* The board looks again until 09:00\./);
  assert.match(says({ again: true }), /This one has not begun, so you can ask again\./);
  assert.match(says({ again: true, reports: false }), /Nothing more is asked by itself until this one is merged\. You can ask again\./);
  assert.match(says({ stands: 'failed' }), /Stands still No daily moment until you click “Release now” or a release is done\./);
  assert.match(says({ stands: 'quiet' }), /Stands still The board waits for word from the project\. “Release now” asks again\./);
  assert.match(says({ stands: 'failed', moment: { moment: at(3, 7), result: 'held', why: 'stands' } }), /Nothing went today at 07:00, because the last release failed\./);
  assert.match(says({ checks: 'none' }), /GitHub runs no tests on the main branch\. The project’s own checks decide\./);
});

test('a file of asks that can’t be read says so, and the button is grey', () => {
  const html = now7({ notice: 'The board can’t read the file.' });
  assert.match(html, /role="alert">The board can’t read the file\./);
  assert.match(html, / disabled aria-describedby="rs-sandbox-why">Release now/);
});

test('a release after a withdrawn ask is shown, as one the board did not ask', () => {
  const release = { id: 12, state: 'failed', since: at(3, 14), lastWord: at(3, 14), spoke: true, began: null, tookMinutes: null, quiet: false, description: null, logUrl: null };
  const report = { release, readAt: now, error: null, takes: 30, takesNamed: true, along: null, commit: 'a'.repeat(40) };
  assert.match(text(block(null, {}, { report })), /says: failed .* Not asked by the board/);
  assert.equal(block(null, {}, { reports: false }), '');
});

test('the card says “looks again” only until that time, and names a moment the board has no record of', () => {
  assert.doesNotMatch(now7(held('running', 'waiting')), /looks again/);
  const skipped = { moment: { moment: at(3, 7), result: 'held', why: 'no-record' } };
  assert.match(text(now7(skipped)), /The board has no record of the daily moment of today at 07:00, so it asked nothing then\./);
  assert.doesNotMatch(releaseNowHtml('sandbox', view(skipped), { now: Date.parse(at(4, 8)) }), /no record/);
});

test('what came of today’s moment stays on the card when its reason is over, and a wait goes by its time', () => {
  const at7 = (why) => ({ moment: { moment: at(3, 7), result: 'held', why } });
  assert.equal(text(now7(at7('fails'))), 'Nothing went today at 07:00, because the tests of the main branch failed then. Next: tomorrow at 07:00, with what is new by then. Release now');
  for (const why of ['running', 'busy', 'clock', 'nothing', 'stands', 'tests-unknown', 'news-unknown']) assert.match(text(now7(at7(why))), /^Nothing went today at 07:00, because /, why);
  assert.match(text(now7({ ...at7('fails'), hold: 'busy' })), /failed then\. One release at a time\./);
  // Said once, and not about the day before.
  for (const more of [held('fails'), held('nothing'), { ...at7('stands'), stands: 'failed' }]) assert.equal(text(now7(more)).split('today at 07:00').length, 2);
  assert.doesNotMatch(releaseNowHtml('sandbox', view(at7('fails')), { now: Date.parse(at(4, 8)) }), /Nothing went/);
  // Asked late at night for the moment of the evening before: the board still looks.
  const waiting = { hold: 'running', next: at(3, 23, 30), moment: { moment: at(2, 23, 30), result: 'waiting', why: 'running', until: at(3, 10) } };
  assert.match(text(releaseNowHtml('sandbox', view(waiting), { now: Date.parse(at(3, 8)) })), /The board looks again until 10:00\./);
});

test('a name with a space ties the reason to the button', () => {
  const html = releaseNowHtml('my sandbox', view({ hold: 'busy' }), { now });
  assert.match(html, /<p id="rs-my%20sandbox-why">/);
  assert.match(html, /id="rs-my%20sandbox-release".* aria-describedby="rs-my%20sandbox-why"/);
});

test('an ask that could not be written down is said on the card, and the button stays', () => {
  const html = now7({ unwritten: 'The board could not write it down (EACCES), so nothing was asked.' });
  assert.match(html, /role="alert">The board could not write it down \(EACCES\)/);
  assert.match(html, /data-env="sandbox">Release now/);
  assert.doesNotMatch(now7(), /role="alert"/);
});

test('an ask the board can’t prove says only that it has to be asked again (AB-315)', () => {
  const html = block('unproven', { reason: 'Planted reason', note: 'Planted note' });
  assert.match(text(html), /Ask again .* has to be asked again/);
  assert.doesNotMatch(html, /Planted|Hide what is sold out|14:20/);
  assert.match(releaseLines([{ name: 'sandbox', ask: { record, progress: { stage: 'unproven' } } }]).get('sandbox').text, /Has to be asked again/);
});

test('when the lead wrote why it does not go, the card does not promise the button after “done” alone', () => {
  assert.match(text(now7({ hold: 'busy' })), /One release at a time\. The button comes back when this one is done\./);
  assert.match(text(now7({ hold: 'busy', noted: true })), /What the lead wrote above has to be solved first: the button comes back when this release is done\. Turning the switch off withdraws the ask\./);
  assert.match(text(now7({ hold: 'busy', noted: true, reports: false })), /when this release is merged\./);
});

test('the lead’s warning about test data, its reason and the failure it wrote down stand as plain text', () => {
  assert.match(now7({ warn: 'Orders <b>go</b> & “carts”' }), /Test data may change<\/span> The lead: “Orders &lt;b&gt;go&lt;\/b&gt; &amp; “carts””/);
  assert.doesNotMatch(now7(), /Test data/);
  assert.doesNotMatch(block('not-begun', { note: '<img src=x>' }), /<img/);
  assert.match(block('not-begun', { note: '<img src=x>' }), /The lead: “&lt;img src=x&gt;”/);
  assert.match(block('asked', { by: 'lead', reason: '<img src=x>' }), /“&lt;img src=x&gt;”/);
});

test('a file of notes that can’t be read is said beside a button that still works', () => {
  const html = now7({ unreadNotes: 'The <notes> can’t be read.' });
  assert.match(html, /<p class="notice">The &lt;notes&gt; can’t be read\.<\/p>/);
  assert.doesNotMatch(html, /disabled/);
});
