// The short version at the top of a decision or design rule: the section `## In short`, and the mark under it that says
// which details it was checked against. The mark is worked out here, on this computer, from the file without that section.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { linesOf, sectionOf, withoutShort } from '../public/short-text.js';

/** The most sentences a short version has: the rule, and two on what it means. */
export const MAX_SENTENCES = 3;

const CHECKED = /^[ \t]*[*_]*Short text checked[*_]*[ \t]*:/i;
const STAMP = /(\d{4}-\d{2}-\d{2})[ \t]*·[ \t]*([0-9a-f]+)/;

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

/** A short fingerprint of the file without the section. White space and line ends do not count. */
export const markOf = (text) => createHash('sha256').update(withoutShort(text).replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12);

/** A full stop after these does not end a sentence. */
const SHORTENED = /\b(e\.g|i\.e|etc|vs|bijv|o\.a|d\.w\.z)\./gi;
export const sentencesOf = (text) =>
  text
    .replace(SHORTENED, (word) => word.replaceAll('.', '\u0000'))
    .split(/(?<=[.!?]["'”’)]?)\s+/)
    .map((s) => s.replaceAll('\u0000', '.').trim())
    .filter(Boolean);

function read(text) {
  const lines = linesOf(text);
  const at = sectionOf(lines);
  if (!at) return null;
  const body = lines.slice(at.start + 1, at.end);
  return { lines, at, sentences: sentencesOf(plainText(body.filter((l) => !CHECKED.test(l)).join(' '))), stamp: STAMP.exec(body.find((l) => CHECKED.test(l)) ?? '') };
}

/**
 * `state`: 'none' (no section, or an empty one), 'step' (checked against these details) or 'check' (the details changed since, or it was never checked).
 * With a section: `rule` is the first sentence, `meaning` the rest, `checked` the day it was checked, or null.
 */
export function shortOf(text) {
  const found = read(text);
  if (!found?.sentences.length) return { state: 'none' };
  const [rule, ...rest] = found.sentences;
  return { state: found.stamp?.[2] === markOf(text) ? 'step' : 'check', rule, meaning: rest.join(' '), checked: found.stamp?.[1] ?? null };
}

/** The text with the line `Short text checked: <date> · <mark>` under the short version, over an old one. Refuses a short version that is not there or too long. */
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
  return [...lines.slice(0, at.start + 1), ...body, '', `Short text checked: ${date} · ${markOf(text)}`, '', ...after].join(eol).replace(/(\r?\n){3,}$/, eol);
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
