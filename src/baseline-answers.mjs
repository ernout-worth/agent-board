// The user's answers to the questions about a baseline (AB-348): one file each in data/<project>/baseline-answers/, on this
// computer only. This is the only code that knows that folder, and only the board's server may use it: nothing for the team
// reads it. An answer is { kind: 'answer', baseline, edition, code, question, words, day, keep }; "I don't know" is
// { kind: 'unknown', …, day } and "Not now" { kind: 'aside', …, day, compared }. Either keeps the `words` and `keep` of an
// answer that was not sent, and after "Put back" such a record is { kind: 'kept' }. Where an answer is, is worked out
// (public/baseline-questions-tab.js) and never saved.
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { answersOf, heldByFile, keepOf, keyOf, seenOf } from '../public/baseline-questions-tab.js';
import { answerLine, inUse, parseBaselines, waitsFor } from '../public/baselines.js';
import { localDay } from '../public/baselines-again.js';
import { MAX_REQUEST, PUBLIC_NOW, RUNNING } from '../public/request.js';
import { privateOnly } from './private-only.mjs';
import { looksSecret } from './post-check.mjs';
import { plain } from './request-issue.mjs';
import { Refused, requestState } from './requests.mjs';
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

const withoutNumber = ({ n: _, ...record }) => record;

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
  if (clean.includes('--!>')) throw new Refused('Take “--!>” out of your answer: it would break the file.');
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
 * question, line, under }. Everything that leaves is made from this and nothing else. The line of an answer that stays here is
 * made from its day alone, so neither its words nor their length can be told from the result. `under` leaves nowhere: it is the
 * answer the file has under the question now, or null, so the command replaces no other one.
 */
export const linesToSend = (model, records, out = []) => answersOf(model, records, out).entries
  .filter((e) => e.state === 'answered')
  .map(({ list, item, answer }) => ({ baseline: list.name, edition: list.edition, code: item.code, question: item.question.text, line: answerLine(answer.day, forFile(answer)), under: item.answer ? answerLine(item.answer.day, item.answer.words) : null }));

const busy = new Set();
// The projects whose answers are being sent: their answers don't change until that is done (AB-349).
const sending = new Set();

// Records are read and written back in one turn per project, so no click writes old words over newer ones.
const turns = new Map();
function inTurn(key, work) {
  const done = (turns.get(key) ?? Promise.resolve()).then(work);
  turns.set(key, done.catch(() => {}));
  return done;
}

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

const SAID = { move: 'Answer saved.', put: 'It goes along with your next “I’m done”.', save: 'Answer saved.', unknown: 'Noted that you don’t know.', aside: 'Put aside.', back: 'Put back.' };

/**
 * One click on a question. `body` is { action: 'save'|'unknown'|'aside'|'back'|'put'|'move', version, baseline, edition, code,
 * question, words, keep }, as the page showed the question. 'move' changes only the place of an answer: its words are the
 * record's own, whatever an old window holds. `load` gives what the board last read; nothing is asked of GitHub.
 * Throws `Refused` with the reason, and then nothing is saved.
 */
export async function answerClick({ root, project, body, securityRole, load, list: requests = async () => [], now = new Date(), store = onDisk(root, project.id) }) {
  const no = (why) => new Refused(`Nothing was saved: ${why}`);
  if (!Object.hasOwn(SAID, body?.action)) throw no('that is not something you can do here.');
  if (!securityRole) throw no('the security specialist is not on for this project.');
  const entry = await load();
  if (entry.error) throw no(entry.error);
  const { isPrivate, baselines = null, prs = [] } = entry.data ?? {};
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
  const turn = JSON.stringify([root, project.id]);
  try {
    return await inTurn(turn, async () => {
      if (sending.has(project.id)) throw no('your answers are being sent right now. Try again in a moment.');
      // A window that was not drawn again since the send: what is on its way is not changed (AB-349).
      if (linesOut(await requests(), prs, baselines.version).some((l) => keyOf(l) === key)) throw no('this answer was sent already and is on its way.');
      const records = await store.read();
      // Answered, and the words are not in the file: they can be put in it after all, or given again (AB-349).
      const unwritten = Boolean(item.answer) && item.answer.words === null && !waitsFor(item);
      if (body.action === 'put') {
        const own = records.findLast((r) => keyOf(r) === key && heldByFile(r, item));
        if (!unwritten || !own) throw no('that answer is not on this computer any more. Read the page again.');
        const { n: _, after: __, ...rest } = own;
        await store.add((records.at(-1)?.n ?? 0) + 1, { ...rest, keep: 'file', words: cleanAnswer(rest.words, 'file'), saw: seenOf(item.answer) });
        return { message: SAID.put };
      }
      if (body.action === 'move') {
        const shown = answersOf(model, records).entries.find((e) => e.key === key && e.state === 'answered');
        if (!shown) throw no('that answer can’t be moved any more. Read the page again.');
        const { n, ...rest } = shown.answer;
        const keep = keepOf(body.keep);
        await store.replace(n, { ...rest, keep, words: cleanAnswer(rest.words, keep) });
        return { message: SAID.move };
      }
      // It waits, or it has an answer that was not sent and can still be changed.
      if (!(unwritten && body.action === 'save') && !answersOf(model, records).entries.some((e) => e.key === key)) throw no('that question does not wait for you any more.');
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
        ...(body.action === 'save' && item.answer && { saw: seenOf(item.answer) }),
        // "I don't know" and "Not now" never throw away what was written and not sent.
        ...(body.action !== 'save' && replaced?.words && { words: replaced.words, keep: replaced.keep }),
        ...(body.action === 'aside' && { compared: list.compared ?? '' }),
      };
      if (replaced) await store.replace(replaced.n, record);
      else await store.add((records.at(-1)?.n ?? 0) + 1, record);
      return { message: SAID[body.action] };
    });
  } finally {
    busy.delete(lock);
  }
}

const KIND = 'baseline-answers';

/** The lines that were sent and that the file, at this `version`, does not hold yet: of a request that runs, or one just merged. */
export const linesOut = (requests, prs, version) => requests
  .filter((r) => r.kind === KIND)
  .filter((r) => {
    const state = requestState(r, prs);
    return RUNNING.includes(state) || (state === 'merged' && r.version === version);
  })
  .flatMap((r) => r.lines ?? []);

/** The same lines, sign for sign, and no more. */
const asText = (lines) => JSON.stringify(lines.map((l) => [l?.baseline, l?.edition ?? null, l?.code, l?.question, l?.line]));

/**
 * "Send": `body` is { version, lines }, what was on the screen. Nothing of it is sent: the lines are made again here, and one
 * that differs refuses the click. `load` gives the last reading, with the privacy asked anew, `askPrivate` asks right before the first thing goes
 * there whether the repository is private, and only `true` goes on. A clear "public" sets every answer that was not sent to
 * stay here. `list` gives the requests, `create` makes the issue and `save` keeps the request.
 */
export async function sendClick({ root, project, body, securityRole, load, askPrivate, list, create, save, now = new Date(), store = onDisk(root, project.id) }) {
  const no = (why) => new Refused(`Nothing was sent: ${why}`);
  if (!securityRole) throw no('the security specialist is not on for this project.');
  if (sending.has(project.id)) throw no('your other click is still being handled.');
  sending.add(project.id);
  try {
    const entry = await load();
    if (entry.error) throw no(entry.error);
    const { prs = [], baselines = null } = entry.data ?? {};
    if (!baselines?.text || baselines.version !== body?.version) throw no('the comparison changed since you opened it. Read what is there now.');
    const model = parseBaselines(baselines.text);
    const requests = await list();
    if (requests.some((r) => r.kind === KIND && RUNNING.includes(requestState(r, prs)))) throw no('your earlier answers are still on their way. Wait until that pull request is merged or closed.');
    // In turn, so a click that was being saved is in.
    const turn = JSON.stringify([root, project.id]);
    const records = await inTurn(turn, () => store.read());
    const out = linesOut(requests, prs, baselines.version);
    const lines = linesToSend(model, records, out);
    if (!lines.length || !Array.isArray(body.lines) || asText(body.lines) !== asText(lines)) throw no('your answers or the questions changed since you saw them. Read what is there now.');

    let isPrivate;
    try {
      isPrivate = await askPrivate();
    } catch {
      isPrivate = undefined;
    }
    if (isPrivate === false) {
      // One the file holds was sent long ago, and stays.
      await inTurn(turn, async () => {
        const items = inUse(model).flatMap((list) => list.items.map((item) => [list, item]));
        for (const record of records) {
          const item = items.find(([list, x]) => list.name === record.baseline && (list.edition ?? null) === record.edition && x.code === record.code)?.[1];
          if (record.keep === 'file' && !heldByFile(record, item)) await store.replace(record.n, withoutNumber({ ...record, keep: 'here' }));
        }
      });
      throw no(`the repository of ${project.name} ${PUBLIC_NOW}, so everyone could read your answers. They stay on this computer.`);
    }
    if (privateOnly(isPrivate, 'request')) throw no('GitHub did not say whether the repository is private. Try again in a moment.');

    const codes = [...new Set(lines.map((l) => plain(l.code)))].join(', ');
    let request = { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: KIND, tab: 'security', path: 'docs/security-baselines.md', version: baselines.version, lines, title: codes.slice(0, 200), text: `Your answers about: ${codes}`, at: now.toISOString(), issue: null, pr: null, status: 'new' };
    let issue;
    try {
      issue = (await create(request, isPrivate))?.number ?? null;
    } catch (e) {
      throw no(e.message);
    }
    if (!issue) throw new Refused('GitHub made the issue but did not say its number, so nothing was saved here. Look at the project’s issues on GitHub.');
    request = { ...request, issue };
    try {
      await save(request);
    } catch {
      throw new Refused(`The issue #${issue} was made on GitHub, but the request could not be saved on this computer. Close that issue there and try again.`);
    }
    return { message: 'Sent. The lead starts the security specialist.' };
  } finally {
    sending.delete(project.id);
  }
}
