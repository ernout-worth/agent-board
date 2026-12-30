// What the board last read of each project, kept in the running program only, so the next reading asks GitHub for what
// changed. Everything is read again the first time and once a day, so what was deleted or moved does not stay.
import { externalRefs } from './board.mjs';
import { readChanged, readExternal, readMark, readRepo } from './github.mjs';
import { readFiles, readGitHub } from './project.mjs';

export const FULL_EVERY = 24 * 60 * 60_000;
/** The least time between two full readings that the user asks for. */
export const REFRESH_GAP = 60_000;
/** GitHub's own times are compared, with room for what it lists a moment late. */
const OVERLAP = 5 * 60_000;

const byCreated = (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number;
const numbered = (list) => new Map(list.map((x) => [x.number, x]));

export function createMemory({ now = Date.now } = {}) {
  const kept = new Map(); // project id -> the last reading

  /** Everything, or what changed since the last reading. */
  async function readLists({ repo, account }, old) {
    if (old) {
      const watermark = [...old.issues.values(), ...old.prs.values()].reduce((max, x) => Math.max(max, Date.parse(x.updatedAt) || 0), 0);
      const changed = await readChanged(repo, account, new Date(Math.max(0, watermark - OVERLAP)).toISOString());
      const prs = new Map([...old.prs, ...numbered(changed.prs)]);
      const seen = new Set(changed.prs.map((p) => p.number));
      // One that was open and is in neither list went somewhere this way of asking can't see: read everything.
      if ([...old.prs.values()].every((p) => p.state !== 'OPEN' || seen.has(p.number))) {
        return { isPrivate: changed.isPrivate, main: changed.main, issues: new Map([...old.issues, ...numbered(changed.issues)]), prs, fullAt: old.fullAt };
      }
    }
    const fullAt = now();
    const all = await readRepo(repo, account);
    return { isPrivate: all.isPrivate, main: all.main, issues: numbered(all.issues), prs: numbered(all.prs), fullAt };
  }

  /**
   * The same as `readGitHub` gives. A failure is thrown and changes nothing that is kept. `refresh` is the user asking:
   * everything is read, unless they asked a moment ago.
   */
  async function read(project, { refresh = false } = {}) {
    const { id, repo, account } = project;
    if (!repo) return readGitHub(project);
    let old = kept.get(id);
    const before = old?.refreshedAt;
    const again = refresh && !(now() - before < REFRESH_GAP);
    if (old && (again || old.repo !== repo || old.account !== account || now() - old.fullAt >= FULL_EVERY)) old = null;
    // The mark comes first: a commit that lands while the files are read is then seen next time.
    const mark = await readMark(repo, account, old?.mark?.etag);
    const same = Boolean(old?.mark && mark && (!mark.changed || mark.sha === old.mark.sha));
    const lists = await readLists(project, old);
    const { complete, ...files } = same ? { ...old.files, complete: true } : await readFiles(project);
    const issues = [...lists.issues.values()].sort(byCreated);
    const prs = [...lists.prs.values()].sort((a, b) => byCreated(b, a));
    const external = await readExternal(externalRefs(issues, repo), account);
    kept.set(id, { repo, account, ...lists, files, mark: !complete ? null : same ? old.mark : mark, refreshedAt: again ? now() : before });
    return { issues, prs, isPrivate: lists.isPrivate, main: lists.main, ...files, external };
  }

  return { read };
}

/** The waits after failures in a row, in seconds. The last one stays. */
export const WAITS = [2, 10, 30, 60];

/**
 * `read(project)` that is not asked again at once after it failed: it gives nothing until its wait is over, and never
 * before the time a used up limit starts again. `failed(project, error)` hears the first failure of a row.
 */
export function patient(read, { failed, expected, now = Date.now }) {
  const rows = new Map(); // project id -> { fails, next }
  return async (project) => {
    const row = rows.get(project.id);
    if (row && now() < row.next) return [];
    try {
      const found = await read(project);
      rows.delete(project.id);
      return found;
    } catch (e) {
      if (!expected(e)) throw e;
      if (!row) failed(project, e);
      const fails = (row?.fails ?? 0) + 1;
      rows.set(project.id, { fails, next: Math.max(now() + WAITS[Math.min(fails, WAITS.length) - 1] * 1000, e.limitUntil ?? 0) });
      return [];
    }
  };
}
