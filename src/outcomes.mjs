// What became of the points of a review, per plan: data/<project>/plans/<slug>/outcomes.json (the architect writes it, the board only shows it).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { KIND_KEYS } from '../public/kinds.js';
import { OUTCOME_KEYS, REPORT_KEYS, outcomeOf, outcomeShown } from '../public/outcomes.js';

/** { outcomes: [entries that can be shown], problem: a line when the file is there but broken, else null }. No file is no outcomes and no problem. */
export async function readOutcomeFile(dir, slug) {
  const text = await readFile(join(dir, 'outcomes.json'), 'utf8').catch(() => null);
  if (text == null) return { outcomes: [], problem: null };
  try {
    const file = JSON.parse(text);
    if (!Array.isArray(file?.outcomes)) throw new Error('"outcomes" must be a list');
    return { outcomes: file.outcomes.filter(outcomeShown), problem: null };
  } catch (e) {
    return { outcomes: [], problem: `The outcomes of the plan ${slug} are not readable: ${e.message}` };
  }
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

/** One line for each broken outcomes.json, for the problems of the project. */
export const outcomeProblems = (plans) => (plans ?? []).flatMap((p) => (p.outcomesProblem ? [p.outcomesProblem] : []));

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
    if (!o || typeof o !== 'object' || Array.isArray(o)) return void p.push(`${at}not an object`);
    if (!Number.isInteger(o.pr)) p.push(`${at}"pr" must be a whole number`);
    if (!REPORT_KEYS.includes(o.report)) p.push(`${at}"report" must be ${REPORT_KEYS.join(' or ')}`);
    if (typeof o.title !== 'string' || !o.title.trim()) p.push(`${at}"title" is missing`);
    if (!OUTCOME_KEYS.includes(o.outcome)) p.push(`${at}"outcome" must be one of ${OUTCOME_KEYS.join(', ')}`);
    if (typeof o.note !== 'string' || !o.note.trim()) p.push(`${at}"note" is missing`);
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
