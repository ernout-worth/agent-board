// A stand-in for the GitHub CLI, for tests: invented answers, and a log of every call it got. Nothing goes to GitHub.
import { chmod, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * What a stand-in logged in `log`, one JSON value a line; nothing when there is no log. Only up to the last line end: a
 * stand-in may be adding the next line at this moment. Every test reads such a log with this.
 */
export const callsIn = async (log) => (await readFile(log, 'utf8').catch(() => '')).split('\n').slice(0, -1).filter(Boolean).map((l) => JSON.parse(l));

/** A question for a list of issues or pull requests, or for one of them: the stand-in of `fakeGh` puts those through `onlyAsked`. */
const WORK = /\b(issues|pullRequests)\(|\b(issue|pullRequest)\(number:\$n\)/;

/** Puts `text` in `file` in one step: a stand-in that reads it now gets all of the old text or all of the new. */
const swap = async (file, text) => (await writeFile(`${file}.set`, text), rename(`${file}.set`, file));

/** Makes a folder with a `gh` in it. Put `bin` first on PATH. `isPrivate` is what the repository "says", `map` the error on the question for docs/map.md (a 404: there is none). `security` is the text of docs/security.md and `baselines` that of docs/security-baselines.md, each `{ error }` for a question that fails; without it there is none. `calls()` gives the arguments of every call. */
export async function fakeGh({ isPrivate, map = 'HTTP 404', issues = [], prs = [], head = '', security = null, baselines = null }) {
  const answerWith = (text) => {
    const failed = text === null ? 'HTTP 404' : text.error;
    return failed ? `console.error(${JSON.stringify(`gh: invented (${failed})`)}); process.exit(1);` : `console.log(${JSON.stringify(Buffer.from(text).toString('base64'))});`;
  };
  const bin = await mkdtemp(join(tmpdir(), 'fake-gh-'));
  const log = join(bin, 'calls.log');
  const page = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  // What the other questions to `graphql` get, such as the one for the documents.
  const answer = JSON.stringify({ data: { repository: { isPrivate, issues: { ...page, nodes: issues }, pullRequests: { ...page, nodes: prs } } } });
  const work = `import(${JSON.stringify(import.meta.url)}).then((m) => m.answerWork(a, ${JSON.stringify({ isPrivate, issues, prs, refused: process.env.AGENT_BOARD_GH_REFUSED })}))`;
  const asksWork = `a.some((x) => x.startsWith('query=') && /${WORK.source}/.test(x))`;
  await writeFile(join(bin, 'gh'), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');\nconst a = process.argv.slice(2);\nif (a[0] === 'issue' && a[1] === 'create') console.log('https://example.test/o/r/issues/7');\nelse if (a[0] === 'label') console.log('ok');\nelse if (${asksWork}) ${work};\nelse if (a[1]?.endsWith('/contents/docs/map.md')) { console.error(${JSON.stringify(`gh: invented (${map})`)}); process.exit(1); }\nelse if (a[1]?.endsWith('/commits/HEAD')) ${head ? `console.log(${JSON.stringify(head)})` : 'process.exit(1)'};\nelse if (a[1]?.endsWith('/contents/docs/security.md')) { ${answerWith(security)} }\nelse if (a[1]?.endsWith('/contents/docs/security-baselines.md')) { ${answerWith(baselines)} }\nelse if (a[0] === 'api') console.log(${JSON.stringify(answer)});\nelse { require('node:fs').appendFileSync(process.env.AGENT_BOARD_GH_REFUSED, a.join(' ') + '\\n'); process.exit(1); }\n`);
  await chmod(join(bin, 'gh'), 0o755);
  return {
    bin,
    path: `${bin}:${process.env.PATH}`,
    calls: () => callsIn(log),
  };
}

/** The invented account the stand-ins are read with: what `issue` and `pull` open is its own. */
export const OWNER = { __typename: 'User', login: 'invented' };

const at = (day) => `2026-05-${String(day).padStart(2, '0')}T10:00:00Z`;

/** An invented issue and pull request, as GitHub's answer holds them. */
export const issue = (number, more = {}) => ({ number, title: `T-${number} · Invented ticket ${number}`, url: `https://example.test/o/r/issues/${number}`, state: 'OPEN', stateReason: null, body: '', createdAt: at(1), updatedAt: at(2), closedAt: null, labels: { nodes: [] }, subIssues: { nodes: [] }, author: OWNER, ...more });
export const pull = (number, more = {}) => ({ number, title: `Invented work ${number}`, url: `https://example.test/o/r/pull/${number}`, state: 'OPEN', isDraft: false, body: '', createdAt: at(1), updatedAt: at(2), mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', isMergeQueueEnabled: false, headRefName: `work-${number}`, headRefOid: String(number % 10).repeat(40), mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'src/invented.js', changeType: 'MODIFIED', additions: 1, deletions: 0 }] }, closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [] }, commits: { nodes: [] }, author: OWNER, isCrossRepository: false, headRepositoryOwner: OWNER, ...more });
export const checks = (conclusion) => ({ nodes: [{ commit: { committedDate: at(1), statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'test', conclusion, status: 'COMPLETED', detailsUrl: 'https://example.test/check', startedAt: null, completedAt: null, checkSuite: null }] } } } }] });

/**
 * A stand-in that answers as GitHub does: what changed since a time, pages, one issue or pull request, "not changed" for
 * the newest commit, and a used up limit. Calls that hold the words `failing` fail, the limit counts for calls that hold
 * `limitOn`, the lists take `slow` ms, with what "GitHub" held when they were asked, and one pull request takes `slowPull` ms. A merge fails with the words `refuse`, and with `later` it is said to be fine and not done; `moved` is the commit the branch is at by then, and with `later` it hangs for `hang` ms. From the first call that holds the words `thenFailing.after`, which takes `wait` ms itself, calls that hold `thenFailing.words` fail. `fresh` has what the question for one issue adds, by number. `map` is the text of docs/map.md and `folder` the files of docs/map/ ({ name: text, or the fields of a blob });
 * without them there is none. `deployments` are the releases the project reported, see `releasesOf`. `adr` holds the files of docs/adr/ like `folder`, and `docsDay` is when the newest commit under docs/ was made. `baselines` is the text of docs/security-baselines.md, `conventions` that of docs/conventions.md and `security` that of docs/security.md. `baselinesBefore` are the older versions of the comparison, newest first (a text, or the fields of a blob). Of an issue, a pull request and the main branch it gives only what the question asks, see `onlyAsked`.
 * `main` are the commits on the main branch, see `onMain`, and `thenMain` those from the question for the commits of a pull request on, as `thenReleases` is docs/releases.md from then on; with `mainBehind` a merge does not show there yet. `set` changes what it holds; `counted()` gives the questions that count
 * toward a limit, `calls()` all of them. A question it does not know is refused and fails the test.
 */
export async function fakeGitHub(start = {}) {
  const bin = await mkdtemp(join(tmpdir(), 'fake-github-'));
  const state = join(bin, 'state.json');
  const log = join(bin, 'calls.log');
  const now = { isPrivate: true, issues: [], prs: [], head: 'a'.repeat(40), readme: '# Invented', external: {}, limitedUntil: 0, limitOn: '', remaining: 5000, down: false, failing: '', refuse: '', later: false, slow: 0, releases: null, history: [], map: null, folder: null, baselines: null, baselinesBefore: [], conventions: null, security: null, testing: null, docsDay: null, adr: null, deployments: [], compare: null, ...start };
  const write = () => writeFile(state, JSON.stringify(now));
  await write();
  await writeFile(join(bin, 'package.json'), '{"type":"commonjs"}');
  await writeFile(join(bin, 'gh'), `#!${process.execPath}\nimport(${JSON.stringify(import.meta.url)}).then((m) => m.answer(${JSON.stringify(state)}, ${JSON.stringify(log)}));\n`);
  await chmod(join(bin, 'gh'), 0o755);
  const calls = () => callsIn(log);
  return {
    bin,
    path: `${bin}:${process.env.PATH}`,
    state: now,
    set: async (more) => (Object.assign(now, more), swap(state, JSON.stringify(now))),
    calls,
    counted: async () => (await calls()).filter((c) => c.counts),
  };
}

/** The commits on the main branch as GitHub gives them, from `[{ at, runs, more }]`, newest first; null says GitHub gives nothing of it. Without any it is one commit without checks. */
function onMain(commits = [{ at: at(1), runs: [] }]) {
  if (!commits) return null;
  return commits.reduceRight((older, { at: made, runs, more = false }) => ({
    committedDate: made,
    statusCheckRollup: runs.length ? { contexts: { pageInfo: { hasNextPage: more }, nodes: runs } } : null,
    parents: { nodes: older ? [older] : [] },
  }), null);
}
/**
 * Of `data` only what `question` asks for, as GitHub gives it: the fields it names, each under the name it gives it, one asked
 * twice with all that both ask, the part of a fragment only for its kind, and no more of a list than `first` or `last`. A field that is a function gets the words
 * between its parentheses. A field asked for that `data` does not have is an error that names it, and not null: null would
 * hide a word that is wrong, in the question or in what a test invents.
 */
export function onlyAsked(question, data) {
  const words = question.match(/\.\.\. on \w+|\w+|\([^)]*\)|[{}:]/g);
  const fields = () => {
    const list = [];
    for (words.shift(); words[0] !== '}';) {
      const as = words.shift();
      const name = words[0] === ':' ? words.splice(0, 2)[1] : as;
      const args = words[0][0] === '(' ? words.shift() : '';
      list.push({ as, name, args, fields: words[0] === '{' ? fields() : null });
    }
    words.shift();
    return list;
  };
  const kind = (x) => (x.committedDate ? 'Commit' : x.context ? 'StatusContext' : 'byteSize' in x ? 'Blob' : 'CheckRun');
  const cut = (list, args) => {
    const [, end, most] = /\b(first|last):(\d+)/.exec(args) ?? [];
    const nodes = !end ? list.nodes : end === 'first' ? list.nodes.slice(0, Number(most)) : list.nodes.slice(-Number(most));
    return { ...list, nodes, pageInfo: { ...list.pageInfo, hasNextPage: Boolean(list.pageInfo?.hasNextPage) || (end === 'first' && list.nodes.length > nodes.length) } };
  };
  const pick = (x, wanted, path) => {
    if (x == null || !wanted) return x ?? null;
    if (Array.isArray(x)) return x.map((one) => pick(one, wanted, path));
    // A field that is asked twice under one name is one field with all that both ask, as for GitHub.
    const once = wanted.reduce((all, f) => all.set(f.as, all.has(f.as) && f.fields ? { ...f, fields: [...all.get(f.as).fields, ...f.fields] } : f), new Map());
    return Object.assign({}, ...[...once.values()].map(({ as, name, args, fields: inner }) => {
      if (name.startsWith('...')) return name === `... on ${kind(x)}` ? pick(x, inner, path) : {};
      if (!(name in x)) throw new Error(`the question asks for ${path}${name}, and the invented data has no such field`);
      const value = typeof x[name] === 'function' ? x[name](args) : x[name];
      return { [as]: pick(value?.nodes ? cut(value, args) : value, inner, `${path}${name}.`) };
    }));
  };
  while (words[0] !== '{') words.shift();
  return pick(data, fields(), '');
}

/** The deployments of the environments a part asks for, oldest first, as GitHub gives them without an order. */
const releasesOf = (deployments) => (args) => {
  const names = JSON.parse(/environments:(\[.*?\])/.exec(args)[1]).map((n) => n.toLowerCase());
  // GitHub's filter is not trusted to be exact, so this one is not either.
  return { nodes: deployments.filter((d) => names.includes(d.environment.toLowerCase())).sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt)) };
};

/** Puts what `question` asks of `data` on stdout, or refuses it, so the test fails, when the data has not all of it. */
async function give(question, data, log = process.env.AGENT_BOARD_GH_REFUSED) {
  const { appendFileSync } = await import('node:fs');
  try {
    process.stdout.write(JSON.stringify({ data: onlyAsked(question, data) }));
  } catch (e) {
    if (log) appendFileSync(log, `${e.message}\n`);
    console.error(`gh: ${e.message}`);
    process.exitCode = 1;
  }
}

/** The page of `list` that `args` asks for, from the cursor `after`, with the cursor for the rest. */
function pageOf(list, args, after) {
  const from = args.includes('after:$after') ? Number(after ?? 0) : 0;
  const to = from + Number(/first:(\d+)/.exec(args)[1]);
  return { nodes: list.slice(from, to), pageInfo: { hasNextPage: to < list.length, endCursor: String(to) } };
}

/** The answer of the stand-in of `fakeGh` on a question for issues or pull requests, from what it was made with. */
export async function answerWork(args, { isPrivate = null, issues, prs, refused }) {
  const question = args.find((x) => x.startsWith('query=')).slice(6);
  const n = args.find((x) => x.startsWith('n='))?.slice(2);
  const after = args.find((x) => x.startsWith('after='))?.slice(6);
  const all = (nodes) => (words) => pageOf(nodes, words, after);
  const byNumber = (list) => () => list.find((x) => String(x.number) === n);
  const repository = { isPrivate, defaultBranchRef: null, issues: all(issues), pullRequests: all(prs), issue: byNumber(issues), pullRequest: byNumber(prs) };
  // A test may start the board with an environment of its own: then the log of the run that made the stand-in counts.
  return give(question, { rateLimit: null, viewer: OWNER, repository }, process.env.AGENT_BOARD_GH_REFUSED ?? refused);
}

/** A check run of a workflow, and a commit status: some projects have only those. */
export const checkRun = (name, conclusion, { event = 'push', at: time = at(1) } = {}) => ({ name, conclusion, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', detailsUrl: `https://example.test/${name}`, startedAt: time, completedAt: conclusion ? time : null, checkSuite: { workflowRun: { event, workflow: { name: 'Tests' } } } });
export const status = (context, state, { at: time = at(1) } = {}) => ({ context, state, targetUrl: `https://example.test/${context}`, createdAt: time });

/** One call of `gh` to the stand-in of `fakeGitHub`. */
export async function answer(stateFile, logFile) {
  const { appendFileSync, readFileSync, renameSync, writeFileSync } = await import('node:fs');
  const s = JSON.parse(readFileSync(stateFile, 'utf8'));
  const a = process.argv.slice(2);
  // A name of its own for each call: two that save at the same moment would take each other's file away.
  const save = () => (writeFileSync(`${stateFile}.${process.pid}.tmp`, JSON.stringify(s)), renameSync(`${stateFile}.${process.pid}.tmp`, stateFile));
  // What a call gets on its input is logged too, so a test also sees a text that goes that way.
  const fed = a.some((x, i) => (a[i - 1] === '--input' || a[i - 1] === '--body-file') && x === '-') || a.some((x) => /=@-$/.test(x));
  const input = fed ? readFileSync(0, 'utf8') : undefined;
  const note = (counts) => appendFileSync(logFile, `${JSON.stringify({ a, ...(input !== undefined && { input }), counts, at: Date.now(), as: process.env.GH_TOKEN })}\n`);
  const out = (value) => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
  const fail = (why, code = 1) => (console.error(why), (process.exitCode = code));
  if (a[0] === 'auth') return out(a.includes('--user') ? `invented-${a[a.indexOf('--user') + 1]}\n` : 'invented\n');
  const line = a.join(' ');
  if (line === 'api rate_limit') {
    note(false);
    const spent = s.limitedUntil > Date.now() ? 0 : s.remaining;
    return out({ resources: { graphql: { limit: 5000, remaining: spent, reset: Math.ceil(s.limitedUntil / 1000) } } });
  }
  if (s.down || (s.failing && line.includes(s.failing))) return note(true), fail('gh: HTTP 502: bad gateway');
  if (s.limitedUntil > Date.now() && line.includes(s.limitOn)) return note(true), fail('gh: API rate limit exceeded for user ID 1. (HTTP 403)');
  const sha = `"${s.head}"`;
  if (line.includes('/commits/HEAD')) {
    const same = a.includes(`If-None-Match: ${sha}`);
    note(!same);
    out(`HTTP/2.0 ${same ? '304 Not Modified' : '200 OK'}\nEtag: ${sha}\nX-Ratelimit-Limit: 5000\nX-Ratelimit-Remaining: ${s.remaining}\nX-Ratelimit-Reset: ${Math.ceil(Date.now() / 1000) + 3600}\nX-Ratelimit-Resource: core\n\n${same ? '' : s.head}`);
    return same ? fail('gh: HTTP 304') : undefined;
  }
  note(true);
  if (a[0] === 'api' && a[1]?.endsWith('/readme')) return s.readme == null ? fail('gh: HTTP 404') : out({ path: 'README.md', url: 'https://example.test/readme', content: Buffer.from(s.readme).toString('base64') });
  if (a[0] === 'api' && a[1]?.endsWith('/contents/docs/map.md') && s.map != null) return out({ url: 'https://example.test/map', content: Buffer.from(s.map).toString('base64'), version: 'm1' });
  // The map at one commit (AB-300): `mapAt` is { commit: text }.
  const atCommit = /\/contents\/docs\/map\.md\?ref=(\w+)$/.exec(a[1] ?? '')?.[1];
  if (a[0] === 'api' && atCommit && s.mapAt?.[atCommit] != null) return out(Buffer.from(s.mapAt[atCommit]).toString('base64'));
  if (a[0] === 'api' && a[1]?.includes('/contents/docs/')) return fail('gh: HTTP 404');
  if (s.thenFailing && line.includes(s.thenFailing.after)) {
    s.failing = s.thenFailing.words;
    save();
    await new Promise((r) => setTimeout(r, s.thenFailing.wait ?? 0));
  }
  if (s.thenReleases && line.includes('/pulls/')) Object.assign(s, { releases: s.thenReleases, thenReleases: null }), save();
  if (s.thenMain && line.includes('/pulls/')) Object.assign(s, { main: s.thenMain, thenMain: null }), save();
  if (a[0] === 'api' && a[1]?.includes('/pulls/')) return out(['Invented commit']);
  if (a[0] === 'api' && a.includes('.merge_base_commit.sha')) return out(`${'c'.repeat(40)}\n`);
  // The same compare as a diff, with the modes: `diff` in the state, or an ordinary one made of the files of `compare`.
  if (a[0] === 'api' && a[1]?.includes('/compare/') && a.includes('Accept: application/vnd.github.diff')) return out(s.diff ?? (Array.isArray(s.compare) ? s.compare : []).map((f) => `diff --git a/${f.path} b/${f.path}\nindex 1111111..2222222 100644\n${f.patch}\n`).join(''));
  if (a[0] === 'api' && a[1]?.includes('/compare/')) return out(s.compare ?? { status: 'ahead', total: 0, shas: [] });
  if (a[0] === 'label') return out('ok');
  // What `gh` says when it can't make the issue; an empty text is a failure without a word.
  if (a[0] === 'issue' && a[1] === 'create' && s.issueSays != null) return s.issueSays ? fail(s.issueSays) : void (process.exitCode = 1);
  if (a[0] === 'issue' && a[1] === 'create') return out('https://github.com/o/r/issues/7\n');
  if (a[0] === 'pr' && a[1] === 'merge') {
    const when = new Date().toISOString();
    const merged = s.prs.find((p) => String(p.number) === a[2]);
    // As GitHub does: not at another commit, and not when a rule of the branch is not met (`refuse`).
    if (s.refuse || !a.includes(s.moved ?? merged.headRefOid)) return fail(s.refuse || 'GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)');
    // It says yes and merges later, as with a queue.
    if (s.later) return s.hang ? new Promise((r) => setTimeout(r, s.hang)) : undefined;
    Object.assign(merged, { state: 'MERGED', mergedAt: when, updatedAt: when });
    // GitHub closes the issues the pull request closes.
    for (const { number } of merged.closingIssuesReferences.nodes) Object.assign(s.issues.find((i) => i.number === number) ?? {}, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: when, updatedAt: when });
    // The merge is the newest commit on the main branch, and its checks still have to come.
    if (s.main && !s.mainBehind) s.main.unshift({ at: when, runs: [] });
    return save();
  }
  if (a[0] === 'issue' && a[1] === 'edit') {
    const it = s.issues.find((i) => String(i.number) === a[2]);
    a.forEach((x, i) => x === '--add-label' && it.labels.nodes.push({ name: a[i + 1] }));
    return save();
  }
  const q = a.find((x) => x.startsWith('query='))?.slice(6);
  if (a[1] !== 'graphql' || !q) {
    appendFileSync(process.env.AGENT_BOARD_GH_REFUSED, `${line}\n`);
    return fail(`gh: not prepared: ${line}`);
  }
  const vars = Object.fromEntries(a.filter((x, i) => ['-f', '-F'].includes(a[i - 1]) && !x.startsWith('query=')).map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
  if (q.includes('x0: repository')) {
    const data = {};
    for (let i = 0; `n${i}` in vars; i++) {
      const found = s.external[`${vars[`o${i}`]}/${vars[`r${i}`]}#${vars[`n${i}`]}`];
      data[`x${i}`] = found ? { issueOrPullRequest: found } : null;
    }
    const missing = Object.values(data).includes(null);
    out({ data });
    return missing ? fail('gh: Could not resolve to a Repository') : undefined;
  }
  // The question for the privacy alone can be answered apart from a reading: `privacyAlone` true, false or 'fails'.
  if (s.privacyAlone !== undefined && /isPrivate defaultBranchRef\{name\} *\}\}$/.test(q)) {
    if (s.privacyAlone === 'fails') return fail('gh: HTTP 502: bad gateway');
    return out({ data: { rateLimit: null, viewer: OWNER, repository: { isPrivate: s.privacyAlone, defaultBranchRef: null } } });
  }
  if (vars.folder) return out({ data: { repository: { mapFolder: null } } });
  const rateLimit = { limit: 5000, remaining: s.remaining, resetAt: new Date(Date.now() + 3600_000).toISOString() };
  // The versions of the comparison with the baselines (AB-308), and the texts of those asked by their id.
  if (q.includes('history(first:50,path:"docs/security-baselines.md")')) {
    const ids = s.baselines == null ? [] : ['b1', ...s.baselinesBefore.map((_, i) => `old${i}`)];
    const history = { pageInfo: { hasNextPage: false }, nodes: ids.map((oid, i) => ({ oid: `c${i}`, file: { oid } })) };
    return give(q, { rateLimit, repository: { defaultBranchRef: { target: { committedDate: at(1), history } } } });
  }
  if (q.includes('object(oid:')) {
    const blob = (oid) => {
      const found = s.baselinesBefore[Number(oid.replace('old', ''))];
      const fields = typeof found === 'string' ? { text: found } : found;
      return found === undefined ? null : { oid, byteSize: fields.text?.length ?? 0, isBinary: false, isTruncated: false, ...fields };
    };
    return give(q, { rateLimit, repository: { object: (args) => blob(vars[/\$(b\d+)/.exec(args)[1]]) } });
  }
  const releases = q.includes('releases:object') && s.releases != null ? { oid: 'r1', byteSize: s.releases.length, isBinary: false, isTruncated: false, text: s.releases } : null;
  // The one question before a release is asked (AB-314) asks the document along, and is answered below.
  if (q.includes('object(expression') && !q.includes('history(path')) {
    const mapFolder = s.folder && { entries: Object.entries(s.folder).map(([name, x]) => ({ name, type: 'blob', object: { oid: `o-${name}-${x.length}`, isBinary: false, isTruncated: false, ...(typeof x === 'string' ? { text: x } : x) } })) };
    const baselines = q.includes('HEAD:docs/security-baselines.md') && s.baselines != null ? { oid: 'b1', byteSize: s.baselines.length, isBinary: false, isTruncated: false, text: s.baselines } : null;
    const conventions = q.includes('HEAD:docs/conventions.md') && s.conventions != null ? { oid: 'c1', byteSize: s.conventions.length, isBinary: false, isTruncated: false, text: s.conventions } : null;
    const security = q.includes('HEAD:docs/security.md') && s.security != null ? { oid: 's1', byteSize: s.security.length, isBinary: false, isTruncated: false, text: s.security } : null;
    const testdoc = q.includes('HEAD:docs/testing.md') && s.testing != null ? { oid: 't1', byteSize: s.testing.length, isBinary: false, isTruncated: false, text: s.testing } : null;
    const adr = q.includes('adr:object(expression:"HEAD:docs/adr")') && s.adr && { entries: Object.entries(s.adr).map(([name, text]) => ({ name, path: `docs/adr/${name}`, type: 'blob', object: { oid: `a-${name}-${text.length}`, byteSize: text.length, isBinary: false, isTruncated: false, text } })) };
    // The last thing the question for the documents asks for.
    const docsRef = q.includes('docsRef:') && s.docsDay ? onlyAsked(`{${q.slice(q.indexOf('docsRef:'))}`, { defaultBranchRef: { target: { committedDate: s.docsDay, history: { nodes: [{ committedDate: s.docsDay }] } } } }).docsRef : null;
    return out({ data: { repository: { defaultBranchRef: { name: 'main' }, ...(adr && { adr }), ...(docsRef && { docsRef }), ...(testdoc && { testdoc }), ...(security && { security }), ...(baselines && { baselines }), ...(conventions && { conventions }), ...(releases && { releases }), ...(mapFolder && { mapFolder }) } } });
  }
  // The one question before a release is asked (AB-314) asks the checks too, and gets the whole repository below.
  if (q.includes('history(path') && !q.includes('statusCheckRollup')) return out({ data: { repository: { defaultBranchRef: { name: 'main', target: { oid: s.head, e0: { pageInfo: { hasNextPage: false }, nodes: s.history } } } } } });
  if (s.slow && line.includes('orderBy')) await new Promise((r) => setTimeout(r, s.slow));
  if (s.slowPull && q.includes('pullRequest(number:$n)')) await new Promise((r) => setTimeout(r, s.slowPull));
  const connection = (items) => (args) => {
    let list = items;
    if (args.includes('since:$since')) list = list.filter((x) => Date.parse(x.updatedAt) >= Date.parse(vars.since));
    if (args.includes('states:OPEN')) list = list.filter((x) => x.state === 'OPEN');
    if (args.includes('labels:["epic"]')) list = list.filter((x) => x.labels.nodes.some((l) => l.name === 'epic'));
    const by = /field:(\w+)/.exec(args)?.[1] === 'UPDATED_AT' ? 'updatedAt' : 'createdAt';
    const back = args.includes('direction:DESC') ? -1 : 1;
    list = [...list].sort((x, y) => back * (Date.parse(x[by]) - Date.parse(y[by]) || x.number - y.number));
    return pageOf(list, args, vars.after);
  };
  const one = () => s.issues.find((i) => String(i.number) === vars.n);
  const repository = {
    isPrivate: s.isPrivate,
    defaultBranchRef: { name: 'main', target: onMain(s.main) && { oid: s.head, history: { nodes: s.history, pageInfo: { hasNextPage: false } }, ...onMain(s.main) } },
    issues: connection(s.issues),
    pullRequests: connection(s.prs),
    pullRequest: () => s.prs.find((p) => String(p.number) === vars.n),
    issue: () => (one() || s.fresh?.[vars.n] ? { ...one(), ...s.fresh?.[vars.n] } : null),
    deployments: releasesOf(s.deployments),
    // The releases document, asked along before a release is asked.
    object: () => releases,
  };
  await give(q, { rateLimit: { limit: 5000, remaining: s.remaining, resetAt: new Date(Date.now() + 3_600_000).toISOString() }, viewer: s.viewer === undefined ? OWNER : s.viewer, repository });
}
