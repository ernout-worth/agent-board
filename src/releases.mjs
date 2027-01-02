// What was merged under the path of an environment, for the tab Releases. Pure functions: github.mjs asks GitHub, the page draws.
// The board sees when something was merged under a path, never whether it runs there.
import { keysInTitle } from './board.mjs';
import { docsQuery, readDocs, tabPart } from './docs.mjs';

export const RELEASES_TAB = { id: 'releases', name: 'Releases', path: 'docs/releases.md' };

/** How many commits per environment are read. */
export const HISTORY = 30;

/** How long a release takes at most, in minutes, when the project names no time. */
export const TAKES = 30;
const LONGEST = 720;

const unquote = (s) => s.replace(/^`+|`+$/g, '').trim();

/** What an environment can be said to be, with the line `- kind:`. */
const KINDS = ['production', 'test', 'sandbox'];

/** An address as people write it: bare, in backticks, between < and >, or as a link. */
const addressIn = (s) => unquote(s).replace(/^\[[^\]]*\]\((.*)\)$/, '$1').replace(/^<(.*)>$/, '$1').trim();

/** An indented `- reports: …` or `- takes: …` under an environment, as [name, value], or null for any other line. */
export function reportLine(line) {
  const m = String(line).replace(/`/g, '').match(/^\s+[-*+] +(reports|takes) *:(.*)$/i);
  return m ? [m[1].toLowerCase(), m[2].trim().toLowerCase()] : null;
}

/** The one value that lines of the same name give: none, or lines that differ, give null. */
const one = (values) => (new Set(values).size === 1 ? [...values][0] : null);

/**
 * What the values of those lines mean: { reports, takes, takesNamed }. Only `deployments` makes the board ask. `takes`
 * is whole minutes, 1 to 720; with anything else the board counts 30 and `takesNamed` is false.
 */
export function reportingOf(lines) {
  const values = (name) => lines.filter(([n]) => n === name).map(([, v]) => v);
  const minutes = Number(/^(\d{1,3}) +minutes?$/.exec(one(values('takes')) ?? '')?.[1]);
  const named = minutes >= 1 && minutes <= LONGEST;
  return { reports: one(values('reports')) === 'deployments', takes: named ? minutes : TAKES, takesNamed: named };
}

/** The addresses the settings of the project give, only on this computer: { <environment>: <address> }. One of those wins over the document's. */
export function withAddresses(rel, addresses) {
  if (!rel || !addresses || typeof addresses !== 'object') return rel;
  const own = (name) => (Object.hasOwn(addresses, name) && typeof addresses[name] === 'string' ? addresses[name].trim() : '');
  return { ...rel, environments: rel.environments.map((env) => (own(env.name) ? { ...env, address: own(env.name) } : env)) };
}

/**
 * The environments in the list under `## Environments` of the releases document: [{ name, what, path, kind, address?, live? }].
 * A line is `- `name`: what it is` (the name may be without backticks), with under it an indented `- path: `the path``.
 * `path` is null when the document names none. An indented `- address: <where it is>` gives `address`. `None.`, no list or no such heading gives no environment.
 *
 * An indented `- kind: production`, `test` or `sandbox` gives `kind`; it is null without that line, with another word or with lines that differ.
 * It is never filled in from the name.
 * `- live: yes` (AB-259) gives `live: true`: real users work with it. Any such line counts, also next to one that says
 * something else, as this only makes the board more careful. Without one there is no `live`. `kindOdd` is a `kind` line
 * that is there and gives no `kind`.
 * With the lines `- reports: deployments` or `- takes: 30 minutes` also `reports`, `takes` and `takesNamed` (AB-312).
 * Whoever uses it reads null the safe way, in both directions:
 * - for something the board advises about production, null is not production;
 * - for something that may happen without asking, null counts as production, so it doesn't happen.
 */
export const environmentsOf = (text) => itemsOf(text).filter((e) => !e.stray && !/^none\.?$/i.test(e.name)).map(environmentOf);

/**
 * The list items there that are no environment (a name of more words without a colon) but have a `path:` line. For a right
 * each of them counts as an environment whose kind isn't known.
 */
export const strayItemsOf = (text) => itemsOf(text).filter((e) => e.stray && e.paths.length).map((e) => ({ ...environmentOf(e), kind: null }));

/** One folder, written as it stands: no second line or folder on the line, no remark, `..`, `//`, `*` or link. */
const isFolder = (written) => written.replace(/^(\.?\/)+/, '').replace(/\/$/, '').split('/').every((part) => /^[\p{L}\p{M}\p{N}._@+~-]+$/u.test(part) && part !== '.' && part !== '..') || /^\.\/?$/.test(written);

function environmentOf({ name, what, path, kinds, kindSaid, lives, lines, paths, address }) {
  const [word, ...others] = kinds;
  // `odd`: what is written there can't be read as one folder. A right reads that as: it may be anything.
  const odd = paths.length > 1 || paths.some((p) => !isFolder(unquote(p)));
  // `reports`, `takes` and `takesNamed` only where the document says something about reporting.
  return { name, what, path, ...(address && { address }), ...([...lives].some((v) => liveValue(v) === 'yes') && { live: true }), kind: !others.length && KINDS.includes(word) ? word : null, ...(kindSaid && (others.length || !KINDS.includes(word)) && { kindOdd: true }), ...(odd && { odd }), ...(lines.length && reportingOf(lines)) };
}

/** A line without what marks it up: comments, backticks, quotes and stars. */
const bare = (line) => line.replace(/<!--.*?(-->|$)/g, '').replace(/[`*_"']/g, '');

/** What the value of a `live` line says: 'yes', 'no', or 'unclear' for anything else. */
const liveValue = (value) => {
  const said = bare(value).trim();
  if (/^yes(?![\p{L}\p{N}])/iu.test(said)) return 'yes';
  return /^(no|not yet)(?![\p{L}\p{N}])/iu.test(said) ? 'no' : 'unclear';
};

/**
 * What the `live` lines of the document say together (AB-259): 'yes', 'unclear' or null. Every one under `## Environments`
 * counts, whatever it stands under and however its list is written: a line that is missed would let more be merged. One
 * anywhere else, as under a heading written a little differently, is 'unclear'. An environment that is itself called
 * live is no such line.
 */
export function liveSaid(text) {
  let found = null;
  const lines = [...sectionLines(text, true, true)];
  for (const [i, { line, hidden, outside }] of lines.entries()) {
    const value = !hidden && bare(line).match(/^\s*(?:(?:[-+]|\d+[.)])\s*)?live\s*:(.*)$/i)?.[1];
    if (typeof value !== 'string' || namesLive(lines, i)) continue;
    const says = outside ? 'unclear' : liveValue(value);
    if (says === 'yes') return 'yes';
    if (says === 'unclear') found = 'unclear';
  }
  return found;
}

/** Whether line `i` starts an environment that is called live: a top item of that name with a `path` or `kind` under it. */
function namesLive(lines, i) {
  const top = lines[i].line.match(/^[-*+] +(.+)$/);
  if (!top || bare(namedItem(top[1])?.[1] ?? '').trim().toLowerCase() !== 'live') return false;
  for (const { line, hidden } of lines.slice(i + 1)) {
    if (/^\S/.test(line)) return false;
    if (!hidden && /^(path|kind)$/i.test(bare(line).match(SUB_LINE)?.[1] ?? '')) return true;
  }
  return false;
}

/** A top item of the list as an environment reads it, `[, name, what]`, or null. */
const namedItem = (rest) => rest.match(/^(`[^`]+`|[^:`]+?) *:(?: +(.*))?$/) ?? rest.match(/^(`[^`]+`|\S+)()$/);

/** What an indented line under an environment says about it. */
const SUB_LINE = /^\s*(?:(?:[-+]|\d+[.)])\s*)?(path|kind|live|reports|takes|address)\s*:/i;

/**
 * The first line under `## Environments` that is written as an item and that `environmentsOf` doesn't read as an
 * environment, or null (AB-259): a numbered item, one of more words without a colon, an indented one that stands under
 * none or has a `path` or `kind` of its own, and one under a smaller heading. Ordinary text, code, comments and the
 * lines under an environment are no such item.
 */
export function unreadItem(text) {
  let under = false;
  let holder = null;
  for (const { line, hidden, deeper } of sectionLines(text, true)) {
    if (hidden) continue;
    const shown = line.replace(/<!--.*?(-->|$)/g, '');
    const item = shown.match(/^(\s*)([-*+]|\d+[.)]) +(.+?)\s*$/);
    if (!item) continue;
    const [, indent, mark, rest] = item;
    const key = bare(shown).match(SUB_LINE)?.[1].toLowerCase();
    const ofItsOwn = key === 'path' || key === 'kind';
    if (deeper) {
      if (ofItsOwn) return line.trim();
    } else if (!indent) {
      if (/^none\.?$/i.test(rest)) continue;
      const named = namedItem(rest);
      if (/\d/.test(mark) || !named || !unquote(named[1])) return line.trim();
      under = true;
      holder = null;
    } else {
      if (!under) return line.trim();
      if (ofItsOwn && holder && indent.length > holder.indent) return holder.line;
      if (holder && indent.length <= holder.indent) holder = null;
      if (!key) holder = { line: line.trim(), indent: indent.length };
    }
  }
  return null;
}

/**
 * The lines under `## Environments` that are no code, each with whether it stands in a comment. With `all` also those under
 * a smaller heading inside it, with `deeper`: no environment is read there. With `elsewhere` also all other lines, with
 * `outside`.
 */
function* sectionLines(text, all = false, elsewhere = false) {
  let inside = false;
  let deeper = false;
  let fence = false;
  let comment = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    // A `kind` that is commented out says nothing.
    const hidden = comment;
    comment = line.lastIndexOf('<!--') > line.lastIndexOf('-->') || (comment && !line.includes('-->'));
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) {
      deeper = inside && heading[1].length > 2;
      if (!deeper) inside = heading[1].length === 2 && /^environments$/i.test(heading[2]);
      continue;
    }
    if (inside && (all || !deeper)) yield { line, hidden, deeper };
    else if (elsewhere) yield { line, hidden, outside: true };
  }
}

/** Every item of the list, with what its sub-lines say. */
function itemsOf(text) {
  const out = [];
  for (const { line, hidden } of sectionLines(text)) {
    const top = line.match(/^[-*+] +(.+)$/);
    if (top) {
      const m = namedItem(top[1]);
      const item = { name: m ? unquote(m[1]) : top[1], what: (m?.[2] ?? '').trim(), path: null, kinds: new Set(), kindSaid: false, lives: new Set(), lines: [], paths: [] };
      // A list item that is no environment keeps its sub-lines to itself: they are not those of the one before it.
      out.push(m && item.name ? item : { ...item, stray: true });
      continue;
    }
    const sub = line.match(/^\s+[-*+] +path *: *(.*?) *$/i);
    const last = out.at(-1);
    if (sub && last && unquote(sub[1])) last.paths.push(sub[1]);
    if (sub && last && last.path === null) last.path = unquote(sub[1]).replace(/^\/+/, '') || null;
    const kind = line.replace(/`/g, '').match(/^\s+[-*+] +kind *:(.*)$/i);
    if (kind && !hidden && last) last.kinds.add(kind[1].trim().toLowerCase());
    if (!hidden && last && /^\s+(?:(?:[-+]|\d+[.)])\s*)?kind\b[^:]*:/i.test(bare(line))) last.kindSaid = true;
    const live = line.replace(/`/g, '').match(/^\s+[-*+] +live *:(.*)$/i);
    if (live && !hidden && last) last.lives.add(live[1].trim().toLowerCase());
    const report = reportLine(line);
    if (report && !hidden && last) last.lines.push(report);
    const at = line.match(/^\s+[-*+] +address *: *(.*?) *$/i);
    const address = at && addressIn(at[1]);
    if (address && last && !last.address) last.address = address;
  }
  return out;
}

/** The one GraphQL question for the environments `askedEnvironments` gives (each with its `i`), with a part of its own for each: the commits that changed that path, with their merged pull request. Only a question, never a mutation. */
export function releasesQuery(envs) {
  return `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{name target{... on Commit{oid ${historyParts(envs)}}}}}}`;
}

/** What is asked of a commit for the environments with a path: the commits that changed it, as `e<index>`. */
export function historyParts(envs) {
  const part = (e) => `e${e.i}:history(path:${JSON.stringify(e.path)},first:${HISTORY}){pageInfo{hasNextPage} nodes{oid committedDate messageHeadline associatedPullRequests(first:5){nodes{number title url body state mergedAt mergeCommit{oid}}}}}`;
  return envs.map(part).join(' ');
}

/** The commit named by the line `Built from: <commit>` in the text of a pull request, or null. */
export const builtFrom = (body) => String(body ?? '').match(/^[ \t]*Built from:[ \t]*`?([0-9a-f]{7,40})`?[ \t]*$/im)?.[1].toLowerCase() ?? null;

/**
 * Whether the text of a pull request says it is a build, also where `builtFrom` can't read from which commit. Merging
 * holds such a pull request, so going back counts it too (AB-259).
 */
export const saysBuild = (body) => /^[ \t>*_-]*Built from\b[*_]*:/im.test(body ?? '');

/**
 * The rows of one environment, newest first, from the commits that changed its path (newest first, as GitHub gives them).
 * A commit whose merged pull request says `Built from: <commit>` is a build, any other is a change; a commit without a pull request is a change with its own time.
 * Two builds from the same commit are one build in steps, shown at the time of the last. Row: { kind, at, commit, built, prs: [{ number, title, url }], title, buildMergedAt? }.
 */
export function rowsOf(nodes, repo) {
  const link = (sha) => `https://github.com/${repo}/commit/${sha}`;
  const rows = (nodes ?? []).map((n) => {
    const pr = (n.associatedPullRequests?.nodes ?? []).find((p) => p.mergedAt && p.mergeCommit?.oid === n.oid);
    const built = pr ? builtFrom(pr.body) : null;
    // Merged with a merge commit or a rebase, a build's commits are no builds themselves, and a build line may name no commit.
    // When it was merged still counts (AB-259).
    const along = built ? null : pr ? saysBuild(pr.body) && pr : (n.associatedPullRequests?.nodes ?? []).find((p) => p.mergedAt && saysBuild(p.body));
    return {
      kind: built ? 'build' : 'change',
      at: pr?.mergedAt ?? n.committedDate,
      commit: n.oid,
      commitUrl: link(n.oid),
      built,
      builtUrl: built ? link(built) : null,
      ...(along && { buildMergedAt: along.mergedAt }),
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
 * What the page gets: { doc, branch, head, environments: [{ name, what, path, rows, more, error }], error }.
 * `doc` is the releases document as `readDocs` gives it, `history` the answer of `releasesQuery` (the `defaultBranchRef`), `error` a sentence when that question failed.
 */
export function releasesOf({ doc, repo, history = null, error = null }) {
  const branch = history?.name ?? doc.branch ?? 'HEAD';
  const environments = environmentsOf(doc.text).map((e, i) => {
    const part = history?.target?.[`e${i}`];
    // `top`: the newest commit under the path as git has it, null for a path without one; not there when it wasn't read.
    return { ...e, ...(e.path && part && { top: part.nodes?.[0]?.oid ?? null }), rows: e.path && part ? rowsOf(part.nodes, repo) : [], more: Boolean(part?.pageInfo?.hasNextPage), error: null };
  });
  const unreadable = strayItemsOf(doc.text);
  return { doc: { path: doc.path, url: doc.url, title: doc.title, text: doc.text }, branch, head: history?.target?.oid ?? null, environments, ...(unreadable.length && { unreadable }), error };
}

/** Only the environments with a path are asked about. The index in the answer is the index among all environments. */
export function askedEnvironments(text) {
  return environmentsOf(text).map((e, i) => ({ ...e, i })).filter((e) => e.path);
}

/** The documents question for the releases document, and what to make of its answer: the document, or null. */
export const releasesDocQuery = () => docsQuery([RELEASES_TAB]);
/** The document as a part of another question about the repository. */
export const releasesDocPart = () => tabPart(RELEASES_TAB);
export const releasesDocOf = (repository, repo) => {
  const tab = readDocs(repository, repo, [RELEASES_TAB])[0];
  return tab ? { ...tab.docs[0], branch: repository?.defaultBranchRef?.name } : null;
};

/* ---------- which tickets went with a build ---------- */

/** How many commits of one compare are read. Past that the tab says "and more". */
export const COMPARE_MAX = 1000;

export const pairKey = (a, b) => `${String(a).toLowerCase()}...${String(b).toLowerCase()}`;

/**
 * The pairs of commits that GitHub still has to compare, as [from, to]: each build with the build before it in the same environment, the newest build with the head of the default branch,
 * and, for a build that is `behind` its predecessor, the other way round (what is no longer in it). `got` holds the answers so far, by pair: { status, shas, total } or null for a pair that could not be read.
 */
export function comparesNeeded(rel, got = new Map()) {
  const need = new Map();
  const want = (a, b) => {
    if (!got.has(pairKey(a, b))) need.set(pairKey(a, b), [a, b]);
  };
  for (const env of rel?.environments ?? []) {
    const builds = env.rows.filter((r) => r.kind === 'build');
    builds.forEach((row, i) => {
      const before = builds[i + 1];
      if (!before) return;
      want(before.built, row.built);
      if (got.get(pairKey(before.built, row.built))?.status === 'behind') want(row.built, before.built);
    });
    if (builds[0] && rel.head) want(builds[0].built, rel.head);
  }
  return [...need.values()];
}

/**
 * The releases with the answers of the compares on them: a build row gets `versus` ({ base, result, back }, or null for the first build the board sees), an environment with a build gets `pending` ({ base, head, result }).
 * `result` is null when GitHub could not be asked; `more` says there are more commits than were read.
 */
export function attachCompares(rel, got) {
  if (!rel) return rel;
  const result = (a, b) => {
    const r = got.get(pairKey(a, b));
    return r ? { status: r.status, shas: r.shas, more: r.total > r.shas.length } : null;
  };
  return {
    ...rel,
    environments: rel.environments.map((env) => {
      const builds = env.rows.filter((r) => r.kind === 'build');
      const rows = env.rows.map((row) => {
        if (row.kind !== 'build') return row;
        const before = builds[builds.indexOf(row) + 1];
        if (!before) return { ...row, versus: null };
        const main = result(before.built, row.built);
        return { ...row, versus: { base: before.built, result: main, back: main?.status === 'behind' ? result(row.built, before.built) : null } };
      });
      return { ...env, rows, pending: builds[0] && rel.head ? { base: builds[0].built, head: rel.head, result: result(builds[0].built, rel.head) } : null };
    }),
  };
}

/** The lines under `## Click through` in the text of a ticket, up to the next heading, or null when there are none. */
export function clickThrough(text) {
  let inside = false;
  let fence = false;
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence) {
      const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
      if (heading) {
        if (inside) break;
        inside = heading[1].length === 2 && /^click through$/i.test(heading[2]);
        continue;
      }
    }
    if (inside) out.push(line);
  }
  return out.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim() || null;
}

const byNumber = (a, b) => a.number - b.number;

/** The tickets of a merged pull request: the issues it closes, or else the keys at the start of its title. */
export function ticketFinder(cards) {
  const cardOf = new Map(cards.filter((c) => c.number != null).map((c) => [c.number, c]));
  const cardOfKey = new Map(cards.filter((c) => c.number != null && c.key).map((c) => [c.key.toUpperCase(), c]));
  return (pr) => {
    const closed = (pr.closes ?? []).filter((n) => cardOf.has(n));
    if (closed.length) return closed.map((n) => cardOf.get(n));
    const start = /^[A-Z][A-Z0-9]*-\d+[^·:]*(?=[·:])/.exec(pr.title)?.[0] ?? '';
    return [...keysInTitle(start)].map((k) => cardOfKey.get(k.toUpperCase())).filter(Boolean);
  };
}

/**
 * The releases for the page: every build and change with its tickets (a build: `counts` { prs, tickets, lines, commits }, the tickets under their epic with and without lines, the pull requests without a ticket), and per environment what is merged and in no build.
 * `cards` and `epics` are the board's, `prs` all pull requests of the repository (with `closes`, `mergeCommit` and `body`).
 * A pull request went with a build when its merge commit is among the commits of the compare; its ticket is the issue it closes, as on the board. A pull request with `Built from:` is no ticket's work.
 * Nothing in `rel` is changed. The commits themselves are dropped: the page gets counts and tickets.
 */
export function withTickets(rel, { cards, epics, prs }) {
  if (!rel) return rel;
  const prOfCommit = new Map(prs.filter((p) => p.state === 'MERGED' && p.mergeCommit?.oid).map((p) => [p.mergeCommit.oid, p]));
  const prOfNumber = new Map(prs.map((p) => [p.number, p]));
  const ticketsOfPr = ticketFinder(cards);
  const epicOf = (card) => epics.find((e) => e.number === card.epic);
  const groups = (tickets) => {
    const out = new Map();
    for (const t of [...tickets].sort(byNumber)) {
      const e = epicOf(t.card);
      const id = e?.number ?? null;
      if (!out.has(id)) out.set(id, { epic: e ? { number: e.number, key: e.key, name: e.name } : null, tickets: [] });
      out.get(id).tickets.push(t);
    }
    const order = new Map(epics.map((e, i) => [e.number, i]));
    return [...out.values()].sort((a, b) => (a.epic ? order.get(a.epic.number) : Infinity) - (b.epic ? order.get(b.epic.number) : Infinity));
  };
  const show = (t, lines) => ({ number: t.number, id: t.card.id, key: t.card.key, name: t.card.name, lines: lines ? clickThrough(t.card.body) : null, also: t.also, ...(t.card.parts && { parts: t.card.parts }) });
  const showGroups = (list, lines = true) => groups(list).map((g) => ({ epic: g.epic, tickets: g.tickets.map((t) => show(t, lines)) }));
  const loose = (pr) => ({ number: pr.number, title: pr.title, url: pr.url });

  return {
    ...rel,
    environments: rel.environments.map((env) => {
      // The pull requests whose merge commit is one of the rows under the path: their ticket also changed something there.
      const changed = new Set(env.rows.filter((r) => r.kind === 'change').flatMap((r) => r.prs.map((p) => p.number)));
      /** The pull requests among `shas`: their tickets, the pull requests without one, and the commits without a pull request. */
      const collect = (shas) => {
        const tickets = new Map();
        const noTicket = [];
        let without = 0;
        let count = 0;
        for (const sha of shas) {
          const pr = prOfCommit.get(sha);
          if (!pr) without++;
          else if (!builtFrom(pr.body)) {
            count++;
            const found = ticketsOfPr(pr);
            if (!found.length) noTicket.push(loose(pr));
            for (const card of found) {
              const t = tickets.get(card.number) ?? { number: card.number, card, also: false };
              t.also ||= changed.has(pr.number);
              tickets.set(card.number, t);
            }
          }
        }
        return { count, all: [...tickets.values()], noTicket, without };
      };
      /** What the page shows of a build, or of what is merged and in no build. */
      const report = (shas) => {
        const { count, all, noTicket, without } = collect(shas);
        const withLines = all.filter((t) => clickThrough(t.card.body));
        return {
          counts: { prs: count, tickets: all.length, lines: withLines.length, commits: without },
          withLines: showGroups(withLines),
          withoutLines: showGroups(all.filter((t) => !withLines.includes(t))),
          noTicket,
        };
      };
      const lost = (back) => {
        if (!back) return null;
        const { count, all, noTicket } = collect(back.shas);
        return { prs: count, groups: showGroups(all, false), noTicket, more: back.more };
      };
      const rows = env.rows.map((row) => {
        if (row.kind === 'build') {
          const { versus, ...rest } = row;
          const r = versus?.result;
          if (!versus) return { ...rest, first: true };
          if (!r) return { ...rest, failed: true };
          return {
            ...rest,
            status: r.status,
            more: r.more,
            ...report(r.shas),
            // Rolled back: what was in the build before and is no longer.
            lost: r.status === 'behind' ? lost(versus.back) : undefined,
          };
        }
        const found = row.prs.flatMap((p) => ticketsOfPr(prOfNumber.get(p.number) ?? { ...p, closes: [] }));
        const tickets = [...new Map(found.map((c) => [c.number, c])).values()];
        return { ...row, tickets: showGroups(tickets.map((card) => ({ number: card.number, card, also: false }))).flatMap((g) => g.tickets), noTicket: row.prs.length && !tickets.length ? row.prs.map((p) => ({ number: p.number, title: p.title, url: p.url })) : [] };
      });
      const { pending, ...rest } = env;
      return {
        ...rest,
        rows,
        pending: pending ? (pending.result ? { ...report(pending.result.shas), base: pending.base, more: pending.result.more } : { failed: true, base: pending.base }) : null,
      };
    }),
  };
}
