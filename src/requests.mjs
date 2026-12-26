// Requests to change or withdraw an ADR or a design rule, on disk: data/<project>/requests/<n>.json
// A click on the board becomes one of these files. In a private repository it also becomes an issue there (src/request-issue.mjs);
// in any other it stays on this computer. The lead hears it with `watch`, the team makes a pull request, and the board reads
// from GitHub whether it was merged.
import { randomUUID } from 'node:crypto';
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ASKS, isWithdrawn, MAX_REQUEST, RUNNING, TAB_KINDS } from '../public/request.js';

const dirOf = (root, id) => join(root, 'data', id, 'requests');

/** All requests of a project, by number. */
export async function readRequests(root, id) {
  const dir = dirOf(root, id);
  const found = [];
  for (const name of (await readdir(dir).catch(() => [])).filter((n) => /^\d+\.json$/.test(n))) {
    const request = await readFile(join(dir, name), 'utf8').then(JSON.parse).catch(() => null);
    if (request?.n) found.push(request);
  }
  return found.sort((a, b) => a.n - b.n);
}

/** Saves the request under the next free number. A file is never replaced, and a reader never sees half a file. */
export async function writeRequest(root, id, request) {
  const dir = dirOf(root, id);
  await mkdir(dir, { recursive: true });
  for (let n = request.n; ; n++) {
    const tmp = join(dir, `${n}.${randomUUID()}.tmp`);
    await writeFile(tmp, JSON.stringify({ ...request, n }, null, 2));
    try {
      await link(tmp, join(dir, `${n}.json`));
      return { ...request, n };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    } finally {
      await rm(tmp, { force: true });
    }
  }
}

/** Changes some fields of one request. Gives false when there is no such request. */
export async function markRequest(root, id, n, patch) {
  const request = (await readRequests(root, id)).find((r) => r.n === Number(n));
  if (!request) return false;
  const file = join(dirOf(root, id), `${request.n}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify({ ...request, ...patch }, null, 2));
  await rename(`${file}.tmp`, file);
  return true;
}

/**
 * Where a request stands: new, taken, pr (open), merged, closed or dropped. The lead only says "new", "taken", a pull request
 * number or "none"; whether it was merged is what GitHub says (`prs` are the pull requests the board reads).
 */
export function requestState(request, prs = []) {
  if (request.status === 'dropped') return 'dropped';
  if (request.status !== 'pr') return request.status === 'taken' ? 'taken' : 'new';
  const pr = prs.find((p) => p.number === request.pr);
  if (pr) return { OPEN: 'pr', MERGED: 'merged', CLOSED: 'closed' }[pr.state] ?? 'pr';
  // Not in the list yet: it was opened after the board last read GitHub. The lead can drop a wrong number with `request-pr <project> <n> none`.
  return 'pr';
}

/** What the page gets: the requests that matter for it, each with its state and its pull request. */
export function requestsOnPage(requests, prs = [], repo = null) {
  return requests.flatMap((r) => {
    const state = requestState(r, prs);
    if (state === 'merged' || state === 'dropped') return [];
    const pr = prs.find((p) => p.number === r.pr);
    return [{ n: r.n, kind: r.kind, tab: r.tab, path: r.path, version: r.version, title: r.title, text: r.text, at: r.at, state, issue: r.issue ? { number: r.issue, url: repo ? `https://github.com/${repo}/issues/${r.issue}` : null } : null, pr: r.pr ? { number: r.pr, url: pr?.url ?? null } : null }];
  });
}

/**
 * Checks a click on fresh data and makes the request to save, or throws with the reason in plain words.
 * `docs` are the tabs of the project as GitHub has them now; `requests` the ones on disk; `prs` the pull requests.
 */
export function requestFrom({ docs = [], requests = [], prs = [], body = {}, now = new Date() }) {
  const { kind, tab, path, version } = body;
  if (!TAB_KINDS[tab]) throw new Error('Open a document on the ADR or Design system tab first.');
  if (kind === 'withdraw' && tab === 'design') throw new Error('A design rule can be changed or deleted, not withdrawn.');
  if (kind === 'delete' && tab === 'adr') throw new Error('An ADR is never deleted. Choose Change, or Withdraw.');
  if (!TAB_KINDS[tab].includes(kind)) throw new Error('That is not something you can ask for here.');
  const doc = docs.find((t) => t.id === tab)?.docs.find((x) => x.path === path);
  if (!doc) throw new Error('This document is not there any more. Read the page again.');
  if (doc.version !== version) throw new Error('The document changed since you opened it. Read it again.');
  if (kind === 'withdraw' && isWithdrawn(doc.status)) throw new Error('This ADR is withdrawn already.');
  if (kind === 'delete' && isWithdrawn(doc.status)) throw new Error('This design rule is marked as withdrawn, replaced or deprecated. You can only ask to change it.');
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new Error(ASKS[kind].empty);
  if (text.length > MAX_REQUEST) throw new Error(`Your text is longer than ${MAX_REQUEST} characters. Make it shorter.`);
  if (requests.some((r) => r.tab === tab && r.path === path && RUNNING.includes(requestState(r, prs)))) throw new Error('This document already has a request. Wait until its pull request is merged or closed.');
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind, tab, path, version, title: doc.title, text, at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

const TAB_NAMES = { adr: 'ADR', design: 'Design system' };
const WHAT = { change: 'change it', withdraw: 'withdraw it', delete: 'delete it' };

/** What the lead does with a request from the board. */
export function requestInstructions({ project, request, boardDir }) {
  const file = project.repo ? ` (https://github.com/${project.repo}/blob/HEAD/${request.path.split('/').map(encodeURIComponent).join('/')})` : '';
  return {
    kind: 'request',
    project: project.id,
    n: request.n,
    message: [
      `The user asked on the agent board to ${request.kind} a document: "${request.title}".`,
      `Tab: ${TAB_NAMES[request.tab]}. File: \`${request.path}\`${file}.`,
      `They want to ${WHAT[request.kind]}. ${request.kind === 'change' ? 'What should be different' : 'Their reason'}, in their words: ${request.text}`,
      ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
      `Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. This is the go for one pull request that does exactly this, and for nothing else.`,
    ].join('\n'),
    after: `node team.mjs request-taken ${project.id} ${request.n}`,
  };
}

/** The patch for `request-taken`, or an error in plain words. */
export function takenPatch(request, now = new Date()) {
  if (!request) throw new Error('There is no such request.');
  if (request.status !== 'new') throw new Error(`Request ${request.n} is not new: it is ${request.status}.`);
  return { status: 'taken', takenAt: now.toISOString() };
}

/** The patch for `request-pr`: a pull request number, or `none` when the user does not want it any more. */
export function prPatch(request, arg, now = new Date()) {
  if (!request) throw new Error('There is no such request.');
  if (request.status === 'new') throw new Error(`Request ${request.n} was not taken yet. Run request-taken first.`);
  if (request.status === 'dropped') throw new Error(`Request ${request.n} was dropped already.`);
  if (arg === 'none') return { status: 'dropped', droppedAt: now.toISOString() };
  if (!/^\d+$/.test(arg ?? '') || Number(arg) < 1) throw new Error('Use: node team.mjs request-pr <project> <request number> <PR number | none>');
  return { status: 'pr', pr: Number(arg) };
}

/** One line per request that waits for the lead, for `open` and `status`. */
export const waitingRequests = (requests) => requests
  .filter((r) => r.status === 'new' || r.status === 'taken')
  .map((r) => `#${r.n} ${ASKS[r.kind].button} "${r.title}" (${r.path}): ${r.status === 'new' ? 'not picked up yet' : 'taken, no pull request yet'}`);

/** Said to the user in plain words; the server answers it with a 409. */
export class Refused extends Error {}

const asking = new Set();

/**
 * A click on Change, Withdraw or Delete: saved as a request on this computer, after looking again at the documents on GitHub.
 * Whether it also becomes an issue is decided here, on that same fresh read: only when GitHub says `isPrivate` is exactly `true`.
 * Unknown, `false` or anything else stays on this computer. Nothing in `body` can choose it: only the fields checked by `requestFrom` are read.
 * `load` reads GitHub, `create` makes the issue (and gives its number), `save` writes the file.
 */
export async function askAbout({ project, body, load, list, save, create }) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = await load();
  if (entry.error) throw new Refused(entry.error);
  const { docs = [], prs = [], isPrivate } = entry.data ?? {};
  const key = `${project.id}/${body.tab}/${body.path}`;
  if (asking.has(key)) throw new Refused('Your other request for this document is still being saved. Try again in a moment.');
  asking.add(key);
  try {
    let request;
    try {
      request = requestFrom({ docs, requests: await list(), prs, body });
    } catch (e) {
      throw new Refused(e.message);
    }
    let number = null;
    if (isPrivate === true) {
      // No file is written when the issue fails, so nothing is half done.
      try {
        number = (await create(request))?.number ?? null;
      } catch (e) {
        throw new Refused(e.message);
      }
      if (!number) throw new Refused('GitHub made the issue but did not say its number, so nothing was saved here. Look at the project’s issues on GitHub.');
      request = { ...request, issue: number };
    }
    try {
      await save(request);
    } catch {
      if (!number) throw new Refused('The request could not be saved on this computer.');
      return { message: `The issue #${number} is on GitHub, but the lead was not told. Tell the lead.` };
    }
    return { message: number ? `Asked for. Issue #${number} is made in the project’s private repository. The lead hears it.` : 'Asked for. The lead hears it.' };
  } finally {
    asking.delete(key);
  }
}
