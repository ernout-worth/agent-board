// What `watch` does about a report the board refuses (AB-300): it looks at the reviewers' folders, and only when there
// is something the board does not have it asks GitHub and builds the board, which takes the report or says why not.
import { unheardReports } from './found-reports.mjs';
import { createMemory } from './github-memory.mjs';
import { readSessions } from './local.mjs';
import { buildWithReports, dirOf, readLocal } from './project.mjs';
import { refusedReports } from './refused-reports.mjs';

/** The least time between two looks at one project, at the sessions and so at GitHub: a notice waits two minutes anyway. */
export const LOOK_EVERY = 30_000;

/** A reader for `watch`: the notices that are due for one project. `read` gives what GitHub has, asking for what changed. */
export function refusedReader({ root, projects, read = createMemory().read, now = Date.now, sessions = readSessions, unheard = unheardReports, build = buildWithReports }) {
  const closed = new Map(); // project id -> the pull requests that were not open any more
  const looked = new Map(); // project id -> when it was last looked at
  return async (project) => {
    if (!project.repo) return [];
    // Before the sessions are read: `watch` looks every 2 seconds, and there are many session files.
    if (now() - looked.get(project.id) < LOOK_EVERY) return [];
    looked.set(project.id, now());
    const { reviewSessions } = await sessions(dirOf(project, root), projects.map((p) => dirOf(p, root)));
    const numbers = await unheard({ root, id: project.id, sessions: reviewSessions, now: now() });
    if (!numbers.some((n) => !closed.get(project.id)?.has(n))) return [];
    // A reading that fails leaves the brake off: the waits after a failure are those of `watch`, and an empty answer in
    // between would count as GitHub being back.
    const gh = await read(project).catch((e) => {
      looked.delete(project.id);
      throw e;
    });
    closed.set(project.id, new Set(gh.prs.filter((p) => p.state !== 'OPEN').map((p) => p.number)));
    const { cards } = await build({ project, root, gh, local: await readLocal(project, root, projects) });
    return refusedReports({ root, id: project.id, cards, now: now() });
  };
}
