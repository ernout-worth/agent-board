import { isWithdrawn } from '../public/request.js';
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
const MAX_BYTES = 200_000;

const BLOB = 'oid byteSize isBinary isTruncated text';
const objectOf = (path) => `object(expression:${JSON.stringify(`HEAD:${path.replace(/\/$/, '')}`)}){... on Blob{${BLOB}} ... on Tree{entries{name path type object{... on Blob{${BLOB}}}}}}`;

/** One GraphQL question for every tab in the table, with `more` asked along in the same repository. */
export const docsQuery = (tabs = DOC_TABS, more = '') =>
  `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{name} ${tabs.map((t) => `${t.id}:${objectOf(t.path)}`).join(' ')} ${more}}}`;

/** The comparison with the baselines: no tab of its own, Security shows it (public/baselines-view.js). */
const BASELINES = 'docs/security-baselines.md';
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

/** The first `# ` heading, otherwise the file's name. */
export const titleOf = (text, name) => text?.match(/^# +(.+?) *#*\s*$/m)?.[1].trim() || name;
/** The `Status:` line, without the `*` or `_` around it. */
export const statusOf = (text) => text?.match(/^[ \t]*[*_]*Status[*_]*[ \t]*:[*_]*[ \t]*(.+)$/im)?.[1].replace(/[*_]/g, '').trim() || null;

// How a status starts when the document holds: "accepted", "decided" or "in force", in English or Dutch.
const HOLDS = /^(accepted|decided|in force|geaccepteerd|aanvaard|aangenomen|besloten|vastgesteld|van kracht|geldig)\b/i;
const DENIED = /\b(not|against|niet)\b/i;
/** 'withdrawn', 'holds', or null: a status the board does not know (or none), one that says both, and one with "not" or "against" in it. Then the card shows the words of the file. */
export function statusKind(status) {
  const holds = HOLDS.test(status ?? '');
  if (DENIED.test(status ?? '') || (holds && isWithdrawn(status))) return null;
  return isWithdrawn(status) ? 'withdrawn' : holds ? 'holds' : null;
}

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
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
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
