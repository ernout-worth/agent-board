// How far a release is, as the project reports it (AB-312). Every project, release and ticket here is invented.
import assert from 'node:assert/strict';
import test from 'node:test';
import { afterAsking, askAgain, countedCommit, currentRelease, deploymentsOf, doneBefore, environmentReport, releaseCompare, releaseOf, releaseReportsQuery, reportingEnvironments, SLOW, TAKES, withReports } from '../src/release-reports.mjs';
import { environmentsOf, reportingOf, reportLine } from '../src/releases.mjs';
import { buildWordHtml, releaseBlockHtml, saysPutHtml, timeWords } from '../public/release-block.js';

// Times are made with local parts, so the words on the card are the same in every time zone.
const time = (day, h, m = 0) => new Date(2026, 2, day, h, m).toISOString();
const ms = (day, h, m = 0) => Date.parse(time(day, h, m));
const status = (state, at, more = {}) => ({ state, createdAt: at, description: null, logUrl: null, ...more });
const deployment = (id, at, commit, statuses, more = {}) => ({ databaseId: id, createdAt: at, commitOid: commit, description: null, statuses: { nodes: statuses }, ...more });
const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const sandbox = { name: 'sandbox', kind: 'sandbox', reports: true, takes: 30, takesNamed: true };

test('the two lines are read with capitals and in backticks, and no other line is one of them', () => {
  assert.deepEqual(reportLine('  - reports: deployments'), ['reports', 'deployments']);
  assert.deepEqual(reportLine('  * `Reports`: `Deployments`'), ['reports', 'deployments']);
  assert.deepEqual(reportLine('\t+ TAKES : 45 Minutes '), ['takes', '45 minutes']);
  assert.equal(reportLine('- reports: deployments'), null, 'not indented');
  assert.equal(reportLine('  - report: deployments'), null);
  assert.equal(reportLine('  - path: deploy/'), null);
});

test('only "deployments" makes a project report, and lines that differ say nothing', () => {
  const of = (...lines) => reportingOf(lines.map((l) => reportLine(`  - ${l}`)));
  assert.equal(of('reports: deployments').reports, true);
  assert.equal(of('reports: deployments', 'reports: deployments').reports, true);
  assert.equal(of('reports: yes').reports, false);
  assert.equal(of('reports: deployments', 'reports: none').reports, false);
  assert.equal(of().reports, false);
});

test('"takes" is whole minutes from 1 to 720, and otherwise 30 with no time named', () => {
  const of = (...values) => reportingOf(values.map((v) => ['takes', v]));
  assert.deepEqual([of('45 minutes').takes, of('45 minutes').takesNamed], [45, true]);
  assert.equal(of('1 minute').takes, 1);
  assert.equal(of('720 minutes').takes, 720);
  for (const values of [['0 minutes'], ['721 minutes'], ['1.5 minutes'], ['half an hour'], ['45'], ['2 hours'], [''], [], ['10 minutes', '20 minutes']]) {
    assert.deepEqual([of(...values).takes, of(...values).takesNamed], [TAKES, false], values.join(' and '));
  }
  assert.equal(TAKES, 30);
});

test('only test and sandbox environments that report are asked about', () => {
  const env = (name, kind, reports) => ({ name, kind, reports });
  const all = [env('a', 'test', true), env('b', 'sandbox', true), env('c', 'production', true), env('d', null, true), env('e', 'test', false)];
  assert.deepEqual(reportingEnvironments(all).map((e) => e.name), ['a', 'b']);
});

test('every state of GitHub has its meaning, and an unknown one is "not known"', () => {
  const meaning = { SUCCESS: 'done', FAILURE: 'failed', ERROR: 'failed', IN_PROGRESS: 'going', QUEUED: 'waiting', PENDING: 'waiting', WAITING: 'waiting', SOMETHING_NEW: 'unknown', toString: 'unknown' };
  for (const [state, want] of Object.entries(meaning)) {
    assert.equal(releaseOf(deployment(1, time(5, 7), NEW, [status(state, time(5, 7))]), { at: ms(5, 7, 1) }).state, want, state);
  }
  assert.equal(releaseOf(deployment(1, time(5, 7), NEW, []), { at: ms(5, 7, 1) }).state, 'waiting', 'no status yet');
});

test('the last word counts by its time, whatever the order in the answer, and INACTIVE is not a word', () => {
  const of = (...statuses) => releaseOf(deployment(1, time(5, 7), NEW, statuses), { at: ms(5, 9) }).state;
  assert.equal(of(status('SUCCESS', time(5, 7, 6)), status('IN_PROGRESS', time(5, 7, 1))), 'done');
  assert.equal(of(status('IN_PROGRESS', time(5, 7, 1)), status('SUCCESS', time(5, 7, 6))), 'done');
  assert.equal(of(status('SUCCESS', time(5, 7, 6)), status('INACTIVE', time(5, 8))), 'done', 'an older release that became inactive stays done');
  assert.equal(of(status('INACTIVE', time(5, 8))), 'unknown', 'only INACTIVE is left: never done on a guess');
  assert.equal(of(status('IN_PROGRESS', time(5, 7, 9)), status('FAILURE', time(5, 7, 6))), 'going', 'a later word counts, also after an end');
});

test('two words of the same second, in either order: never done on a guess', () => {
  const at = time(5, 7, 6);
  const cases = [['SUCCESS', 'SUCCESS', 'done'], ['SUCCESS', 'IN_PROGRESS', 'unknown'], ['SUCCESS', 'QUEUED', 'unknown'], ['SUCCESS', 'SOMETHING_NEW', 'unknown'], ['SUCCESS', 'FAILURE', 'failed'], ['IN_PROGRESS', 'ERROR', 'failed'], ['IN_PROGRESS', 'PENDING', 'going'], ['IN_PROGRESS', 'SOMETHING_NEW', 'unknown']];
  for (const [one, other, want] of cases) {
    for (const pair of [[one, other], [other, one]]) {
      const release = releaseOf(deployment(1, time(5, 7), NEW, pair.map((s) => status(s, at))), { at: ms(5, 8) });
      assert.equal(release.state, want, pair.join(' then '));
    }
  }
  const unsure = deployment(1, time(4, 7), OLD, [status('SUCCESS', time(4, 7, 5)), status('IN_PROGRESS', time(4, 7, 5))]);
  const next = deployment(2, time(5, 7), NEW, []);
  assert.equal(doneBefore([unsure, next], next), null, 'nor is it the release to count the tickets from');
});

test('the question: the newest five deployments and the newest ten statuses of each, one part per environment', () => {
  const question = releaseReportsQuery([sandbox, { ...sandbox, name: 'test "two"' }]);
  assert.match(question, /^query\(\$owner:String!,\$name:String!\)\{repository/);
  assert.doesNotMatch(question, /mutation|orderBy/);
  assert.match(question, /d0:deployments\(environments:\["sandbox"\],last:5\)/);
  assert.match(question, /d1:deployments\(environments:\["test \\"two\\""\],last:5\)/);
  assert.equal(question.split('statuses(first:10)').length, 3);
  assert.equal(question.split('latestStatus{state description createdAt logUrl}').length, 3);
  assert.match(question, /commitOid description environment /);
});

test('of eleven statuses the newest is there, by the ten of the question and by the latest one', () => {
  // As GitHub gives them: newest first, so the ten leave out the oldest. And the other way round, should it ever do that.
  const eleven = [status('SUCCESS', time(5, 7, 11)), ...Array.from({ length: 10 }, (_, i) => status('IN_PROGRESS', time(5, 7, 10 - i)))];
  const of = (nodes) => releaseOf(deployment(1, time(5, 7), NEW, nodes, { latestStatus: eleven[0] }), { at: ms(5, 8) });
  assert.equal(of(eleven.slice(0, 10)).state, 'done');
  assert.equal(of(eleven.toReversed().slice(0, 10)).state, 'done');
});

test('a deployment counts only where its environment is exactly the name', () => {
  const nodes = [{ environment: 'sandbox', databaseId: 1 }, { environment: 'Sandbox', databaseId: 2 }, { environment: 'production', databaseId: 3, originalEnvironment: 'sandbox' }, null];
  assert.deepEqual(deploymentsOf({ d0: { nodes } }, [sandbox]), { sandbox: [nodes[0]] });
  assert.deepEqual(deploymentsOf(null, [sandbox]), { sandbox: [] });
});

test('since when, when it began and how long it took', () => {
  const release = releaseOf(deployment(1, time(5, 7), NEW, [status('PENDING', time(5, 7)), status('IN_PROGRESS', time(5, 7, 1)), status('IN_PROGRESS', time(5, 7, 3)), status('SUCCESS', time(5, 7, 6))]), { at: ms(5, 8) });
  assert.deepEqual([release.since, release.began, release.tookMinutes], [time(5, 7, 6), time(5, 7, 1), 5]);
  const going = releaseOf(deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1)), status('IN_PROGRESS', time(5, 7, 3))]), { at: ms(5, 7, 4) });
  assert.deepEqual([going.since, going.lastWord, going.tookMinutes], [time(5, 7, 1), time(5, 7, 3), null]);
  assert.equal(releaseOf(deployment(1, time(5, 7), NEW, [status('SUCCESS', time(5, 7, 6))]), { at: ms(5, 8) }).tookMinutes, null, 'no beginning was reported');
});

test('quiet just after the time the project names, never done and never failed, and a later word counts again', () => {
  const going = deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1))]);
  const before = releaseOf(going, { takes: 30, at: ms(5, 7, 31) });
  const after = releaseOf(going, { takes: 30, at: ms(5, 7, 31) + 1 });
  assert.deepEqual([before.quiet, after.quiet, after.state], [false, true, 'going']);
  assert.equal(releaseOf(deployment(1, time(5, 7), NEW, []), { takes: 30, at: ms(5, 8) }).quiet, true, 'a release with no word at all');
  const later = releaseOf(deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1)), status('SUCCESS', time(5, 9))]), { takes: 30, at: ms(5, 9, 1) });
  assert.deepEqual([later.state, later.quiet], ['done', false]);
  assert.equal(releaseOf(deployment(1, time(5, 7), NEW, [status('SUCCESS', time(5, 7, 1))]), { takes: 30, at: ms(6, 7) }).quiet, false);
});

test('the link is a web address only, and the description comes with the word that counts', () => {
  const of = (statuses, more) => releaseOf(deployment(1, time(5, 7), NEW, statuses, more), { at: ms(5, 8) });
  assert.equal(of([status('SUCCESS', time(5, 7), { logUrl: 'javascript:alert(1)' })]).logUrl, null);
  assert.equal(of([status('SUCCESS', time(5, 7), { logUrl: 'https://ci.example/1 and more' })]).logUrl, null);
  assert.equal(of([status('IN_PROGRESS', time(5, 7), { logUrl: 'https://ci.example/1' }), status('SUCCESS', time(5, 7, 6))]).logUrl, 'https://ci.example/1');
  assert.equal(of([status('SUCCESS', time(5, 7), { description: 'all up' })], { description: 'release' }).description, 'all up');
  assert.equal(of([], { description: 'release' }).description, 'release');
});

const first = deployment(1, time(3, 7), OLD, [status('SUCCESS', time(3, 7, 5)), status('INACTIVE', time(5, 7))]);
const broken = deployment(2, time(4, 7), 'c'.repeat(40), [status('FAILURE', time(4, 7, 5))]);
const last = deployment(3, time(5, 7), NEW, [status('SUCCESS', time(5, 7, 6))]);

test('the newest release counts, and the one before it that was done, also when GitHub made it inactive', () => {
  assert.equal(currentRelease([first, last, broken]), last);
  assert.equal(currentRelease([]), null);
  assert.equal(doneBefore([broken, first, last], last), first);
  assert.equal(doneBefore([first, broken], first), null);
});

test('the commit of a release is the one the version was made from', () => {
  const merge = { mergeCommit: { oid: NEW }, body: 'A new build.\n\nBuilt from: `d0d0d0d`\n' };
  assert.equal(countedCommit(NEW, [merge]), 'd0d0d0d', 'the merge of a build');
  assert.equal(countedCommit(NEW, [{ mergeCommit: { oid: NEW }, body: 'A change.' }]), NEW);
  assert.equal(countedCommit(NEW, []), NEW);
  assert.deepEqual(releaseCompare([first, broken, last], last, [merge]), [OLD, 'd0d0d0d']);
  assert.equal(releaseCompare([first], first, []), null, 'no earlier release');
  // A release back to an older commit is compared as it was asked: from the release before to this one.
  const back = deployment(4, time(6, 7), OLD, [status('SUCCESS', time(6, 7, 6))]);
  assert.deepEqual(releaseCompare([first, last, back], back, []), [NEW, OLD]);
});

test('GitHub is asked at every reading while a release goes on, otherwise once in ten minutes and at Refresh', () => {
  const envs = [sandbox];
  const going = deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1))]);
  const knownAt = (releases, at) => afterAsking(null, ['sandbox'], { environments: { sandbox: releases } }, at);
  assert.equal(askAgain({ known: null, environments: envs, now: ms(5, 7) }), true, 'the first reading');
  assert.equal(askAgain({ known: null, environments: [], now: ms(5, 7), refresh: true }), false, 'nothing reports');
  assert.equal(askAgain({ known: knownAt([going], ms(5, 7, 2)), environments: envs, now: ms(5, 7, 2) + 1 }), true);
  const done = knownAt([last], ms(5, 8));
  assert.equal(askAgain({ known: done, environments: envs, now: ms(5, 8) + SLOW - 1 }), false);
  assert.equal(askAgain({ known: done, environments: envs, now: ms(5, 8) + SLOW }), true);
  assert.equal(askAgain({ known: done, environments: envs, now: ms(5, 8, 1), refresh: true }), true);
  assert.equal(askAgain({ known: done, environments: [...envs, { ...sandbox, name: 'test' }], now: ms(5, 8, 1) }), true, 'an environment never asked about');
  // Quiet: the slow rhythm.
  assert.equal(askAgain({ known: knownAt([going], ms(5, 8)), environments: envs, now: ms(5, 8, 1) }), false);
});

test('a question that fails keeps what was known with its time, and is not repeated at every reading', () => {
  const read = afterAsking(null, ['sandbox'], { environments: { sandbox: [deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1))])] } }, ms(5, 7, 2));
  const failed = afterAsking(read, ['sandbox'], { error: 'No answer.' }, ms(5, 9));
  assert.deepEqual([failed.environments, failed.readAt, failed.askedAt, failed.error], [read.environments, ms(5, 7, 2), ms(5, 9), 'No answer.']);
  const report = environmentReport(sandbox, failed, []);
  assert.deepEqual([report.release.state, report.release.quiet], ['going', false], 'not quiet: the board could not read what came after');
  const never = afterAsking(null, ['sandbox'], { error: 'No answer.' }, ms(5, 9));
  assert.deepEqual([never.readAt, environmentReport(sandbox, never, []).release], [null, null]);
  assert.equal(askAgain({ known: never, environments: [sandbox], now: ms(5, 9, 1) }), false);
});

test('an environment that does not report has no report', () => {
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [last] } }, ms(5, 8));
  assert.equal(environmentReport({ ...sandbox, reports: false }, known, []), null);
  assert.equal(environmentReport({ ...sandbox, kind: 'production' }, known, []), null);
  assert.equal(releaseBlockHtml(null, { now: ms(5, 8), ticketLink: String }), '');
});

/* ---------- the card: pictures 5 to 9 of the sketch ---------- */
const along = { counts: { tickets: 2 }, withLines: [{ tickets: [{ number: 72, name: 'Print a return label' }] }], withoutLines: [{ tickets: [{ number: 71, name: 'Show the delivery day' }] }], noTicket: [], more: false };
const ticketLink = (t) => `<a>${t.name}</a>`;
const shown = (statuses, { now = ms(5, 14, 20), env = sandbox, more, before = [first] } = {}) => {
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [...before, deployment(3, time(5, 7), NEW, statuses, more)] } }, now);
  const report = environmentReport(env, known, []);
  return releaseBlockHtml(report && { ...report, along: report.compare ? along : null }, { now, ticketLink }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
};

test('picture 5: going on', () => {
  const html = shown([status('IN_PROGRESS', time(5, 7, 1))], { now: ms(5, 7, 4) });
  assert.match(html, /^This release The project says: going on Since 07:01, 3 minutes ago\./);
  assert.match(html, /2 tickets go along\. Show the delivery day Print a return label$/);
});

test('picture 6: done, with when it began and how long it took', () => {
  const html = shown([status('IN_PROGRESS', time(5, 7, 1)), status('SUCCESS', time(5, 7, 6))]);
  assert.match(html, /^The last release ✓ The project says: done Since today at 07:06\. began at 07:01 · took 5 minutes 2 tickets went along\./);
});

test('picture 7: failed, with the link to what the project reported', () => {
  const html = shown([status('IN_PROGRESS', time(5, 7, 1)), status('FAILURE', time(5, 7, 4), { logUrl: 'https://ci.example/run/9' })]);
  assert.match(html, /^The last release ✕ The project says: failed Since today at 07:04\. began at 07:01 2 tickets were to go along\..*What the project reported \(opens in a new window\)$/);
});

test('picture 8: no word any more, never "done", and since when it is quiet', () => {
  const html = shown([status('IN_PROGRESS', time(5, 7, 1))], { now: ms(5, 9, 1) });
  assert.match(html, /^The last release No word since 07:01 The project said “going on” at 07:01 and nothing after that, 2 hours ago\. Whether it is there, the board does not know\. this project says a release takes at most 30 minutes 2 tickets were to go along\./);
  assert.doesNotMatch(html, /done/);
  assert.match(shown([status('IN_PROGRESS', time(5, 7, 1))], { now: ms(5, 9), env: { ...sandbox, takesNamed: false } }), /the project names no time for a release, so the board counts 30 minutes/);
});

test('picture 9: a release with no earlier one says that the tickets are not known', () => {
  const html = shown([status('SUCCESS', time(5, 11, 32))], { before: [] });
  assert.match(html, /Since today at 11:32\. Which tickets went along is not known/);
});

test('waiting, not known, nothing reported and nothing read are said in words', () => {
  assert.match(shown([], { now: ms(5, 7, 2) }), /^This release The project says: waiting to begin Since 07:00, 2 minutes ago\./);
  assert.match(shown([status('SOMETHING_NEW', time(5, 7))]), /^The last release Not known From what the project reported last, today at 07:00, the board cannot tell how it went\./);
  const block = (known) => releaseBlockHtml(environmentReport(sandbox, known, []), { now: ms(5, 14), ticketLink });
  assert.match(block(afterAsking(null, ['sandbox'], { environments: { sandbox: [] } }, ms(5, 14))), /The project has reported no release here yet\./);
  assert.match(block(afterAsking(null, ['sandbox'], { error: 'x' }, ms(5, 14))), /could not be read, so it is not known/);
  const stale = afterAsking(afterAsking(null, ['sandbox'], { environments: { sandbox: [last] } }, ms(5, 8)), ['sandbox'], { error: 'x' }, ms(5, 14));
  assert.match(block(stale), /GitHub could not say how the release is now\. What stands here was read today at 08:00\./);
});

test('what the project wrote is shown as text, and its link only when it is a web address', () => {
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [deployment(1, time(5, 7), NEW, [status('SUCCESS', time(5, 7), { description: '<img src=x onerror=alert(1)> & "so"', logUrl: 'javascript:alert(1)' })])] } }, ms(5, 8));
  const html = releaseBlockHtml(environmentReport(sandbox, known, []), { now: ms(5, 8), ticketLink });
  assert.match(html, /The project wrote: “&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;so&quot;”/);
  assert.doesNotMatch(html, /<img|href=/);
});

test('the sentence next to "Open" only after a report that says done', () => {
  const of = (statuses) => saysPutHtml(environmentReport(sandbox, afterAsking(null, ['sandbox'], { environments: { sandbox: [deployment(1, time(5, 7), NEW, statuses)] } }, ms(5, 8)), []), ms(5, 8));
  assert.equal(of([status('SUCCESS', time(5, 7, 6))]), 'The project says it put <code>bbbbbbb</code> here, today at 07:06.');
  assert.equal(of([status('IN_PROGRESS', time(5, 7, 1))]), null);
  assert.equal(of([status('FAILURE', time(5, 7, 1))]), null);
  assert.equal(saysPutHtml(null, ms(5, 8)), null);
});

test('the word on a build, and a date when it is not today or yesterday', () => {
  const word = (statuses, now) => buildWordHtml(releaseOf(deployment(1, time(3, 7), NEW, statuses), { at: now }), now);
  assert.match(word([status('SUCCESS', time(3, 7, 4))], ms(5, 8)), /The project says: done, 3 Mar 07:04/);
  assert.match(word([status('FAILURE', time(3, 7, 4))], ms(3, 8)), /✕<\/span> The project says: failed, 07:04/);
  assert.equal(buildWordHtml(null, ms(5, 8)), '');
  assert.equal(timeWords(time(4, 7, 6), ms(5, 8)), 'yesterday at 07:06');
  assert.equal(timeWords(time(5, 7, 6), ms(5, 8)), 'today at 07:06');
});

/* ---------- the tickets and the builds, on the releases of the page ---------- */
const sha = (c) => c.repeat(40);
const merged = (number, oid, body = '') => ({ number, title: `Work ${number}`, url: `u${number}`, state: 'MERGED', body, closes: [number * 10], mergeCommit: { oid } });
const cards = [70, 80, 90].map((number) => ({ number, id: `t${number}`, key: `T-${number}`, name: `Ticket ${number}`, body: '' }));
const rows = [
  { kind: 'build', commit: sha('2'), built: sha('b'), prs: [] },
  { kind: 'change', commit: sha('b'), built: null, prs: [] },
  { kind: 'build', commit: sha('1'), built: sha('a'), prs: [] },
];
const reported = (deployments, compares, prs = [merged(7, sha('b')), merged(9, sha('2'), `Built from: ${sha('b')}`)]) => {
  const known = { ...afterAsking(null, ['sandbox'], { environments: { sandbox: deployments } }, ms(5, 8)), compares };
  return withReports({ environments: [{ ...sandbox, rows }, { name: 'production', kind: 'production', rows }] }, known, { cards, epics: [], prs }).environments;
};
const done = (id, at, commit) => deployment(id, at, commit, [status('SUCCESS', at)]);

test('the tickets that went along are those of the commits between the two releases, and the merge of a build counts as its build', () => {
  const [env, production] = reported([done(1, time(3, 7), sha('1')), done(2, time(5, 7), sha('2'))], { sandbox: { result: { status: 'ahead', total: 1, shas: [sha('b')] } } });
  assert.deepEqual(env.report.compare, [sha('1'), sha('b')], 'without a Built from on the first, its own commit');
  assert.deepEqual(env.report.along.withoutLines.flatMap((g) => g.tickets.map((t) => t.number)), [70], 'the build itself is no ticket');
  assert.equal(env.report.commit, sha('b'));
  assert.equal(production.report, undefined);
  assert.equal(production.rows, rows);
});

test('back to an older commit, a compare that failed and no earlier release are said', () => {
  const both = [done(1, time(3, 7), sha('2')), done(2, time(5, 7), sha('1'))];
  const block = (env) => releaseBlockHtml(env.report, { now: ms(5, 8), ticketLink });
  assert.match(block(reported(both, { sandbox: { result: { status: 'behind', total: 0, shas: [] } } })[0]), /It went back to an earlier commit than the last release that was done, so no new ticket goes with it\./);
  assert.match(block(reported(both, { sandbox: { result: null } })[0]), /GitHub could not say which tickets went along\./);
  assert.match(block(reported([done(2, time(5, 7), sha('1'))], {})[0]), /Which tickets went along is not known/);
});

test('a build gets the word only of a release of exactly that build, a build in steps on its newest row', () => {
  const [env] = reported([done(1, time(3, 7), sha('1')), deployment(2, time(5, 7), sha('2'), [status('FAILURE', time(5, 7))])], {});
  assert.deepEqual(env.rows.map((r) => r.said?.state), ['failed', undefined, 'done']);
  // Released twice: the newest release has the word.
  assert.deepEqual(reported([done(1, time(3, 7), sha('2')), deployment(2, time(5, 7), sha('2'), [status('FAILURE', time(5, 7))])], {})[0].rows.map((r) => r.said?.state), ['failed', undefined, undefined]);
  // Released from the commit the build was made from: the row of the build, never the change.
  assert.deepEqual(reported([done(1, time(5, 7), sha('b'))], {})[0].rows.map((r) => r.said?.state), ['done', undefined, undefined]);
  const steps = [{ kind: 'build', commit: sha('2'), built: sha('b'), prs: [] }, { kind: 'build', commit: sha('3'), built: sha('b'), prs: [] }];
  const known = { ...afterAsking(null, ['sandbox'], { environments: { sandbox: [done(1, time(5, 7), sha('b'))] } }, ms(5, 8)) };
  const out = withReports({ environments: [{ ...sandbox, rows: steps }] }, known, { cards, epics: [], prs: [] });
  assert.deepEqual(out.environments[0].rows.map((r) => Boolean(r.said)), [true, false]);
});

test('with more statuses than are read, when it began is not known', () => {
  const going = Array.from({ length: 9 }, (_, i) => status('IN_PROGRESS', time(5, 7, 20 - i)));
  const full = releaseOf(deployment(1, time(5, 7), NEW, [status('SUCCESS', time(5, 7, 21)), ...going]), { at: ms(5, 8) });
  assert.deepEqual([full.began, full.tookMinutes], [null, null]);
  const still = releaseOf(deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 21)), ...going]), { at: ms(5, 7, 22) });
  assert.equal(still.since, time(5, 7), 'since the release was made, not since the oldest word that was read');
  // Ten that start before it went on: the first "going on" is there.
  const known = releaseOf(deployment(1, time(5, 7), NEW, [status('SUCCESS', time(5, 7, 21)), ...going.slice(0, 8), status('PENDING', time(5, 7, 1))]), { at: ms(5, 8) });
  assert.equal(known.began, time(5, 7, 13));
});

test('when GitHub could not be read at all, the card says that what stands there is old', () => {
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [done(1, time(5, 7), sha('1'))] } }, ms(5, 8));
  const of = (unread) => releaseBlockHtml(withReports({ environments: [{ ...sandbox, rows: [] }] }, known, { cards, epics: [], prs: [], unread }).environments[0].report, { now: ms(5, 9), ticketLink });
  assert.match(of('No network.'), /GitHub could not say how the release is now\. What stands here was read today at 08:00\./);
  assert.doesNotMatch(of(null), /could not/);
});

test('the word on a build says "no word" and "not known" as the card does, and pull requests without a ticket are counted', () => {
  const word = (statuses) => buildWordHtml(releaseOf(deployment(1, time(5, 7), NEW, statuses), { at: ms(5, 9) }), ms(5, 9));
  assert.match(word([status('IN_PROGRESS', time(5, 7, 1))]), /No word since 07:01/);
  assert.match(word([status('SOMETHING_NEW', time(5, 7, 1))]), /How the release went is not known/);
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [done(1, time(3, 7), sha('1')), done(2, time(5, 7), sha('2'))] } }, ms(5, 8));
  const compares = { sandbox: { result: { status: 'ahead', total: 1, shas: [sha('2')] } } };
  const [env] = withReports({ environments: [{ ...sandbox, rows: [] }] }, { ...known, compares }, { cards, epics: [], prs: [{ ...merged(5, sha('2')), closes: [] }] }).environments;
  assert.match(releaseBlockHtml(env.report, { now: ms(5, 8), ticketLink }), /1 pull request without a ticket went along\./);
});

test('ten words that are all INACTIVE are "not known", as nine are', () => {
  const inactive = (n) => Array.from({ length: n }, (_, i) => status('INACTIVE', time(5, 7, i)));
  for (const n of [9, 10]) {
    const release = releaseOf(deployment(1, time(5, 7), NEW, inactive(n), { latestStatus: inactive(n)[0] }), { at: ms(5, 8) });
    assert.deepEqual([release.state, release.began, release.since], ['unknown', null, time(5, 7)], String(n));
  }
});

test('of two releases made in the same second the one with the higher id counts, in either order', () => {
  const failed = deployment(2, time(5, 7), NEW, [status('FAILURE', time(5, 7, 1))]);
  const succeeded = deployment(1, time(5, 7), OLD, [status('SUCCESS', time(5, 7, 1))]);
  for (const list of [[succeeded, failed], [failed, succeeded]]) {
    assert.equal(currentRelease(list), failed);
    assert.equal(doneBefore(list, failed), succeeded);
  }
});

test('quiet counts from the last word, not from when it began', () => {
  const still = deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7, 1)), status('IN_PROGRESS', time(5, 7, 25))]);
  assert.equal(releaseOf(still, { takes: 30, at: ms(5, 7, 40) }).quiet, false);
  assert.equal(releaseOf(still, { takes: 30, at: ms(5, 7, 56) }).quiet, true);
});

test('the time of the environment itself decides how often GitHub is asked', () => {
  const going = deployment(1, time(5, 7), NEW, [status('IN_PROGRESS', time(5, 7))]);
  for (const [takes, readAt, asked] of [[60, ms(5, 7, 59), true], [60, ms(5, 8, 1), false], [5, ms(5, 7, 4), true], [5, ms(5, 7, 6), false]]) {
    const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [going] } }, readAt);
    assert.equal(askAgain({ known, environments: [{ ...sandbox, takes }], now: readAt + 1000 }), asked, `${takes} minutes, read ${new Date(readAt).toISOString()}`);
  }
});

test('more than was read, pull requests without a ticket, no word at all, less than a minute and the year are said', () => {
  const known = afterAsking(null, ['sandbox'], { environments: { sandbox: [done(1, time(3, 7), sha('1')), done(2, time(5, 7), sha('2'))] } }, ms(5, 8));
  const compares = { sandbox: { result: { status: 'ahead', total: 2000, shas: [sha('b'), sha('c')] } } };
  const [env] = withReports({ environments: [{ ...sandbox, rows: [] }] }, { ...known, compares }, { cards, epics: [], prs: [merged(7, sha('b')), { ...merged(8, sha('c')), closes: [] }] }).environments;
  assert.match(releaseBlockHtml(env.report, { now: ms(5, 8), ticketLink }), /1 ticket went along, and 1 pull request without a ticket\. The first 1000 commits were read; there are more\./);
  assert.match(shown([], { now: ms(5, 9) }), /No word since 07:00 The project made this release at 07:00 and said nothing after that, 2 hours ago\./);
  assert.match(shown([status('IN_PROGRESS', time(5, 7)), status('SUCCESS', new Date(2026, 2, 5, 7, 0, 20).toISOString())]), /took less than a minute/);
  assert.equal(timeWords(new Date(2025, 11, 30, 7, 6).toISOString(), ms(5, 8)), '30 Dec 2025 07:06');
});
