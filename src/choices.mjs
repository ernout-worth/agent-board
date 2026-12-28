// The choices the lead puts to the user in the chat, on disk: data/<project>/choices/<n>.json
// A choice has the shape of a question in a brief, and is read with questions(). The board never makes one: only the lead does,
// with `node team.mjs ask`, at the moment he asks it in the chat. It stays on this computer, and a choice is saved only through src/store.mjs.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { questions } from '../public/brief.js';
import { chatHref } from './local.mjs';
import { saveJson, saveNext } from './store.mjs';

const dirOf = (root, id) => join(root, 'data', id, 'choices');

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

/**
 * All choices of a project, by number, and one line for each file that could not be read (not JSON, or without a number, a question or options),
 * so the board can say it did not see a choice instead of saying nothing waits.
 */
export async function readChoiceFiles(root, id) {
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

/** All choices of a project, by number. */
export const readChoices = async (root, id) => (await readChoiceFiles(root, id)).choices;

/** Saves the choice under the next free number. A file is never replaced, also when two are saved at the same time. Gives the choice with its number. */
export async function writeChoice(root, id, choice) {
  const dir = dirOf(root, id);
  await mkdir(dir, { recursive: true });
  const first = Math.max(0, ...(await readChoices(root, id)).map((c) => c.n)) + 1;
  const n = await saveNext(dir, first, (at) => ({ n: at, ...choice }));
  return { n, ...choice };
}

/** Marks a choice as done: the user answered in the chat, or it no longer applies. Only the status and the time change. Throws when there is none, or it is done already. */
export async function finishChoice(root, id, n) {
  const choice = (await readChoices(root, id)).find((c) => c.n === Number(n));
  if (!choice) throw new Error(`There is no choice ${n ?? ''} for this project.`);
  if (choice.status === 'done') throw new Error(`Choice ${choice.n} is done already.`);
  await saveJson(join(dirOf(root, id), `${choice.n}.json`), { ...choice, status: 'done', doneAt: new Date().toISOString() });
}

/** What the page gets: the choices that still wait, in the order the lead asked them, each with the address of its chat. */
export const choicesOnPage = (choices) => choices.filter((c) => c.status === 'open').map(({ n, at, item, q, advice, options, chat }) => ({ n, at, item, q, advice, options, chat: chat ?? null, href: chat ? chatHref(chat) : null }));

/** One line per open choice, for the lead: the number, the question and how long it has been there. */
export function choiceLines(choices, now = Date.now()) {
  return choices.filter((c) => c.status === 'open').map((c) => {
    const min = Math.max(0, Math.round((now - Date.parse(c.at)) / 60_000));
    const age = min < 1 ? 'just now' : min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`;
    return `${c.n}: ${c.q.replace(/\s+/g, ' ').slice(0, 160)} (asked ${age === 'just now' ? age : `${age} ago`})`;
  });
}
