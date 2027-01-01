import { statusKind } from '../public/request.js';
import { plainText, shortOf } from './short.mjs';

// The documents of a project that get a tab of their own (ADR, Design system), read from the default branch.
// A kind of document is one line here and one in the table of public/tabs.js, which gives it its screen.
// A path ending in `.md` is one file; any other path is a folder.
export const DOC_TABS = [
  { id: 'adr', name: 'ADR', path: 'docs/adr/' },
  { id: 'design', name: 'Design system', path: 'docs/design/' },
  { id: 'security', name: 'Security', path: 'docs/security.md' },
];

/** Bigger than this, a document is only a title and a link. */
export const MAX_BYTES = 200_000;

const BLOB = 'oid byteSize isBinary isTruncated text';
const objectOf = (path) => `object(expression:${JSON.stringify(`HEAD:${path.replace(/\/$/, '')}`)}){... on Blob{${BLOB}} ... on Tree{entries{name path type object{... on Blob{${BLOB}}}}}}`;

/** One GraphQL question for every tab in the table, with `more` asked along in the same repository. */
export const tabPart = (t) => `${t.id}:${objectOf(t.path)}`;

export const docsQuery = (tabs = DOC_TABS, more = '') =>
  `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{name} ${tabs.map(tabPart).join(' ')} ${more}}}`;

/** The comparison with the baselines: no tab of its own, Security shows it (public/baselines-view.js). */
export const BASELINES = 'docs/security-baselines.md';
export const baselinesQuery = () => `baselines:${objectOf(BASELINES)}`;
const CONVENTIONS = 'docs/conventions.md';
/** docs/conventions.md, asked along with the tabs. It gets no tab: the board reads the project's agreements from it. */
export const CONVENTIONS_QUERY = `conventions:${objectOf(CONVENTIONS)}`;
/** The text of docs/conventions.md in the answer, null when there is no such file, or { unread: why } when it is there and can't be read. */
export function conventionsText(found) {
  if (!found?.oid) return null;
  if (found.text == null || found.isBinary || found.isTruncated || found.byteSize > MAX_BYTES) return { unread: `${CONVENTIONS} is too large, or is not text, to read.` };
  return found.text;
}

/** When the newest commit that touched docs/ was made, asked along with the documents: what changed since is dated by it (AB-154). */
export const DOCS_COMMIT_QUERY = 'docsRef:defaultBranchRef{target{... on Commit{history(first:1,path:"docs"){nodes{committedDate}}}}}';
export const docsCommitOf = (repository) => repository?.docsRef?.target?.history?.nodes?.[0]?.committedDate ?? null;

/** The first `# ` heading, otherwise the file's name. */
export const titleOf = (text, name) => text?.match(/^# +(.+?) *#*\s*$/m)?.[1].trim() || name;
const STATUS_LINE = /^[ \t]*[*_]*Status[*_]*[ \t]*:[*_]*[ \t]*(.+)$/im;
const linesOf = (text) => text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);

/** Where the status stands under a `## Status` heading: the index of the first line of text below it, or -1. */
function underHeading(lines) {
  let fence = false;
  let below = false;
  for (const [i, line] of lines.entries()) {
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) { fence = !fence; continue; }
    if (fence || (below && !t)) continue;
    if (below && /^[*_]*(Date|Datum)[*_]*[ \t]*:/i.test(t)) continue;
    if (below) return /^(#{1,6}\s|\||[-*_]{3,}$)/.test(t) ? -1 : i;
    below = /^##[ \t]+Status[ \t#]*$/i.test(line);
  }
  return -1;
}

/** The lines outside code blocks: what a reader sees as text. */
const outsideCode = (lines) => {
  let fence = false;
  return lines.filter((l) => (/^\s*(```|~~~)/.test(l) ? (fence = !fence, false) : !fence)).join('\n');
};
/** The index of the status under `## Status`, or -1 when there is none or the text has a `Status:` line. One in a comment or a code block does not count against the heading. */
const headingStatus = (lines) => (STATUS_LINE.test(outsideCode(lines)) ? -1 : underHeading(lines));

/** The `Status:` line, otherwise the first line under `## Status`, without the `*` or `_` around it. */
export function statusOf(text) {
  if (!text) return null;
  const lines = linesOf(text);
  const at = headingStatus(lines);
  const found = at < 0 ? text.match(STATUS_LINE)?.[1] : lines[at].trim().replace(/^([-*+>]|\d+[.)])\s+/, '');
  return found?.replace(/[*_]/g, '').trim() || null;
}

// What a status means is said in one place, for the mark here and for the buttons on the page.
export { statusKind };

const isDoc = (name) => /\.md$/i.test(name) && name.toLowerCase() !== 'readme.md';

const SUMMARY_MAX = 200;
/** A `Key: value` line of the kind a document has under its title (`Status: Accepted`, `Date: 2026-01-01`): a short key, and a value that is not a sentence (it does not end in `.`, `!` or `?`). */
const isMeta = (t) => {
  const m = t.match(/^[*_]*[A-Z][\w-]*(?: [\w-]+){0,2}[*_]*\s*:[*_]*(?:\s+(.*\S))?$/);
  return !!m && !/[.!?]$/.test(plainText(m[1] ?? ''));
};

/** The first paragraph of plain text after the title, without markup, cut at about 200 characters at a word. Headings, tables, lists, quotes, code, comments and `Key: value` lines at the start of a paragraph are skipped. */
export function summaryOf(text) {
  if (!text) return null;
  const lines = linesOf(text);
  // A status under its own heading is not the description. A `Status:` line is dropped further on, as a `Key: value` line.
  const status = headingStatus(lines);
  if (status >= 0) lines[status] = '';
  const title = lines.findIndex((l) => /^# +\S/.test(l));
  let fence = false;
  let para = [];
  // Metadata lines at the start of a paragraph are dropped; what is left is the paragraph.
  const done = () => { while (para.length && isMeta(para[0])) para.shift(); return para.length > 0; };
  for (const line of lines.slice(title + 1)) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; if (done()) break; para = []; continue; }
    const t = line.trim();
    const skip = fence || /^(#{1,6}\s|\||>|[-*+]\s|\d+[.)]\s|[-*_]{3,}$|={3,}$)/.test(t);
    if (!t || skip) { if (done()) break; para = []; continue; }
    para.push(t);
  }
  if (!done()) para = [];
  const out = plainText(para.join(' '));
  if (!out) return null;
  if (out.length <= SUMMARY_MAX) return out;
  const cut = out.slice(0, SUMMARY_MAX + 1);
  const at = cut.lastIndexOf(' ');
  return `${cut.slice(0, at > SUMMARY_MAX / 2 ? at : SUMMARY_MAX).replace(/[\s,;:.\-–—]+$/, '')}…`;
}

/** The groups a folder's README.md makes: each `## ` heading, in order, with the documents it links to (in a list or a table), in the order of the links. A document no heading links to goes into a last group without a name (`name: null`). No README, or no `## ` heading in it: null, one flat list. */
export function groupsOf(readme, names) {
  if (!readme) return null;
  const known = new Map(names.map((n) => [n.toLowerCase(), n]));
  const groups = [];
  const placed = new Set();
  let fence = false;
  let current = null;
  for (const line of readme.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const h = line.match(/^## +(.+?) *#*\s*$/);
    if (h) {
      current = { name: plainText(h[1]), docs: [] };
      groups.push(current);
      continue;
    }
    if (!current || !/^\s*([-*+]|\d+[.)])\s|^\s*\|/.test(line)) continue;
    for (const m of line.matchAll(/\]\(\s*<?([^)\s>]+)/g)) {
      let target = m[1].split(/[#?]/)[0];
      try { target = decodeURIComponent(target); } catch { /* keep as written */ }
      const name = known.get(target.replace(/^\.\//, '').toLowerCase());
      if (name && !placed.has(name)) { placed.add(name); current.docs.push(name); }
    }
  }
  if (!groups.length) return null;
  const rest = names.filter((n) => !placed.has(n));
  const out = groups.filter((g) => g.docs.length);
  if (rest.length) out.push({ name: null, docs: rest });
  return out;
}

function documentOf({ repo, branch, path, name, blob }) {
  const text = blob.text != null && !blob.isBinary && !blob.isTruncated && blob.byteSize <= MAX_BYTES ? blob.text : null;
  const status = statusOf(text);
  return { name, path, version: blob.oid, title: titleOf(text, name), status, statusKind: statusKind(status), summary: summaryOf(text), short: text === null ? null : shortOf(text), text, url: `https://github.com/${repo}/blob/${encodeURIComponent(branch)}/${path.split('/').map(encodeURIComponent).join('/')}` };
}

/** The tabs that have at least one document: [{ id, name, docs, groups, single }]. `single` is true for a tab that is one file: the page shows that document at once. `groups` is [{ name, docs: [file name] }], or null for one flat list. A folder or file that is not there gives nothing. */
export function readDocs(data, repo, tabs = DOC_TABS) {
  const branch = data?.defaultBranchRef?.name ?? 'HEAD';
  return tabs
    .map((tab) => {
      const found = data?.[tab.id];
      const files = !found ? [] : found.entries ? found.entries.filter((e) => e.type === 'blob' && e.object && isDoc(e.name)).map((e) => ({ path: e.path, name: e.name, blob: e.object })) : found.oid ? [{ path: tab.path, name: tab.path.split('/').pop(), blob: found }] : [];
      const docs = files.map((f) => documentOf({ repo, branch, ...f })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const readme = found?.entries?.find((e) => e.type === 'blob' && e.name.toLowerCase() === 'readme.md')?.object;
      const groups = groupsOf(readme?.text, docs.map((x) => x.name));
      return { id: tab.id, name: tab.name, docs, groups, single: tab.path.endsWith('.md') };
    })
    .filter((t) => t.docs.length);
}

/** docs/security-baselines.md as a document, or null when there is none. Its `text` is null when it is too large, or not text. */
export function readBaselines(data, repo) {
  const blob = data?.baselines;
  if (!blob) return null;
  return documentOf({ repo, branch: data.defaultBranchRef?.name ?? 'HEAD', path: BASELINES, name: 'security-baselines.md', blob: blob.oid ? blob : { byteSize: 0, text: null } });
}
