// Starting a project from nothing: its first brief, and the steps until there are tickets.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addFile, checkFile } from './files.mjs';
import { readBrief } from '../public/brief.js';
import { idFor, newCode } from './setup.mjs';
import { readOutcomeFile } from './outcomes.mjs';
import { splitTitle } from './board.mjs';

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// A line in the description must not be read as the brief's own status or epic.
const body = (s) => s.trim().replace(/^(status|epic):/gim, ' $1:');
// Headings in a file stay visible, but must not be read as the headings of the brief.
const flat = (s) => s.replace(/^\uFEFF/, '').replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, '\n**$1**\n').replace(/^(?:=+|-{2,})[ \t]*$/gm, '').replace(/(\r?\n){3,}/g, '\n\n');
const MAX_WORDS = 20_000;

const list = (s) => (s ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean).map((l) => `- ${l}`).join('\n');

export function firstBrief({ name, what, must, not }) {
  return `# ${name}

Status: draft
Epic:

## Non-negotiables
${list(must) || '- <What must always be true, whatever else changes.>'}

## In your own words
${body(what ?? '') || '<What should it be, for whom, and why?>'}

## What it is not
${list(not) || '- <Work this out with the lead. It keeps the project small.>'}
`;
}

/** Checks the form and writes the brief. Returns the project for config.json. */
export async function startProject(input, projects, root) {
  const text = (k, max) => (typeof input[k] === 'string' ? input[k].trim().slice(0, max) : '');
  const file = input.file ?? null;
  if (file && !/\.(md|markdown|txt)$/i.test(file.name ?? '')) throw new Error('Choose a .txt or .md file.');
  if (file) checkFile(file);
  const used = await readdir(join(root, 'data')).catch(() => []);
  const code = newCode([...projects.flatMap((p) => [p.code ?? '', p.id]), ...used]);
  const given = oneLine(text('name', 40));
  // The lead gives it a name once it is clear what it is.
  const name = given || `Project ${code}`;
  const same = projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (same) throw new Error(`There is already a project called ${same.name}.`);
  // Briefs of a project that was removed stay on disk, so its id is not used again.
  const id = idFor(given || code, [...projects.map((p) => p.id), ...used]);
  const dir = join(root, 'data', id, 'briefs');
  await mkdir(dir, { recursive: true });
  let what = text('what', 8000);
  if (file) {
    // The file itself is kept as it was, next to the brief.
    await addFile(join(dir, id), file);
    const words = flat(file.text).trim();
    what = [what, words.length > MAX_WORDS ? `${words.slice(0, MAX_WORDS)}\n\nThe rest is in ${file.name}.` : words].filter(Boolean).join('\n\n');
  }
  await writeFile(join(dir, `${id}.md`), firstBrief({ name, what, must: text('must', 4000), not: text('not', 4000) }), { flag: 'wx' });
  return { id, name, code };
}

/** Gives a project its name, also in its first brief. */
export async function renameProject(project, name, projects, root) {
  const clean = oneLine(name).slice(0, 40);
  if (!clean) throw new Error('Give the new name.');
  if (projects.some((p) => p.id !== project.id && p.name.toLowerCase() === clean.toLowerCase())) throw new Error(`There is already a project called ${clean}.`);
  const file = join(root, 'data', project.id, 'briefs', `${project.id}.md`);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text?.startsWith(`# ${project.name}`)) await writeFile(file, text.replace(/^# .*/, () => `# ${clean}`));
  return { ...project, name: clean };
}

/** data/<project>/plans/<brief>/plan.md -> [{ slug, body, tickets, keys, security, lookback, lookbackAt, outcomes, outcomesProblems, outcomesUpdatedAt }]. `keys` are those of its tickets, from their headings. */
export async function readPlans(root, id) {
  const dir = join(root, 'data', id, 'plans');
  const out = [];
  for (const slug of await readdir(dir).catch(() => [])) {
    const text = await readFile(join(dir, slug, 'plan.md'), 'utf8').catch(() => null);
    if (text == null) continue;
    const files = (await readdir(join(dir, slug))).filter((n) => /^\d+-.+\.md$/.test(n));
    const texts = await Promise.all(files.map((n) => readFile(join(dir, slug, n), 'utf8').catch(() => null)));
    // One ticket that can't be read: its key is not known, so none is given and no epic is judged from the rest.
    const keys = texts.includes(null) ? [] : texts.map((t) => splitTitle(/^#\s+(.+)$/m.exec(t.replace(/^\uFEFF/, ''))?.[1] ?? '').key).filter(Boolean);
    const tickets = files.length;
    const security = await readFile(join(dir, slug, 'security.md'), 'utf8').catch(() => null);
    const lookback = await readFile(join(dir, slug, 'lookback.md'), 'utf8').catch(() => null);
    // When it was written says which look-back session wrote it (AB-134).
    const lookbackAt = lookback === null ? null : await stat(join(dir, slug, 'lookback.md')).then((s) => s.mtime.toISOString(), () => null);
    const { outcomes, problems: outcomesProblems, updatedAt: outcomesUpdatedAt } = await readOutcomeFile(join(dir, slug), slug);
    out.push({ slug, body: text, tickets, keys, security, lookback, lookbackAt, outcomes, outcomesProblems, outcomesUpdatedAt });
  }
  return out;
}

/** The steps from idea to tickets. Null once the project has tickets: the board takes over from there. */
export function startSteps({ project, cards, briefs, plans }) {
  if (cards.some((c) => c.number != null)) return null;
  // One line for every step: the lead looks up where the project is.
  const say = `/team ${project.code ?? project.id}`;
  const started = (b) => Object.entries(readBrief(b.body)).some(([, v]) => v.length);
  const brief = briefs.find((b) => b.slug === project.id) ?? briefs[0];
  const steps = [
    { id: 'describe', short: 'Describe', now: 'describe it', title: 'Describe it', done: Boolean(brief) && started(brief), text: 'Tell the lead in a few sentences what it should be, and for whom. Messy is fine.', say },
    { id: 'brief', short: 'Brief', now: 'working out the brief', title: 'Work out the brief with the lead', done: brief?.status === 'approved', text: 'The lead asks questions. Every decision shows up on this page right away.', say },
    { id: 'plan', short: 'Plan', now: 'making a plan', title: 'Let the architect make a plan', done: plans.length > 0, text: 'You get a plan of at most two pages, cut into tickets. Say what you want to change.', say },
    { id: 'repository', short: 'Repository', now: 'setting up the repository', title: 'Set up the repository', done: Boolean(project.repo), text: 'The lead proposes a name and creates it on GitHub after you say yes.', say, connect: true },
    { id: 'tickets', short: 'Tickets', now: 'putting the tickets on GitHub', title: 'Put the tickets on GitHub', done: false, text: 'After your yes, the lead posts them. They then appear on the board.', say },
  ];
  const current = steps.findIndex((s) => !s.done);
  return steps.map((s, i) => ({ ...s, current: i === current }));
}
