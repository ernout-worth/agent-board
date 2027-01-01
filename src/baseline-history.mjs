// What changed per baseline since it was compared before (AB-308), from the older versions of docs/security-baselines.md.
// Pure up to `baselineHistory`, which keeps those versions in a file and asks GitHub through the two readers it gets.
// Nothing of an older text goes to the page or a log: what goes out has dates, fixed words, codes and the newest text only.
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseBaselines } from '../public/baselines.js';
import { MAX_BYTES } from './docs.mjs';
import { readJsonFile, saveJson } from './store.mjs';

const ELSEWHERE = 'arranged elsewhere';
const LOOKED = ['covered', 'partly', 'gap', 'does not apply'];
/** How far an item is. Only these three can be better or worse than each other. */
const RANK = { gap: 0, partly: 1, covered: 2 };
/** What a change counts as, in the order the page shows them: what went back first. */
export const KINDS = ['back', 'forward', 'known', 'moved', 'other', 'unknown'];

const TOO_LARGE = 'is too large to read';
const NOT_TEXT = 'is not text';
export const NOT_READ = 'The older versions could not be read from GitHub. The board tries again later and at Refresh.';
export const LOOKS_BACK = 'The board looks back 50 versions.';

/** What a step from one outcome to another counts as, or null when nothing changed. An outcome of null can't be read. */
export function kindOf(from, to) {
  if (from === null || to === null) return 'unknown';
  if (from === to) return null;
  if (to === ELSEWHERE) return 'moved';
  if (from === 'not looked at' && LOOKED.includes(to)) return 'known';
  if (from in RANK && to in RANK) return RANK[to] > RANK[from] ? 'forward' : 'back';
  return 'other';
}

/** The baselines of a parsed file, with only what a comparison needs: no names of items, no notes, no places. */
export const summaryOf = (model) => model.lists.map((l) => {
  const items = new Map();
  // A code that is there twice has no one outcome.
  for (const x of l.items) items.set(x.code, items.has(x.code) ? null : x.outcome);
  return { name: l.name.toLowerCase(), edition: l.edition, state: l.state, compared: l.compared, unread: l.unread, items };
});

/**
 * One older text as `trendsOf` wants it: its baselines, and in lower case the lines that were not understood and are no
 * heading. A broken heading is such a line.
 */
export function versionOf(text) {
  const model = parseBaselines(text);
  const lines = text.split(/\r?\n/);
  const strays = model.problems.map((p) => (lines[p.line - 1] ?? '').trim().toLowerCase()).filter((l) => !/^##\s/.test(l));
  return { lists: summaryOf(model), strays };
}

/** The items that differ between two summaries of one baseline, as [{ kind, code, from, to }], and how many of each kind. */
export function changesOf(now, before) {
  const items = [];
  const add = (kind, code, from, to) => kind && items.push({ kind, code, from, to });
  for (const [code, to] of now.items) {
    if (before.items.has(code)) add(kindOf(before.items.get(code), to), code, before.items.get(code), to);
    // New, or in a line of before that was not understood: then it is not known that it is new.
    else add(to === null || before.unread ? 'unknown' : 'other', code, null, to);
  }
  for (const [code, from] of before.items) if (!now.items.has(code)) add(from === null || now.unread ? 'unknown' : 'other', code, from, null);
  items.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const counts = Object.fromEntries(KINDS.map((k) => [k, items.filter((x) => x.kind === k).length]));
  // A line that was not understood can be an item that changed, also when no code shows it.
  counts.unknown = Math.max(counts.unknown, now.unread, before.unread);
  return { items, counts };
}

/**
 * The newest version from `from` on in which this baseline has an earlier date of comparison. `older` is newest first, each
 * { lists } (see `versionOf`), or { why } when it can't be read, or { reading: true } when it is not there yet. A version that can't be read
 * ends the search: an older one never takes its place.
 */
function comparisonBefore(older, from, of, more) {
  for (let i = from; i < older.length; i++) {
    const version = older[i];
    if (version.reading) return { reading: true };
    if (version.why) return { why: version.why };
    const found = version.lists.filter((l) => l.name === of.name && l.edition === of.edition);
    if (!found.length) {
      // It may be in a line that was not understood: a heading without an edition keeps the whole line as its name, one
      // that is no heading at all names it, and a version with such lines and no baseline at all says nothing.
      const stray = version.strays?.some((l) => !version.lists.length || l.includes(of.name));
      if (stray || version.lists.some((l) => l.edition === null && l.name.includes(of.name))) return { why: 'An older version has lines that can’t be read.' };
      continue;
    }
    if (found.length > 1) return { why: 'An older version has this baseline twice.' };
    const [list] = found;
    if (list.state !== 'compared') {
      if (list.unread) return { why: 'An older version has lines that can’t be read.' };
      continue;
    }
    if (!list.compared) return { why: 'An older version does not say when this baseline was compared.' };
    if (list.compared < of.compared) return { at: i, list };
  }
  return more ? { why: LOOKS_BACK } : { none: true };
}

/**
 * The comparisons before the one of `since`, newest first: { date, counts }, or { date, first: true } for the first one of
 * all. One that can't be counted is { date, why } or { date, reading: true }, and ends the list.
 */
function comparisonsBefore(older, since, more) {
  const out = [];
  let at = since.at;
  let list = since.list;
  for (;;) {
    const found = comparisonBefore(older, at + 1, list, more);
    const date = list.compared;
    if (found.none) return [...out, { date, first: true }];
    if (found.why) return [...out, { date, why: found.why }];
    if (found.reading) return [...out, { date, reading: true }];
    out.push({ date, counts: changesOf(list, found.list).counts });
    ({ at, list } = found);
  }
}

/** What the page shows of one item: its words are those of the newest text. One that is gone has only its code. */
function shown(change, model, i) {
  const item = model.lists[i].items.find((x) => x.code === change.code);
  if (!item) return { ...change, name: null, url: null };
  const gaps = change.to === 'gap' ? model.gaps.filter((g) => g.asks.some((a) => a.items.includes(item))).map((g) => g.text) : [];
  return { ...change, name: item.name, url: item.url, ...(change.kind === 'moved' && { where: item.where }), ...(gaps.length && { gaps }) };
}

/**
 * Per baseline of the newest file, in its order: null when it was never compared, or { state } with
 * 'reading', 'unknown' (and `why`), 'once', 'same' or 'changed'. The last two have `since` (the date before) and `before`;
 * 'changed' also `counts` and `items`. `more`: there are older versions than the ones in `older`.
 */
export function trendsOf(model, older, { more = false } = {}) {
  const now = summaryOf(model);
  return now.map((list, i) => {
    if (list.state !== 'compared') return null;
    if (!list.compared) return { state: 'unknown', why: 'The date of this comparison is not known.' };
    if (now.some((l, j) => j !== i && l.name === list.name && l.edition === list.edition)) return { state: 'unknown', why: 'The file has this baseline twice.' };
    const found = comparisonBefore(older, 0, list, more);
    if (found.reading) return { state: 'reading' };
    if (found.why) return { state: 'unknown', why: found.why };
    if (found.none) return { state: 'once' };
    const { items, counts } = changesOf(list, found.list);
    const about = { since: found.list.compared, before: comparisonsBefore(older, found, more) };
    if (!items.length && !counts.unknown) return { state: 'same', ...about };
    return { state: 'changed', ...about, counts, items: items.map((c) => shown(c, model, i)) };
  });
}

/** The versions before the one with this blob id, or null when the list does not have it. */
export const olderThan = (versions, blob) => (versions.includes(blob) ? versions.slice(versions.indexOf(blob) + 1) : null);

export const historyFile = (root, id) => join(root, 'data', id, 'github', 'baselines.json');

const FORM = 1;
const isText = (x) => typeof x === 'string';
const isKept = (x) => x?.form === FORM && isText(x.repo) && isText(x.seen) && Array.isArray(x.versions) && x.versions.every(isText) &&
  (x.seen === '' || x.versions.includes(x.seen)) && typeof x.more === 'boolean' && x.texts !== null && typeof x.texts === 'object' && Object.values(x.texts).every((t) => isText(t?.text) || isText(t?.why));

/** What is kept of one older text. One that is cut off, too large or not text is never kept as a text. */
function keptOf({ byteSize, isBinary, isTruncated, text }) {
  if (isTruncated || byteSize > MAX_BYTES) return { why: TOO_LARGE };
  return isBinary || !isText(text) ? { why: NOT_TEXT } : { text };
}

/** GitHub did not answer as asked: tried again after the waits. */
class NotRead extends Error {}

/**
 * The older versions of the file per project, and the trends from them. `look` never waits for GitHub: what is not there yet
 * is asked beside it and is there at the next look. A failure is asked again after `retry`, then ten times as long, then
 * sixty times, and at once on `refresh`.
 *
 * `readVersions(repo, account)` gives { versions, more }: the blob id of the file in each commit of the default branch that
 * changed it, newest first, at most 50 (null where it was taken away). `readTexts(repo, blobs, account)` gives the blobs as
 * GitHub does: [{ oid, byteSize, isBinary, isTruncated, text }]. `fileOf(projectId)` is where they are kept.
 */
export function baselineHistory({ fileOf, readVersions, readTexts, retry = 60_000, now = Date.now }) {
  const waits = [retry, 10 * retry, 60 * retry];
  const projects = new Map(); // project id -> { repo, kept, summaries, failed, job, loaded }
  const running = new Set();

  function entryOf({ id, repo }) {
    let entry = projects.get(id);
    if (entry?.repo === repo) return entry;
    entry = { repo, kept: null, summaries: new Map(), failed: null, job: null };
    projects.set(id, entry);
    entry.loaded = readJsonFile(fileOf(id), { check: (x) => (isKept(x) ? null : 'is not in this form') }).then((saved) => {
      // Of another repository, or broken: as if it is not there.
      entry.kept = saved?.repo === repo ? saved : { form: FORM, repo, seen: '', versions: [], more: false, texts: {} };
    });
    return entry;
  }

  async function save(id, entry) {
    // The project got another repository meanwhile: what this reading found no longer counts.
    if (projects.get(id) !== entry) return;
    try {
      await mkdir(dirname(fileOf(id)), { recursive: true });
      await saveJson(fileOf(id), entry.kept, { indent: 0 });
    } catch (e) {
      // What was read stays in memory: only after a restart it is asked again.
      if (!e.code) throw e;
      console.error(`The board could not keep the older versions of ${id}:`, e.message);
    }
  }

  const missing = (entry, version) => [...new Set(olderThan(entry.kept.versions, version))].filter((b) => b !== version && !Object.hasOwn(entry.kept.texts, b));

  /** A question to GitHub. Its own error is not passed on: it can quote what GitHub answered, which is older text. */
  const ask = async (question) => {
    try {
      return await question();
    } catch {
      throw new NotRead();
    }
  };

  async function read({ id, repo, account }, entry, version) {
    const { kept } = entry;
    if (kept.seen !== version) {
      const got = await ask(() => readVersions(repo, account));
      const versions = got.versions.filter(Boolean);
      // A list without the newest version is behind: what is between them would be skipped.
      if (!versions.includes(version)) throw new NotRead();
      Object.assign(kept, { seen: version, versions, more: Boolean(got.more) });
      await save(id, entry);
    }
    const wanted = missing(entry, version);
    let short = false;
    for (let i = 0; i < wanted.length; i += 10) {
      const asked = wanted.slice(i, i + 10);
      const got = await ask(() => readTexts(repo, asked, account));
      for (const blob of asked) {
        const found = got.find((x) => x?.oid === blob);
        if (found) kept.texts[blob] = keptOf(found);
        else short = true;
      }
      await save(id, entry);
    }
    if (short) throw new NotRead();
  }

  function start(project, entry, version) {
    entry.job = read(project, entry, version)
      .then(() => {
        entry.failed = null;
      })
      .catch((e) => {
        entry.failed = { version, at: now(), times: (entry.failed?.version === version ? entry.failed.times : 0) + 1 };
        // Only the kind of a fault of the board itself: its message could quote an older text.
        if (!(e instanceof NotRead)) console.error(`The board could not read the older versions of ${project.id}: ${e.code ?? e.name}.`);
      })
      .finally(() => {
        entry.job = null;
        running.delete(done);
      });
    const done = entry.job;
    running.add(done);
  }

  /** The older versions as `trendsOf` wants them. */
  function olderOf(entry, version, current) {
    // While it is asked again after a failure, it is being read.
    const marker = entry.failed?.version === version && !entry.job ? { why: NOT_READ } : { reading: true };
    const older = entry.kept.seen === version ? olderThan(entry.kept.versions, version) : null;
    if (!older) return [marker];
    return older.map((blob) => {
      if (blob === version) return { lists: current };
      if (!Object.hasOwn(entry.kept.texts, blob)) return marker;
      const { text, why } = entry.kept.texts[blob];
      if (why) return { why: `An older version ${why}.` };
      if (!entry.summaries.has(blob)) entry.summaries.set(blob, versionOf(text));
      return entry.summaries.get(blob);
    });
  }

  /**
   * The trends for one look at the page: { version, lists } with `lists` as `trendsOf` gives them, or null when there is
   * nothing to say. `file` is the newest file as `readBaselines` gives it. Only for a repository that GitHub says is private,
   * of a project with the security specialist (`security`): for any other nothing is asked and nothing is written.
   */
  async function look(project, { isPrivate, security, file, refresh = false }) {
    if (isPrivate !== true || security !== true || !project.repo || !isText(file?.text) || !file.version) return null;
    const entry = entryOf(project);
    await entry.loaded;
    const { version } = file;
    const needed = entry.kept.seen !== version || missing(entry, version).length > 0;
    const failed = entry.failed?.version === version ? entry.failed : null;
    if (needed && !entry.job && (refresh || !failed || now() - failed.at >= waits[Math.min(failed.times, waits.length) - 1])) start(project, entry, version);
    const model = parseBaselines(file.text);
    return { version, lists: trendsOf(model, olderOf(entry, version, summaryOf(model)), { more: entry.kept.seen === version && entry.kept.more }) };
  }

  /** When nothing is being asked any more. */
  const settled = async () => {
    await Promise.all(running);
  };

  return { look, settled };
}
