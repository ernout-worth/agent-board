// Reads docs/security-baselines.md: where the project stands next to the baselines it uses, lists of what usually goes
// wrong or has to be there. The format is in team/templates/security-baselines.md. The names of the items come from the
// file: the board holds none. A mistake never hides the rest of the file: it is reported with its line.
import { isDate, withoutComments } from './security.js';

const SEEN = ['covered', 'partly', 'gap', 'does not apply', 'not looked at'];
const ELSEWHERE = 'arranged elsewhere';
const OUTCOMES = [...SEEN, ELSEWHERE];
/** The outcomes in the one order they have on every screen and in every count: what is open first. null is "not known". */
export const ORDER = ['gap', 'partly', 'not looked at', null, 'covered', ELSEWHERE, 'does not apply'];
/** How many of these items have each outcome, in that order, as [{ outcome, n }]. An outcome that none has is not in it. */
export const countsOf = (items) => ORDER.map((outcome) => ({ outcome, n: items.filter((x) => x.outcome === outcome).length })).filter((c) => c.n);

const HEADING = /^\[([^\]]+)\]\((https?:\/\/[^()\s]+)\),\s*(edition|version)\s+(\S+)$/i;
/** The code of an item as its source writes it: A01, V6, S6.1, AB.CD-01, 5.01.01. A word is none, and neither are digits without a dot. */
const CODE = '[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*';
const isCode = (s) => new RegExp(`^${CODE}$`).test(s) && (/[A-Za-z]/.test(s) ? /\d/.test(s) || /^[A-Z]+(?:[.-][A-Z]+)+$/.test(s) : /^\d+(?:\.\d+)+$/.test(s));
const ITEM = /^-\s+(\S+)\s+(?:\[([^\]]+)\]\((https?:\/\/[^()\s]+)\)|([^:]*[^:\s]))\s*:\s*(.*)$/;
const OUTCOME = new RegExp(`^(${OUTCOMES.join('|')})(?:\\s*[.,:;]\\s*|\\s+[-–—]\\s+|$)(.*)$`, 'i');
/** A line under "Gaps", taken apart: [what, items, follow-up], or null. By place and not with one pattern, which a very long line keeps busy for minutes. */
function gapParts(line) {
  const text = line.replace(/^-\s+/, '');
  const items = text.search(/\bItems:/);
  const follow = items < 0 ? -1 : text.slice(items).search(/\bFollow-up:/);
  if (follow < 0) return null;
  const bare = (part) => part.trim().replace(/\.$/, '');
  return [text.slice(0, items).trim(), bare(text.slice(items + 'Items:'.length, items + follow)), bare(text.slice(items + follow + 'Follow-up:'.length))];
}
const OTHER_OUTCOME = new RegExp(`^(?:(?:and|or|but)\\s+)?(?:${SEEN.join('|')})\\b`, 'i');
const OUTCOME_WORD = new RegExp(`\\b(?:${OUTCOMES.join('|')})\\b`, 'i');
// A line that says something by itself, so it is never taken as the rest of the gap above it.
const OWN_MARK = /^(?:[-+*•–—>#|]|\d+[.)]\s|[a-z]\)\s|\[[ x]?\])/i;
const OWN_WORDS = /^(?:[A-Z]+\d+\s*(?:\[|[^:]*:)|(?:not )?compared\s*:)/i;
/** An item with a code in another form than A01. Only with an outcome or a link behind it: "2.5 seconds is too long. Items: A05" goes on. */
const OWN_ITEM = new RegExp(`^(${CODE})\\s+(?:\\[|[^:]*:\\s*(?:${OUTCOMES.join('|')})\\b)`, 'i');
const standsAlone = (line) => {
  const bare = line.replace(/[*_`~]/g, '');
  return OWN_MARK.test(line) || OWN_WORDS.test(bare) || isCode(OWN_ITEM.exec(bare)?.[1] ?? '');
};
/** The code of another item is no proof: one of this file (`codes`), or one that can only be a code. "RFC-12" can be a decision. */
const isItem = (said, codes) => codes.has(said) || /^[A-Z]+\d+$/.test(said) || (said.includes('.') && !/[a-z]/.test(said) && isCode(said));
/** A link reads as its text; one to anything else, such as a decision with its own title, as a decision. */
const unlinked = (text, codes) => text.replace(/\[([^\]]+)\]\([^()\s]+\)/g, (_, said) => (/^(risk|ticket|decision|adr)/i.test(said) || OUTCOME_WORD.test(said) || isItem(said, codes) ? said : 'D0'));

/** A file of the project between backticks: a path from its root, with a folder in it or an extension. */
const isFile = (path) => /^[^\s:\\/][^\s:\\]*[^\s:\\/]$/.test(path) && !path.split('/').includes('..') && (path.includes('/') || /\.[a-z]\w*$/i.test(path));

/**
 * What stands after an outcome or a follow-up: risks, tickets, decisions and files, such as "Risks 1 and 9, ticket #12, `src/a.mjs`".
 * `unread` is the first part that is none of these, or null. `codes` are those of the items in the file.
 */
function references(text, codes = new Set()) {
  const out = { risks: [], tickets: [], decisions: 0, files: [], unread: null };
  // What stands between backticks is one part, also with a comma in it.
  const quoted = [];
  const whole = (part) => part.replace(/\uE000(\d+)\uE000/g, (_, i) => `\`${quoted[i]}\``);
  const held = unlinked(text, codes).replace(/\uE000/g, '').replace(/`([^`]*)`/g, (_, said) => `\uE000${quoted.push(said) - 1}\uE000`);
  let after = null; // a number on its own goes with the word before it
  for (const part of held.replace(/\.+$/, '').split(/\s*(?:[,;&]|\.\s|\band\b)\s*/i).filter(Boolean)) {
    const risk = /^risks?\s+#?(\d+)$/i.exec(part) ?? (after === 'risk' ? /^(\d+)$/.exec(part) : null);
    const ticket = /^tickets?\s+#(\d+)$/i.exec(part) ?? (after === 'ticket' ? /^#(\d+)$/.exec(part) : null);
    const file = quoted[/^\uE000(\d+)\uE000$/.exec(part)?.[1]];
    if (file !== undefined && isFile(file)) [after] = [null, out.files.push(file)];
    else if (risk) [after] = ['risk', out.risks.push(Number(risk[1]))];
    else if (ticket) [after] = ['ticket', out.tickets.push(Number(ticket[1]))];
    else if (/^(?:(?:decision|adr)[\s-]+#?[\w.-]*\d[\w.-]*|D\d+[a-z]?)$/i.test(part)) [after] = [null, out.decisions++];
    else out.unread ??= whole(part);
  }
  return out;
}

/** The risks a reason names, in any way of writing more than one. */
const riskNumbers = (text) => [...text.matchAll(/\brisks?\s+#?\d+(?:\s*(?:[,;&]|\band\b)\s*(?:risks?\s+)?#?\d+)*/gi)].flatMap((m) => m[0].match(/\d+/g).map(Number));

/** A date as someone may write it, whole: "24/7" and "3 marketing sites" are none. A month with a word behind it is none either: "3 may have it". */
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b(?!\\s+[a-z])';
const DATE = `(?:\\d{1,4}([-/.])\\d{1,2}\\1\\d{1,4}\\b|\\d{1,2}\\s+${MONTH})`;
const DATE_LIKE = new RegExp(`^${DATE}`, 'i');
const TERM_LIKE = /^every\s+\d+\s+month/i;

/**
 * What stands behind an outcome, taken apart: { text, checked, until, term, wrong }. The three dates and terms stand after the rest, in any
 * order. A date that is wrong is null, one that is not there undefined.
 */
function behind(note, outcome) {
  const out = { text: note, wrong: [] };
  const [text, ...rest] = note.split(/(?:^|\s)(checked|check again|until):\s*/i);
  const fields = [];
  for (let i = 0; i < rest.length; i += 2) fields.push([rest[i].toLowerCase(), rest[i + 1].trim()]);
  // Only what is arranged elsewhere has an end, and a reason in words can have "checked:" in it.
  const own = ([name, value]) => (name === 'until' ? outcome === ELSEWHERE : outcome !== 'does not apply' || (name === 'checked' ? DATE_LIKE : TERM_LIKE).test(value));
  const first = fields.findLastIndex((f) => !own(f)) + 1;
  if (first === fields.length) return out;
  // What stands before the last one that is no date stays text, as it was written.
  const names = [...note.matchAll(/(?:^|\s)(?:checked|check again|until):\s*/gi)];
  out.text = first ? note.slice(0, names[first].index).trim() : text.trim();
  if (outcome === ELSEWHERE && out.text && !out.text.endsWith('.')) out.wrong.push('The place ends with a point, before "Until:", "Checked:" or "Check again:".');
  const dated = (name, value) => {
    const date = value.replace(/\.$/, '');
    if (isDate(date)) return date;
    out.wrong.push(`Write "${name}: <YYYY-MM-DD>.", with nothing behind it.`);
    return null;
  };
  const found = new Set();
  for (const [name, value] of fields.slice(first)) {
    if (found.has(name)) out.wrong.push(`"${name[0].toUpperCase()}${name.slice(1)}:" is there twice.`);
    else if (name === 'checked') out.checked = dated('Checked', value);
    else if (name === 'until') out.until = dated('Until', value);
    else {
      const term = /^every\s+([1-9]\d*)\s+months?\s*(?:,\s*(.*?))?\.?$/i.exec(value);
      if (term?.[2]) out.term = { months: Number(term[1]), reason: term[2] };
      else out.wrong.push(term ? 'This term has no reason. Write "Check again: every <n> months, <reason>."' : 'Write a term as "Check again: every <n> months, <reason>."');
    }
    found.add(name);
  }
  return out;
}

// A question of the specialist and the user's answer (AB-347): each a comment on a line of its own, right under its item, so
// a board from before them reads the same outcomes.
const STARTS_AS = /^<!--\s*(?:question|answered)\b/i;
const QUESTION = /^<!-- Question: (.+?) Why: (.+?) -->$/;
const ANSWER = /^<!-- Answered by the user, (\d{4}-\d{2}-\d{2})(?::\s*“(.+)”|\. The answer is not in this file\.) -->$/;
// A board from before these lines drops the outcome of the item when one is not a comment by itself: with a comment sign in
// its words, or with text behind it. Such a line is reported and not read. This board keeps the outcome.
const ALONE = /^<!--(?:(?!<!--|-->).)*-->$/;
const NOT_ALONE = 'A question or an answer stands alone on its line: never <!-- or --> in its words, and nothing behind the comment. An older board loses the outcome of the item otherwise.';
const NOTE_FORM = 'This question or answer is not understood. Write it on one line, as "<!-- Question: <the question> Why: <why the code and the documents don’t say it> -->", "<!-- Answered by the user, <YYYY-MM-DD>: “<the words>” -->" or "<!-- Answered by the user, <YYYY-MM-DD>. The answer is not in this file. -->".';

/**
 * The line of an answer as it stands in the file (AB-349), next to the reader so both keep one form. Without `words` it says
 * only that it was answered, and on what day.
 */
export const answerLine = (day, words = null) => `<!-- Answered by the user, ${day}${words === null ? '. The answer is not in this file.' : `: “${words}”`} -->`;

/**
 * The file with each answer line (`lines`, as `linesToSend` gives them) under its question, in the place of an older answer
 * (AB-349). Nothing else changes, sign for sign. `written` are the codes whose line was not there word for word. Nothing is
 * written for `gone`, whose question is not there any more or changed, and `other`, whose question has another answer than
 * the one it had when the line was sent (`under`).
 */
export function withAnswers(text, lines) {
  let out = String(text);
  const written = [];
  const gone = [];
  const other = [];
  for (const wanted of lines) {
    const list = inUse(parseBaselines(out)).find((l) => l.name === wanted.baseline && (l.edition ?? null) === (wanted.edition ?? null));
    const item = list?.items.find((x) => x.code === wanted.code);
    if (!item?.question || item.question.text !== wanted.question) {
      gone.push(wanted.code);
      continue;
    }
    // Pieces and their line ends in turn, so an ending is never changed. The reader counts lines from 1.
    const parts = out.split(/(\r?\n)/);
    const asked = (item.question.line - 1) * 2;
    if (item.answer && item.answer.line === item.question.line + 1 && parts[asked + 2]?.trim() === wanted.line) continue;
    const there = item.answer && answerLine(item.answer.day, item.answer.words);
    if (there && there !== wanted.under && there !== wanted.line) {
      other.push(wanted.code);
      continue;
    }
    const indent = /^\s*/.exec(parts[asked])[0];
    parts.splice(asked + 1, 0, parts[asked + 1] ?? '\n', `${indent}${wanted.line}`);
    if (item.answer) {
      const old = (item.answer.line - 1) * 2 + (item.answer.line > item.question.line ? 2 : 0);
      parts.splice(old, 2);
    }
    out = parts.join('');
    written.push(wanted.code);
  }
  return { text: out, written, gone, other };
}

/** Takes one such line to the item it stands under (`entry`, or null). A line that is wrong is reported and changes no outcome. */
function noted(entry, n, note, wrong) {
  const question = QUESTION.exec(note);
  const answer = question ? null : ANSWER.exec(note);
  if (!question && !answer) return wrong(n, NOTE_FORM);
  if (!entry) return wrong(n, 'A question or an answer stands right under its item, and this one stands under none.');
  const kind = question ? 'question' : 'answer';
  if (entry[kind]) return wrong(n, `This item has ${question ? 'a question' : 'an answer'} already. Only the first is read.`);
  if (answer && !isDate(answer[1])) return wrong(n, `${answer[1]} is no day that exists. Write the day of the answer as <YYYY-MM-DD>.`);
  entry[kind] = question ? { line: n, text: question[1].trim(), why: question[2].trim() } : { line: n, day: answer[1], words: answer[2] ?? null };
}

/** An item waits for the user's answer when its question is the last of the two lines, and is answered when the answer is. */
export const waitsFor = (x) => Boolean(x.question) && !(x.answer && x.answer.line > x.question.line);
export const isAnswered = (x) => Boolean(x.answer) && !waitsFor(x);
/** The questions that wait, each with its baseline: [{ list, item }], in the order of the file. One that doesn't count has none. */
export const questionsOf = (model) => (model ? inUse(model).flatMap((list) => list.items.filter(waitsFor).map((item) => ({ list, item }))) : []);

const NOT_UNDERSTOOD = 'This line is not understood.';
const ITEM_FORM = `${NOT_UNDERSTOOD} An item is written as "- <code> [<name>](<link>): <outcome>. <what it hangs on>".`;
const GAP_FORM = `${NOT_UNDERSTOOD} A gap is written as "- <what is missing> Items: <codes>. Follow-up: <Risk <number>, ticket #<number>, no risk yet or the organisation>".`;
const DATE_FORM = 'Write this line as "Compared: <YYYY-MM-DD>, by the security specialist".';
const COMPARED = /^Compared:\s*([^,\s]+?)\.?(?:,(.*))?$/i;
const writer = (m) => /^\s*by\s+(.*?)\.?\s*$/i.exec(m[2] ?? '')?.[1] ?? null;

const isLooked = (x) => x.outcome !== null && x.outcome !== 'not looked at';
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const fullName = (l) => (l.edition ? `${l.name}, ${l.label} ${l.edition}` : l.name);
/** The baselines a project uses: none that was replaced or dropped, and none that does not fit. */
export const inUse = (model) => model.lists.filter((l) => !l.closed && l.state !== 'not used');

/** An end or a term that was meant and not read, in the text of a place. The date of a source can be in it, next to an end or a term. */
const endInPlace = (where, ended) => new RegExp(`\\bcheck again\\b|\\b(?:until|checked)\\W+(?:on\\s+)?(?:${DATE}|\\d{4}\\b|${MONTH})`, 'i').test(where) || (!ended && /\b\d{4}-\d{2}-\d{2}\b/.test(where));

/** The names a gap may put before a code: the name, and the name with its edition. */
const calledBy = (l) => [l.name, ...(l.edition ? [`${l.name} ${l.edition}`, `${l.name} ${l.label} ${l.edition}`, fullName(l)] : [])];

/**
 * The items a gap names, as [{ said, items, unclear }]: `items` are none when the file has no such item, and `unclear` when it fits
 * more than one baseline: then the board does not choose.
 */
function askedBy(text, lists) {
  const parts = text.split(',').map((c) => c.trim()).filter(Boolean);
  const known = lists.map((l) => ({ names: new Set(calledBy(l).map((n) => n.toLowerCase())), codes: Map.groupBy(l.items, (x) => x.code) }));
  const find = (said) => {
    const [, name, code] = /^(?:(.*\S)\s+)?(\S+)$/.exec(said);
    return known.filter((l) => name === undefined || l.names.has(name.toLowerCase())).map((l) => l.codes.get(code)).filter(Boolean);
  };
  // The name of a baseline can have a comma in it: then it runs over more than one part, and never over more than this.
  const most = Math.min(20, Math.max(0, ...lists.map((l) => fullName(l).split(',').length - 1)));
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    let [said, found, end] = [parts[i], find(parts[i]), i];
    for (let j = i + 1; !found.length && j <= i + most && j < parts.length; j++) {
      const longer = parts.slice(i, j + 1).join(', ');
      const more = find(longer);
      if (more.length) [said, found, end] = [longer, more, j];
    }
    out.push({ said, items: found.length === 1 ? found[0] : [], unclear: found.length > 1 ? found.flat() : null });
    i = end;
  }
  return out;
}

/** Which baselines a newer one takes the place of, and which don't count any more. */
function settle(lists, wrong) {
  for (const l of lists.filter((x) => x.replaces)) {
    const { line, name, label, edition } = l.replaces;
    const old = lists.find((x) => x !== l && same(x.name, name ?? l.name) && x.edition === edition && x.label === label);
    if (old) l.older = old;
    else wrong(line, `This file has no ${name ?? l.name}, ${label} ${edition}, that this one can replace.`);
  }
  // Two that replace each other would both stop counting.
  const walked = new Map(); // each one, and from where it was reached
  for (const l of lists) {
    let x = l;
    for (; x && !walked.has(x); x = x.older) walked.set(x, l);
    if (x && walked.get(x) === l) for (; !x.circle; x = x.older) x.circle = true;
  }
  for (const l of lists.filter((x) => x.circle)) {
    wrong(l.replaces.line, `${fullName(l)} and the one it replaces replace each other.`);
    l.older = null;
  }
  // Only one that is clearly compared takes the place of another: with a contradiction the old one keeps counting.
  const takes = (l) => l.compared && !l.notYet && l.reason === null;
  for (const l of lists.filter(takes)) {
    for (let x = l.older; x && !x.closed; x = x.older) x.closed = 'replaced';
  }
  for (const l of lists.filter((x) => x.dropped)) l.closed = 'dropped';
  lists.forEach((l, i) => { if (l.older && (l.older.newer === null || takes(l))) l.older.newer = i; });

  // Numbered from old to new, so that all that come after one have a number between its first and its last.
  const next = Map.groupBy(lists.filter((l) => l.older), (l) => l.older);
  const span = new Map();
  const open = lists.filter((l) => !l.older);
  for (let n = 0; open.length; n++) {
    const l = open.at(-1);
    if (span.has(l)) span.get(open.pop()).last = n;
    else {
      span.set(l, { first: n, last: Infinity });
      open.push(...(next.get(l) ?? []));
    }
  }
  const comesAfter = (newer, old) => span.get(newer).first > span.get(old).first && span.get(newer).first < span.get(old).last;
  lists.forEach((l, i) => {
    // Tied to each of them: two that both replace the same one would both count.
    const before = lists.slice(0, i).filter((x) => same(x.name, l.name) && !(x.circle && l.circle) && !comesAfter(x, l) && !comesAfter(l, x));
    if (!before.length) return;
    const twin = before.find((x) => x.edition === l.edition);
    if (twin || !l.edition || !before.at(-1).edition) return wrong(l.line, `"${l.name}" is there twice.`);
    const [older, newer] = [before.at(-1), l].sort((a, b) => a.edition.localeCompare(b.edition, 'en', { numeric: true }));
    wrong(l.line, `"${l.name}" is there twice. Write "Replaces: ${older.label} ${older.edition}." under the heading of ${newer.label} ${newer.edition}.`);
  });
}

/**
 * Text in, model out: { state, compared, by, lists, gaps, problems, remarks }. `risks` are the numbers of the risks in docs/security.md;
 * without them a risk that is named is not checked.
 *
 * `state` is 'compared', 'none' when the file says that the project uses no baseline, or 'not compared' when there is no file, no date or no
 * item that was looked at: an empty comparison never looks like one that found nothing.
 *
 * A list is a baseline: { line, name, url, label, edition, groups, items, state, reason, compared, by, closed, dropped, newer, unread }. Its `state` is 'compared', 'not yet' or
 * 'not used' (with the reason), `compared` its own date or that of the file, and `closed` why it does not count any more: 'replaced',
 * 'dropped' or null. `newer` is the place in `lists` of the one that takes its place, or will once it is compared. `unread` is the number of lines in it that
 * could be an item and were not understood. `groups` are [{ line, name }].
 *
 * An item: { line, code, name, url, list, group, outcome, note, risks, tickets, files, decisions, where, until, checked, term, named, question, answer }. `outcome` is null when it is not known.
 * `question` is { line, text, why } or null, `answer` { line, day, words } or null, with `words` null when the answer is not in the file.
 * `list` is the place of its baseline in `lists`, `where` and `until` of what is arranged elsewhere, `checked` the day it was last looked at, null
 * when it never was or when that is not known, `term` { months, reason } or null, and `named` whether a line under "Gaps" can be about it.
 *
 * A gap: { line, text, items, asks, risks, tickets, organisation, counts }. `items` are its items as written, `asks` those with what they are in this file:
 * [{ said, items, unclear }]. `counts` is false when it only names items of baselines that don't count any more.
 */
export function parseBaselines(text, { risks = null } = {}) {
  const model = { state: 'not compared', compared: null, lists: [], gaps: [], problems: [], remarks: [] };
  if (!String(text ?? '').trim()) return model;
  const wrong = (line, message) => model.problems.push({ line, text: message });
  const known = risks && new Set(risks);
  const checkRisks = (line, numbers) => {
    for (const n of known ? numbers : []) if (!known.has(n)) wrong(line, `Risk ${n} is not in docs/security.md.`);
  };
  let dated = false;
  let titled = false;
  let none = null; // the line that says the project uses no baseline
  let inGaps = false;
  let list = null;
  let group = null;
  let last = null; // what an indented line runs on from
  const written = []; // gaps and items, with their text still to be taken apart
  let under = null; // the item a question or an answer can stand under: only those may stand between

  /** The lines under the heading of a baseline that are about the whole of it. True when this was one. */
  const aboutList = (n, line) => {
    // Also in a slightly other form: it is reported, and the date of the file does not take its place.
    const compared = /^(?:-\s+)?compared\b/i.test(line.replace(/[*_`~]/g, ''));
    const replaces = /^Replaces:\s*(.*?)\.?$/i.exec(line);
    const dropped = /^No longer used since:\s*(.*?)\.?$/i.exec(line);
    if (!compared && !replaces && !dropped) return false;
    const name = compared ? 'Compared' : replaces ? 'Replaces' : 'No longer used since';
    if (list.groups.length || written.some((e) => e.list === list)) {
      // A date that is there and not read: then the one of the file does not hold either.
      if (compared) list.own ??= { date: null, by: null };
      wrong(n, `"${name}:" stands right under the heading of its baseline, above the first item.`);
    } else if (list.said.has(name)) wrong(n, `"${name}:" is there twice in this list.`);
    else if (compared) {
      const m = COMPARED.exec(line);
      list.own = { date: m && isDate(m[1]) ? m[1] : null, by: m && writer(m) };
      if (!list.own.date) wrong(n, DATE_FORM);
    } else if (replaces) {
      const m = /^(?:(.+?),\s*)?(edition|version)\s+(\S+)$/i.exec(replaces[1]);
      if (m) list.replaces = { line: n, name: m[1] ?? null, label: m[2].toLowerCase(), edition: m[3] };
      else wrong(n, 'Write this line as "Replaces: edition <year>." or "Replaces: <name>, version <number>."');
    } else if (isDate(dropped[1])) list.dropped = dropped[1];
    else wrong(n, 'Write this line as "No longer used since: <YYYY-MM-DD>." Until then this baseline counts.');
    list.said.add(name);
    return true;
  };

  const source = String(text).replace(/^\uFEFF/, '');
  const asWritten = source.split(/\r?\n/);
  withoutComments(source).split(/\r?\n/).forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    const note = asWritten[i].trim();
    if (STARTS_AS.test(note) && note.includes('-->') && !ALONE.test(note)) {
      wrong(n, NOT_ALONE);
      return void (last = null);
    }
    if (!line) {
      // Empty here and not in the file: a comment. Any other comment than these is nothing.
      if (STARTS_AS.test(note)) noted(under, n, note, wrong);
      else if (!note) under = null;
      return void (last = null);
    }
    under = null;
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      last = group = null;
      inGaps = h2[1].toLowerCase() === 'gaps';
      list = null;
      if (inGaps) return;
      const m = HEADING.exec(h2[1]);
      list = { line: n, name: m ? m[1] : h2[1], url: m?.[2] ?? null, label: m?.[3].toLowerCase() ?? null, edition: m?.[4] ?? null, reason: null, groups: [], items: [], dropped: null, closed: null, notYet: false, own: null, replaces: null, older: null, newer: null, unread: 0, said: new Set() };
      if (!m) wrong(n, 'A list starts with "## [<name>](<link>), edition <year>" or "version <number>".');
      model.lists.push(list);
      return;
    }
    if (!list && !inGaps) {
      const date = COMPARED.exec(line);
      if (date && !dated) {
        dated = true;
        const by = writer(date);
        if (by) model.by = by;
        if (isDate(date[1])) model.compared = date[1];
        else wrong(n, DATE_FORM);
      } else if (/^none\.?$/i.test(line)) none = n;
      else if (!titled && /^#\s+/.test(line)) titled = true;
      else wrong(n, date ? 'This date is there twice. Only the first is read.' : `${NOT_UNDERSTOOD} Above the first list only the title, "Compared:" and "None." are read.`);
      return;
    }
    const above = last;
    last = null;
    if (inGaps) {
      if (above && /^\s/.test(raw) && !standsAlone(line)) {
        above.text = `${above.text} ${line}`;
        return void (last = above);
      }
      if (/^(-\s+)?none\.?$/i.test(line)) return;
      if (!line.startsWith('- ')) return wrong(n, GAP_FORM);
      last = { line: n, text: line, gap: true };
      return void written.push(last);
    }
    const h3 = /^###\s+(.+)$/.exec(raw);
    if (h3) {
      const name = h3[1].trim();
      const there = list.groups.find((g) => same(g.name, name));
      if (there) wrong(n, `The group "${name}" is there twice in this list.`);
      else list.groups.push({ line: n, name });
      group = there?.name ?? name;
      return;
    }
    // An item is one line. What stands right under it could belong to it or not, so it gets no outcome.
    if (above && !line.startsWith('- ')) {
      above.doubt = true;
      last = above;
      if (/^\s/.test(raw)) return wrong(n, `An item is written on one line. ${ITEM_FORM}`);
    }
    if (/^Not compared yet\.?$/i.test(line)) {
      if (list.notYet) wrong(n, '"Not compared yet" is there twice in this list.');
      return void (list.notYet = true);
    }
    const notCompared = /^Not compared:\s*(.*)$/i.exec(line);
    if (notCompared) {
      if (list.reason !== null) return wrong(n, '"Not compared" is there twice in this list.');
      list.reason = notCompared[1];
      if (!list.reason) wrong(n, 'Say why this list is not compared.');
      return;
    }
    if (aboutList(n, line)) return;
    if (!line.startsWith('- ')) {
      list.unread++;
      return wrong(n, ITEM_FORM);
    }
    last = under = { line: n, text: line, list, group, question: null, answer: null };
    written.push(last);
  });

  const codes = new Set(written.filter((e) => !e.gap).map((e) => ITEM.exec(e.text)?.[1]));
  for (const entry of written.filter((e) => !e.gap)) {
    const m = ITEM.exec(entry.text);
    if (!m || !isCode(m[1])) {
      entry.list.unread++;
      wrong(entry.line, m ? `"${m[1]}" is no code. A code has letters and a digit, such as A01 or S6.1, or digits with a dot between them, such as 5.01.01.` : ITEM_FORM);
      continue;
    }
    const [, code, linked, url = null, bare, said] = m;
    const outcome = OUTCOME.exec(said);
    const word = outcome?.[1].toLowerCase() ?? null;
    const extra = behind((outcome ? outcome[2] : said).trim(), word);
    const note = extra.text;
    const reason = word === 'does not apply';
    const elsewhere = word === ELSEWHERE;
    const hangs = reason || elsewhere ? null : references(note, codes);
    const item = {
      line: entry.line, code, name: linked ?? bare, url, list: model.lists.indexOf(entry.list), group: entry.group, outcome: entry.doubt ? null : word, note,
      risks: hangs && outcome ? [...hangs.risks] : riskNumbers(note), tickets: hangs?.tickets ?? [], files: hangs?.files ?? [], decisions: hangs?.decisions ?? 0,
      where: elsewhere ? note.replace(/\.$/, '') : null, until: extra.until ?? null, term: extra.term ?? null, named: false,
    };
    item.checked = extra.checked; // undefined: the date of its baseline holds
    if (entry.answer && !entry.question) wrong(entry.answer.line, `${code} has an answer and no question.`);
    item.question = entry.question;
    item.answer = entry.question ? entry.answer : null;
    for (const message of extra.wrong) wrong(entry.line, `${code}: ${message}`);
    if (word === 'not looked at' && extra.checked !== undefined) wrong(entry.line, `${code} is not looked at, so it was never checked.`);
    if (entry.group === null && entry.list.groups.length) wrong(entry.line, `${code} stands above the first group of this list. Put it in a group.`);
    if (!url) wrong(entry.line, `${code} has no link. Write it as "[<name>](<link>)".`);
    if (!outcome) wrong(entry.line, `The outcome of ${code} is one of: ${OUTCOMES.join(', ')}.`);
    else if (OTHER_OUTCOME.test(note)) {
      item.outcome = null;
      wrong(entry.line, `${code} has more than one outcome. Give it one.`);
    } else if (hangs && hangs.unread !== null) {
      item.outcome = null;
      wrong(entry.line, `After the outcome of ${code} stands only what it hangs on: "Risk <number>", "ticket #<number>", a decision, a file between backticks or nothing. "${hangs.unread}" is none of these.`);
    } else if (reason && !note) wrong(entry.line, `${code} "does not apply" has no reason.`);
    else if (elsewhere && !item.where) {
      item.outcome = null;
      wrong(entry.line, `${code} is arranged elsewhere, but it does not say where. Write "arranged elsewhere. <where>. Until: <YYYY-MM-DD>."`);
    } else if (elsewhere && !extra.wrong.length && endInPlace(item.where, extra.until || extra.term)) wrong(entry.line, `${code}: the place has a date or a term in it. Write its end as "Until: <YYYY-MM-DD>." or "Check again: every <n> months, <reason>.", behind the place.`);
    if (entry.list.items.some((x) => x.code === code)) wrong(entry.line, `${code} is there twice.`);
    entry.list.items.push(item);
  }

  for (const entry of written.filter((e) => e.gap)) {
    const parts = gapParts(entry.text);
    if (!parts?.[0]) {
      wrong(entry.line, GAP_FORM);
      continue;
    }
    const [what, asked, follow] = parts;
    const nothing = /^no risk yet$/i.test(follow);
    const organisation = /^(?:the )?organi[sz]ation$/i.test(follow);
    const found = references(nothing || organisation ? '' : follow);
    const asks = askedBy(asked, model.lists);
    const gap = { line: entry.line, text: what, items: asks.map((a) => a.said), asks, risks: found.risks, tickets: found.tickets, organisation };
    // A decision or a file is no follow-up, and neither is nothing.
    if (!nothing && !organisation && (found.unread !== null || found.decisions || found.files.length || !(found.risks.length + found.tickets.length))) {
      const mixed = /\borgani[sz]ation\b/i.test(follow);
      wrong(entry.line, mixed ? 'A gap is for the organisation or for the software. Next to "the organisation" stands no risk and no ticket: write two lines.' : `"${found.unread ?? follow}" is no follow-up. Use "Risk <number>", "ticket #<number>", "no risk yet" or "the organisation".`);
    }
    if (!asks.length) wrong(entry.line, 'This gap names no item that asks for it.');
    for (const { said, items, unclear } of asks) {
      if (unclear) {
        const inLists = [...new Set(unclear.map((x) => model.lists[x.list]))];
        const twice = inLists.some((l, i) => inLists.some((o, j) => j !== i && same(o.name, l.name)));
        wrong(entry.line, `"${said}" is an item of more than one list: ${inLists.map(fullName).join(' and ')}. Put the name${twice ? ' and the edition' : ''} before it, such as "${inLists[0].name}${twice ? ` ${inLists[0].edition}` : ''} ${unclear[0].code}".`);
      } else if (!items.length) wrong(entry.line, `"${said}" is not an item in this file.`);
      for (const x of unclear ?? items) x.named = true;
    }
    model.gaps.push(gap);
  }

  for (const item of new Set(model.gaps.flatMap((g) => g.asks.flatMap((a) => a.items)))) {
    if (!['covered', 'does not apply', 'not looked at', ELSEWHERE].includes(item.outcome)) continue;
    wrong(item.line, `${item.code} is "${item.outcome}", but a line under "## Gaps" names it. It is a gap or partly.`);
    item.outcome = null;
  }
  // Only now, because an outcome can turn out to be not known.
  for (const l of model.lists) {
    const looked = l.items.some(isLooked);
    l.state = looked ? 'compared' : l.reason !== null && !l.items.length ? 'not used' : 'not yet';
    // A date of its own that can't be read is not that of the file.
    l.compared = looked ? (l.own ? l.own.date : model.compared) : null;
    l.by = looked ? (l.own ? l.own.by : (model.by ?? null)) : null;
    // Without an outcome nobody knows if it was looked at that day: only a day of its own holds.
    for (const x of l.items) x.checked = x.outcome === 'not looked at' ? null : x.checked !== undefined ? x.checked : x.outcome === null ? null : l.compared;
    for (const g of l.groups) if (!written.some((e) => e.list === l && e.group === g.name)) wrong(g.line, `The group "${g.name}" has no items.`);
  }
  settle(model.lists, wrong);
  // What does not count any more stays as it was, also when a risk it names is gone.
  for (const l of model.lists.filter((x) => !x.closed)) for (const x of l.items) checkRisks(x.line, x.risks);
  for (const gap of model.gaps) {
    const about = gap.asks.flatMap((a) => a.unclear ?? a.items);
    gap.counts = !about.length || gap.asks.some((a) => !a.unclear && !a.items.length) || about.some((x) => !model.lists[x.list].closed);
    if (gap.counts) checkRisks(gap.line, gap.risks);
  }

  for (const l of model.lists) {
    if (!l.items.length && l.reason === null && !l.notYet && !written.some((e) => e.list === l)) wrong(l.line, `"${l.name}" has no items. A list that is still to be compared has a line "Not compared yet.", and one that does not fit "Not compared: <reason>".`);
    if (l.items.length && (l.reason !== null || l.notYet)) wrong(l.line, `"${l.name}" is not compared and yet has items.`);
    if (l.notYet && l.reason !== null) wrong(l.line, `"${l.name}" is still to be compared or does not fit. It can't be both.`);
    if (l.own && (l.notYet || l.reason !== null)) wrong(l.line, `"${l.name}" is not compared and yet has a date.`);
    for (const item of l.items) {
      if (item.outcome === 'gap' && !item.named && !l.closed) wrong(item.line, `${item.code} is a gap, but no line under "## Gaps" names it.`);
      // No mistake: a file of before this could have them.
      if (item.outcome === 'covered' && !l.closed && !(item.risks.length || item.decisions || item.files.length)) model.remarks.push({ line: item.line, text: `${item.code} is covered with ${item.tickets.length ? 'only a ticket' : 'no proof'}. Proof is a file with its test, a decision or a risk.` });
      if (item.outcome === ELSEWHERE && !l.closed && !item.until && !item.term) model.remarks.push({ line: item.line, text: `${item.code} is arranged elsewhere without an end date or a term, so it never comes back by itself. Write "Until: <YYYY-MM-DD>." or "Check again: every <n> months, <reason>."` });
    }
  }
  const undated = model.lists.filter((l) => l.state === 'compared' && !l.compared && !l.own);
  if (undated.length && !dated) {
    if (!model.lists.some((l) => l.own)) wrong(1, 'There is no line "Compared: <YYYY-MM-DD>, by the security specialist".');
    else for (const l of undated) wrong(l.line, `"${l.name}" does not say when it was compared. Write "Compared: <YYYY-MM-DD>, by the security specialist." under its heading.`);
  }
  const used = model.lists.filter((l) => !l.closed && l.state !== 'not used');
  if (none !== null && used.length) wrong(none, `"None." says that this project uses no baseline, but the file has ${used.map((l) => `"${l.name}"`).join(' and ')}.`);
  if (none === null && !model.lists.length) wrong(1, 'There is no list. A project that uses no baseline has a line "None."');
  if (used.some((l) => l.compared)) model.state = 'compared';
  // Also when every baseline that fitted was dropped.
  else if (!used.length && (none !== null || model.lists.some((l) => l.closed === 'dropped'))) model.state = 'none';
  // Only what the board needs further on is kept.
  for (const l of model.lists) for (const key of ['circle', 'notYet', 'own', 'older', 'said']) delete l[key];
  model.problems.sort((a, b) => a.line - b.line);
  return model;
}

/** What `node team.mjs baselines` says about a file that is right: per baseline its date, its counts and whether it counts. */
export function baselineLines(model) {
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const gaps = model.gaps.filter((g) => g.counts);
  const organisation = gaps.filter((g) => g.organisation).length;
  const asked = questionsOf(model).map((q) => q.item.code);
  const lines = model.lists.map((l) => {
    const counts = countsOf(l.items).map((c) => `${c.n} ${c.outcome}`).join(', ');
    const stands = l.state === 'compared' ? `compared on ${l.compared}` : l.state === 'not used' ? 'not used' : 'not compared yet';
    const why = l.closed === 'replaced' ? 'Does not count: a newer one took its place.'
      : l.closed === 'dropped' ? `Does not count: no longer used since ${l.dropped}.`
        : l.state === 'compared' ? 'Counts.' : 'Does not count.';
    return `- ${fullName(l)}: ${stands}${l.items.length ? `, ${count(l.items.length, 'item')} (${counts})` : ''}. ${why}`;
  });
  const said = { compared: '.', none: ': this project uses no baseline.', 'not compared': ', but nothing is compared yet.' }[model.state];
  return [
    `docs/security-baselines.md is right${said}`, ...lines,
    ...(asked.length ? [`${count(asked.length, 'question')} wait${asked.length === 1 ? 's' : ''} for the user: ${asked.join(', ')}.`] : []),
    ...(gaps.length ? [`${count(gaps.length, 'gap')} that count${gaps.length === 1 ? 's' : ''}${organisation ? `, ${organisation} for the organisation` : ''}.`] : []),
    ...(model.remarks.length ? ['To look at, no mistakes:', ...model.remarks.map((r) => `- Line ${r.line}: ${r.text}`)] : []),
  ];
}
