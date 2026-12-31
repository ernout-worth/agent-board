// When a release may be asked (AB-314): what holds it, the daily moment, and how far an ask is. Everything is invented.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEGIN_WAIT, checksOf, dueMoment, holdOf, lastMoment, LATE, makeAsk, newsOf, outcomeOf, PATIENCE, progressOf, sinceCommit, standingOf, tendedAsk } from '../src/release-round.mjs';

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
  const deployments = [deployment(1, 'SUCCESS', iso(1, 7), sha('2')), deployment(2, 'FAILURE', iso(2, 7), sha('5'))];
  assert.equal(sinceCommit({ reports: true, deployments, rows, now }), sha('1'), 'the failed one does not count, and a build gives what it was built from');
  assert.equal(sinceCommit({ reports: true, deployments: [deployment(2, 'FAILURE', iso(2, 7))], rows, now }), null);
  assert.equal(sinceCommit({ reports: false, rows, now }), sha('1'));
  assert.equal(sinceCommit({ reports: false, rows: [], now }), null);
  assert.equal(sinceCommit({ reports: true, deployments: undefined, rows, now }), undefined);
  assert.equal(newsOf({ since: undefined, compare: null }), null, 'deployments that were never read: not “everything is new”');
  assert.equal(newsOf({ since: undefined, compare: compare([]) }), null);
});

const playing = { paused: false, since: null, changedAt: null };
const due = (now, more = {}) => dueMoment({ at: '07:00', changedAt: iso(1, 9), pause: playing, kept: undefined, now, ...more });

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
  const of = (rows, now = at(3, 9)) => progressOf(asked(), { reports: false, rows, now });
  const before = build(sha('2'), sha('1'));
  assert.equal(of([before]).stage, 'not-begun');
  assert.equal(of([before], at(3, 7, 1)).stage, 'asked');
  const merged = of([build(sha('7'), sha('6'), iso(4, 1)), build(sha('5'), sha('4'), iso(3, 8)), before]);
  assert.deepEqual([merged.stage, merged.row.commit], ['merged', sha('5')]);
  assert.equal(of([]).stage, 'not-begun', 'unread builds merge nothing');
});

test('the ten minutes do not count the time on pause', () => {
  const look = (ask, pause, now) => tendedAsk(ask, { on: true, pause, progress: { stage: 'asked' }, now });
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
  const facts = { on: false, pause: playing, now: at(3, 7, 1) };
  assert.equal(tendedAsk(asked(), { ...facts, progress: { stage: 'asked' } }).withdrawn, iso(3, 7, 1));
  assert.equal(tendedAsk(asked(), { ...facts, progress: { stage: 'not-begun' } }).withdrawn, iso(3, 7, 1));
  const begun = asked();
  assert.equal(tendedAsk(begun, { ...facts, progress: { stage: 'begun' } }), begun);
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

test('an ask names the newest deployment, or without reports the newest build', () => {
  const made = makeAsk({ n: 3, by: 'daily', now: at(3, 9), reports: true, deployments: [old, deployment(9, 'SUCCESS', iso(2, 7))], moment: iso(3, 7), late: true, commit: sha('1'), tickets: [] });
  assert.deepEqual([made.n, made.by, made.at, made.after, made.late, made.moment], [3, 'daily', iso(3, 9), 9, true, iso(3, 7)]);
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: true, deployments: [] }).after, null);
  assert.equal(makeAsk({ n: 1, by: 'you', now: 0, reports: false, rows: [{ kind: 'change', commit: sha('3'), prs: [] }, build(sha('2'), sha('1'))] }).build, sha('2'));
});
