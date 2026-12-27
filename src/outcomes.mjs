// What became of the points of a review, per plan: data/<project>/plans/<slug>/outcomes.json (the architect writes it, the board only shows it).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OUTCOME_KEYS, REPORT_KEYS, outcomeShown } from '../public/outcomes.js';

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
