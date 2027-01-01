// How Tests and Releases belong together (AB-165): through the commit. A report knows the commit it tested, a build the
// commit it was made from. The board says which tickets were in the code that was tested, never that a ticket was tested.
// Pure: the comparisons of commits are given. Only `compareStore` asks for them, through the reader it gets.
import { builtFrom, ticketFinder } from './releases.mjs';

/** How many reports are placed, newest first. Past that the board says it does not know. */
export const REPORTS = 20;
const AHEAD = 3;

/** `compare(from, to)` gives { status, shas, total }, null when GitHub could not say, or undefined while it is asked. */
const contains = (got) => got.status === 'ahead' || got.status === 'identical';

/** What stands in `shas`, the commits after the tested one: the tickets, and how many changes have no ticket. */
export function ticketsAt({ cards, prs }) {
  const ofPr = ticketFinder(cards);
  const byCommit = new Map(prs.filter((p) => p.state === 'MERGED' && p.mergeCommit?.oid).map((p) => [p.mergeCommit.oid, p]));
  return (shas) => {
    const tickets = new Map();
    let loose = 0;
    for (const sha of shas) {
      const pr = byCommit.get(sha);
      // A new build in the folder of an environment is nobody's ticket and no code.
      if (pr && builtFrom(pr.body)) continue;
      const found = pr ? ofPr(pr) : [];
      if (!found.length) loose++;
      for (const c of found) tickets.set(c.number, { number: c.number, id: c.id, key: c.key, name: c.name });
    }
    return { tickets: [...tickets.values()].sort((a, b) => a.number - b.number), loose };
  };
}

/**
 * What was merged after a test, split by the build: `after`, its own tickets by name, and `earlier`, how many came with
 * the builds before it. Where the board does not know all tickets of the build (`own` null, or `cut`), all are named.
 */
function split(tickets, own, cut) {
  if (!own || cut) return { after: tickets, earlier: 0 };
  const after = tickets.filter((t) => own.includes(t.number));
  return { after, earlier: tickets.length - after.length };
}

/**
 * The sure bugs of a report. `bugs`: those whose ticket is still open, by name. `found`: how many have no ticket the board
 * knows, so that none drops out of sight. A closed ticket is done and is in neither, and so is a bug the report calls
 * solved or the user dropped (`dropped`: [{ report, title }]).
 * `links` ties a point to its ticket: [{ report, title, issue }].
 */
function sureBugs(report, links, ticketOf, dropped) {
  const bugs = [];
  let found = 0;
  const open = (x) => !x.resolved && !dropped.some((d) => d.report === report.n && d.title.trim() === x.title?.trim());
  for (const f of (report.findings ?? []).filter((x) => x.kind === 'bug' && x.sure && open(x))) {
    const ticket = ticketOf(links.find((l) => l.report === report.n && l.title.trim() === f.title?.trim())?.issue);
    if (!ticket) found++;
    else if (ticket.card) bugs.push({ number: ticket.card.number, id: ticket.card.id, key: ticket.card.key, name: ticket.card.name });
  }
  return { bugs, found };
}

/** The tickets that came with this build. A build that went back has none of its own: what it holds came with others. */
const ownTickets = (row) => (row.status === 'behind' ? null : numbersOf(row));

/**
 * Was a build tested: by the newest report whose commit is in it. `build` is { built, tickets } (`tickets`: their numbers,
 * null when the board does not know them; `cut`: not all of it was read), `reports` newest first as the page gets them.
 * Gives { state: 'holds' | 'partly' | 'later' | 'unknown' }, and with a report also `report`, `after`, `earlier`, `loose`, `more`,
 * `tested`, `total`, `bugs`, `found`, `noPoints` (they cannot be read) and `unread` (some report cannot). 'later': no report. 'unknown' with `asking`: the comparison is not there yet.
 * `tested` and `earlier` are numbers only when everything they count was read.
 */
export function testedOf(build, reports, { compare, at, ticketOf = () => null, links = [], dropped = [], unread = false }) {
  let unplaced = unread || reports.length > REPORTS;
  for (const [i, report] of reports.slice(0, REPORTS).entries()) {
    if (!report.commit) {
      unplaced = true;
      continue;
    }
    const got = compare(report.commit, build.built);
    // A newer report may be the one that counts: without its comparison no older one can be named.
    if (!got) {
      // The next few are asked for now too: one for each reading of the page would take long.
      if (got === undefined) for (const next of reports.slice(i + 1, i + 1 + AHEAD)) if (next.commit) compare(next.commit, build.built);
      return { state: 'unknown', asking: got === undefined };
    }
    if (!contains(got)) continue;
    const { tickets, loose } = at(got.shas);
    const more = got.total > got.shas.length;
    const later = new Set(tickets.map((t) => t.number));
    return {
      state: tickets.length || loose || more ? 'partly' : 'holds',
      report: { n: report.n, at: report.at },
      // With commits after the test missing, nobody knows which tickets of the build are among them: all that were read are named.
      ...split(tickets, more ? null : build.tickets, build.cut),
      loose,
      more,
      tested: more || build.cut || !build.tickets ? null : build.tickets.filter((n) => !later.has(n)).length,
      total: build.tickets?.length ?? null,
      ...sureBugs(report, links, ticketOf, dropped),
      // What the board could not read may change what this says.
      noPoints: !report.findings,
      unread,
    };
  }
  return { state: unplaced ? 'unknown' : 'later' };
}

/** Is the tested commit in the latest build of each environment: 'in', 'out', 'none' (no build; `more`: in what was read) or 'unknown'. */
export function buildsOf(report, rel, { compare, at }) {
  return (rel.environments ?? []).filter((e) => e.path).map((env) => {
    const build = env.rows.find((r) => r.kind === 'build');
    if (!build) return { env: env.name, state: rel.error ? 'unknown' : 'none', more: Boolean(env.more) };
    const got = report.commit ? compare(report.commit, build.built) : null;
    const about = { env: env.name, built: build.built, commit: build.commit, at: build.at };
    if (!got) return { ...about, state: 'unknown', asking: got === undefined };
    if (!contains(got)) return { ...about, state: 'out' };
    // Cut off: any number would be too low.
    if (got.total > got.shas.length) return { ...about, state: 'in', after: null, earlier: null };
    const { after, earlier } = split(at(got.shas).tickets, ownTickets(build), build.more);
    return { ...about, state: 'in', after: after.length, earlier };
  });
}

const numbersOf = (row) => (row.withLines ? [...row.withLines, ...row.withoutLines].flatMap((g) => g.tickets.map((t) => t.number)) : null);

/**
 * The releases and the tests for the page, joined: every build row gets `tested`, every report `builds`. Without releases,
 * or without the document about them, nothing is said about a build. When the releases could not be read, Tests gets
 * `buildsUnread`, so that it can say so.
 */
export function joinTested({ releases, tests, compare, cards, prs, issues, links = [], dropped = [] }) {
  if (!releases?.environments?.some((e) => e.path)) {
    return { releases, tests: releases?.error && !releases.environments?.length ? { ...tests, buildsUnread: true } : tests };
  }
  const at = ticketsAt({ cards, prs });
  // null: no ticket the board knows. Without a `card`: a closed one.
  const ticketOf = (number) => {
    const issue = issues.find((i) => i.number === number);
    if (!issue) return null;
    if (issue.state !== 'OPEN') return { card: null };
    const card = cards.find((c) => c.number === number);
    return card ? { card } : null;
  };
  const deps = { compare, at, ticketOf, links, dropped, unread: tests.unread };
  return {
    releases: {
      ...releases,
      environments: releases.environments.map((env) => ({
        ...env,
        rows: env.rows.map((row) => (row.kind === 'build' ? { ...row, tested: testedOf({ built: row.built, tickets: ownTickets(row), cut: row.more }, tests.reports, deps) } : row)),
      })),
    },
    tests: { ...tests, reports: tests.reports.map((r, i) => (i < REPORTS ? { ...r, builds: buildsOf(r, releases, deps) } : r)) },
  };
}

/**
 * The comparisons for a page, without making it wait: what is not known yet is asked in the background and is there at the
 * next look. An answer never changes and is kept in memory. A failed one is asked again after `retry`, and after a
 * used up limit when that limit ends. Only a commit GitHub does not have waits longer, after its second such answer
 * ten times as long and from the third on sixty times: it would otherwise be asked for without end.
 * `read(repo, from, to, account)` asks GitHub. Gives `(repo, account) => (from, to)`.
 */
export function compareStore(read, { retry = 60_000, keep = 2000, atOnce = 4, now = Date.now } = {}) {
  const known = new Map(); // key -> { got } or { again: when to ask, absent: how often GitHub said it has no such commit }
  const waits = [retry, 10 * retry, 60 * retry];
  const asking = new Set();
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < atOnce && waiting.length) {
      const { key, ask } = waiting.shift();
      running++;
      ask()
        .then((got) => ({ got }), (e) => {
          const gone = /HTTP 404/.test(e?.stderr ?? '');
          const absent = (known.get(key)?.absent ?? 0) + (gone ? 1 : 0);
          return { absent, again: e?.limitUntil ?? now() + (gone ? waits[Math.min(absent, waits.length) - 1] : retry) };
        })
        .then((entry) => {
          if (known.size >= keep) known.delete(known.keys().next().value);
          known.set(key, entry);
          asking.delete(key);
          running--;
          next();
        });
    }
  };
  return (repo, account) => (from, to) => {
    const key = `${repo}|${from}|${to}`.toLowerCase();
    const found = known.get(key);
    if (found?.got) return found.got;
    if (found && now() < found.again) return null;
    if (!asking.has(key)) {
      asking.add(key);
      waiting.push({ key, ask: async () => read(repo, from, to, account) });
      next();
    }
    // Asked again after a failure: still "could not" until there is an answer.
    return found ? null : undefined;
  };
}
