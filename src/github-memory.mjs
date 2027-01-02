// What the board last read of each project, so the next reading asks GitHub for what changed. Everything is read again the
// first time and once a day, so what was deleted or moved does not stay. The reading is also saved, for the page to look at
// after a restart while the first new one runs; that file never takes the place of a reading (AB-265).
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { externalRefs, rememberChecks } from './board.mjs';
import { readChanged, readCompare, readExternal, readMark, readReleaseReports, readRepo } from './github.mjs';
import { split, writersOf } from './writers.mjs';
import { readFiles, readGitHub } from './project.mjs';
import { currentRelease, afterAsking, askAgain, reportCompares, reportingEnvironments } from './release-reports.mjs';
import { pairKey } from './releases.mjs';
import { readJsonFile, saveJson } from './store.mjs';

export const FULL_EVERY = 24 * 60 * 60_000;
/** The least time between two full readings that the user asks for. */
export const REFRESH_GAP = 60_000;
/** GitHub's own times are compared, with room for what it lists a moment late. */
const OVERLAP = 5 * 60_000;
/** The form of the saved reading. Change it when what `read` gives changes: a file in another form is ignored. */
export const FORM = 10;
/** The least time between two saves of one project. */
export const SAVE_GAP = 60_000;

const savedFile = (root, id) => join(root, 'data', id, 'github', 'last.json');
/** A file in this form, of this repository and account. */
const isReadingOf = (saved, { repo, account }) =>
  saved?.form === FORM && saved.repo === repo && (saved.account ?? null) === (account ?? null) && Number.isFinite(saved.readAt) &&
  [saved.data?.issues, saved.data?.prs, saved.data?.docs].every(Array.isArray);

const byCreated = (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number;
const numbered = (list) => new Map(list.map((x) => [x.number, x]));

export function createMemory({ root = null, now = Date.now } = {}) {
  const kept = new Map(); // project id -> the last reading
  const savedAt = new Map(); // project id -> when its file was last written

  async function save({ id, repo, account }, data) {
    const at = now();
    if (!root || at - (savedAt.get(id) ?? -Infinity) < SAVE_GAP) return;
    savedAt.set(id, at);
    try {
      await mkdir(dirname(savedFile(root, id)), { recursive: true });
      await saveJson(savedFile(root, id), { form: FORM, repo, account: account ?? null, readAt: at, data }, { indent: 0 });
    } catch (e) {
      // A disk that refuses it does not undo the reading: after a restart the board waits for GitHub.
      if (!e.code) throw e;
      console.error(`The board could not save the last reading of ${id}:`, e.message);
    }
  }

  /**
   * What was saved of a project as { data, readAt }, or null. Only for looking: `read` does not go by it. A file that
   * can't be read, or is of another repository, account or form, counts as no file, and nothing is said.
   */
  async function last(project) {
    if (!root || !project.repo) return null;
    const saved = await readJsonFile(savedFile(root, project.id));
    return isReadingOf(saved, project) ? { data: saved.data, readAt: saved.readAt } : null;
  }

  /** Everything, or what changed since the last reading. */
  async function readLists({ repo, account }, old) {
    if (old) {
      const watermark = [...old.issues.values(), ...old.prs.values()].reduce((max, x) => Math.max(max, Date.parse(x.updatedAt) || 0), 0);
      const changed = await readChanged(repo, account, new Date(Math.max(0, watermark - OVERLAP)).toISOString());
      const prs = new Map([...old.prs, ...numbered(changed.prs)]);
      const seen = new Set(changed.prs.map((p) => p.number));
      // One that was open and is in neither list went somewhere this way of asking can't see: read everything.
      if ([...old.prs.values()].every((p) => p.state !== 'OPEN' || seen.has(p.number))) {
        return { isPrivate: changed.isPrivate, viewer: changed.viewer, main: changed.main, issues: new Map([...old.issues, ...numbered(changed.issues)]), prs, fullAt: old.fullAt };
      }
    }
    const fullAt = now();
    const all = await readRepo(repo, account);
    return { isPrivate: all.isPrivate, viewer: all.viewer, main: all.main, issues: numbered(all.issues), prs: numbered(all.prs), fullAt };
  }

  /**
   * What the project reported of its releases (AB-312), or null where no environment reports. A report changes without a
   * commit, so this has its own question and its own rhythm (`askAgain`). `before` is what was kept of it.
   */
  async function readReports({ repo, account }, releases, prs, before, refresh) {
    const environments = reportingEnvironments(releases?.environments ?? []);
    // Without the document, when it could not be read, what was known waits for the next time.
    if (!environments.length) return releases ? null : (before ?? null);
    let known = before;
    const asking = askAgain({ known, environments, now: now(), refresh });
    if (asking) {
      known = afterAsking(known, environments.map((e) => e.name), await readReleaseReports(repo, account, environments), now());
    }
    // A compare never changes and is asked once. One that fails leaves the release without tickets, and is tried again
    // only when the releases are asked again.
    const compares = {};
    for (const [name, from, to] of reportCompares(known, environments, prs)) {
      const pair = pairKey(from, to);
      const had = before?.compares?.[name];
      compares[name] = had?.pair === pair && (had.result || !asking) ? had : { pair, result: await readCompare(repo, from, to, account).catch(() => null) };
    }
    return { ...known, compares };
  }

  /**
   * The same as `readGitHub` gives. A failure is thrown and changes nothing that is kept. `refresh` is the user asking:
   * everything is read, unless they asked a moment ago.
   */
  async function read(project, { refresh = false } = {}) {
    const { id, repo, account } = project;
    if (!repo) return readGitHub(project);
    let old = kept.get(id);
    const refreshed = old?.refreshedAt;
    const again = refresh && !(now() - refreshed < REFRESH_GAP);
    if (old && (again || old.repo !== repo || old.account !== account || now() - old.fullAt >= FULL_EVERY)) old = null;
    // The mark comes first: a commit that lands while the files are read is then seen next time.
    const mark = await readMark(repo, account, old?.mark?.etag);
    const same = Boolean(old?.mark && mark && (!mark.changed || mark.sha === old.mark.sha));
    const lists = await readLists(project, old);
    const { complete, ...files } = same ? { ...old.files, complete: true } : await readFiles(project);
    const issues = [...lists.issues.values()].sort(byCreated);
    // Not from `old`: that is empty when everything is read again. After a restart the saved reading still says it.
    const known = kept.get(id);
    const saved = known?.repo === repo ? null : await last(project);
    const before = saved ? saved.data.prs : known?.repo === repo ? [...known.prs.values()] : undefined;
    lists.prs = numbered(rememberChecks([...lists.prs.values()], before));
    const prs = [...lists.prs.values()].sort((a, b) => byCreated(b, a));
    const external = await readExternal(externalRefs(split(issues, [], writersOf(project, lists)).issues, repo), account);
    const reports = await readReports(project, files.releases, prs, known?.repo === repo ? known.reports : saved?.data.releaseReports, refresh);
    kept.set(id, { repo, account, ...lists, files, reports, mark: !complete ? null : same ? old.mark : mark, refreshedAt: again ? now() : refreshed });
    const data = { issues, prs, isPrivate: lists.isPrivate, viewer: lists.viewer, main: lists.main, ...files, external, ...(reports && { releaseReports: reports }) };
    await save(project, data);
    return data;
  }

  /**
   * The deployments that were just read for asking a release (AB-314), of `names`: the next reading goes on from them.
   * Gives what is kept of the releases now, or null when nothing of this project was read.
   */
  function reported({ id, repo }, names, deployments) {
    const known = kept.get(id);
    if (known?.repo !== repo || !known.reports) return null;
    const next = afterAsking(known.reports, names, { environments: deployments }, now());
    // A compare of the release before says nothing of a new one: the next reading asks it.
    const same = ([name]) => currentRelease(known.reports.environments?.[name])?.databaseId === currentRelease(next.environments[name])?.databaseId;
    known.reports = { ...known.reports, ...next, compares: Object.fromEntries(Object.entries(known.reports.compares ?? {}).filter(same)) };
    return known.reports;
  }

  return { read, last, reported };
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
