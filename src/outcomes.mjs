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
 * be shown }. No file is no outcomes and no line.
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
  return { outcomes: entries.filter(outcomeShown), problems };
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
    if (o.outcome === 'broad' && (typeof o.ticket !== 'string' || !o.ticket.trim()) && !Number.isInteger(o.ticket)) p.push(`${at}"broad" needs a "ticket": a key, a number or the name of the draft`);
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
 * Gives `{ plans, points, unreadable, any }`:
 *  - `plans`: a plan whose tickets (the epic of its brief) are all done and that has no look-back yet: `{ slug, name, tickets }`;
 *  - `points`: a point of a review or security report with no outcome yet that is `important`, or that came back (the same kind in the same file
 *    as a point of an earlier pull request): `{ pr, report, title, severity, kind, file, important, comesBack, earlier, plan }`.
 *    A question never waits (its answer is the user's). `plan` is the slug where its outcome belongs: the plan of the epic of its ticket, else the newest plan, else null.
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

  const all = (kind, map) => Object.entries(map ?? {}).flatMap(([pr, r]) => (Array.isArray(r?.findings) ? r.findings : []).filter((f) => f && typeof f === 'object').map((f) => ({ pr: Number(pr), report: kind, f })));
  const found = [...all('review', reports), ...all('security', security)].filter((x) => Number.isInteger(x.pr));
  const counts = (f) => f.severity !== 'question' && f.kind !== 'choice' && KIND_KEYS.includes(f.kind) && textOf(f.file);
  const spot = (f) => `${f.kind}\n${f.file}`;
  const where = new Map();
  for (const { pr, f } of found) if (counts(f)) where.set(spot(f), (where.get(spot(f)) ?? new Set()).add(pr));

  const done = outcomesByPr(plans);
  const points = found
    .filter(({ f }) => textOf(f.title))
    .filter(({ pr, report, f }) => !outcomeOf(done[pr], report, f.title))
    .map(({ pr, report, f }) => {
      const earlier = counts(f) ? [...where.get(spot(f))].filter((n) => n < pr).sort((a, b) => a - b) : [];
      return { pr, report, title: f.title, severity: f.severity ?? null, kind: KIND_KEYS.includes(f.kind) ? f.kind : null, file: textOf(f.file), important: f.severity === 'important', comesBack: earlier.length > 0, earlier, plan: planOf(pr) };
    })
    .filter((p) => p.important || p.comesBack)
    .sort((a, b) => a.pr - b.pr || (a.report === 'security') - (b.report === 'security'));

  return { plans: ready, points, unreadable, any: ready.length + points.length + unreadable.length > 0 };
}
