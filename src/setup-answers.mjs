// Your answers about what a project has set up, on this computer only: data/<project>/setup/<point>.json, one file per point,
// so two writers never lose each other's answer. Saved through src/store.mjs.
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { POINTS } from './setup-points.mjs';
import { saveJson } from './store.mjs';

export const ANSWERS = ['yes', 'later', 'no'];

const dirOf = (root, id) => join(root, 'data', id, 'setup');
const fileOf = (root, id, point) => join(dirOf(root, id), `${point}.json`);

/** The point with this id, or an error that names the ones that exist. */
export function pointOf(point) {
  const found = POINTS.find((p) => p.id === point);
  if (!found) throw new Error(`There is no point "${point ?? ''}". Choose from ${POINTS.map((p) => p.id).join(', ')}.`);
  return found;
}

/** { answers: { [point]: { answer, at, moment } }, broken: { [point]: why } }. A file that can't be read is in `broken`, never "no answer". */
export async function readSetupAnswers(root, id) {
  const answers = {};
  const broken = {};
  for (const { id: point } of POINTS) {
    try {
      const value = JSON.parse(await readFile(fileOf(root, id, point), 'utf8'));
      if (!ANSWERS.includes(value?.answer)) throw new Error(`it has no answer of ${ANSWERS.join(', ')}`);
      answers[point] = value;
    } catch (e) {
      if (e.code !== 'ENOENT') broken[point] = `Your answer in data/${id}/setup/${point}.json could not be read: ${e.message}`;
    }
  }
  return { answers, broken };
}

/** Refuses an unknown point and an unknown answer. `open` is what takes an answer away. */
export function checkSetupAnswer(point, answer) {
  pointOf(point);
  if (answer !== 'open' && !ANSWERS.includes(answer)) throw new Error(`The answer is ${ANSWERS.join(', ')} or open, not "${answer ?? ''}".`);
}

/** Saves the answer to one point, replacing the one before. `moment` is the moment reached then. */
export async function saveSetupAnswer(root, id, point, answer, moment, now = new Date()) {
  checkSetupAnswer(point, answer);
  if (answer === 'open') throw new Error('open is not saved: it takes the answer away.');
  await mkdir(dirOf(root, id), { recursive: true });
  // That the questions were asked at the start of the project stays, also when this point is answered again later.
  const before = await readFile(fileOf(root, id, point), 'utf8').then(JSON.parse).catch((e) => {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return null;
    throw e;
  });
  const start = moment !== 'start' && (before?.start || before?.moment === 'start');
  await saveJson(fileOf(root, id, point), { answer, at: now.toISOString(), moment, ...(start && { start: true }) }, { newline: true });
}

/** Takes the answer to one point away. */
export async function removeSetupAnswer(root, id, point) {
  pointOf(point);
  await rm(fileOf(root, id, point), { force: true });
}
