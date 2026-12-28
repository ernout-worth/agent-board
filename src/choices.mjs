// The choices the lead puts to the user in the chat, on disk: data/<project>/choices/<n>.json
// A choice has the shape of a question in a brief, and is read with questions(). The board never makes one: only the lead does,
// with `node team.mjs ask`, at the moment he asks it in the chat. It stays on this computer, and a choice is saved only through src/store.mjs.
// The user's answer on the board is kept apart, in data/<project>/choice-answers/<n>/<answer>.json: the choice itself is never changed by it.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { questions } from '../public/brief.js';
import { choiceAnswerRequest } from './actions.mjs';
import { chatHref } from './local.mjs';
import { saveJson, saveNext } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'choices');
const answersOf = (root, id, n) => join(root, 'data', id, 'choice-answers', String(Number(n)));

/** The longest question the board takes, in characters. */
export const MAX_CHOICE = 2000;

/** The chat of the lead: what Claude desktop gives every session, if it looks like a session. Otherwise null. */
export const chatOf = (env = process.env) => (/^local_[A-Za-z0-9-]+$/.test(env.CLAUDE_CODE_HOST_SESSION_ID ?? '') ? env.CLAUDE_CODE_HOST_SESSION_ID : null);

/**
 * The text of a question in the form of a brief (`- **Question?** help`, with two or three options indented under it, one of them starting with `Advies:`
 * or `Recommendation:`) as a choice. Throws an Error that says in plain words what is wrong; nothing is saved here.
 */
export function choiceFrom(text, { chat = null, now = new Date() } = {}) {
  const body = String(text ?? '').trim();
  if (!body) throw new Error('Give the question on stdin, in the form of a question in a brief: "- **Question?** help", then two or three options indented under it, one starting with "Advies:".');
  if (body.length > MAX_CHOICE) throw new Error(`The question is longer than ${MAX_CHOICE} characters. Make it shorter.`);
  const found = questions(body);
  if (!found) throw new Error('That is not a question in the form of a brief. Write "- **Question?** help", then two or three options indented under it.');
  if (found.length !== 1) throw new Error(`Put one question at a time on the board. There ${found.length === 0 ? 'is none' : `are ${found.length}`} here.`);
  const [x] = found;
  if (x.options.length < 2 || x.options.length > 3) throw new Error(`A choice has two or three options. This one has ${x.options.length}.`);
  if (!x.options.some((o) => o.advised)) throw new Error('Say which option you advise: start it with "Advies:".');
  return { at: now.toISOString(), status: 'open', item: x.item, q: x.q, advice: x.advice, options: x.options.map(({ text: t, detail, advised }) => ({ text: t, detail, advised })), chat };
}

/** The choice files of a project, by number, without the answers: what is saved again when a choice changes. */
async function readFiles(root, id) {
  const dir = dirOf(root, id);
  const choices = [];
  const problems = [];
  for (const name of (await readdir(dir).catch(() => [])).filter((f) => /^\d+\.json$/.test(f))) {
    let value;
    try {
      value = JSON.parse(await readFile(join(dir, name), 'utf8'));
    } catch (e) {
      problems.push(`Choice ${name} is not valid JSON: ${e.message}`);
      continue;
    }
    if (value?.n && value.q && Array.isArray(value.options)) choices.push(value);
    else problems.push(`Choice ${name} has no number, question or options, so it is not shown`);
  }
  return { choices: choices.sort((a, b) => a.n - b.n), problems };
}

/** The answers to choice `n` that can be read, in the order given, and one line for each that can't. */
async function readAnswerFiles(root, id, n) {
  const dir = answersOf(root, id, n);
  const answers = [];
  const notices = [];
  for (const name of (await readdir(dir).catch(() => [])).filter((f) => /^\d+\.json$/.test(f))) {
    const value = await readFile(join(dir, name), 'utf8').then(JSON.parse).catch(() => null);
    if (value?.n && value.question && value.status) answers.push(value);
    else notices.push(`Your answer ${name} to choice ${n} could not be read, so the lead does not get it`);
  }
  return { answers: answers.sort((a, b) => a.n - b.n), notices };
}

/**
 * All choices of a project, by number. An open choice with an answer the lead has not handled has it as `answer`.
 * `problems` has one line for each choice file that could not be read (not JSON, or without a number, a question or options),
 * so the board can say it did not see a choice instead of saying nothing waits. `notices` does the same for answers.
 */
export async function readChoiceFiles(root, id) {
  const { choices, problems } = await readFiles(root, id);
  const notices = [];
  const withAnswers = [];
  for (const choice of choices) {
    if (choice.status !== 'open') {
      withAnswers.push(choice);
      continue;
    }
    const read = await readAnswerFiles(root, id, choice.n);
    notices.push(...read.notices);
    // The question must be the same, so an answer never moves to another choice that got this number.
    const answer = read.answers.find((a) => a.status === 'new' && a.question === choice.item);
    withAnswers.push(answer ? { ...choice, answer } : choice);
  }
  return { choices: withAnswers, problems, notices };
}

/** All choices of a project, by number. */
export const readChoices = async (root, id) => (await readChoiceFiles(root, id)).choices;

/** Saves the answer under the next free number. A file is never replaced. */
export async function writeChoiceAnswer(root, id, n, answer) {
  const dir = answersOf(root, id, n);
  await mkdir(dir, { recursive: true });
  const saved = await saveNext(dir, answer.n, (at) => ({ ...answer, n: at }));
  return { ...answer, n: saved };
}

const giving = new Set();

/**
 * A click on an answer to choice `n`. `list` gives the choices of the project as they are now and `save` writes the answer;
 * both are passed in, so the demo and a test can use stand-ins. It reads and writes nothing on GitHub. Throws an Error with the reason in plain words.
 */
export async function giveChoiceAnswer({ project, n, body, list, save }) {
  const key = `${project}/${n}`;
  if (giving.has(key)) throw new Error('Your other answer is still being saved. Try again in a moment.');
  giving.add(key);
  try {
    const choice = (await list()).find((c) => c.n === Number(n));
    const answer = choiceAnswerRequest({ choice, question: body.question, picked: body.choice, own: body.own });
    await save(answer);
    return answer;
  } finally {
    giving.delete(key);
  }
}

/** Saves the choice under the next free number. A file is never replaced, also when two are saved at the same time. Gives the choice with its number. */
export async function writeChoice(root, id, choice) {
  const dir = dirOf(root, id);
  await mkdir(dir, { recursive: true });
  const first = Math.max(0, ...(await readFiles(root, id)).choices.map((c) => c.n)) + 1;
  const n = await saveNext(dir, first, (at) => ({ n: at, ...choice }));
  return { n, ...choice };
}

/**
 * Marks a choice as done: the lead handled the answer from the board, the user answered in the chat, or it no longer applies.
 * Only the status and the time change, of the choice and of the answer that waited. Throws when there is none, or it is done already.
 * Gives the answer that waited, or null: the lead may never have seen it, so the command says it.
 */
export async function finishChoice(root, id, n) {
  const choice = (await readFiles(root, id)).choices.find((c) => c.n === Number(n));
  if (!choice) throw new Error(`There is no choice ${n ?? ''} for this project.`);
  if (choice.status === 'done') throw new Error(`Choice ${choice.n} is done already.`);
  const doneAt = new Date().toISOString();
  // The answers first: when this stops halfway, the choice is still open and the command can be run again.
  const waited = (await readAnswerFiles(root, id, choice.n)).answers.filter((a) => a.status === 'new');
  for (const answer of waited) {
    await saveJson(join(answersOf(root, id, choice.n), `${answer.n}.json`), { ...answer, status: 'done', doneAt });
  }
  await saveJson(join(dirOf(root, id), `${choice.n}.json`), { ...choice, status: 'done', doneAt });
  return waited.find((a) => a.question === choice.item) ?? null;
}

/** What the page gets: the open choices, in the order the lead asked them, each with the address of its chat and, when the lead has not handled it, the answer. */
export const choicesOnPage = (choices) => choices.filter((c) => c.status === 'open').map(({ n, at, item, q, advice, options, chat, answer }) => ({ n, at, item, q, advice, options, chat: chat ?? null, href: chat ? chatHref(chat) : null, ...(answer ? { answer: { choice: answer.choice, own: answer.own, at: answer.at } } : {}) }));

/** One line per open choice the user has not answered, for the lead: the number, the question and how long it has been there. */
export function choiceLines(choices, now = Date.now()) {
  return choices.filter((c) => c.status === 'open' && !c.answer).map((c) => {
    const min = Math.max(0, Math.round((now - Date.parse(c.at)) / 60_000));
    const age = min < 1 ? 'just now' : min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`;
    return `${c.n}: ${c.q.replace(/\s+/g, ' ').slice(0, 160)} (asked ${age === 'just now' ? age : `${age} ago`})`;
  });
}

/** What an answer says, in one line: the option that was chosen, or the user's own words. */
export const givenWords = (answer) => (answer.choice ? `chose "${answer.choice}"` : `wrote "${String(answer.own).replace(/\s+/g, ' ')}"`);

/** One line per answer to a choice that the lead has not handled yet. */
export const answeredLines = (choices) => choices.filter((c) => c.status === 'open' && c.answer).map((c) => {
  return `Choice ${c.n}: "${c.item.replace(/\s+/g, ' ').slice(0, 160)}" ${givenWords(c.answer)}`;
});
