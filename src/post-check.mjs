// The check on the text of a ticket before it goes to GitHub (AB-72). The repository can be public, so a text that names
// another project of the board, holds a path on this computer, an image, an e-mail address, a secret or an @name does not go. Pure: the text,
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

/** What may stand between two words of a name: any space and the usual joiners, and a few signs of any other kind. */
const BETWEEN = String.raw`[\s._+-]*(?:[^\p{L}\p{N}\s._+-]{1,3}[\s._+-]*){0,3}`;

/** A name as it can be written: any capitals, its words apart, together or joined by signs, also over two lines. */
function nameRe(name) {
  const words = plain(name).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // Without a letter or digit there are no words: then the name itself.
  if (!words.length) return plain(name).trim() ? new RegExp(escape(plain(name).trim()), 'giu') : null;
  const body = words.map(escape).join(BETWEEN);
  // Two words or more are a name also inside a longer word; one word, or a few letters as in "R&D", must stand on its own.
  return new RegExp(words.length > 1 && words.join('').length > 3 ? body : `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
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

/** Where a key stands: one of these prefixes, a dash or "_" and digits, with no letter or digit against it. */
const keyRanges = (prefixes, text) => prefixes.flatMap((prefix) => ranges(new RegExp(`(?<![\\p{L}\\p{N}])${escape(prefix)}[-_]\\d+(?![\\p{L}\\p{N}])`, 'giu'), text));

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
  // Temporary folders, and the name of such a folder that holds the user name. "/api/private/" is an address of an app.
  /(?<![\p{L}\p{N}.])\/(?:private|tmp)\//u,
  /\/var\/folders\//,
  /(?<![\p{L}\p{N}])-Users-[^\s/-]+-/u,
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

/** The well-known forms of a token or a key. */
const SECRETS = [
  // GitHub, GitLab and npm.
  /gh[pousr]_[a-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{20,}|npm_[a-z0-9]{30,}/i,
  // Cloud services: Amazon, Google, Azure.
  /(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[\w-]{30,}|ya29\.[\w-]{20,}|AccountKey=[A-Za-z0-9+/=]{30,}/,
  // Slack, Stripe and the makers of language models.
  /xox[abposr]-[a-z0-9-]{10,}|hooks\.slack\.com\/services\/\w+\/|(?<![a-z0-9])(?:sk|rk)(?:_live_|_test_|-ant-|-proj-|-)[\w-]{20,}/i,
  // A signed token (JWT).
  /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/,
  /-----BEGIN[A-Z ]*PRIVATE KEY/,
  /\bBearer\s+[a-z0-9._~+/=-]{20,}/i,
  // A password in an address. "<password>" and "$PASSWORD" only stand for one.
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:(?![<$*{])[^\s/@]+@/i,
];

/** Does this text hold a well-known form of a key, a token or a password? Only yes or no, so nobody repeats it (AB-348). */
export function looksSecret(text) {
  const seen = plain(text);
  return [String(text), seen, unmarked(seen)].some((t) => SECRETS.some((re) => re.test(t)));
}

/** The lines without the fenced blocks. A block in a list, in a quote or set in also ends where that one does. */
function withoutFences(lines) {
  let open = null; // { fence, inside: what each further line starts with }
  return lines.map((line) => {
    if (open && (open.inside.test(line) || line === '')) {
      const end = line.replace(/^[ \t>]*/, '').trimEnd();
      if (end.startsWith(open.fence) && !end.replaceAll(open.fence[0], '')) open = null;
      return '';
    }
    open = null;
    const start = /^([ \t>]*)((?:[-*+]|\d+[.)])[ \t]+)?(`{3,}(?=[^`]*$)|~{3,})/.exec(line);
    if (!start) return line;
    // Set in by four or more, GitHub may read it as code by indent, which ends at the first line that is not set in.
    open = { fence: start[3], inside: start[2] ? /^\s/ : start[1].includes('>') ? /^[ \t]*>/ : new RegExp(`^${start[1]}`) };
    return '';
  });
}

/** The text without what GitHub shows as code; the lines keep their numbers. */
function withoutCode(lines) {
  const blank = (was) => was.replace(/[^\n]/g, '');
  return withoutFences(lines).join('\n')
    // A span between runs of backticks of the same length, not over an empty line.
    .replace(/(?<![\\`])(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g, blank)
    .replace(/<(code|pre)\b[^>]*>[\s\S]*?<\/\1>/gi, blank);
}

/** GitHub warns whoever has the login after an "@". In an e-mail address or a web address it is none. */
const MENTION = /(?<![\p{L}\p{N}/])@[a-z0-9]/iu;

/** Each reason to refuse gives its lines, or none. A further reason is one more entry. */
export const REASONS = [
  ({ lines }) => (FIRST_LINE.test(lines[0]) ? [] : ['The first line is not “# <KEY> · <name>”.']),
  ({ lines }) => (clickThrough(lines.join('\n')) ? [] : ['There is no “## Click through” with lines under it.']),
  otherProjects,
  ({ text }) => sayAt(text, first(text, ...PATHS), 'a path on this computer'),
  ({ text }) => sayAt(text, first(text, ...IMAGES), 'an image'),
  ({ text }) => sayAt(text, first(text, EMAIL), 'an e-mail address'),
  ({ text }) => {
    for (const seen of [text, unmarked(text)]) {
      const at = first(seen, ...SECRETS);
      if (at !== Infinity) return sayAt(seen, at, 'something that looks like a secret');
    }
    return [];
  },
  ({ lines }) => {
    const seen = plain(withoutCode(lines));
    const at = first(seen, MENTION);
    return at === Infinity ? [] : [`It has an @name outside code (line ${lineOf(seen, at)}): GitHub warns whoever has that login. Leave out the “@” or put it in code.`];
  },
];

const isProject = (p) => Boolean(p) && typeof p.id === 'string' && p.id !== '' && [p.name, p.code, p.repo, p.dir].every((v) => v === undefined || v === null || typeof v === 'string') && (p.mayMention ?? []) instanceof Array;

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
