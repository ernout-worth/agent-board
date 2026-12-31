// What became of the points of a review, per plan: data/<project>/plans/<slug>/outcomes.json (the architect writes it, the board only shows it).
import { join } from 'node:path';
import { KIND_KEYS } from '../public/kinds.js';
import { OUTCOME_KEYS, REPORT_KEYS, outcomeOf, outcomeShown } from '../public/outcomes.js';
import { readJsonFile } from './store.mjs';

/** What is wrong with the form of one entry of an outcomes.json, one per fault. */
function entryFaults(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return ['not an object'];
  const p = [];
  if (!Number.isInteger(o.pr)) p.push('"pr" must be a whole number');
  if (!REPORT_KEYS.includes(o.report)) p.push(`"report" must be ${REPORT_KEYS.join(' or ')}`);
  if (typeof o.title !== 'string' || !o.title.trim()) p.push('"title" is missing');
  if (!OUTCOME_KEYS.includes(o.outcome)) p.push(`"outcome" must be one of ${OUTCOME_KEYS.join(', ')}`);
  if (typeof o.note !== 'string' || !o.note.trim()) p.push('"note" is missing');
  return p;
}

/**
 * { outcomes: [entries that can be shown], problems: a line for a file that can't be read, or for each entry that can't
 * be shown, updatedAt: when the file says it was written, or null }. No file is no outcomes and no line.
 */
export async function readOutcomeFile(dir, slug) {
  const problems = [];
  const file = await readJsonFile(join(dir, 'outcomes.json'), {
    check: (value) => (Array.isArray(value?.outcomes) ? null : 'has no list "outcomes"'),
    line: (name, why) => `The outcomes of the plan ${slug} are not readable: ${name} ${why}`,
    unread: problems,
  });
  const entries = file?.outcomes ?? [];
  entries.forEach((o, i) => {
    if (!outcomeShown(o)) problems.push(`The outcomes of the plan ${slug}: entry ${i + 1} of outcomes.json is not shown, ${entryFaults(o).join(' and ')}`);
  });
  return { outcomes: entries.filter(outcomeShown), problems, updatedAt: textOf(file?.updatedAt) };
}

/** { [pr number]: [outcome] } over all plans. A point in two plans counts once: the first plan wins. */
export function outcomesByPr(plans) {
  const out = {};
  for (const plan of plans ?? []) {
    for (const o of plan.outcomes ?? []) {
      const list = (out[o.pr] ??= []);
      if (!list.some((x) => x.report === o.report && x.title === o.title)) list.push({ ...o, plan: plan.slug });
    }
  }
  return out;
}

/** The lines of all broken outcomes.json files and entries, for the notices of the project. */
export const outcomeProblems = (plans) => (plans ?? []).flatMap((p) => p.outcomesProblems ?? []);

/**
 * The lines that are wrong in an outcomes.json, one per fault. `reports` is what readReports gives: { reports, security }.
 * Empty when it is right.
 */
export function lookbackProblems(file, { reports = {}, security = {} } = {}) {
  if (!file || typeof file !== 'object' || Array.isArray(file)) return ['The file is not a JSON object'];
  if (!Array.isArray(file.outcomes)) return ['"outcomes" must be a list, empty if there are none'];
  const p = [];
  const seen = new Set();
  file.outcomes.forEach((o, i) => {
    const at = `Outcome ${i + 1}: `;
    p.push(...entryFaults(o).map((fault) => at + fault));
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    const hasTicket = textOf(o.ticket) !== null || Number.isInteger(o.ticket);
    if (o.outcome === 'broad' && !hasTicket) p.push(`${at}"broad" needs a "ticket": a key, a number or the name of the draft`);
    // Asked of the file the architect writes, not of one that is only shown: an older file stays readable on the board.
    if (o.outcome === 'learn' && typeof o.everywhere !== 'boolean') p.push(`${at}"learn" needs "everywhere": true for every project, false for only this one`);
    if (o.outcome === 'learn' && o.everywhere === true && !hasTicket) p.push(`${at}"everywhere": true needs a "ticket": the name of the draft for the board`);
    if (!Number.isInteger(o.pr) || !REPORT_KEYS.includes(o.report) || typeof o.title !== 'string') return;
    const report = (o.report === 'security' ? security : reports)[o.pr];
    if (!report) p.push(`${at}PR #${o.pr} has no ${o.report} report`);
    else if (!(report.findings ?? []).some((f) => f?.title === o.title)) p.push(`${at}the ${o.report} report of PR #${o.pr} has no point called "${o.title}"`);
    const key = `${o.pr}/${o.report}/${o.title}`;
    if (seen.has(key)) p.push(`${at}the point "${o.title}" of the ${o.report} report of PR #${o.pr} is in the list twice`);
    seen.add(key);
  });
  return p;
}

const textOf = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/**
 * What waits for the architect's look-back. Pure: it gets what `readProject` has and reads nothing.
 *  - `cards`, `briefs`, `plans` as the board has them; `reports` and `security` as `readReports` gives them ({ [pr]: report });
 *  - `unreadable`: lines for what could not be read, so "nothing waits" never hides a file the board could not open.
 * Gives `{ plans, points, repaired, unreadable, any }`:
 *  - `plans`: a plan whose tickets (the epic of its brief) are all done and that has no look-back yet: `{ slug, name, tickets }`;
 *  - `points`: a point of a review or security report with no outcome yet that is `important`, or a smaller one that came back (the same kind in the
 *    same file as a point of an earlier pull request) and is still open: `{ pr, report, title, severity, kind, file, important, comesBack, earlier, plan }`.
 *    A question never waits (its answer is the user's). `plan` is the slug where its outcome belongs: the plan of the epic of its ticket, else the newest plan, else null.
 *  - `repaired`: the minor points that are `resolved` in a report written after the last look-back started (the newest `updatedAt` of the outcomes files),
 *    counted per kind and file, the largest first: `{ kind, file, count }`. They do not wait, and on their own start no look-back.
 */
export function waitingForArchitect({ cards = [], briefs = [], plans = [], reports = {}, security = {}, unreadable = [] } = {}) {
  const ready = plans.flatMap((plan) => {
    const brief = briefs.find((b) => b.slug === plan.slug && b.epic);
    const tickets = brief ? cards.filter((c) => c.epic === brief.epic && c.number != null) : [];
    return tickets.length && tickets.every((c) => c.column === 'done') && !textOf(plan.lookback) ? [{ slug: plan.slug, name: brief.name, tickets: tickets.length }] : [];
  });

  const newest = [...plans].sort((a, b) => (Date.parse(briefs.find((x) => x.slug === b.slug)?.updatedAt) || 0) - (Date.parse(briefs.find((x) => x.slug === a.slug)?.updatedAt) || 0))[0]?.slug ?? null;
  const planOf = (pr) => {
    const epic = cards.find((c) => c.pr?.number === pr)?.epic;
    const brief = epic ? briefs.find((b) => b.epic === epic) : null;
    return plans.find((p) => p.slug === brief?.slug)?.slug ?? newest;
  };

  const all = (kind, map) => Object.entries(map ?? {}).flatMap(([pr, r]) => (Array.isArray(r?.findings) ? r.findings : []).filter((f) => f && typeof f === 'object').map((f) => ({ pr: Number(pr), report: kind, at: Date.parse(r.createdAt), f })));
  const found = [...all('review', reports), ...all('security', security)].filter((x) => Number.isInteger(x.pr));
  const counts = (f) => f.severity !== 'question' && f.kind !== 'choice' && KIND_KEYS.includes(f.kind) && textOf(f.file);
  const spot = (f) => `${f.kind}\n${f.file}`;
  const where = new Map();
  for (const { pr, f } of found) if (counts(f)) where.set(spot(f), (where.get(spot(f)) ?? new Set()).add(pr));

  const done = outcomesByPr(plans);
  const open = found.filter(({ pr, report, f }) => textOf(f.title) && !outcomeOf(done[pr], report, f.title));
  const points = open
    .map(({ pr, report, f }) => {
      const earlier = counts(f) ? [...where.get(spot(f))].filter((n) => n < pr).sort((a, b) => a - b) : [];
      return { pr, report, title: f.title, severity: f.severity ?? null, kind: KIND_KEYS.includes(f.kind) ? f.kind : null, file: textOf(f.file), important: f.severity === 'important', comesBack: earlier.length > 0, earlier, resolved: f.status === 'resolved', plan: planOf(pr) };
    })
    .filter((p) => p.important || (p.comesBack && !p.resolved))
    .map(({ resolved, ...p }) => p)
    .sort((a, b) => a.pr - b.pr || (a.report === 'security') - (b.report === 'security'));

  // A report without a date counts: better once too often than never.
  const lastLookback = Math.max(-Infinity, ...plans.map((p) => Date.parse(p.outcomesUpdatedAt)).filter(Number.isFinite));
  const groups = new Map();
  for (const { at, f } of open) {
    if (f.severity !== 'minor' || f.status !== 'resolved' || f.kind === 'choice' || at <= lastLookback) continue;
    const kind = KIND_KEYS.includes(f.kind) ? f.kind : null;
    const group = groups.get(`${kind}\n${textOf(f.file)}`) ?? { kind, file: textOf(f.file), count: 0 };
    groups.set(`${kind}\n${textOf(f.file)}`, { ...group, count: group.count + 1 });
  }
  const repaired = [...groups.values()].sort((a, b) => b.count - a.count || String(a.file).localeCompare(String(b.file)) || String(a.kind).localeCompare(String(b.kind)));

  return { plans: ready, points, repaired, unreadable, any: ready.length + points.length + unreadable.length > 0 };
}
