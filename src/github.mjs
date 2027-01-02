// Talks to GitHub through the GitHub CLI. Everything here reads, except mergePr, decideFeedback, addIdea, addRequestIssue, addTestTicket, sortIdea and ideaToTicket.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { latestChecks, splitTitle } from './board.mjs';
import { MAX_BYTES, BASELINES, baselinesQuery, CONVENTIONS_QUERY, conventionsText, DOC_TABS, DOCS_COMMIT_QUERY, docsCommitOf, docsQuery, readBaselines, readDocs as docsFrom } from './docs.mjs';
import { PIECE_FOLDER } from '../public/map.js';
import { FOLDER_QUERY, piecesOf, withPieces } from './map-files.mjs';
import { deploymentParts, deploymentsOf, releaseReportsQuery } from './release-reports.mjs';
import { accountOf } from './writers.mjs';
import { askedEnvironments, attachCompares, COMPARE_MAX, comparesNeeded, historyParts, pairKey, releasesDocOf, releasesDocPart, releasesDocQuery, releasesOf, releasesQuery } from './releases.mjs';
import { checkTicketText } from './post-check.mjs';
import { privateOnly } from './private-only.mjs';
import { ADD_KINDS, cleanIdea, cleanKind, ideaBlocks, ideaTicketBlocks, ideaTitle, partLine, ticketTitle } from './ideas.mjs';
import { requestBlocks, requestBody, requestTitle } from './request-issue.mjs';
import { cleanStars, starLabelArgs, starName } from './stars.mjs';

const run = promisify(execFile);

/** When an account may ask again, and what GitHub last said is left of each of its limits. */
const blocked = new Map(); // account -> time in ms
const left = new Map(); // account -> Map(resource -> { limit, remaining, reset })

/** The time until which nothing is asked for this account because its limit is used up, or null. */
export function limitUntil(account) {
  const until = blocked.get(account ?? '');
  return until > Date.now() ? until : null;
}

/** Less than a tenth of one of the limits is left, and it has not started again yet. */
export const limitLow = (account) => [...(left.get(account ?? '')?.values() ?? [])].some((l) => l.remaining < l.limit / 10 && l.reset > Date.now());

function noteLeft(account, resource, limit, remaining, reset) {
  if (![limit, remaining, reset].every(Number.isFinite)) return;
  const of = left.get(account ?? '') ?? new Map();
  left.set(account ?? '', of.set(resource, { limit, remaining, reset }));
}
const noteRate = (account, r) => r && noteLeft(account, 'graphql', r.limit, r.remaining, Date.parse(r.resetAt));

export const clock = (time) => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function limitError(until) {
  return Object.assign(new Error(`GitHub’s limit is used up until ${clock(until)}.`), { limitUntil: until });
}

/** When the used up limit starts again. Asking this costs nothing of it. */
async function resetTime(env) {
  try {
    const { stdout } = await run('gh', ['api', 'rate_limit'], { env, timeout: 20_000, ...HARD });
    const spent = Object.values(JSON.parse(stdout).resources).filter((r) => r.remaining === 0);
    // None is at zero: GitHub's limit on many questions in a short time, which passes in about a minute.
    return spent.length ? Math.max(...spent.map((r) => r.reset * 1000)) : Date.now() + 60_000;
  } catch {
    return Date.now() + 5 * 60_000;
  }
}

/** How long one call may take. A shorter time is only for the tests. */
const GH_MS = Number(process.env.AGENT_BOARD_GH_MS) || 60_000;
/** A `gh` that runs out of time is killed outright: one that ignores a polite signal would be waited for (AB-305). */
const HARD = { killSignal: 'SIGKILL', windowsHide: true };

/** Uses the project's own account, whichever one is active in the GitHub CLI. */
const tokens = new Map();
async function gh(args, account) {
  const env = { ...process.env };
  if (account) {
    if (!tokens.has(account)) {
      const { stdout } = await run('gh', ['auth', 'token', '--user', account], { timeout: GH_MS, ...HARD }).catch((e) => {
        if (!e.killed) throw new Error(`The GitHub CLI is not signed in as ${account}. Run: gh auth login`);
        // With `stderr` it counts as trouble with GitHub, like any other call of `gh` that fails.
        const why = `\`gh\` did not give the token of ${account} in time.`;
        throw Object.assign(new Error(why), { stderr: why });
      });
      tokens.set(account, stdout.trim());
    }
    env.GH_TOKEN = tokens.get(account);
    delete env.GITHUB_TOKEN;
  }
  const until = limitUntil(account);
  if (until) throw limitError(until);
  try {
    return (await run('gh', args, { env, maxBuffer: 64 << 20, timeout: GH_MS, ...HARD })).stdout;
  } catch (e) {
    // Only what gh itself says: an answer on stdout holds the words of issues.
    if (!/API rate limit|secondary rate limit|rate limit (already )?exceeded/i.test(e.stderr ?? '')) throw e;
    const reset = await resetTime(env);
    blocked.set(account ?? '', reset);
    throw limitError(reset);
  }
}

/** The accounts the GitHub CLI is signed in with: [{ login, active }]. */
export async function readAccounts() {
  try {
    const { stdout } = await run('gh', ['auth', 'status', '--json', 'hosts'], { timeout: 20_000, ...HARD });
    return (JSON.parse(stdout).hosts['github.com'] ?? []).filter((a) => a.state === 'success').map(({ login, active }) => ({ login, active }));
  } catch {
    return [];
  }
}

const lastLine = (e) => (e.stderr || e.message).trim().split('\n').pop();

export const mergeArgs = ({ repo, number, headSha, subject, body }) => ['pr', 'merge', String(number), '--repo', repo, '--squash', '--match-head-commit', headSha, '--subject', subject, '--body', body];

const STATUS_LABELS = {
  'status:accepted': ['0e8a16', 'Accepted on the agent board'],
  'status:rejected': ['b60205', 'Rejected on the agent board'],
  'status:ticket': ['1d76db', 'Made a ticket on the agent board'],
};

export const labelArgs = ({ repo, name }) => ['label', 'create', name, '--repo', repo, '--color', STATUS_LABELS[name][0], '--description', STATUS_LABELS[name][1]];

/**
 * The gh calls for one decision on a report, in order. `labels` are the issue's labels now: only the
 * other `status:` labels that are on it come off.
 * accept: label status:accepted. ticket: label status:ticket, status:accepted off, FB-<number> in the title when it has no key. reject: label status:rejected, a comment "Afgewezen: <reason>", closed as not planned.
 */
export function feedbackArgs({ repo, number, action, reason, title = '', labels = [] }) {
  const n = String(number);
  const target = [n, '--repo', repo];
  const add = { accept: 'status:accepted', reject: 'status:rejected', ticket: 'status:ticket' }[action];
  const off = labels.filter((l) => l.startsWith('status:') && l !== add);
  const edit = ['issue', 'edit', ...target, '--add-label', add, ...off.flatMap((l) => ['--remove-label', l])];
  // A ticket is the same issue. It gets the key FB-<number> in front of its title, unless it has a key already.
  if (action === 'ticket') return [splitTitle(title).key ? edit : [...edit, '--title', `FB-${number} · ${title.replaceAll('`', '').trim()}`]];
  if (action === 'accept') return [edit];
  return [edit, ['issue', 'comment', ...target, '--body', `Afgewezen: ${reason}`], ['issue', 'close', ...target, '--reason', 'not planned']];
}

/** The issue as GitHub has it now: its labels, its state and whether it has a rejection comment already. */
async function issueNow({ repo, number }, account) {
  const now = JSON.parse(await gh(['issue', 'view', String(number), '--repo', repo, '--json', 'labels,state,comments'], account));
  return { labels: (now.labels ?? []).map((l) => l.name), closed: now.state === 'CLOSED', commented: (now.comments ?? []).some((c) => String(c.body).startsWith('Afgewezen:')) };
}

/**
 * Writes one decision on a report to GitHub, as the project's account. Refuses itself unless `isPrivate` (what GitHub just said) is `true`. Creates the status label first if the repository has none.
 * A rejection is three calls and can stop halfway. It asks GitHub what is on the issue first, does only what is still missing, and says what had worked when one fails: the next try finishes it.
 */
export async function decideFeedback({ repo, account }, { isPrivate, number, action, reason, title, labels }) {
  const blocked = privateOnly(isPrivate, 'feedback');
  if (blocked) throw new Error(blocked);
  const name = { accept: 'status:accepted', reject: 'status:rejected', ticket: 'status:ticket' }[action];
  const done = [];
  try {
    let calls = feedbackArgs({ repo, number, action, reason, title, labels });
    let steps = ['the decision'];
    if (action === 'reject') {
      const now = await issueNow({ repo, number }, account);
      calls = feedbackArgs({ repo, number, action, reason, title, labels: now.labels });
      steps = ['the label status:rejected', 'the reason as a comment', 'the issue closed'];
      const had = [now.labels.includes(name), now.commented, now.closed];
      calls = calls.filter((_, i) => !had[i]);
      steps.forEach((step, i) => had[i] && done.push(step));
      steps = steps.filter((_, i) => !had[i]);
    }
    await gh(labelArgs({ repo, name }), account).catch((e) => {
      // Exists already: leave it as it is.
      if (!/already exists/i.test(e.stderr || e.message)) throw e;
    });
    for (const [i, args] of calls.entries()) {
      await gh(args, account);
      done.push(steps[i]);
    }
  } catch (e) {
    const worked = action === 'reject' && done.length ? `${/[.!?]$/.test(lastLine(e)) ? '' : '.'} Already done: ${done.join(', ')}. Reject it again to finish.` : '';
    throw new Error(`GitHub did not take it: ${lastLine(e)}${worked}`);
  }
}

/**
 * The gh calls for one new idea: the label `idea` (made when the repository has none), then the issue.
 * Refuses itself, whoever calls it, when the repository is not known to be private. Nothing else goes to GitHub:
 * the title, the text and the label.
 */
export function ideaArgs({ repo, isPrivate, text, kind, part, modules, stars }) {
  const blocked = ideaBlocks(isPrivate);
  if (blocked) throw new Error(blocked);
  const typed = cleanIdea(text);
  const label = ADD_KINDS[cleanKind(kind)];
  const line = partLine(part, modules);
  const body = line ? `${line}\n\n${typed}` : typed;
  const count = cleanStars(stars);
  return {
    label: ['label', 'create', 'idea', '--repo', repo, '--description', 'An idea, typed on the agent board'],
    ...(label && { kind: ['label', 'create', label, '--repo', repo, '--description', 'The kind of what was added on the agent board'] }),
    ...(count && { stars: starLabelArgs(repo, count) }),
    issue: ['issue', 'create', '--repo', repo, '--title', ideaTitle(typed), '--body', body, '--label', 'idea', ...(label ? ['--label', label] : []), ...(count ? ['--label', starName(count)] : [])],
  };
}

/**
 * Makes one issue as the project's account, after its label (made when the repository has none): { number, title, url }.
 * `args` are `{ label, issue }` from `ideaArgs` or `requestArgs`, which refuse a repository that is not private themselves.
 */
async function makeIssue(account, args) {
  // Until the issue itself is asked for, and after a clear no, it is certain that there is none.
  let asked = false;
  try {
    for (const label of [args.label, args.kind, args.stars].filter(Boolean)) {
      await gh(label, account).catch((e) => {
        // Exists already: leave it as it is.
        if (!/already exists/i.test(e.stderr || e.message)) throw e;
      });
    }
    asked = true;
    const url = (await gh(args.issue, account)).trim().split('\n').pop();
    return { number: Number(/\/issues\/(\d+)$/.exec(url)?.[1]) || null, title: args.issue[args.issue.indexOf('--title') + 1], url };
  } catch (e) {
    throw Object.assign(new Error(`GitHub did not take it: ${lastLine(e)}`), { notMade: !asked || saidNo(e) });
  }
}

/**
 * Did `gh` or GitHub clearly say no? A timeout, a lost connection or an error of GitHub's own leaves it unknown. Only what
 * `gh` itself says counts: the message of a failed command holds the whole command, so also the text of the ticket.
 */
const saidNo = (e) => {
  const said = e.stderr ?? '';
  return Boolean(e.limitUntil) || e.code === 'ENOENT' || (/HTTP 4\d\d|GraphQL: |rate limit|gh auth login|Bad credentials|could not add label/i.test(said) && !/something went wrong/i.test(said));
};

/** Writes one idea to GitHub as the project's account, and gives { number, title, url }. */
export const addIdea = async ({ repo, account }, { isPrivate, ...added }) => makeIssue(account, ideaArgs({ ...added, repo, isPrivate }));

/**
 * The gh calls for one request to change a decision: the label `board-request` (made when the repository has none), then the issue.
 * Refuses itself, whoever calls it, unless `isPrivate` is exactly `true`. Nothing else goes to GitHub: the title and the body hold
 * what the user chose or typed, the path of the document with a link to it, and nothing of this computer.
 */
export function requestArgs({ repo, isPrivate, request }) {
  const blocked = requestBlocks(isPrivate);
  if (blocked) throw new Error(blocked);
  return {
    label: ['label', 'create', 'board-request', '--repo', repo, '--description', 'A request from the agent board'],
    issue: ['issue', 'create', '--repo', repo, '--title', requestTitle(request), '--body', requestBody({ repo, request }), '--label', 'board-request'],
  };
}

/** Writes the issue of a request to GitHub as the project's account, and gives { number, title, url }. */
export const addRequestIssue = async ({ repo, account }, { isPrivate, request }) => makeIssue(account, requestArgs({ repo, isPrivate, request }));

/**
 * The gh calls for the ticket of a point from a test (AB-72): for a bug the label `bug` (made when the repository has none),
 * then the issue. The repository is the project's own and nothing else, also a public one: the user clicked "Make ticket".
 * Refuses itself, whoever calls it, what `checkTicketText` refuses.
 */
export function testTicketArgs({ project, projects, text, kind }) {
  const { refused, title, body } = checkTicketText(text, project, projects);
  if (refused.length) throw new Error(refused.join('\n'));
  if (!project.repo) throw new Error('This project has no repository on GitHub.');
  const bug = kind === 'bug';
  return {
    ...(bug && { label: ['label', 'create', 'bug', '--repo', project.repo, '--description', 'A bug found by the tester'] }),
    issue: ['issue', 'create', '--repo', project.repo, '--title', title, '--body', body, ...(bug ? ['--label', 'bug'] : [])],
  };
}

/** Writes that issue to GitHub as the project's account, and gives { number, title, url }. */
export const addTestTicket = async (project, added) => makeIssue(project.account, testTicketArgs({ project, ...added }));

/**
 * The gh calls for an idea that becomes a ticket: the label `status:ticket` (made when the repository has none),
 * then one edit on the same issue: the label added and IDEA-<number> in front of the title (not when it has it).
 * `issue` is the fresh issue: { number, title, labels, state }. Refuses itself, whoever calls it, when the repository
 * is not known to be private or the issue is not an open idea that is not a ticket yet.
 */
export function ideaTicketArgs({ repo, isPrivate, issue }) {
  const blocked = ideaTicketBlocks(issue, isPrivate);
  if (blocked) throw new Error(blocked);
  const n = String(issue.number);
  const title = ticketTitle(issue.number, issue.title);
  return {
    label: labelArgs({ repo, name: 'status:ticket' }),
    edit: ['issue', 'edit', n, '--repo', repo, '--add-label', 'status:ticket', ...(title === issue.title.replaceAll('`', '').trim() ? [] : ['--title', title])],
  };
}

/** Writes the ticket of an idea to GitHub, as the project's account. */
export async function ideaToTicket({ repo, account }, { isPrivate, issue }) {
  const args = ideaTicketArgs({ repo, isPrivate, issue });
  try {
    await gh(args.label, account).catch((e) => {
      // Exists already: leave it as it is.
      if (!/already exists/i.test(e.stderr || e.message)) throw e;
    });
    await gh(args.edit, account);
  } catch (e) {
    throw new Error(`GitHub did not take it: ${lastLine(e)}`);
  }
}

/** Runs the gh calls of `sortIdeaArgs` as the project's account. */
export async function sortIdea({ account }, { label, edit }) {
  try {
    if (label) {
      await gh(label, account).catch((e) => {
        // Exists already: leave it as it is.
        if (!/already exists/i.test(e.stderr || e.message)) throw e;
      });
    }
    if (edit) await gh(edit, account);
  } catch (e) {
    throw new Error(`GitHub did not take it: ${lastLine(e)}`);
  }
}

/** The commit the default branch is at now. */
export async function readHead(repo, account) {
  try {
    return (await gh(['api', `repos/${repo}/commits/HEAD`, '--jq', '.sha'], account)).trim();
  } catch (e) {
    if (e.limitUntil) throw e;
    throw new Error(`GitHub could not be read: ${lastLine(e)}`);
  }
}

/**
 * Whether the default branch moved since `etag`: { changed: false }, or { changed: true, etag, sha }. An unchanged answer
 * costs nothing of the limit. Null when GitHub did not say.
 */
export async function readMark(repo, account, etag) {
  const head = (out) => new RegExp('^x-ratelimit-(limit|remaining|reset|resource): *(\\S+)', 'gim')[Symbol.matchAll](out);
  const note = (out) => {
    const h = Object.fromEntries([...head(out)].map((m) => [m[1].toLowerCase(), m[2]]));
    noteLeft(account, h.resource ?? 'core', Number(h.limit), Number(h.remaining), Number(h.reset) * 1000);
  };
  try {
    const out = await gh(['api', '-i', `repos/${repo}/commits/HEAD`, '-H', 'Accept: application/vnd.github.sha', ...(etag ? ['-H', `If-None-Match: ${etag}`] : [])], account);
    note(out);
    const [headers, ...body] = out.split(/\r?\n\r?\n/);
    const tag = /^etag: *(.+?)\s*$/im.exec(headers)?.[1];
    return tag ? { changed: true, etag: tag, sha: body.join('\n').trim() } : null;
  } catch (e) {
    if (e.limitUntil) throw e;
    if (!/HTTP 304/.test(e.stderr ?? '')) return null;
    note(e.stdout ?? '');
    return { changed: false };
  }
}

/** The README as GitHub has it on the default branch, or null when there is none. Any other failure is thrown. */
export async function readReadme(repo, account) {
  try {
    const { path, url, content } = JSON.parse(await gh(['api', `repos/${repo}/readme`, '--jq', '{path, url: .html_url, content}'], account));
    return { path, url, body: Buffer.from(content, 'base64').toString('utf8') };
  } catch (e) {
    if (/HTTP 404/.test(e.stderr ?? '')) return null;
    throw e;
  }
}

/**
 * The map on the default branch, for the Specs tab: docs/map.md with the pieces in docs/map/, or null when there is no docs/map.md.
 * Any failure is thrown, with a sentence for the user: then nothing is known about the map.
 */
export async function readMap(repo, account) {
  const map = await readMapFile(repo, account);
  return map && withPieces(map, piecesOf(await readMapFolder(repo, account)));
}

/**
 * docs/map.md alone, or null when there is none (GitHub says 404). `version` is its blob id, so a click can say which map it was about.
 * Any other failure is thrown.
 */
export async function readMapFile(repo, account) {
  try {
    const { url, content, version } = JSON.parse(await gh(['api', `repos/${repo}/contents/docs/map.md`, '--jq', '{url: .html_url, content, version: .sha}'], account));
    return { url, text: Buffer.from(content, 'base64').toString('utf8'), version };
  } catch (e) {
    if (/HTTP 404/.test(e.stderr ?? '')) return null;
    if (e.limitUntil) throw e;
    throw new Error(`Couldn’t read docs/map.md on GitHub: ${lastLine(e)}`);
  }
}

/**
 * The gh arguments that ask where `head` left the branch `base`: a plain read of a compare, so never a change. A test
 * looks at them.
 */
export function mergeBaseArgs({ repo, base, head }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[0-9a-f]{40}$/i.test(head) || !base || base.includes('..')) throw new Error('Not a branch and a commit to compare.');
  return ['api', `repos/${repo}/compare/${base.split('/').map(encodeURIComponent).join('/')}...${head}?per_page=1`, '--jq', '.merge_base_commit.sha'];
}

/** The commit where the branch of a pull request left its base (the merge base). */
export async function readMergeBase(repo, base, head, account) {
  const sha = (await gh(mergeBaseArgs({ repo, base, head }), account).catch((e) => {
    throw e.limitUntil ? e : new Error(`Couldn’t ask GitHub where the branch left ${base}: ${lastLine(e)}`);
  })).trim();
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error(`GitHub did not say where the branch left ${base}.`);
  return sha;
}

/** The whole map at one commit, as text: docs/map.md with the pieces in docs/map/, or null when there is no docs/map.md. */
export async function readMapAt(repo, commit, account) {
  if (!/^[0-9a-f]{40}$/i.test(commit)) throw new Error('Not a commit.');
  let text;
  try {
    text = Buffer.from(await gh(['api', `repos/${repo}/contents/docs/map.md?ref=${commit}`, '--jq', '.content'], account), 'base64').toString('utf8');
  } catch (e) {
    if (/HTTP 404/.test(e.stderr ?? '')) return null;
    if (e.limitUntil) throw e;
    throw new Error(`Couldn’t read docs/map.md on GitHub: ${lastLine(e)}`);
  }
  const [owner, name] = repo.split('/');
  const { repository } = await graphql(`query($owner:String!,$name:String!,$folder:String!){repository(owner:$owner,name:$name){${FOLDER_QUERY.replace(`"HEAD:${PIECE_FOLDER}"`, '$folder')}}}`, { owner, name, folder: `${commit}:${PIECE_FOLDER}` }, account);
  return withPieces({ text }, piecesOf(repository.mapFolder)).text;
}

/** docs/security.md on the default branch, as text, or null when there is none. Any other failure is thrown. */
export async function readSecurityDoc(repo, account, path = 'docs/security.md') {
  try {
    const content = await gh(['api', `repos/${repo}/contents/${path}`, '--jq', '.content'], account);
    return Buffer.from(content, 'base64').toString('utf8');
  } catch (e) {
    if (/HTTP 404/.test(e.stderr ?? '')) return null;
    throw new Error(`Couldn’t read ${path} on GitHub: ${lastLine(e)}`);
  }
}

/** The folder docs/map/ by itself, for when it was not asked along with the documents. */
export async function readMapFolder(repo, account) {
  const [owner, name] = repo.split('/');
  try {
    return (await graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${FOLDER_QUERY}}}`, { owner, name }, account)).repository.mapFolder;
  } catch (e) {
    if (e.limitUntil) throw e;
    throw new Error(`Couldn’t read docs/map/ on GitHub: ${e.message}`);
  }
}

/** docs/testing.md on the default branch, asked along with the documents (AB-213): whether it is there, and its text for the screen Tests. */
const TESTING_QUERY = 'testdoc:object(expression:"HEAD:docs/testing.md"){... on Blob{oid text byteSize isBinary isTruncated}}';

/** The document for the screen Tests, or null without it. `text` is null when it is too large, or not text. */
function testingOf(repository, repo) {
  const found = repository.testdoc;
  if (!found?.oid) return null;
  const branch = repository.defaultBranchRef?.name;
  return { path: 'docs/testing.md', url: branch ? `https://github.com/${repo}/blob/${branch}/docs/testing.md` : null, text: found.isBinary || found.isTruncated || found.byteSize > MAX_BYTES ? null : found.text ?? null };
}

/** The documents for the tabs ADR and Design system, the comparison with the baselines, the folder of the map and docs/conventions.md, in one question. Nothing found gives no tabs; no answer is thrown, so it is never read as "not there". */
export async function readDocsAndFolder(repo, account) {
  const [owner, name] = repo.split('/');
  const { repository } = await graphql(docsQuery(DOC_TABS, `${baselinesQuery()} ${FOLDER_QUERY} ${CONVENTIONS_QUERY} ${TESTING_QUERY} ${DOCS_COMMIT_QUERY}`), { owner, name }, account);
  return { docs: docsFrom(repository, repo), baselines: readBaselines(repository, repo), mapFolder: repository.mapFolder, conventions: conventionsText(repository.conventions), testingDoc: Boolean(repository.testdoc), testing: testingOf(repository, repo), docsCommit: docsCommitOf(repository) };
}

export const readDocs = async (repo, account) => (await readDocsAndFolder(repo, account)).docs;

/** The gh arguments of a question to GitHub: only `api graphql` with a query, never a mutation. A test looks at them. */
export function readQueryArgs(query, vars) {
  if (/\bmutation\b/i.test(query.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) throw new Error('Only questions go to GitHub here, not changes.');
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [k, v] of Object.entries(vars)) {
    if (v != null) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`);
  }
  return args;
}

/**
 * The gh arguments of one page of a compare between two commits: a plain read of `repos/<repo>/compare/<from>...<to>`, with no field and no method, so never a change.
 * Gives the status, the number of commits and their ids. A test looks at them.
 */
export function compareArgs({ repo, from, to, page = 1 }) {
  const sha = /^[0-9a-f]{7,40}$/i;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !sha.test(from) || !sha.test(to) || !Number.isInteger(page) || page < 1) throw new Error('Not a compare of two commits.');
  return ['api', `repos/${repo}/compare/${from}...${to}?per_page=100&page=${page}`, '--jq', '{status, total: .total_commits, shas: [(.commits // [])[].sha]}'];
}

/**
 * A reader of compares: `ask(args, account)` gives what gh printed. A compare between two commits never changes, so each pair is asked once and kept in memory
 * (never on disk); a pair that could not be read is asked again next time. Gives { status, shas, total } with at most COMPARE_MAX commits.
 */
export function compareReader(ask, keep = 500) {
  const known = new Map();
  return async (repo, from, to, account) => {
    const key = `${repo}|${from}|${to}`.toLowerCase();
    if (known.has(key)) return known.get(key);
    let found = null;
    for (let page = 1; page <= COMPARE_MAX / 100; page++) {
      const got = JSON.parse(await ask(compareArgs({ repo, from, to, page }), account));
      found = found ? { ...found, shas: [...found.shas, ...got.shas] } : got;
      if (!got.shas.length || found.shas.length >= Math.min(found.total, COMPARE_MAX)) break;
    }
    found.shas = found.shas.slice(0, COMPARE_MAX);
    if (known.size >= keep) known.delete(known.keys().next().value);
    known.set(key, found);
    return found;
  };
}

export const readCompare = compareReader(gh);

/** The gh arguments for the change of one commit against its base: a plain read, with no field and no method. */
export function changeArgs({ repo, base, head, diff = false }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[0-9a-f]{40}$/i.test(head) || !/^[\w.\/-]+$/.test(base) || base.includes('..')) throw new Error('Not a change of one commit.');
  const path = `repos/${repo}/compare/${base}...${head}?per_page=1`;
  // The list of files gives no file mode, so the same compare is also asked as a diff.
  return diff ? ['api', path, '-H', 'Accept: application/vnd.github.diff'] : ['api', path, '--jq', '[(.files // [])[] | {path: .filename, status, patch}]'];
}

/**
 * Whether a diff shows more than text in ordinary files: a link, a submodule, a file that may be run, or a mode that changes.
 * A diff that does not have every file counts as that too.
 */
export function oddModes(diff, count) {
  const lines = String(diff).split('\n');
  return lines.filter((l) => l.startsWith('diff --git ')).length !== count
    || lines.some((l) => /^(old|new) mode /.test(l) || /^(new file mode|deleted file mode|index [0-9a-f]+\.\.[0-9a-f]+) (?!100644$)/.test(l));
}

/**
 * A reader of the change of a pull request (D346): [{ path, status, patch }], without `patch` when GitHub gives none and with
 * `odd` when it is more than text in ordinary files. Asked
 * when somebody looks at it, once per commit and kept in memory; one that could not be read is asked again next time.
 * `fresh` asks again all the same: the board does that right before it merges.
 */
export function changeReader(ask, keep = 100) {
  const known = new Map();
  return async (repo, { baseRefName: base, headSha: head }, account, { fresh = false } = {}) => {
    const key = `${repo}|${base}|${head}`;
    if (!fresh && known.has(key)) return known.get(key);
    const [list, diff] = await Promise.all([false, true].map((asDiff) => ask(changeArgs({ repo, base, head, diff: asDiff }), account)));
    const odd = (found) => (oddModes(diff, found.length) ? found.map((f) => ({ ...f, odd: true })) : found);
    const files = odd(JSON.parse(list));
    if (known.size >= keep) known.delete(known.keys().next().value);
    known.set(key, files);
    return files;
  };
}

export const readChange = changeReader(gh);

/**
 * The same without the compares: which environments there are and what was merged under their paths. At most two
 * questions, for the look right before a merge on the widest position (AB-259).
 */
export async function readRollouts(repo, account) {
  const [owner, name] = repo.split('/');
  const doc = releasesDocOf((await graphql(releasesDocQuery(), { owner, name }, account)).repository, repo);
  if (!doc) return null;
  const asked = askedEnvironments(doc.text);
  if (!asked.length) return releasesOf({ doc, repo });
  try {
    return releasesOf({ doc, repo, history: (await graphql(releasesQuery(asked), { owner, name }, account)).repository.defaultBranchRef });
  } catch (e) {
    if (e.limitUntil) throw e;
    return releasesOf({ doc, repo, error: e.message });
  }
}

/**
 * The releases document and what was merged under the path of each of its environments, for the tab Releases, or null without the document.
 * Questions only, all reading: the document, the commits that changed the paths (not asked when there is no environment with a path), and the compares between builds.
 * A failed second question leaves the document and an `error`; a failed first one is thrown, so it is never read as "there is no document". A compare that fails leaves its build without tickets.
 */
export async function readReleases(repo, account) {
  const rel = await readRollouts(repo, account);
  if (!rel || rel.error || !rel.environments.some((e) => e.path)) return rel;
  const got = new Map();
  let incomplete = false;
  for (let need = comparesNeeded(rel, got); need.length; need = comparesNeeded(rel, got)) {
    // A few at a time: a first reading can hold dozens of pairs.
    for (let i = 0; i < need.length; i += 6) {
      await Promise.all(need.slice(i, i + 6).map(async ([from, to]) => got.set(pairKey(from, to), await readCompare(repo, from, to, account).catch((e) => {
        if (e.limitUntil) throw e;
        incomplete = true;
        return null;
      }))));
    }
  }
  // `incomplete`: a compare failed, so this is asked again although nothing changed.
  return { ...attachCompares(rel, got), ...(incomplete && { incomplete }) };
}

/**
 * What the project reported of its releases to these environments, as `afterAsking` wants it: { environments }, or
 * { error } when GitHub could not be asked, so the rest of the reading goes on (AB-312). One question for all of them.
 */
export async function readReleaseReports(repo, account, environments) {
  const [owner, name] = repo.split('/');
  const query = releaseReportsQuery(environments);
  let repository;
  try {
    ({ repository } = await graphql(query, { owner, name }, account));
  } catch (e) {
    return { error: e.message };
  }
  return { environments: deploymentsOf(repository, environments) };
}

/**
 * The one question before a release is asked (AB-314): the releases document, the head of the default branch with its
 * checks, the commits that changed the paths, and the last deployments. `paths` are the environments with a path, each with its index `i` among
 * all (`askedEnvironments`), `reporting` those that report. Gives { doc, history, deployments, main, prs }: `prs` are the
 * merged pull requests of those commits.
 */
export async function readBeforeAsk(repo, account, { paths, reporting }) {
  const repository = await ask(repo, account, `defaultBranchRef{target{... on Commit{oid ${MAIN_FIELDS} ${historyParts(paths)}}}} ${deploymentParts(reporting)} ${releasesDocPart()}`);
  const history = repository.defaultBranchRef;
  const prs = paths.flatMap((e) => history?.target?.[`e${e.i}`]?.nodes ?? []).flatMap((n) => n.associatedPullRequests?.nodes ?? []).filter((p) => p.mergedAt);
  return { doc: releasesDocOf(repository, repo), history, deployments: deploymentsOf(repository, reporting), main: mainOf(history), prs };
}

/**
 * The blob id of docs/security-baselines.md in each commit of the default branch that changed it, newest first and at
 * most 50, null where the commit took it away; `more` says there are older ones (AB-308). One question.
 */
export async function readBaselineVersions(repo, account) {
  const [owner, name] = repo.split('/');
  const path = JSON.stringify(BASELINES);
  const data = await graphql(`query($owner:String!,$name:String!){${RATE} repository(owner:$owner,name:$name){defaultBranchRef{target{... on Commit{history(first:50,path:${path}){pageInfo{hasNextPage} nodes{oid file(path:${path}){oid}}}}}}}}`, { owner, name }, account);
  noteRate(account, data.rateLimit);
  const { pageInfo, nodes } = data.repository.defaultBranchRef.target.history;
  return { versions: nodes.map((n) => n.file?.oid ?? null), more: pageInfo.hasNextPage };
}

/** The blobs with these ids, in one question: [{ oid, byteSize, isBinary, isTruncated, text }]. One that is not there is left out. */
export async function readBaselineTexts(repo, blobs, account) {
  const [owner, name] = repo.split('/');
  const declared = blobs.map((_, i) => `,$b${i}:GitObjectID!`).join('');
  const asked = blobs.map((_, i) => `b${i}:object(oid:$b${i}){... on Blob{oid byteSize isBinary isTruncated text}}`).join(' ');
  const data = await graphql(`query($owner:String!,$name:String!${declared}){${RATE} repository(owner:$owner,name:$name){${asked}}}`, { owner, name, ...Object.fromEntries(blobs.map((b, i) => [`b${i}`, b])) }, account);
  noteRate(account, data.rateLimit);
  return Object.values(data.repository).filter((found) => found?.oid);
}

/** The full messages of a PR's commits, oldest first. */
export async function commitMessages({ repo, account }, number) {
  const out = await gh(['api', `repos/${repo}/pulls/${number}/commits?per_page=100`, '--jq', '[.[].commit.message]'], account);
  return JSON.parse(out);
}

/** Squash-merges a PR, only if it is still at `headSha`. */
export async function mergePr({ repo, account }, merge) {
  try {
    await gh(mergeArgs({ repo, ...merge }), account);
  } catch (e) {
    // `cut`: gh was stopped before it was done, so the merge may have gone through.
    throw Object.assign(new Error(`GitHub did not merge it: ${e.killed ? 'it took too long.' : lastLine(e)}`), { cut: Boolean(e.killed) });
  }
}

async function graphql(query, vars, account) {
  try {
    return JSON.parse(await gh(readQueryArgs(query, vars), account)).data;
  } catch (e) {
    if (e.limitUntil) throw e;
    throw new Error(`GitHub could not be read: ${lastLine(e)}`);
  }
}

/** Who opened an issue or a pull request, and whose a repository is. The type tells a bot from a person. */
const WHO = '{__typename login}';

const ISSUE = `number title url state stateReason body createdAt updatedAt closedAt labels(first:20){nodes{name}} subIssues(first:50){nodes{number repository{nameWithOwner}}} author${WHO}`;

/** The checks on a commit: check runs, and commit statuses, which some projects use in their place. */
const rollup = (n) => `statusCheckRollup{contexts(first:${n}){pageInfo{hasNextPage} nodes{
    ... on CheckRun{name conclusion status detailsUrl startedAt completedAt checkSuite{workflowRun{event workflow{name}}}}
    ... on StatusContext{context state targetUrl createdAt}}}}`;

const PR = `number title url state isDraft body createdAt updatedAt mergedAt mergeable baseRefName isMergeQueueEnabled headRefName headRefOid mergeCommit{oid} additions deletions changedFiles author${WHO} isCrossRepository headRepositoryOwner${WHO}
  files(first:100){pageInfo{hasNextPage} nodes{path changeType additions deletions}}
  closingIssuesReferences(first:20){pageInfo{hasNextPage} nodes{number repository{nameWithOwner}}}
  commits(last:1){nodes{commit{committedDate ${rollup(50)}}}}`;

/** How many commits before the newest one are looked at, to know which checks the main branch usually gets. GitHub takes a question of 25 levels deep at most. */
const EARLIER = 5;
/** The checks of the newest commit on the default branch, and of those before it: each time the first parent, so never a commit of a merged branch. */
const MAIN_FIELDS = `committedDate ${rollup(100)} ${`parents(first:1){nodes{${rollup(50)} `.repeat(EARLIER)}${'}}'.repeat(EARLIER)}`;
const MAIN = `defaultBranchRef{target{... on Commit{${MAIN_FIELDS}}}}`;

/** What GitHub says is left of the limit; asking it along costs nothing extra. */
const RATE = 'rateLimit{limit remaining resetAt}';

const connection = (field, args) => `${field}(${args}){pageInfo{hasNextPage endCursor} nodes{${field === 'issues' ? ISSUE : PR}}}`;

/** One question about a repository: `parts` inside `repository`, with the variables they use. */
async function ask(repo, account, parts, vars = {}) {
  const [owner, name] = repo.split('/');
  const types = { after: 'String', since: 'DateTime!', n: 'Int!' };
  const declared = Object.keys(types).filter((v) => parts.includes(`$${v}`)).map((v) => `,$${v}:${types[v]}`).join('');
  const data = await graphql(`query($owner:String!,$name:String!${declared}){${RATE} viewer{login} repository(owner:$owner,name:$name){isPrivate defaultBranchRef{name} ${parts}}}`, { owner, name, ...vars }, account);
  noteRate(account, data.rateLimit);
  // The account that reads: what it opened is the user's own work (src/writers.mjs).
  return { ...data.repository, viewer: data.viewer?.login ?? null };
}

/** All pages of one connection, after the `first` page when there is one already. `enough` stops early, `along` is asked with the first page only. */
async function pages(repo, account, { field, args, first = null, vars = {}, enough = () => false, along = '' }) {
  const out = [];
  let page = first;
  do {
    if (!page) {
      const repository = await ask(repo, account, `${connection(field, `${args},after:$after`)} ${out.main === undefined ? along : ''}`, vars);
      out.isPrivate ??= repository.isPrivate;
      out.main ??= repository.defaultBranchRef ?? null;
      out.viewer ??= repository.viewer;
      page = repository[field];
    }
    out.push(...page.nodes);
    const after = page.pageInfo.hasNextPage && !enough(page.nodes) ? page.pageInfo.endCursor : null;
    vars = { ...vars, after };
    page = null;
  } while (vars.after);
  return out;
}

const toIssue = (i) => ({
  ...i,
  author: accountOf(i.author),
  labels: i.labels.nodes.map((l) => l.name),
  subIssues: i.subIssues.nodes.map((s) => ({ repo: s.repository.nameWithOwner, number: s.number })),
});

/**
 * The paths a pull request changes, at most 100. `filesComplete` is false when there are more, or when GitHub did not say.
 * GitHub gives no old path of a file that was moved, so `filesMoved` says there is one: it can come from anywhere.
 * `filesWithoutLines` says one has no lines added or removed, as a picture has none, or that GitHub did not say.
 */
const filesOf = (files, changed) => ({
  files: (files?.nodes ?? []).map((f) => f.path),
  filesComplete: files?.pageInfo?.hasNextPage === false && !(files.nodes.length < changed),
  filesMoved: (files?.nodes ?? []).some((f) => f.changeType === 'RENAMED'),
  filesWithoutLines: (files?.nodes ?? []).some((f) => !(f.additions + f.deletions > 0)),
});

const checksOf = (commit) => latestChecks((commit?.statusCheckRollup?.contexts.nodes ?? []).map((c) => ({
  name: c.name ?? c.context,
  source: [c.checkSuite?.workflowRun?.workflow.name, c.checkSuite?.workflowRun?.event].join('/'),
  startedAt: c.startedAt ?? null,
  // A commit status has no start, only when it was set.
  since: c.startedAt ?? c.createdAt ?? null,
  result: c.conclusion ?? c.state ?? c.status,
  url: c.detailsUrl ?? c.targetUrl,
})));

/** What a commit gets by being on the branch. Not what runs by the clock or by hand: that says nothing about the next commit. */
const COMES_ALONG = [undefined, 'push', 'dynamic', 'workflow_run'];

const comesAlong = (nodes = []) => nodes.filter((c) => COMES_ALONG.includes(c.checkSuite?.workflowRun?.event));
const ranOf = (nodes) => checksOf({ statusCheckRollup: { contexts: { nodes } } }).filter((c) => c.result !== 'SKIPPED');

/**
 * The default branch: { name, at, checks, came, last, usual, complete }. `at` is when its newest commit was made, `checks` are those of
 * that commit, `came` says whether one of them ran because of the commit itself, `last` is when the newest of them started or ended, and `usual` the checks that commits before it
 * got, each with the newest result it had there; one that was skipped has none.
 * Null when GitHub did not say. `mainBlock` (src/actions.mjs) decides what it means.
 */
export function mainOf(ref) {
  const commit = ref?.target;
  if (!commit?.committedDate) return null;
  const contexts = commit.statusCheckRollup?.contexts;
  const usual = new Map();
  for (let old = commit.parents?.nodes[0]; old; old = old.parents?.nodes[0]) {
    for (const check of ranOf(comesAlong(old.statusCheckRollup?.contexts.nodes))) {
      const id = `${check.source}/${check.name}`;
      if (!usual.has(id)) usual.set(id, check);
    }
  }
  const times = (contexts?.nodes ?? []).flatMap((c) => [c.startedAt, c.completedAt, c.createdAt]).filter(Boolean).map((t) => Date.parse(t));
  return { name: ref.name, at: commit.committedDate, checks: checksOf(commit), came: ranOf(comesAlong(contexts?.nodes)).length > 0, last: times.length ? new Date(Math.max(...times)).toISOString() : null, usual: [...usual.values()], complete: !contexts || contexts.pageInfo?.hasNextPage === false };
}

/** `main` is the name of the default branch. */
const toPr = (repo, main) => ({ headRefName, headRefOid, isMergeQueueEnabled, closingIssuesReferences, commits, files, author, isCrossRepository, headRepositoryOwner, ...p }) => ({
  ...p,
  author: accountOf(author),
  fromFork: typeof isCrossRepository === 'boolean' ? isCrossRepository : null,
  headOwner: accountOf(headRepositoryOwner),
  // Whether it goes into the default branch, and whether GitHub merges there from a queue, on its own time.
  intoMain: Boolean(main) && p.baseRefName === main,
  mergeQueue: isMergeQueueEnabled !== false,
  ...filesOf(files, p.changedFiles),
  // Whether these are all its checks and all the tickets it closes.
  restComplete: [closingIssuesReferences, commits.nodes[0]?.commit.statusCheckRollup?.contexts].every((list) => !list || list.pageInfo?.hasNextPage === false),
  branch: headRefName,
  headSha: headRefOid,
  committedAt: commits.nodes[0]?.commit.committedDate ?? null,
  closes: closingIssuesReferences.nodes
    .filter((n) => n.repository.nameWithOwner.toLowerCase() === repo.toLowerCase())
    .map((n) => n.number),
  // A ticket of another repository: nothing is known of it here.
  closesElsewhere: closingIssuesReferences.nodes.some((n) => n.repository.nameWithOwner.toLowerCase() !== repo.toLowerCase()),
  checks: checksOf(commits.nodes[0]?.commit),
});

const ALL_ISSUES = 'first:100,orderBy:{field:CREATED_AT,direction:ASC}';
const ALL_PRS = 'first:50,orderBy:{field:CREATED_AT,direction:DESC}';

/** Every issue and pull request of the repository. */
export async function readRepo(repo, account) {
  const [issues, prs] = await Promise.all([pages(repo, account, { field: 'issues', args: ALL_ISSUES }), pages(repo, account, { field: 'pullRequests', args: ALL_PRS, along: MAIN })]);
  // Only a repository that says it is private may show its reports.
  return { isPrivate: issues.isPrivate === true, viewer: issues.viewer ?? null, main: mainOf(prs.main), issues: issues.map(toIssue), prs: prs.map(toPr(repo, prs.main?.name)) };
}

/**
 * What a reading after the first one needs, in one question when it fits: the issues that changed since `since`, the open
 * epics (GitHub does not say an epic changed when a ticket is put under it), the open pull requests (a check or a conflict
 * changes without the pull request changing) and the pull requests that changed since `since`.
 */
export async function readChanged(repo, account, since) {
  const changed = { field: 'issues', args: 'first:20,filterBy:{since:$since},orderBy:{field:UPDATED_AT,direction:ASC}', vars: { since } };
  const epics = { field: 'issues', args: 'first:20,states:OPEN,labels:["epic"]' };
  const open = { field: 'pullRequests', args: 'first:20,states:OPEN,orderBy:{field:CREATED_AT,direction:DESC}' };
  const recent = { field: 'pullRequests', args: 'first:10,orderBy:{field:UPDATED_AT,direction:DESC}', enough: (nodes) => Date.parse(nodes.at(-1)?.updatedAt) < Date.parse(since) };
  const parts = Object.entries({ changed, epics, open, recent });
  const first = await ask(repo, account, parts.map(([as, q]) => `${as}: ${connection(q.field, q.args)}`).join(' ') + ` ${MAIN}`, { since });
  const [c, e, o, r] = await Promise.all(parts.map(([as, q]) => pages(repo, account, { ...q, first: first[as] })));
  return { isPrivate: first.isPrivate === true, viewer: first.viewer, main: mainOf(first.defaultBranchRef), issues: [...e, ...c].map(toIssue), prs: [...r, ...o].map(toPr(repo, first.defaultBranchRef?.name)) };
}

/** One pull request as GitHub has it at this moment, and the checks of the default branch. */
export async function readPull(repo, account, number) {
  const found = await ask(repo, account, `pullRequest(number:$n){${PR}} ${MAIN}`, { n: number });
  return { isPrivate: found.isPrivate === true, main: mainOf(found.defaultBranchRef), pr: toPr(repo, found.defaultBranchRef?.name)(found.pullRequest) };
}

/** The same with its tickets: those it closes and `more`. One that can't be read fails it all. For a merge without a click. */
export async function readPullAndTickets(repo, account, number, more = []) {
  const { isPrivate, main, pr } = await readPull(repo, account, number);
  const issues = await Promise.all([...new Set([...pr.closes, ...more])].map(async (n) => (await readIssue(repo, account, n)).issue));
  return { isPrivate, main, pr, issues };
}

/** One issue as GitHub has it at this moment. */
export async function readIssue(repo, account, number) {
  const found = await ask(repo, account, `issue(number:$n){${ISSUE}}`, { n: number });
  return { isPrivate: found.isPrivate === true, issue: toIssue(found.issue) };
}

/** Whether the repository says at this moment that it is private. */
export const readPrivate = async (repo, account) => (await ask(repo, account, '')).isPrivate === true;

/** State and title of issues in other repositories, asked together. One that can't be read is left out. */
export async function readExternal(refs, account) {
  const found = {};
  for (let at = 0; at < refs.length; at += 20) {
    const some = refs.slice(at, at + 20);
    const vars = Object.fromEntries(some.flatMap((r, i) => [[`o${i}`, r.repo.split('/')[0]], [`r${i}`, r.repo.split('/')[1]], [`n${i}`, r.number]]));
    const declared = some.map((_, i) => `$o${i}:String!,$r${i}:String!,$n${i}:Int!`).join(',');
    const parts = some.map((_, i) => `x${i}: repository(owner:$o${i},name:$r${i}){issueOrPullRequest(number:$n${i}){... on Issue{title state} ... on PullRequest{title state}}}`).join(' ');
    let data;
    try {
      data = JSON.parse(await gh(readQueryArgs(`query(${declared}){${parts}}`, vars), account)).data;
    } catch (e) {
      if (e.limitUntil) throw e;
      // One that can't be read fails the question, and gh still prints what it did find.
      try {
        data = JSON.parse(e.stdout).data;
      } catch {
        data = null;
      }
    }
    some.forEach((r, i) => {
      const it = data?.[`x${i}`]?.issueOrPullRequest;
      if (it) found[`${r.repo}#${r.number}`.toLowerCase()] = { title: it.title, state: it.state === 'MERGED' ? 'CLOSED' : it.state };
    });
  }
  return found;
}
