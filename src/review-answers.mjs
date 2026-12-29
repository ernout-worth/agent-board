// Answers to the questions of a review report, on disk: data/<project>/review-answers/<pr>/<n>.json
// The report itself is never changed, and nothing here talks to GitHub.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reviewAnswerRequest } from './actions.mjs';
import { readFolders, readJsonDir, saveJson, saveNext } from './store.mjs';

const dirOf = (root, id, pr) => join(root, 'data', id, 'review-answers', String(Number(pr)));

/** { [pr number]: [answer] }, each list in the order the answers were given. */
export async function readReviewAnswers(root, id, unread = []) {
  const base = join(root, 'data', id, 'review-answers');
  const out = {};
  for (const pr of (await readFolders(base, { unread })).filter((n) => /^\d+$/.test(n))) {
    const line = (name, why) => `Your answer ${name} to a question on PR #${pr} ${why}, so the lead does not get it.`;
    const list = (await readJsonDir(join(base, pr), { check: (a) => (a?.n && a.question ? null : 'has no number or question'), line, unread })).map((f) => ({ ...f.value, pr: Number(pr) }));
    if (list.length) out[Number(pr)] = list.sort((a, b) => a.n - b.n);
  }
  return out;
}

/** Saves the answer under the next free number. A file is never replaced. */
export async function writeReviewAnswer(root, id, answer) {
  const dir = dirOf(root, id, answer.pr);
  await mkdir(dir, { recursive: true });
  const n = await saveNext(dir, answer.n, (at) => ({ ...answer, n: at }));
  return { ...answer, n };
}

/** Only the status changes. The answer's words stay as they were given. */
export async function markReviewAnswer(root, id, pr, n, status) {
  const file = join(dirOf(root, id, pr), `${Number(n)}.json`);
  const answer = JSON.parse(await readFile(file, 'utf8').catch(() => { throw new Error(`There is no answer ${n} for PR #${pr}.`); }));
  await saveJson(file, { ...answer, status, doneAt: new Date().toISOString() });
}

const giving = new Set();

/**
 * A click on an answer. `pr` and `report` are as the server just read them; `list` gives the answers of this pull request as they are now
 * and `save` writes one. Both are passed in, so a test can use stand-ins. This is the whole of what an answer does: it reads nothing from GitHub and writes nothing there.
 * Throws an Error with the reason in plain words.
 */
export async function giveReviewAnswer({ project, pr, report, body, list, save }) {
  const key = `${project}/${pr.number}`;
  if (giving.has(key)) throw new Error('Your other answer is still being saved. Try again in a moment.');
  giving.add(key);
  try {
    const answer = reviewAnswerRequest({ pr, report, headSha: body.headSha, question: body.question, choice: body.choice, own: body.own, answers: await list() });
    await save(answer);
    return answer;
  } finally {
    giving.delete(key);
  }
}
