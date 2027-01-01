import { cutTitle, titleOf } from '../src/session-titles.mjs';
import { markOf } from '../src/tokens.mjs';

// The invented project of the demo with many finished tickets, for "The last 14 days" on Team (AB-127): 21 tickets merged in
// the last 14 days and 19 in the 14 days before, with their reviews. Every name here is made up.
// And the tokens of its sessions, for "Where the tokens go" (AB-129): invented amounts per step, one ticket that took far more, and a
// reviewer whose session is gone.

/** Findings per ticket: the last 14 days, then the 14 before. Each word is one finding of that kind, a ticket is a list. */
const LAST = [
  'test test test bug bug', 'test test bug bug', 'test docs docs', 'test ticket', 'test duplicate', 'test', 'bug docs',
  'bug ticket', 'bug duplicate', 'docs ticket', 'docs', 'ticket', 'duplicate', 'choice choice', 'choice',
];
const BEFORE = [
  'test test bug bug docs docs', 'test docs ticket ticket', 'test bug docs', 'bug ticket ticket', 'bug docs', 'bug bug', 'docs',
  'ticket', 'ticket', 'choice choice', 'choice choice', 'choice', 'bug',
];
/** Rounds per ticket, by its place in the period: 3 tickets now, 10 before. */
const ROUNDS = { last: { 0: 3, 3: 1, 4: 1 }, before: { 0: 2, 1: 2, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1 } };
const NAMES = ['Mail when the delivery day changes', 'Show the delivery cost before checkout', 'Mail texts the shop can change', 'Remember the address of last time', 'Sort the catalogue by price', 'Search finds a word in the plural', 'Cancel an order yourself', 'Show the order number in My orders', 'Filter the catalogue by colour', 'Mail with the order, as a receipt'];

/** The three plans of the same project (AB-134): one finished, one under way and one from before the board counted. */
const PLANS = [
  { slug: 'order-mails', name: 'Order mails', epic: 100, tickets: [1, 2, 3, 4, 5, 6, 7, 8] },
  { slug: 'delivery-choices', name: 'Delivery choices', epic: 101, tickets: [9, 10, 11, 12, 13, 41] },
  { slug: 'shop-on-a-phone', name: 'Shop on a phone', epic: 102, tickets: [50, 51, 52, 53, 54, 55] },
];
const epicLabel = (number) => PLANS.filter((p) => p.tickets.includes(number)).map((p) => `epic:${p.epic}`);

const LOOKBACK = (day, about) => `# Look-back: ${about}

Updated: ${day}, by the architect

## In short
Most repair came from one ticket. It asked for two things at once, and the reviews kept finding cases it had not named.

## What comes back
- A mail that fails is not reported: three times.
- A test is missing for an order without an address: twice.

## Built twice
- The date is written out in two places. Advice: use the one from checkout.

## Proposals
- Agreement, for every project (a ticket stays small): a ticket has one reason to send a mail.

## Left over
- One wording point: leave it.

## Not looked at
- How the mails look in a real mail program.`;

/** The briefs and plans of that project, as `readBriefs` and `readPlans` give them. */
export function demoPlans(now = Date.now()) {
  const at = (back) => new Date(now - back * 86_400_000);
  const today = new Date(now);
  // Just after the look-back session of `demoTokens`, so the board can tell which one wrote it.
  const written = (back) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 10, 5).toISOString();
  const text = (back, name) => LOOKBACK(at(back).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }), name);
  const outcome = (pr, title, kind) => ({ pr, report: 'review', title, outcome: kind, note: 'Invented.' });
  const lookbacks = {
    'order-mails': { lookback: text(2, 'Order mails'), lookbackAt: written(2), outcomes: [outcome(201, 'Invented point 2', 'here'), outcome(202, 'Invented point 2', 'broad'), outcome(203, 'Invented point 2', 'learn')] },
    'shop-on-a-phone': { lookback: 'The phone pages went well. Buttons at the bottom were hard to reach.', lookbackAt: at(58).toISOString(), outcomes: [] },
  };
  return {
    briefs: PLANS.map(({ slug, name, epic }) => ({ slug, name, status: 'approved', epic, body: `## What it is\n\n- ${name}, invented for the demo.`, files: [], path: `data/lantern/briefs/${slug}.md`, updatedAt: at(30).toISOString() })),
    plans: PLANS.map(({ slug, name, tickets }) => ({ slug, body: `# Plan: ${name}\n\n${tickets.length} invented tickets.`, tickets: tickets.length, keys: tickets.map((n) => `LS-${n}`), security: null, lookback: null, lookbackAt: null, outcomes: [], ...lookbacks[slug] })),
  };
}

/** One invented test report with a bug the tester was sure of (AB-131). `commit` is the one that was tested. */
export function demoTeamTests({ commit, now = Date.now() }) {
  return {
    problems: [],
    reports: [{
      n: 1, brief: 'order-mails', asked: null, createdAt: new Date(now - 3 * 86_400_000).toISOString(), commit, model: 'Sonnet', browser: 'Chrome',
      summary: 'Sorting works, but sold-out products come first.', note: 'Nothing was left out.', runs: [{ command: 'npm test', passed: 88, failed: 0 }], checked: ['A customer sorts the catalogue by price.'],
      findings: [{ kind: 'bug', sure: true, status: 'open', title: 'Sorting by price puts sold-out products first', plain: 'The first products on the list cannot be bought.', why: 'A customer sees nothing to buy.', source: 'The steps to click through.', steps: ['Open the catalogue.', 'Sort by price.'], expected: 'What can be bought comes first.', seen: 'Sold-out products come first.', width: 1280 }],
    }],
  };
}

/** `repo`, `issue` and `pull` are the demo's own. `now` in milliseconds. Gives { issues, prs, reports, security, byPr }. */
export function demoTeamData({ repo, issue, pull, now = Date.now() }) {
  const issues = [];
  const prs = [];
  const reports = {};
  const security = {};
  const byPr = {};
  const today = new Date(now);
  /** Noon of the day that is `back` days ago; today never after now. */
  const noon = (back) => new Date(Math.min(now, new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 12).getTime())).toISOString();
  const hour = (back, at) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, at).toISOString();
  let number = 0;
  const add = (period, count, found, first) => {
    for (let i = 0; i < count; i++) {
      number += 1;
      const pr = 200 + number;
      const at = noon(first + (i % 14));
      const name = NAMES[number % NAMES.length];
      issues.push({ ...issue(number, `LS-${number} · ${name}`, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: at, createdAt: noon(first + 16), body: '', labels: ['build', ...epicLabel(number)] }), url: `https://github.com/${repo}/issues/${number}` });
      prs.push(pull(pr, `LS-${number} · ${name}`, { state: 'MERGED', createdAt: noon(first + (i % 14) + 2), mergedAt: at, updatedAt: at, closes: [number], branch: `feature/ls-${number}`, url: `https://github.com/${repo}/pull/${pr}` }));
      // One ticket of the last 14 days was merged without a report.
      if (!(period === 'last' && i === count - 1)) {
        const findings = (found[i] ?? '').split(' ').filter(Boolean).map((kind, n) => ({ title: `Invented point ${n + 1}`, kind, severity: 'minor', status: 'resolved' }));
        reports[pr] = { pr, headSha: 'a'.repeat(40), createdAt: at, findings: findings.slice(1) };
        // The first finding of a ticket with two or more stands in the security report, so both are counted.
        if (findings.length > 1 && i < 3) security[pr] = { pr, headSha: 'a'.repeat(40), createdAt: at, findings: findings.slice(0, 1) };
        else reports[pr].findings = findings;
      }
      const rounds = ROUNDS[period][i] ?? 0;
      // The first report came the day before the merge: what the coder used after it was repair.
      const seen = reports[pr] && [{ pr, headSha: 'b'.repeat(40), createdAt: hour(first + (i % 14) + 1, 14), findings: [] }];
      if (seen) byPr[pr] = { reports: seen, fixes: Array.from({ length: rounds }, (_, n) => ({ headSha: `${n + 1}`.repeat(40), status: 'sent', note: 'Invented.', requestedAt: hour(first + (i % 14) + 1, 15) })) };
    }
  };
  add('last', 21, LAST, 0);
  add('before', 19, BEFORE, 14);
  // Six tickets from before the board counted: merged long ago, with a report and nothing else.
  for (let n = 50; n <= 55; n++) {
    const [at, pr, title] = [noon(60), 200 + n, `LS-${n} · ${NAMES[n % NAMES.length]}`];
    issues.push({ ...issue(n, title, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: at, createdAt: noon(70), body: '', labels: ['build', ...epicLabel(n)] }), url: `https://github.com/${repo}/issues/${n}` });
    prs.push(pull(pr, title, { state: 'MERGED', createdAt: noon(63), mergedAt: at, updatedAt: at, closes: [n], branch: `feature/ls-${n}`, url: `https://github.com/${repo}/pull/${pr}` }));
    reports[pr] = { pr, headSha: 'a'.repeat(40), createdAt: at, findings: n % 2 ? [{ title: 'Invented point 1', kind: 'test', severity: 'minor', status: 'resolved' }] : [] };
  }
  for (const { epic, name } of PLANS) issues.push({ ...issue(epic, name, { body: '', labels: ['epic'] }), url: `https://github.com/${repo}/issues/${epic}` });
  // One ticket is started and not finished (AB-130).
  const started = 'LS-41 · See what a gift card still holds';
  issues.push({ ...issue(41, started, { createdAt: noon(8), labels: ['build', ...epicLabel(41)] }), url: `https://github.com/${repo}/issues/41` });
  prs.push(pull(241, started, { isDraft: true, closes: [41], branch: 'feature/ls-41', url: `https://github.com/${repo}/pull/241`, createdAt: noon(5), updatedAt: noon(4) }));
  // The bugs found after merging (AB-131): one of the app and one typed on Input now, one of the app before.
  const bug = (n, name, labels, back, body) => issues.push({ ...issue(n, name, { labels, body, createdAt: noon(back) }), url: `https://github.com/${repo}/issues/${n}` });
  bug(42, 'The receipt mail shows the old address', ['feedback', 'kind:bug', 'env:web'], 5, 'Reported by user u-1001.');
  bug(43, 'The cart forgets the gift wrapping', ['idea', 'kind:bug'], 2, 'Typed on Input.');
  bug(44, 'The menu stays open on a phone', ['feedback', 'kind:bug', 'env:web'], 20, 'Reported by user u-1002.');
  return { issues, prs, reports, security, byPr };
}

/** A board that looked all the time, for longer than the two periods. */
export function demoLooked(now = Date.now()) {
  const at = (days) => new Date(now - days * 86_400_000).toISOString();
  return { began: at(40), stretches: [{ from: at(40), until: at(0) }] };
}

/**
 * When the tickets of the same project changed column, as `readTurns` (src/recorder.mjs) gives it (AB-130). A few were there
 * before the board kept times, every fourth waited on the ticket before it, and one that is open still waits for you. 16 of the 21 tickets of the last 14 days
 * waited more than a day, and 6 of the 19 before (AB-132).
 */
export function demoTurns(cards, now = Date.now()) {
  const HOUR = 3_600_000;
  const turns = {};
  const line = (end, hoursBefore, column, turn, more) => ({ at: new Date(end - hoursBefore * HOUR).toISOString(), column, turn, ...more });
  for (const card of cards) {
    const n = card.number;
    // Done before the board kept times.
    if (n >= 50) continue;
    if (card.column !== 'done') {
      turns[card.id] = [line(now, 130, 'ready', 'coder'), line(now, 120, 'building', 'coder'), line(now, 96, 'building', 'you')];
    } else {
      const end = Date.parse(card.pr.mergedAt);
      // One waited days on the ticket before it, so the longest waits are not all for you.
      const long = n <= 21 ? ![4, 9, 14, 17, 21].includes(n) : [22, 25, 28, 31, 34, 37].includes(n);
      const [ready, building, prereview, review] = long
        ? [n === 12 ? 100 : 2 + ((n * 7) % 30), 6 + (n % 9), 1 + (n % 5), 30 + ((n * 13) % 40)]
        : [2 + (n % 3), 6, 1 + (n % 3), 3 + ((n * 13) % 8)];
      turns[card.id] = [
        line(end, ready + building + prereview + review, 'ready', n % 4 ? 'coder' : null, n % 4 ? {} : { for: [n - 1] }),
        line(end, building + prereview + review, 'building', 'coder'),
        line(end, prereview + review, 'prereview', 'reviewer'),
        line(end, review, 'review', 'you'),
      ];
    }
  }
  // Merge conflicts (AB-128): in the last 14 days two tickets with two and eight with one, before that two with one.
  const conflicts = {};
  for (const [count, numbers] of [[2, [2, 5]], [1, [1, 3, 7, 9, 11, 13, 15, 17, 25, 30]]]) {
    for (const card of cards.filter((c) => numbers.includes(c.number))) conflicts[card.id] = Array.from({ length: count }, (_, i) => ({ pr: card.pr?.number ?? null, from: new Date(now - (30 - i) * HOUR).toISOString() }));
  }
  return { turns, began: new Date(now - 40 * 24 * HOUR).toISOString(), conflicts, looked: demoLooked(now) };
}

/** The tokens of the same project, as `tokenNumbers` (src/team-numbers.mjs) wants them: { counted, sessions }. */
export function demoTokens(now = Date.now()) {
  const kept = [];
  const sessions = [];
  const today = new Date(now);
  const hour = (back, at) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, at);
  /** One session. `used` is a list of [days ago, hour, new, from memory], the oldest first, in thousands. */
  const add = (title, role, job, about, used, { lead = false, gone = false } = {}) => {
    const id = `local_invented${kept.length + 1}`;
    const times = used.map(([back, at]) => hour(back, at).getTime());
    kept.push({ id, form: 2, chat: lead, work: job ? [{ role, job, about, since: new Date(times[0]).toISOString() }] : [], ...(gone && { gone: true }), tens: gone ? {} : Object.fromEntries(used.map(([, , fresh, memory], i) => [new Date(times[i]).toISOString(), [fresh * 1000, memory * 1000]])) });
    sessions.push({ id, title, createdAt: times[0], lastActivityAt: times.at(-1), chat: lead, startedSessions: lead });
  };
  // The tickets of `demoTeamData`: the first report came the day before the merge, at two o'clock.
  let number = 0;
  for (const [count, first] of [[21, 0], [19, 14]]) {
    for (let i = 0; i < count; i++) {
      number += 1;
      const back = first + (i % 14) + 1;
      const outlier = number === 1;
      const key = `LS-${number}`;
      const size = 150 + ((number * 37) % 120);
      const repaired = outlier ? 1300 : (i * 7) % 5 === 0 ? 180 : i % 3 === 0 ? 60 : 0;
      add(`${key} · Invented`, 'coder', 'ticket', { keys: [key] }, [[back + 1, 11, outlier ? 700 : size, 6000], [back, 10, outlier ? 340 : 60, 2500], ...(repaired ? [[back, 16, repaired, repaired * 30]] : [])]);
      add(`Review PR #${200 + number}`, 'reviewer', 'review', { pr: 200 + number }, [[back, 13, 90 + ((number * 13) % 60), 2200]], { gone: number === 6 });
    }
  }
  add('Design: Invented', 'designer', 'design', { mark: 'invented' }, [[25, 10, 900, 18000], [12, 10, 1100, 21000]]);
  add('Plan: Order mails', 'architect', 'plan', { mark: markOf(cutTitle(titleOf('plan', 'Order mails'))) }, [[24, 10, 1400, 26000], [11, 10, 1600, 28000]]);
  add('Look-back: Lantern Shop', 'architect', 'lookback', { mark: markOf(cutTitle(titleOf('lookback', 'Lantern Shop'))) }, [[16, 10, 200, 3000], [2, 10, 300, 4000]]);
  add('Test 1: Invented', 'tester', 'numberedTest', { n: 1 }, [[8, 10, 400, 6000]]);
  add('Try a new footer', null, null, null, [[5, 10, 200, 3000]]);
  add('Team L4NT', null, null, null, [[20, 9, 4900, 150000], [6, 9, 2600, 90000], [1, 9, 2600, 70000]], { lead: true });
  return { counted: { sessions: kept, unreadable: [], counting: false, at: now }, sessions };
}
