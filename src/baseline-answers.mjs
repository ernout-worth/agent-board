// The user's answers to the questions about a baseline (AB-348): one file each in data/<project>/baseline-answers/, on this
// computer only. This is the only code that knows that folder, and only the board's server may use it: nothing for the team
// reads it. An answer is { kind: 'answer', baseline, edition, code, question, words, day, keep }; "I don't know" is
// { kind: 'unknown', …, day } and "Not now" { kind: 'aside', …, day, compared }. Either keeps the `words` and `keep` of an
// answer that was not sent, and after "Put back" such a record is { kind: 'kept' }. Where an answer is, is worked out
// (public/baseline-questions-tab.js) and never saved.
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { answersOf, heldByFile, keepOf, keyOf } from '../public/baseline-questions-tab.js';
import { answerLine, inUse, parseBaselines, waitsFor } from '../public/baselines.js';
import { localDay } from '../public/baselines-again.js';
import { MAX_REQUEST } from '../public/request.js';
import { looksSecret } from './post-check.mjs';
import { Refused } from './requests.mjs';
import { readJsonDir, saveJson, saveNext } from './store.mjs';

const folder = (root, id) => join(root, 'data', id, 'baseline-answers');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['answer', 'unknown', 'aside', 'kept'];
const text = (x) => typeof x === 'string' && x.length > 0;

function wrong(r) {
  const right = KINDS.includes(r?.kind) && text(r.baseline) && (r.edition === null || text(r.edition)) && text(r.code) && text(r.question) && DAY.test(r.day ?? '')
    && (['answer', 'kept'].includes(r.kind) ? text(r.words) : r.words === undefined || text(r.words)) && (r.kind !== 'aside' || r.compared === '' || DAY.test(r.compared ?? ''));
  return right ? null : 'is not in this form';
}

/** A line about a file only names it: what Node says of broken JSON quotes the file, and that holds the user's words (AB-348). */
const named = (why) => why.replace(/^(is not valid JSON)[\s\S]*$/, '$1');

/** Every record of a project, each with the number of its file. A file that can't be read gets a line, and its question waits again. */
export async function readBaselineAnswers(root, id, unread = []) {
  const found = await readJsonDir(folder(root, id), { check: wrong, line: (name, why) => `data/${id}/baseline-answers/${name} ${named(why)}, so that answer is not shown and its question waits again.`, unread });
  // Anything else than exactly `file` is for this computer only, also in a file somebody wrote by hand.
  return found.map(({ name, value }) => ({ ...value, ...(value.words !== undefined && { keep: keepOf(value.keep) }), n: Number.parseInt(name, 10) })).sort((x, y) => x.n - y.n);
}

/** Line ends, and signs that can't be seen, as one space or nothing: what is saved is what is shown. */
const oneLine = (words) => String(words ?? '').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '').replace(/ {2,}/g, ' ').trim();

/** The words of an answer as they are saved. Throws `Refused` with the reason, which never repeats the words. */
export function cleanAnswer(words, keep) {
  const clean = oneLine(words);
  if (!clean) throw new Refused('Write your answer first, or choose “I don’t know”.');
  if (clean.length > MAX_REQUEST) throw new Refused(`Your answer is longer than ${MAX_REQUEST} characters. Make it shorter.`);
  if (clean.includes('<!--') || clean.includes('-->')) throw new Refused('Take “<!--” and “-->” out of your answer: they would break the file.');
  if (keepOf(keep) === 'file' && looksSecret(clean)) throw new Refused('This looks like a key or a password, so it can’t go in the project’s file. Take it out, or choose “Only on this computer”.');
  return clean;
}

/** The words that may go in the file, or null: only exactly `file`, and only words a save would take today. */
function forFile({ words, keep }) {
  if (keep !== 'file') return null;
  try {
    return cleanAnswer(words, keep);
  } catch (e) {
    if (e instanceof Refused) return null;
    throw e;
  }
}

/**
 * The boundary (AB-349): what may leave this computer, one per answer that was not sent, as { baseline, edition, code,
 * question, line }. Everything that leaves is made from this and nothing else. The line of an answer that stays here is made
 * from its day alone, so neither its words nor their length can be told from the result.
 */
export const linesToSend = (model, records) => answersOf(model, records).entries
  .filter((e) => e.state === 'answered')
  .map(({ list, item, answer }) => ({ baseline: list.name, edition: list.edition, code: item.code, question: item.question.text, line: answerLine(answer.day, forFile(answer)) }));

const busy = new Set();

/** The records of a project on disk. The demo gives another one, that keeps them while it runs. */
const onDisk = (root, id) => ({
  read: () => readBaselineAnswers(root, id),
  async replace(n, record) {
    await saveJson(join(folder(root, id), `${n}.json`), record);
  },
  async add(n, record) {
    await mkdir(folder(root, id), { recursive: true });
    await saveNext(folder(root, id), n, record);
  },
  drop: (n) => rm(join(folder(root, id), `${n}.json`), { force: true }),
});

const SAID = { save: 'Answer saved.', unknown: 'Noted that you don’t know.', aside: 'Put aside.', back: 'Put back.' };

/**
 * One click on a question. `body` is { action: 'save'|'unknown'|'aside'|'back', version, baseline, edition, code, question,
 * words, keep }, as the page showed the question. `load` gives what the board last read; nothing is asked of GitHub.
 * Throws `Refused` with the reason, and then nothing is saved.
 */
export async function answerClick({ root, project, body, securityRole, load, now = new Date(), store = onDisk(root, project.id) }) {
  const no = (why) => new Refused(`Nothing was saved: ${why}`);
  if (!Object.hasOwn(SAID, body?.action)) throw no('that is not something you can do here.');
  if (!securityRole) throw no('the security specialist is not on for this project.');
  const entry = await load();
  if (entry.error) throw no(entry.error);
  const { isPrivate, baselines = null } = entry.data ?? {};
  if (isPrivate !== true) throw no('this is only done for a project with a private repository.');
  if (!baselines?.text || baselines.version !== body.version) throw no('the comparison changed since you opened it. Read it again.');
  const model = parseBaselines(baselines.text);
  const edition = body.edition ?? null;
  const list = inUse(model).find((l) => l.name === body.baseline && (l.edition ?? null) === edition);
  const item = list?.items.find((x) => x.code === body.code);
  if (!item?.question || item.question.text !== body.question) throw no('that question is not in the file as you saw it. Read it again.');

  const key = keyOf({ baseline: list.name, edition, code: item.code, question: item.question.text });
  const lock = JSON.stringify([root, project.id, key]);
  if (busy.has(lock)) throw no('another click on this question is being saved.');
  busy.add(lock);
  try {
    const records = await store.read();
    // It waits, or it has an answer that was not sent and can still be changed.
    if (!answersOf(model, records).entries.some((e) => e.key === key)) throw no('that question does not wait for you any more.');
    const latest = records.filter((r) => keyOf(r) === key).at(-1);
    // One that is in the file stays; the new one comes next to it.
    const replaced = latest && !heldByFile(latest, item) ? latest : null;
    if (body.action === 'back') {
      if (replaced?.kind !== 'aside') throw no('that question was not put aside.');
      // The words written before stay, for the field.
      const { n: _, compared: __, ...rest } = replaced;
      if (rest.words) await store.replace(replaced.n, { ...rest, kind: 'kept' });
      else await store.drop(replaced.n);
      return { message: SAID.back };
    }
    const record = {
      kind: body.action === 'save' ? 'answer' : body.action,
      baseline: list.name, edition, code: item.code, question: item.question.text, day: localDay(now),
      ...(body.action === 'save' && { words: cleanAnswer(body.words, body.keep), keep: keepOf(body.keep) }),
      // The file can hold an answer already when a question is asked again: on the same day that one is not this one.
      ...(body.action === 'save' && item.answer && waitsFor(item) && { after: item.answer.day }),
      // "I don't know" and "Not now" never throw away what was written and not sent.
      ...(body.action !== 'save' && replaced?.words && { words: replaced.words, keep: replaced.keep }),
      ...(body.action === 'aside' && { compared: list.compared ?? '' }),
    };
    if (replaced) await store.replace(replaced.n, record);
    else await store.add((records.at(-1)?.n ?? 0) + 1, record);
    return { message: SAID[body.action] };
  } finally {
    busy.delete(lock);
  }
}
