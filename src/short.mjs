// The short version at the top of a decision or design rule: the section `## In short`, and the mark under it that says
// which details it was checked against. The mark is worked out here, on this computer, from the file without that section.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { linesOf, sectionOf, withoutShort } from '../public/short-text.js';

/** The most sentences a short version has: the rule, and two on what it means. */
export const MAX_SENTENCES = 3;

const CHECKED = /^[ \t]*[*_]*Short text checked[*_]*[ \t]*:/i;
// The day, the fingerprint of the details and that of the short text itself.
const STAMP = /(\d{4}-\d{2}-\d{2})[ \t]*·[ \t]*([0-9a-f]+)[ \t]*·[ \t]*([0-9a-f]+)/;

// Markup comes out; the inside of backticks stays as written, `_` and `*` go only as emphasis around words, and only something that looks like an HTML tag goes.
export const plainText = (s) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .split(/(`+[^`]*`+)/)
    .map((part, i) => (i % 2 ? part.replace(/^`+|`+$/g, '') : part
      .replace(/<\/?[a-zA-Z][^>]*>/g, '')
      .replace(/(\*{1,3})(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .replace(/(^|[^\w])(_{1,3})(?=\S)(.+?)(?<=\S)\2(?![\w])/g, '$1$3')
      .replace(/~~/g, '')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

const fingerprint = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** A short fingerprint of the file without the section. White space and line ends do not count. */
export const markOf = (text) => fingerprint(withoutShort(text).replace(/\s+/g, ' ').trim());

// A sentence ends at a full stop, a question or an exclamation mark, unless the next word starts with a small letter ("i.p.v. een").
const END = /(?<=[.!?]["'”’)]?)\s+(?!["'“‘(]?\p{Ll})/u;
/** A full stop before a number after these does not end a sentence either. */
const NUMBERED = /\b(max|min|nr|ca)\.(?=\s*\d)/gi;
/** Nor does one after these, whatever follows. */
const SHORTENED = /\b(e\.g|i\.e|etc|vs|bijv|o\.a|d\.w\.z)\./gi;
export const sentencesOf = (text) =>
  text
    .replace(SHORTENED, (word) => word.replaceAll('.', '\u0000'))
    .replace(NUMBERED, (word) => word.replaceAll('.', '\u0000'))
    .split(END)
    .map((s) => s.replaceAll('\u0000', '.').trim())
    .filter(Boolean);

function read(text) {
  const lines = linesOf(text);
  const at = sectionOf(lines);
  if (!at) return null;
  const body = lines.slice(at.start + 1, at.end);
  // What the card shows: without the line of the mark, comments and markup.
  const shown = plainText(body.filter((l) => !CHECKED.test(l)).join(' ').replace(/<!--[\s\S]*?-->/g, ''));
  return { lines, at, shown, sentences: sentencesOf(shown), stamp: STAMP.exec(body.find((l) => CHECKED.test(l)) ?? '') };
}

/**
 * `state`: 'none' (no section, or an empty one), 'step' (this short text was checked against these details) or 'check' (one of the two changed since, or it was never checked).
 * With a section: `rule` is the first sentence, `meaning` the rest, `checked` the day it was checked, or null. `edited`: only the short text changed since.
 */
export function shortOf(text) {
  const found = read(text);
  if (!found?.sentences.length) return { state: 'none' };
  const [rule, ...rest] = found.sentences;
  const [, checked = null, details, short] = found.stamp ?? [];
  const same = details === markOf(text);
  const edited = same && short !== fingerprint(found.shown);
  return { state: same && !edited ? 'step' : 'check', rule, meaning: rest.join(' '), checked, ...(edited && { edited }) };
}

/** The text with the line `Short text checked: <date> · <mark of the details> · <mark of the short text>` under the short version, over an old one. Refuses a short version that is not there or too long. */
export function markedText(text, date) {
  const found = read(text);
  if (!found) throw new Error('There is no section "## In short" in this file.');
  if (!found.sentences.length) throw new Error('The section "## In short" has no text.');
  if (found.sentences.length > MAX_SENTENCES) throw new Error(`The short version has ${found.sentences.length} sentences. Use at most ${MAX_SENTENCES}: the rule, and two on what it means.`);
  const { lines, at } = found;
  const body = lines.slice(at.start + 1, at.end).filter((l) => !CHECKED.test(l));
  while (body.length && !body.at(-1).trim()) body.pop();
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const after = lines.slice(at.end);
  return [...lines.slice(0, at.start + 1), ...body, '', `Short text checked: ${date} · ${markOf(text)} · ${fingerprint(found.shown)}`, '', ...after].join(eol).replace(/(\r?\n){3,}$/, eol);
}

const today = (now) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

/** `node team.mjs short`: writes the line in a file on this computer, and says so. */
export async function markShort(file, now = new Date()) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
    throw new Error(`There is no file ${file}.`);
  }
  await writeFile(file, markedText(text, today(now)));
  return `Marked: the short version of ${file} was checked on ${today(now)}.`;
}
