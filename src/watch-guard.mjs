// What keeps a `watch` that runs for hours from keeping a request to itself (AB-305): a look that never ends is named and
// ends `watch`, so does code that changed on disk, a request that waits for GitHub is said, and a new one is tried at once.
import { WAITS } from './github-memory.mjs';
import { clock } from './github.mjs';
import { CODE, markOf } from './version.mjs';

/** How long one look may take. Each call of `gh` has a minute, and a first reading of a large repository takes several. */
export const LONGEST_LOOK = Number(process.env.AGENT_BOARD_LOOK_MS) || 5 * 60_000;
/** How often `watch` looks whether its code changed on disk. Shorter times are only for the tests. */
export const CODE_EVERY = Number(process.env.AGENT_BOARD_CODE_MS) || 60_000;

/** The look that did not end. Its message is the line `watch` ends with. */
export class StuckLook extends Error {}

/**
 * Gives `within(what, work)`: what `work` gives, or a StuckLook when it has not ended after `limit`. The work itself
 * can't be taken back, so whoever gets one has to end the program.
 */
export function timeLimit({ limit = LONGEST_LOOK } = {}) {
  return async (what, work) => {
    let timer;
    const late = new Promise((_, reject) => {
      const minutes = Math.round(limit / 60_000);
      timer = setTimeout(() => reject(new StuckLook(`watch: the look at ${what} has not ended after ${minutes} minutes, so nothing else comes through. watch stops here: start it again.`)), limit);
    });
    try {
      return await Promise.race([work(), late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * The looks of one `watch`. `run(what, work, otherwise)` gives what `work` gives, or `otherwise` when it does not end,
 * and `stuck()` the line of the first one that did not. After it, each gets only `after`: `watch` is ending, and what
 * can still be found quickly goes along.
 */
export function guardedLooks({ limit = LONGEST_LOOK, after = Math.min(10_000, limit / 4) } = {}) {
  const long = timeLimit({ limit });
  const short = timeLimit({ limit: after });
  let line = null;
  return {
    stuck: () => line,
    async run(what, work, otherwise) {
      try {
        return await (line ? short : long)(what, work);
      } catch (e) {
        if (!(e instanceof StuckLook)) throw e;
        line ??= e.message;
        return otherwise;
      }
    },
  };
}

/**
 * Ends the program outright. A file that never answers is read by a thread that `process.exit` waits for, so only this
 * ends it.
 */
export const endOutright = () => process.kill(process.pid, 'SIGKILL');

/**
 * Takes the mark of the code now, team.mjs with it, and gives a look: the line to end with when the files on disk give
 * another mark, else null. The disk is read no more often than `every`. A file that can't be read says nothing.
 */
export async function codeWatch(root, { every = CODE_EVERY, now = Date.now, mark = (dir) => markOf(dir, [...CODE, 'team.mjs']) } = {}) {
  const start = await mark(root);
  let lookedAt = now();
  return async () => {
    if (!start || now() - lookedAt < every) return null;
    lookedAt = now();
    const disk = await mark(root);
    return disk !== null && disk !== start ? 'watch: the code of the board changed on disk, so watch stops here: start it again.' : null;
  };
}

/**
 * Looks until there is something: { found }, the requests, or { line }, why `watch` ends without one. Requests that are
 * there go before the line.
 */
export async function watchUntil({ look, changed, pause }) {
  for (;;) {
    const found = await look();
    if (found.length) return { found };
    const line = await changed();
    if (line) return { line };
    await pause();
  }
}

/**
 * A reader of requests that need GitHub. `read(project)` as `patient` takes it, with the same waits after a failure;
 * `waiting(project)` gives the new requests on this computer: [{ key, name, since }]. Those are said once each while
 * GitHub can't be read, with `say(project, line)`, and one that was not tried yet is tried at once, but not before the
 * time a used up limit starts again.
 */
export function waitingReader(read, { waiting, failed, expected, say, now = Date.now }) {
  const rows = new Map(); // project id -> { fails, next, limit }
  const tried = new Map(); // project id -> the keys of the requests that were there at a try
  const said = new Map(); // project id -> the keys that were said
  const name = (project, requests, next) => {
    const done = said.get(project.id) ?? new Set();
    for (const r of requests) {
      if (!done.has(r.key)) say(project, `watch: ${project.name}: ${r.name} waits since ${clock(r.since)}, as GitHub can't be read. It tries again at ${clock(next)}.`);
      done.add(r.key);
    }
    said.set(project.id, done);
  };
  return async (project) => {
    const requests = await waiting(project);
    const row = rows.get(project.id);
    const due = !row || now() >= row.next;
    const fresh = requests.some((r) => !tried.get(project.id)?.has(r.key));
    if (!due && !(fresh && now() >= row.limit)) {
      name(project, requests, row.next);
      return [];
    }
    tried.set(project.id, new Set(requests.map((r) => r.key)));
    try {
      const found = await read(project);
      rows.delete(project.id);
      said.delete(project.id);
      return found;
    } catch (e) {
      if (!expected(e)) throw e;
      if (!row) failed(project, e);
      // A try for a new request, during the wait, makes the wait no longer.
      const fails = (row?.fails ?? 0) + (due ? 1 : 0);
      const limit = e.limitUntil ?? 0;
      const next = Math.max(due ? now() + WAITS[Math.min(fails, WAITS.length) - 1] * 1000 : row.next, limit);
      rows.set(project.id, { fails, next, limit });
      name(project, requests, next);
      return [];
    }
  };
}
