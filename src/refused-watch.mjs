// What `watch` does about a report the board refuses (AB-300): it looks at the reviewers' folders, and only when there
// is something the board does not have it asks GitHub and builds the board, which takes the report or says why not.
import { unheardReports } from './found-reports.mjs';
import { createMemory } from './github-memory.mjs';
import { readSessions } from './local.mjs';
import { buildWithReports, dirOf, readLocal } from './project.mjs';
import { refusedReports } from './refused-reports.mjs';

/** The least time between two readings of one project's board: a notice waits two minutes anyway. */
export const LOOK_EVERY = 30_000;

/** A reader for `watch`: the notices that are due for one project. `read` gives what GitHub has, asking for what changed. */
export function refusedReader({ root, projects, read = createMemory().read, now = Date.now }) {
  const closed = new Map(); // project id -> the pull requests that were not open any more
  const looked = new Map(); // project id -> when its board was last built
  return async (project) => {
    if (!project.repo) return [];
    const { reviewSessions } = await readSessions(dirOf(project, root), projects.map((p) => dirOf(p, root)));
    const unheard = await unheardReports({ root, id: project.id, sessions: reviewSessions, now: now() });
    if (!unheard.some((n) => !closed.get(project.id)?.has(n))) return [];
    if (now() - looked.get(project.id) < LOOK_EVERY) return [];
    looked.set(project.id, now());
    const gh = await read(project);
    closed.set(project.id, new Set(gh.prs.filter((p) => p.state !== 'OPEN').map((p) => p.number)));
    const { cards } = await buildWithReports({ project, root, gh, local: await readLocal(project, root, projects) });
    return refusedReports({ root, id: project.id, cards, now: now() });
  };
}
