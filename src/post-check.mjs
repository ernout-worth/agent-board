// The check on the text of a ticket before it goes to GitHub (AB-72). The repository can be public, so a text that names
// another project of the board, holds a path on this computer, an image or an e-mail address does not go. Pure: the text,
// the project and the projects of config.json are given. A line says what kind was found and never repeats the text.
import { clickThrough } from './releases.mjs';

const FIRST_LINE = /^# +([A-Z][A-Z0-9]*-\d+) +· +(\S.*?)\s*$/;

/** Signs that are not seen but break a word in two: soft hyphen, zero width signs, direction marks. */
const UNSEEN = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", sol: '/', bsol: '\\', period: '.', lowbar: '_', hyphen: '-', commat: '@', nbsp: ' ', tilde: '~', colon: ':', num: '#', excl: '!', lpar: '(', rpar: ')', lbrack: '[', rbrack: ']', plus: '+' };

// A line break written as a number becomes a space, so that the lines keep their numbers.
const fromCode = (n, was) => (n === 10 || n === 13 ? ' ' : n <= 0x10ffff ? String.fromCodePoint(n) : was);

/** The text as a reader sees it: as GitHub shows entities, links and escapes, without accents and unseen signs. */
function plain(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (was, hex) => fromCode(parseInt(hex, 16), was))
    .replace(/&#(\d+);/g, (was, n) => fromCode(Number(n), was))
    .replace(/&([a-z]+);/gi, (was, name) => ENTITIES[name.toLowerCase()] ?? was)
    .replace(/(?:%[0-9a-f]{2})+/gi, (was) => {
      try {
        // A line break stays a percent sign, so that the lines keep their numbers.
        return decodeURIComponent(was).replace(/[\r\n]/g, ' ');
      } catch {
        return was;
      }
    })
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(UNSEEN, '')
    .replace(DASHES, '-')
    .replace(/\\(?=[!-/:-@[-`{-~])(?!\\)/g, '');
}

/** The same without the signs of markup, which can stand in the middle of a word: "Le**mon**". */
const unmarked = (text) => text.replace(/<!--[\s\S]*?-->/g, (was) => was.replace(/[^\n]/g, '')).replace(/<\/?[a-z][^<>\n]*>/gi, '').replace(/[*`]|~~/g, '');

const lineOf = (text, at) => text.slice(0, at).split('\n').length;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as it can be written: any capitals, its words apart, together or joined by a sign, also over two lines. */
function nameRe(name) {
  const words = plain(name).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return null;
  const body = words.map(escape).join('[\\s._+-]*');
  // Two words or more are a name also inside a longer word; one word must stand on its own.
  return new RegExp(words.length > 1 ? body : `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
}

const ranges = (re, text) => (re ? [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length]) : []);

const bareRepo = (project) => project.repo?.split('/')[1];

/** What names a project, each with the words the board says about it. */
function termsOf(project) {
  const [owner, repo] = project.repo?.split('/') ?? [];
  return [
    { kind: 'its repository', re: repo ? new RegExp(`(?<![\\p{L}\\p{N}-])${escape(owner)}\\s*[/:]\\s*${escape(repo)}(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}-])${escape(owner)}/${escape(repo)}\\.git`, 'giu') : null },
    { kind: 'its name', word: project.name, re: project.name ? nameRe(project.name) : null },
    { kind: 'its id', word: project.id, re: nameRe(project.id) },
    { kind: 'the name of its repository', word: repo, re: repo ? nameRe(repo) : null },
    { kind: 'its code', re: project.code ? nameRe(project.code) : null },
    { kind: 'its folder', re: project.dir ? new RegExp(escape(plain(project.dir).replace(/[\\/]+$/, '')).replace(/\\\\|\//g, '[\\\\/]+'), 'giu') : null },
  ];
}

/** What the keys of a project start with, in small letters: its code, and the prefixes in `keys` when it has them. */
const prefixesOf = (project) => [project.code, ...(Array.isArray(project.keys) ? project.keys : [])].filter((k) => typeof k === 'string' && k).map((k) => k.toLowerCase());

/** Where a key stands: a word of its own that is one of these prefixes, a dash and digits. */
const keyRanges = (prefixes, text) => prefixes.flatMap((prefix) => ranges(new RegExp(`(?<![\\p{L}\\p{N}])${escape(prefix)}-\\d+`, 'giu'), text));

const KEY = 'key';

/** The lines that say another project is named. `mayMention` of the project: ordinary words that it may use all the same. */
function otherProjects({ text, project, projects }) {
  const allowed = new Set((project.mayMention ?? []).map((w) => plain(w).toLowerCase()));
  const found = new Map(); // kind -> first line
  const ownPrefixes = prefixesOf(project);
  for (const seen of [text, unmarked(text)]) {
    // What belongs to this project: a name of another inside it is not that other project.
    const own = termsOf(project).flatMap((t) => ranges(t.re, seen));
    const note = (kind, [from, to]) => {
      if (own.some(([a, b]) => a <= from && to <= b)) return;
      const line = lineOf(seen, from);
      if (!found.has(kind) || line < found.get(kind)) found.set(kind, line);
    };
    for (const other of projects.filter((p) => p.id !== project.id)) {
      for (const term of termsOf(other)) {
        if (term.word && allowed.has(plain(term.word).toLowerCase())) continue;
        for (const range of ranges(term.re, seen)) note(term.kind, range);
      }
      // A prefix this project uses itself is its own, whoever else uses it.
      for (const range of keyRanges(prefixesOf(other).filter((p) => !ownPrefixes.includes(p)), seen)) note(KEY, range);
    }
  }
  return [...found].map(([kind, line]) => (kind === KEY ? `It has a key of another project (line ${line}).` : `It names another project of the board: ${kind} (line ${line}).`));
}

const first = (text, ...res) => Math.min(...res.map((re) => re.exec(text)?.index ?? Infinity));
const sayAt = (text, at, words) => (at === Infinity ? [] : [`It has ${words} (line ${lineOf(text, at)}).`]);

const PATHS = [
  /\/Users(?![\p{L}\p{N}])[\\/]?/u,
  /\\Users\\/i,
  /(?<![\p{L}\p{N}~])~[\p{L}\p{N}._-]*[\\/]/u,
  /(?<![\p{L}\p{N}])[a-z]:(?:\\|\/(?!\/))/iu,
  /(?<![\p{L}\p{N}_.-])data[\\/]/iu,
  // In small letters "/users/" is often an address of an app, so only with a folder a computer has.
  /\/users\/[^/\s]+\/(?:desktop|documents|downloads|library)(?![\p{L}\p{N}])/iu,
  /\/home\/[^/\s]+\//,
  /\/Volumes\//,
  /\bfile:/i,
  /\$\{?HOME\b|%(?:USERPROFILE|HOMEPATH|APPDATA|LOCALAPPDATA)%/i,
];

const IMAGES = [
  // `![a, b].includes(x)` is code; a picture is not followed by a full stop.
  /!\[[^\]]*\](?!\s*\.)/,
  /<\s*(?:img|image|picture|svg|video|source)\b/i,
  /data:image\//i,
  /(?:\]\(\s*<?|\]:\s*<?|\bhttps?:\/\/|\b(?:src|href)\s*=\s*["']?)[^\s)"'>]*\.(?:png|jpe?g|gif|webp|avif|heic|bmp|tiff?|svg)(?![\p{L}\p{N}])/iu,
  /\]\(\s*<[^>\n]*\.(?:png|jpe?g|gif|webp|avif|heic|bmp|tiff?|svg)>/i,
  /github\.com\/user-attachments\/|user-images\.githubusercontent\.com/i,
];

const AT = String.raw`(?:\s*@\s*|\s*[[({<]\s*at\s*[\])}>]\s*)`;
const DOT = String.raw`(?:\.\n?|\s*[[({]\s*dot\s*[\])}]\s*)`;
// The address git uses for every repository is nobody's.
const EMAIL = new RegExp(String.raw`(?!git@github\.com)(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+${AT}(?:[\p{L}\p{N}-]+${DOT})+\p{L}{2,}`, 'iu');

/** Each reason to refuse gives its lines, or none. A further reason is one more entry. */
export const REASONS = [
  ({ lines }) => (FIRST_LINE.test(lines[0]) ? [] : ['The first line is not “# <KEY> · <name>”.']),
  ({ lines }) => (clickThrough(lines.join('\n')) ? [] : ['There is no “## Click through” with lines under it.']),
  otherProjects,
  ({ text }) => sayAt(text, first(text, ...PATHS), 'a path on this computer'),
  ({ text }) => sayAt(text, first(text, ...IMAGES), 'an image'),
  ({ text }) => sayAt(text, first(text, EMAIL), 'an e-mail address'),
];

const isProject = (p) => Boolean(p) && typeof p.id === 'string' && p.id !== '' && [p.name, p.code, p.repo, p.dir].every((v) => v === undefined || v === null || typeof v === 'string');

/**
 * Checks the text of one ticket for `project`, one of `projects`. Gives { refused, title, body }: `refused` has one line
 * per reason. Only a text that passes is given back apart, as the title and the body for GitHub; otherwise both are null.
 */
export function checkTicketText(text, project, projects) {
  const no = (line) => ({ refused: [line], title: null, body: null });
  // Without the whole list there is no telling what another project is called.
  if (!Array.isArray(projects) || !projects.every(isProject) || !projects.some((p) => p.id === project?.id)) {
    return no('The list of projects can’t be read, so the text can’t be checked.');
  }
  if (typeof text !== 'string' || !text.trim()) return no('There is no text.');
  const raw = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const own = projects.find((p) => p.id === project.id);
  const context = { lines: raw.split('\n'), text: plain(raw), project: own, projects };
  const refused = REASONS.flatMap((reason) => reason(context));
  if (refused.length) return { refused, title: null, body: null };
  const [, key, name] = FIRST_LINE.exec(context.lines[0]);
  return { refused, title: `${key} · ${name}`, body: context.lines.slice(1).join('\n').trim() };
}
