// What was merged under the path of an environment, for the tab Releases. Pure functions: github.mjs asks GitHub, the page draws.
// The board sees when something was merged under a path, never whether it runs there.
import { docsQuery, readDocs } from './docs.mjs';

export const RELEASES_TAB = { id: 'releases', name: 'Releases', path: 'docs/releases.md' };

/** How many commits per environment are read. */
export const HISTORY = 30;

const unquote = (s) => s.replace(/^`+|`+$/g, '').trim();

/**
 * The environments in the list under `## Environments` of the releases document: [{ name, what, path }].
 * A line is `- `name`: what it is` (the name may be without backticks), with under it an indented `- path: `the path``.
 * `path` is null when the document names none. `None.`, no list or no such heading gives no environment.
 */
export function environmentsOf(text) {
  const out = [];
  let inside = false;
  let fence = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) {
      inside = heading[1].length === 2 && /^environments$/i.test(heading[2]);
      continue;
    }
    if (!inside) continue;
    const top = line.match(/^[-*+] +(.+)$/);
    if (top) {
      const m = top[1].match(/^(`[^`]+`|[^:`]+?) *:(?: +(.*))?$/) ?? top[1].match(/^(`[^`]+`|\S+)()$/);
      if (m) out.push({ name: unquote(m[1]), what: (m[2] ?? '').trim(), path: null });
      else out.push(null); // a list item that is no environment: its sub-lines are not an environment's
      continue;
    }
    const sub = line.match(/^\s+[-*+] +path *: *(.*?) *$/i);
    const last = out.at(-1);
    if (sub && last && last.path === null) last.path = unquote(sub[1]).replace(/^\/+/, '') || null;
  }
  return out.filter((e) => e && e.name && !/^none\.?$/i.test(e.name));
}

/** The one GraphQL question for the environments `askedEnvironments` gives (each with its `i`), with a part of its own for each: the commits that changed that path, with their merged pull request. Only a question, never a mutation. */
export function releasesQuery(envs) {
  const part = (e) => `e${e.i}:history(path:${JSON.stringify(e.path)},first:${HISTORY}){pageInfo{hasNextPage} nodes{oid committedDate messageHeadline associatedPullRequests(first:5){nodes{number title url body state mergedAt mergeCommit{oid}}}}}`;
  return `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{name target{... on Commit{${envs.map(part).join(' ')}}}}}}`;
}

/** The commit named by the line `Built from: <commit>` in the text of a pull request, or null. */
export const builtFrom = (body) => String(body ?? '').match(/^[ \t]*Built from:[ \t]*`?([0-9a-f]{7,40})`?[ \t]*$/im)?.[1].toLowerCase() ?? null;

/**
 * The rows of one environment, newest first, from the commits that changed its path (newest first, as GitHub gives them).
 * A commit whose merged pull request says `Built from: <commit>` is a build, any other is a change; a commit without a pull request is a change with its own time.
 * Two builds from the same commit are one build in steps, shown at the time of the last. Row: { kind, at, commit, built, prs: [{ number, title, url }], title }.
 */
export function rowsOf(nodes, repo) {
  const link = (sha) => `https://github.com/${repo}/commit/${sha}`;
  const rows = (nodes ?? []).map((n) => {
    const pr = (n.associatedPullRequests?.nodes ?? []).find((p) => p.mergedAt && p.mergeCommit?.oid === n.oid);
    const built = pr ? builtFrom(pr.body) : null;
    return {
      kind: built ? 'build' : 'change',
      at: pr?.mergedAt ?? n.committedDate,
      commit: n.oid,
      commitUrl: link(n.oid),
      built,
      builtUrl: built ? link(built) : null,
      prs: pr ? [{ number: pr.number, title: pr.title, url: pr.url }] : [],
      title: pr?.title ?? n.messageHeadline ?? '',
    };
  });
  rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  // A build after a build from the same commit (changes in between do not matter) is one build in steps: the newest row keeps both pull requests.
  const out = [];
  let last = null;
  for (const row of rows) {
    if (row.kind === 'build' && last && sameCommit(last.built, row.built)) last.prs.push(...row.prs);
    else out.push(row);
    if (row.kind === 'build' && out.at(-1) === row) last = row;
  }
  return out;
}

const sameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

/**
 * What the page gets: { doc, branch, environments: [{ name, what, path, rows, more, error }], error }.
 * `doc` is the releases document as `readDocs` gives it, `history` the answer of `releasesQuery` (the `defaultBranchRef`), `error` a sentence when that question failed.
 */
export function releasesOf({ doc, repo, history = null, error = null }) {
  const branch = history?.name ?? doc.branch ?? 'HEAD';
  const environments = environmentsOf(doc.text).map((e, i) => {
    const part = history?.target?.[`e${i}`];
    return { ...e, rows: e.path && part ? rowsOf(part.nodes, repo) : [], more: Boolean(part?.pageInfo?.hasNextPage), error: null };
  });
  return { doc: { path: doc.path, url: doc.url, title: doc.title, text: doc.text }, branch, environments, error };
}

/** Only the environments with a path are asked about. The index in the answer is the index among all environments. */
export function askedEnvironments(text) {
  return environmentsOf(text).map((e, i) => ({ ...e, i })).filter((e) => e.path);
}

/** The documents question for the releases document, and what to make of its answer: the document, or null. */
export const releasesDocQuery = () => docsQuery([RELEASES_TAB]);
export const releasesDocOf = (repository, repo) => {
  const tab = readDocs(repository, repo, [RELEASES_TAB])[0];
  return tab ? { ...tab.docs[0], branch: repository?.defaultBranchRef?.name } : null;
};
