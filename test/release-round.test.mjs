// When a release may be asked (AB-314): what holds it, the daily moment, and how far an ask is. Everything is invented.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEGIN_WAIT, checksOf, dueMoment, holdOf, lastMoment, LATE, makeAsk, mergedSince, newsOf, outcomeOf, PATIENCE, progressOf, sinceCommit, standingOf, tendedAsk, dueWant, NOT_NOW, notNow, prMayGo } from '../src/release-round.mjs';

// Local parts, so the moments are the same in every time zone.
const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).getTime();
const iso = (day, h, m = 0) => new Date(at(day, h, m)).toISOString();
const sha = (c) => c.repeat(40);
const deployment = (id, state, when, commit = sha('a')) => ({ databaseId: id, createdAt: when, commitOid: commit, statuses: { nodes: state ? [{ state, createdAt: when }] : [] } });
const build = (commit, built, when = iso(1, 7)) => ({ kind: 'build', commit, built, at: when, prs: [{ number: 1 }] });
const quiet = { going: false, open: false, again: false, stands: null };
const fine = { on: true, paused: false, standing: quiet, news: true, checks: 'pass' };
const everyone = ['daily', 'you', 'lead'];
const holds = (facts) => everyone.map((by) => holdOf({ ...fine, ...facts }, by));

test('each row of the table holds the daily moment, the button and the lead', () => {
  assert.deepEqual(holds({}), [null, null, null]);
  assert.deepEqual(holds({ checks: 'none' }), [null, null, null], 'GitHub runs no tests: that holds nothing');
  const rows = [
    ['off', { on: false }],
    ['paused', { paused: true }],
    ['busy', { standing: { ...quiet, going: true } }],
    ['busy', { standing: { ...quiet, open: true } }],
    ['nothing', { news: false }],
    ['fails', { checks: 'fail' }],
    ['running', { checks: 'running' }],
    ['tests-unknown', { checks: 'unknown' }],
    ['tests-unknown', { checks: undefined }],
    ['news-unknown', { news: null }],
  ];
  for (const [why, facts] of rows) assert.deepEqual(holds(facts), [why, why, why], why);
  for (const stands of ['failed', 'quiet', 'unknown']) assert.deepEqual(holds({ standing: { ...quiet, stands } }), ['stands', null, 'stands'], stands);
  assert.equal(holdOf({ ...fine, standing: { ...quiet, open: true, again: true } }, 'you'), null, 'not begun without a reason: you may ask again');
  assert.equal(holdOf({ ...fine, standing: { ...quiet, open: true, again: true } }, 'daily'), 'busy');
  assert.equal(holdOf({ ...fine, standing: { ...quiet, open: true, again: true, going: true } }, 'you'), 'busy', 'one from outside is going on');
});

test('with two reasons the first of the table counts', () => {
  assert.equal(holdOf({ ...fine, paused: true, news: false }, 'you'), 'paused');
  assert.equal(holdOf({ ...fine, standing: { ...quiet, going: true }, checks: 'fail' }, 'you'), 'busy');
  assert.equal(holdOf({ ...fine, news: false, checks: 'fail' }, 'daily'), 'nothing');
  assert.equal(holdOf({ ...fine, news: null, checks: 'fail' }, 'daily'), 'fails');
  assert.equal(holdOf({ ...fine, checks: 'fail', standing: { ...quiet, stands: 'failed' } }, 'daily'), 'fails');
});

test('the checks of the main branch: passing, none at all, failing, running or not known', () => {
  const now = at(10, 12);
  const main = (more) => ({ name: 'main', at: iso(1, 7), checks: [], usual: [], came: false, complete: true, ...more });
  const check = (result) => ({ name: 'test', source: 'ci', result });
  assert.equal(checksOf(main(), now), 'none');
  assert.equal(checksOf(main({ checks: [check('SKIPPED')] }), now), 'none');
  assert.equal(checksOf(main({ checks: [check('SUCCESS')] }), now), 'pass');
  assert.equal(checksOf(main({ checks: [check('FAILURE')] }), now), 'fail');
  assert.equal(checksOf(main({ checks: [check('PENDING')] }), now), 'running');
  assert.equal(checksOf(main({ complete: false }), now), 'unknown');
  assert.equal(checksOf(null, now), 'unknown');
});

const prs = [
  { number: 1, mergeCommit: { oid: sha('1') }, body: 'A ticket.' },
  { number: 2, mergeCommit: { oid: sha('2') }, body: `Built from: ${sha('1')}` },
];
const rows = [build(sha('2'), sha('1')), { kind: 'change', commit: sha('3'), prs: [] }];
const compare = (shas, more = {}) => ({ status: 'ahead', shas, total: shas.length, ...more });

test('something new: a ticket, or a commit that is no release', () => {
  const news = (shas, more) => newsOf({ since: sha('0'), compare: compare(shas, more), rows, prs });
  assert.equal(news([sha('1')]), true);
  assert.equal(news([sha('4')]), true, 'a commit without a pull request, outside every environment');
  assert.equal(news([sha('2')]), false, 'only the release itself, as a pull request');
  assert.equal(news([sha('3')]), false, 'only the release itself, as a commit under the path');
  assert.equal(news([sha('2'), sha('3')]), false);
  assert.equal(news([]), false);
  assert.equal(news([], { status: 'identical' }), false);
  assert.equal(news([sha('1')], { status: 'behind' }), false);
  assert.equal(news([sha('2')], { total: 1200 }), null, 'cut off, so what was not read may be new');
  assert.equal(news([sha('1')], { total: 1200 }), true);
  assert.equal(newsOf({ since: sha('0'), compare: null, rows, prs }), null);
  assert.equal(newsOf({ since: null, compare: null }), true, 'no earlier release');
});

test('new counts from the last release that was done, or without reports from the latest build', () => {
  const now = at(2, 12);
  const since = (more) => sinceCommit({ reports: true, rows, prs, now, ...more });
  const deployments = [deployment(1, 'SUCCESS', iso(1, 7), sha('2')), deployment(2, 'FAILURE', iso(2, 7), sha('5'))];
  assert.equal(since({ deployments }), sha('1'), 'the failed one does not count, and a release from the merge of a build gives what it was built from');
  assert.equal(since({ deployments: [deployment(2, 'FAILURE', iso(2, 7))] }), null);
  assert.equal(sinceCommit({ reports: false, rows, now }), sha('1'));
  assert.equal(sinceCommit({ reports: false, rows: [], now }), null, 'read, and no build yet');
  assert.equal(sinceCommit({ reports: false, rows: undefined, now }), undefined, 'never read');
  assert.equal(sinceCommit({ reports: false, rows: [], unread: true, now }), undefined, 'empty after a reading that failed');
  assert.equal(since({ deployments: undefined }), undefined);
  assert.equal(since({ deployments, prs: undefined }), undefined);
  assert.equal(since({ deployments, unread: true }), undefined);
  assert.equal(newsOf({ since: undefined, compare: null }), null, 'deployments that were never read: not “everything is new”');
  assert.equal(newsOf({ since: undefined, compare: compare([]) }), null);
});

const playing = { paused: false, since: null, changedAt: null };
const due = (now, more = {}) => dueMoment({ at: '07:00', changedAt: iso(1, 9), pause: playing, kept: undefined, now, ...more });

test('a build merged in two steps counts from what it was built from, whichever step was released', () => {
  // `rowsOf` keeps only the second step, and the deployment names the first.
  const steps = [...prs, { number: 3, mergeCommit: { oid: sha('6') }, body: `Built from: ${sha('1')}` }];
  const out = sinceCommit({ reports: true, deployments: [deployment(1, 'SUCCESS', iso(1, 7), sha('2'))], rows: [build(sha('6'), sha('1'))], prs: steps, now: at(2, 12) });
  assert.equal(out, sha('1'));
});

test('a moment at or before the kept one is never due, also when the clock is set back', () => {
  const kept = outcomeOf(due(at(3, 7)), null, at(3, 7));
  assert.equal(due(at(3, 6, 10), { kept }), null, 'yesterday’s moment again');
  assert.equal(due(at(3, 7), { kept }), null);
  assert.equal(due(at(2, 8), { kept }), null, 'a day back');
  assert.equal(due(at(4, 7), { kept }).moment, iso(4, 7));
});

test('a kept moment more than a day ahead is replaced by the last one, without asking', () => {
  const kept = { moment: new Date(2027, 4, 3, 7).toISOString(), result: 'asked' };
  const reset = due(at(3, 12), { kept });
  assert.deepEqual([reset.moment, reset.reset], [iso(3, 7), true]);
  const replaced = outcomeOf(reset, null, at(3, 12));
  assert.deepEqual([replaced.moment, replaced.result, replaced.why], [iso(3, 7), 'held', 'clock']);
  assert.equal(due(at(3, 13), { kept: replaced }), null);
  assert.equal(due(at(4, 7), { kept: replaced }).moment, iso(4, 7));
});

test('an ask stamped more than a day ahead can be asked again', () => {
  const ask = asked({ at: new Date(2027, 4, 3, 7).toISOString() });
  assert.equal(progressOf(ask, { deployments: [old], now: at(3, 7) }).stage, 'not-begun');
});

test('a wait that Play or the switch ends is settled', () => {
  const kept = outcomeOf(due(at(3, 7)), 'running', at(3, 7));
  const played = due(at(3, 14), { kept, pause: { paused: false, changedAt: iso(3, 7, 40) } });
  assert.deepEqual([outcomeOf(played, null, at(3, 14)).result, outcomeOf(played, null, at(3, 14)).why], ['held', 'running']);
  assert.equal(outcomeOf(due(at(3, 8), { kept, changedAt: iso(3, 7, 30) }), null, at(3, 8)).result, 'held');
});

test('quiet is judged at the time of the reading, not by the clock', () => {
  const standing = standingOf({ reports: true, takes: 30, deployments: [deployment(1, 'IN_PROGRESS', iso(3, 7, 50))], readAt: at(3, 8), now: at(3, 10) });
  assert.deepEqual([standing.going, standing.stands], [true, null]);
});

test('a withdrawn ask says nothing once something came after it', () => {
  const ask = asked({ withdrawn: iso(3, 8) });
  assert.equal(progressOf(ask, { deployments: [old], now: at(3, 9) }).stage, 'withdrawn');
  assert.equal(progressOf(ask, { deployments: [deployment(6, 'FAILURE', iso(6, 7)), old], now: at(6, 9) }).stage, null);
  const own = makeAsk({ n: 1, by: 'you', now: at(3, 7), reports: false, rows: [build(sha('2'), sha('1'))] });
  assert.equal(progressOf({ ...own, withdrawn: iso(3, 8) }, { rows: [build(sha('5'), sha('4'), iso(4, 7)), build(sha('2'), sha('1'))], now: at(4, 9) }).stage, null);
});

test('without reports, a build that is gone from the rows does not make an older one the result', () => {
  const ask = makeAsk({ n: 1, by: 'you', now: at(3, 7), reports: false, rows: [build(sha('2'), sha('1'), iso(2, 7))] });
  const older = build(sha('8'), sha('7'), iso(1, 7));
  // A second step of the same build takes the place of the row the ask names.
  const step = progressOf(ask, { rows: [build(sha('6'), sha('1'), iso(3, 8)), older], now: at(3, 9) });
  assert.deepEqual([step.stage, step.row.commit], ['merged', sha('6')]);
  assert.equal(progressOf(ask, { rows: [older], now: at(3, 9) }).stage, 'not-begun');
});

test('an ask made before the document said reports is not begun by an old deployment', () => {
  const rows = [build(sha('2'), sha('1'))];
  const ask = makeAsk({ n: 1, by: 'you', now: at(3, 7), reports: false, rows });
  assert.equal(standingOf({ ask, reports: true, deployments: [old], readAt: at(3, 7), rows, now: at(3, 7, 1) }).progress.stage, 'asked');
});

test('the daily moment: once, also after a restart, and only the last one', () => {
  const first = due(at(3, 7));
  assert.deepEqual([first.moment, first.late, first.expired], [iso(3, 7), false, false]);
  const kept = outcomeOf(first, null, at(3, 7));
  assert.equal(kept.result, 'asked');
  assert.equal(due(at(3, 12), { kept: JSON.parse(JSON.stringify(kept)) }), null, 'kept, so a restart does not do it again');
  assert.equal(due(at(4, 6, 59), { kept }), null);
  assert.equal(due(at(4, 7), { kept }).moment, iso(4, 7));
  const off = due(at(8, 9), { kept });
  assert.deepEqual([off.moment, off.late], [iso(8, 7), true], 'five days off: the last moment, once');
  const asleep = due(at(3, 8));
  assert.deepEqual([asleep.moment, asleep.late, asleep.until], [iso(3, 7), true, iso(3, 10)]);
  assert.equal(due(at(3, 7) + LATE).late, false);
});

test('a moment before the switch went on, or before Play, asks nothing', () => {
  assert.equal(due(at(3, 9), { changedAt: iso(3, 8) }), null, 'switched on after it');
  assert.equal(due(at(3, 9), { changedAt: null }), null);
  assert.equal(due(at(3, 9), { pause: { paused: false, changedAt: iso(3, 8) } }), null, 'on pause during it');
  assert.equal(due(at(4, 7), { pause: { paused: false, changedAt: iso(3, 8) } }).moment, iso(4, 7));
  const paused = due(at(3, 7), { pause: { paused: true, changedAt: iso(2, 8) } });
  assert.equal(outcomeOf(paused, 'paused', at(3, 7)).result, 'held', 'on pause the moment passes');
});

test('the days the clock changes have one moment', (t) => {
  const zone = process.env.TZ;
  t.after(() => (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));
  process.env.TZ = 'Europe/Amsterdam';
  for (const [name, month, day] of [['spring', 2, 29], ['autumn', 9, 25]]) {
    const seen = new Set();
    for (let now = new Date(2026, month, day, 0, 0).getTime(); now < new Date(2026, month, day, 23, 0).getTime(); now += 10 * 60_000) {
      const moment = lastMoment('02:30', now);
      if (moment.getDate() === day) seen.add(moment.getTime());
      assert.ok(moment.getTime() <= now, name);
    }
    assert.equal(seen.size, 1, name);
  }
});

test('tests that still run, and a GitHub that can’t be read, get two hours', () => {
  for (const why of ['running', 'tests-unknown', 'news-unknown']) {
    let kept = outcomeOf(due(at(3, 7)), why, at(3, 7));
    assert.deepEqual([kept.result, kept.why, kept.until], ['waiting', why, iso(3, 9)]);
    const soon = due(at(3, 8), { kept });
    assert.equal(outcomeOf(soon, null, at(3, 8)).result, 'asked', `${why}: in time`);
    assert.deepEqual([outcomeOf(soon, 'fails', at(3, 8)).result, outcomeOf(soon, 'fails', at(3, 8)).why], ['held', 'fails'], `${why}: they fail in time`);
    kept = outcomeOf(soon, why, at(3, 8));
    const late = due(at(3, 9), { kept });
    assert.equal(late.expired, true);
    assert.deepEqual([outcomeOf(late, null, at(3, 9)).result, outcomeOf(late, null, at(3, 9)).why], ['held', why], 'never done: nothing goes, also when it passes after that');
  }
  assert.equal(outcomeOf(due(at(3, 7)), 'nothing', at(3, 7)).result, 'held', 'all other reasons count at once');
  const woke = due(at(3, 11));
  assert.equal(outcomeOf(woke, 'news-unknown', at(3, 11)).until, new Date(at(3, 11) + PATIENCE).toISOString(), 'a late look counts from itself');
});

const asked = (more = {}) => ({ n: 1, by: 'you', at: iso(3, 7), after: 5, build: sha('2'), ...more });
const old = deployment(5, 'SUCCESS', iso(1, 7));

test('asked, then what the project reports: only a newer deployment than the one the ask names', () => {
  const of = (deployments, now = at(3, 7, 1), ask = asked()) => progressOf(ask, { reports: true, deployments, rows: [], now }).stage;
  assert.equal(of([old]), 'asked');
  assert.equal(of([old], at(3, 7) + BEGIN_WAIT - 1), 'asked');
  assert.equal(of([old], at(3, 7) + BEGIN_WAIT), 'not-begun');
  assert.equal(of([old, deployment(6, 'QUEUED', iso(1, 1))]), 'begun', 'whatever its clock says');
  assert.equal(of([old], at(3, 9), asked({ after: null })), 'begun');
  assert.equal(of([old], at(3, 9), asked({ withdrawn: iso(3, 8) })), 'withdrawn');
  assert.equal(progressOf(undefined, { reports: true, deployments: [], rows: [], now: 0 }).stage, null);
  const own = progressOf(asked(), { reports: true, deployments: [deployment(7, 'SUCCESS', iso(3, 8)), deployment(6, 'SUCCESS', iso(3, 7, 2)), old], rows: [], now: at(3, 9) });
  assert.equal(own.release.databaseId, 6, 'the first one after the ask is its own');
});

test('a project without reports: merged at the first build after the ask', () => {
  const of = (rows, now = at(3, 9)) => progressOf(asked({ after: undefined }), { rows, now });
  const before = build(sha('2'), sha('1'));
  assert.equal(of([before]).stage, 'not-begun');
  assert.equal(of([before], at(3, 7, 1)).stage, 'asked');
  const merged = of([build(sha('7'), sha('6'), iso(4, 1)), build(sha('5'), sha('4'), iso(3, 8)), before]);
  assert.deepEqual([merged.stage, merged.row.commit], ['merged', sha('5')]);
  assert.equal(of([]).stage, 'not-begun', 'unread builds merge nothing');
});

test('the ten minutes do not count the time on pause', () => {
  const look = (ask, pause, now) => tendedAsk(ask, { sw: { on: true, since: iso(1, 9) }, pause, progress: { stage: 'asked' }, now });
  let ask = look(asked(), { paused: true, since: iso(3, 7, 2), changedAt: iso(3, 7, 2) }, at(3, 7, 3));
  assert.equal(ask.pausedFrom, iso(3, 7, 2));
  const state = (a, now) => progressOf(a, { reports: true, deployments: [old], rows: [], now }).stage;
  assert.equal(state(ask, at(3, 9)), 'asked', 'still on pause');
  ask = look(ask, { paused: false, changedAt: iso(3, 8, 2) }, at(3, 8, 3));
  assert.deepEqual([ask.pausedMs, 'pausedFrom' in ask], [60 * 60_000, false]);
  assert.equal(state(ask, at(3, 8, 9)), 'asked');
  assert.equal(state(ask, at(3, 8, 10)), 'not-begun');
});

test('the switch goes off before it began: withdrawn; a release that began goes on', () => {
  const facts = { sw: { on: false }, pause: playing, now: at(3, 7, 1) };
  assert.equal(tendedAsk(asked(), { ...facts, progress: { stage: 'asked' } }).withdrawn, iso(3, 7, 1));
  assert.equal(tendedAsk(asked(), { ...facts, progress: { stage: 'not-begun' } }).withdrawn, iso(3, 7, 1));
  const begun = asked();
  assert.equal(tendedAsk(begun, { ...facts, progress: { stage: 'begun' } }), begun);
  const again = { ...facts, sw: { on: true, since: iso(3, 7, 1) }, progress: { stage: 'asked' } };
  assert.equal(tendedAsk(asked(), again).withdrawn, iso(3, 7, 1), 'off and on again since the ask');
  assert.equal(tendedAsk(begun, { ...again, sw: { on: true, since: iso(3, 6) } }), begun);
});

test('where an environment stands: going, asked again, and what stands still', () => {
  const of = (deployments, more = {}) => standingOf({ ask: undefined, reports: true, takes: 30, deployments, readAt: at(3, 8), rows: [], now: at(3, 8), ...more });
  assert.equal(of([deployment(1, 'IN_PROGRESS', iso(3, 7, 50))]).going, true);
  assert.equal(of([deployment(1, 'QUEUED', iso(3, 7, 50))]).going, true);
  const silent = of([deployment(1, 'IN_PROGRESS', iso(3, 6))]);
  assert.deepEqual([silent.going, silent.stands], [false, 'quiet']);
  assert.equal(of([deployment(1, 'FAILURE', iso(3, 6))]).stands, 'failed');
  assert.equal(of([deployment(1, 'FAILURE', iso(2, 6)), deployment(2, 'SUCCESS', iso(3, 6))]).stands, null, 'a release that is done sets it going again');
  assert.equal(of([old], { ask: asked() }).again, true);
  assert.equal(of([old], { ask: asked({ note: 'The build machine is busy.' }) }).again, false);
});

test('an older release that goes on holds all three, also next to a newer one that is done or failed', () => {
  for (const newer of ['SUCCESS', 'FAILURE']) {
    const standing = standingOf({ reports: true, takes: 30, deployments: [deployment(1, 'IN_PROGRESS', iso(3, 6, 55)), deployment(2, newer, iso(3, 6, 58))], rows: [], readAt: at(3, 7), now: at(3, 7) });
    assert.deepEqual([standing.going, holds({ standing })], [true, ['busy', 'busy', 'busy']], newer);
  }
});

test('an ask that has not begun holds the daily moment and the lead, and not your click', () => {
  const standing = standingOf({ ask: asked({ at: iso(3, 6) }), reports: true, takes: 30, deployments: [old], rows: [], readAt: at(3, 7), now: at(3, 7) });
  assert.equal(standing.progress.stage, 'not-begun');
  assert.deepEqual(holds({ standing }), ['busy', null, 'busy']);
});

test('a release that ended in a way that is not known stands still', () => {
  const standing = standingOf({ reports: true, takes: 30, deployments: [deployment(1, 'INACTIVE', iso(3, 6))], rows: [], readAt: at(3, 7), now: at(3, 7) });
  assert.deepEqual([standing.stands, holds({ standing })], ['unknown', ['stands', null, 'stands']]);
});

test('a second look at a late moment keeps the time until which the board looks', () => {
  const first = due(at(3, 8));
  const again = due(at(3, 9), { kept: outcomeOf(first, 'running', at(3, 8)) });
  assert.deepEqual([first.late, again.until, again.first], [true, first.until, first.first]);
  assert.equal(due(at(3, 10, 30), { kept: outcomeOf(again, 'running', at(3, 9)) }).expired, true);
});

test('an ask names the newest deployment, or without reports the newest build', () => {
  const made = makeAsk({ n: 3, by: 'daily', now: at(3, 9), reports: true, deployments: [old, deployment(9, 'SUCCESS', iso(2, 7))], moment: iso(3, 7), late: true, commit: sha('1'), tickets: [] });
  assert.deepEqual([made.n, made.by, made.at, made.after, made.late, made.moment], [3, 'daily', iso(3, 9), 9, true, iso(3, 7)]);
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: true, deployments: [] }).after, null);
  // The newest commit under the path is kept with the ask, also when nothing is there yet.
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: true, deployments: [], top: sha('4') }).top, sha('4'));
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: false, rows: [], top: null }).top, null);
  assert.deepEqual([made.commit, made.tickets, made.reason], [sha('1'), [], undefined]);
  assert.equal(makeAsk({ n: 1, by: 'lead', now: 0, reports: true, deployments: [], reason: 'Done.' }).reason, 'Done.');
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: false, rows: [{ kind: 'change', commit: sha('3'), prs: [] }, build(sha('2'), sha('1'))] }).build, sha('2'));
});

test('a release that may take longer than 30 minutes still goes on after 45, and holds all three', () => {
  const deployments = [deployment(1, 'IN_PROGRESS', iso(3, 6, 15))];
  const of = (takes) => standingOf({ reports: true, takes, deployments, rows: [], readAt: at(3, 7), now: at(3, 7) });
  assert.deepEqual([of(90).going, of(90).stands, holds({ standing: of(90) })], [true, null, ['busy', 'busy', 'busy']]);
  assert.deepEqual([of(30).going, of(30).stands], [false, 'quiet']);
});

// The lead’s own moment, and whether a release may begin (AB-315).
const sw = { on: true, since: iso(1, 7), at: '07:00' };
const wanted = (more = {}) => dueWant({ want: { reason: 'x', at: iso(3, 10) }, sw, pause: playing, now: at(3, 10, 1), ...more });

test('the lead’s own moment counts once, is waited for two hours, and is over after Play', () => {
  assert.deepEqual([wanted().moment, wanted().late, wanted().expired, wanted().until], [iso(3, 10), false, false, iso(3, 12)]);
  assert.equal(wanted({ want: undefined }), null);
  assert.equal(wanted({ pause: { paused: true } }), null);
  assert.equal(wanted({ sw: { ...sw, since: iso(3, 11) } }), null, 'said before the switch went on');
  assert.notEqual(wanted({ sw: { on: false } }), null, 'off is a reason to refuse, and the lead hears it');
  for (const result of ['asked', 'held']) assert.equal(wanted({ kept: { moment: iso(3, 10), result } }), null, result);
  assert.equal(wanted({ kept: { moment: iso(3, 11), result: 'held' } }), null, 'an older one');
  assert.notEqual(wanted({ kept: { moment: iso(3, 9), result: 'held' } }), null);
  const waiting = { moment: iso(3, 10), result: 'waiting', why: 'running', first: iso(3, 10, 1), late: false };
  assert.deepEqual([wanted({ kept: waiting }).expired, wanted({ kept: waiting, now: at(3, 12) }).expired], [false, true]);
  assert.equal(outcomeOf(wanted({ kept: waiting, now: at(3, 12) }), 'running', at(3, 12)).why, 'running');
  assert.equal(outcomeOf(wanted({ pause: { paused: false, changedAt: iso(3, 10, 30) }, now: at(3, 11) }), null, at(3, 11)).why, 'paused');
  // A board that was not running then: the two hours start at the first look.
  const late = wanted({ now: at(3, 18) });
  assert.deepEqual([late.late, late.expired, late.until], [true, false, iso(3, 20)]);
});

test('the lead’s own moment follows the table: after a failed release only your click asks', () => {
  const standing = standingOf({ reports: true, deployments: [deployment(1, 'FAILURE', iso(2, 7))], readAt: at(3, 10), now: at(3, 10) });
  const of = (by) => holdOf({ on: true, paused: false, standing, news: true, checks: 'pass' }, by);
  assert.deepEqual([of('lead'), of('daily'), of('you')], ['stands', 'stands', null]);
});

const may = (more = {}) => notNow({ sw, paused: false, ask: asked(), n: 1, facts: { reports: true, deployments: [], readAt: at(3, 7) }, now: at(3, 7, 1), ...more });

test('may-release: yes only for the newest ask that the board made and that has not begun, and every other reason says no', () => {
  assert.equal(may(), null);
  assert.equal(may({ now: at(3, 9) }), null, 'asked long ago and not begun');
  const no = {
    paused: { paused: true },
    off: { sw: { on: false } },
    unknown: { facts: { reports: true } },
    none: { ask: undefined },
    number: { n: 2 },
    unproven: { ask: asked({ unproven: true }) },
    withdrawn: { ask: asked({ withdrawn: iso(3, 7) }) },
    begun: { facts: { reports: true, deployments: [deployment(6, 'FAILURE', iso(3, 7))], readAt: at(3, 7) } },
    busy: { ask: asked({ after: 7 }), facts: { reports: true, deployments: [deployment(7, 'IN_PROGRESS', iso(3, 6, 59))], readAt: at(3, 7) } },
  };
  for (const [why, more] of Object.entries(no)) assert.equal(may(more), why, why);
  assert.deepEqual(Object.keys(NOT_NOW).sort(), Object.keys(no).sort());
  assert.equal(may({ sw: { ...sw, since: iso(3, 8) } }), 'withdrawn', 'the switch went off and on again');
  assert.equal(may({ facts: { reports: false } }), 'unknown');
});

test('an ask the board can’t prove holds nothing and says so', () => {
  const ask = asked({ unproven: true });
  const standing = standingOf({ ask, reports: true, deployments: [], readAt: at(3, 7), now: at(3, 7) });
  assert.deepEqual([standing.progress.stage, standing.open, standing.noted], ['unproven', false, false]);
  assert.equal(standingOf({ ask: asked({ note: 'x' }), reports: true, deployments: [], readAt: at(3, 7), now: at(3, 7) }).noted, true);
  assert.equal(standingOf({ ask: asked({ note: 'x', after: 0 }), reports: true, deployments: [deployment(1, 'FAILURE', iso(3, 7))], readAt: at(3, 7), now: at(3, 7) }).noted, false, 'begun');
});

const environments = [{ name: 'sandbox', path: 'env/sandbox/', kind: 'sandbox' }, { name: 'live', path: 'env/live/', kind: 'production' }, { name: 'test', path: 'env/test/', kind: 'test' }];
const release = (more = {}) => ({ state: 'OPEN', intoMain: true, isDraft: false, mergeable: 'MERGEABLE', body: 'Built from: abcdef1', restComplete: true, checks: [{ result: 'SUCCESS' }], files: ['env/sandbox/app.js', 'env/sandbox/a/b'], filesComplete: true, filesMoved: false, headSha: 'c'.repeat(40), fromFork: false, mergeQueue: false, ...more });
const merge = (more, envs = environments, name = 'sandbox') => prMayGo(release(more), name, envs);

test('--pr: yes prints the commit it looked at, and says when no check ran', () => {
  assert.deepEqual(merge(), { commit: 'c'.repeat(40), checks: true });
  for (const checks of [[], [{ result: 'SKIPPED' }]]) assert.deepEqual(merge({ checks }), { commit: 'c'.repeat(40), checks: false });
  assert.deepEqual(merge({ headSha: 'd'.repeat(40) }).commit, 'd'.repeat(40), 'a commit pushed after the yes is another one');
});

test('--pr: each condition says no by itself', () => {
  const no = [
    [{ state: 'MERGED' }, /not open/],
    [{ intoMain: false }, /default branch/],
    [{ isDraft: true }, /draft/],
    [{ mergeable: 'CONFLICTING' }, /has a conflict/],
    [{ mergeable: 'UNKNOWN' }, /not said yet/],
    [{ body: 'Built it from abcdef1' }, /Built from/],
    [{ restComplete: false }, /checks can be seen/],
    [{ checks: [{ result: 'SUCCESS' }, { result: 'FAILURE' }] }, /check fails/],
    [{ checks: [{ result: 'IN_PROGRESS' }] }, /still runs/],
    [{ filesComplete: false }, /files can be seen/],
    [{ files: [] }, /files can be seen/],
    [{ filesMoved: true }, /moves a file/],
    [{ files: ['env/sandbox/a', 'env/sandbox-old/a'] }, /env\/sandbox-old\/a/],
    [{ files: ['env/sandbox/a', 'README.md'] }, /README\.md/],
    [{ files: ['Env/Sandbox/a'] }, /Env\/Sandbox/],
    [{ headSha: null }, /its commit/],
    [{ fromFork: true }, /fork/],
    [{ fromFork: null }, /fork/],
    [{ files: ['env/sandbox/a', '.github/workflows/x.yml'] }, /not under|how releases go/],
  ];
  for (const [more, why] of no) assert.match(merge(more).no ?? 'yes', why, JSON.stringify(more));
});

test('--pr: another environment whose folder can’t be read as one may be this one', () => {
  const odd = [environments[0], { name: 'test', path: 'env/test/', kind: 'test', odd: true }];
  assert.match(merge({}, odd).no, /“test” can’t be read/);
});

test('--pr: never a folder that is the whole repository, and never a change of how releases go', () => {
  const whole = [{ name: 'sandbox', path: '.', kind: 'sandbox' }];
  assert.match(merge({ files: ['app.js'] }, whole).no, /whole repository/);
  const within = (path, file) => merge({ files: [file] }, [{ name: 'sandbox', path, kind: 'sandbox' }]).no ?? 'yes';
  assert.match(within('docs/', 'docs/releases.md'), /how releases go/);
  assert.match(within('.github/', '.github/workflows/release.yml'), /how releases go/);
  assert.equal(within('docs/', 'docs/other.md'), 'yes');
});

test('--pr: production, a folder that is another’s too, or no folder at all is no', () => {
  assert.match(merge({}, environments, 'live').no, /release by itself/);
  assert.match(merge({}, environments, 'nobody').no, /release by itself/);
  const beside = (path) => merge({}, [environments[0], { name: 'test', path, kind: 'test' }]).no ?? 'yes';
  for (const path of ['env/sandbox/', 'env/', 'ENV/Sandbox/deep']) assert.match(beside(path), /also belongs to “test”/, path);
  assert.match(merge({}, [{ name: 'sandbox', kind: 'sandbox', reports: true, path: null }]).no, /no one folder/);
  // A name that stands twice names two folders.
  assert.match(merge({}, [environments[0], { ...environments[0], path: 'env/other/' }]).no, /no one folder/);
});

test('merged since the ask: another commit on top, and in doubt also without one to compare', () => {
  assert.equal(mergedSince({ top: sha('1') }, sha('1')), false);
  assert.equal(mergedSince({ top: null }, null), false);
  for (const [ask, top] of [[{ top: sha('1') }, sha('2')], [{ top: null }, sha('2')], [{}, undefined], [{}, sha('1')], [{ top: sha('1') }, undefined]]) assert.equal(mergedSince(ask, top), true, JSON.stringify([ask, top]));
});
