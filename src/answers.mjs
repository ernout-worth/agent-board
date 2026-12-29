// Answers to the open questions of a brief, on disk: data/<project>/answers/<brief>/<n>.json
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readFolders, readJsonDir, readJsonFile, saveJson, saveNext } from './store.mjs';

const dirOf = (root, id, slug) => join(root, 'data', id, 'answers', slug);

/** { [brief slug]: [answer] }, each list in the order the answers were given. */
export async function readAnswers(root, id, unread = []) {
  const base = join(root, 'data', id, 'answers');
  const out = {};
  for (const slug of await readFolders(base, { unread })) {
    const line = (name, why) => `The answer ${name} to the brief “${slug}” ${why}, so the lead does not get it.`;
    const list = (await readJsonDir(join(base, slug), { check: (a) => (a?.n ? null : 'has no number'), line, unread })).map((f) => f.value);
    if (list.length) out[slug] = list.sort((a, b) => a.n - b.n);
  }
  return out;
}

/** Saves the answer under the next free number. A file is never replaced. */
export async function writeAnswer(root, id, slug, answer) {
  const dir = dirOf(root, id, slug);
  await mkdir(dir, { recursive: true });
  const n = await saveNext(dir, answer.n, (at) => ({ ...answer, n: at }));
  return { ...answer, n };
}

/** Only the status changes. The answer's other words stay as they were given. */
export async function markAnswers(root, id, slug, n, status) {
  const file = join(dirOf(root, id, slug), `${n}.json`);
  const answer = JSON.parse(await readFile(file, 'utf8').catch(() => { throw new Error(`There is no answer ${n} for the brief "${slug}".`); }));
  await saveJson(file, { ...answer, status, doneAt: new Date().toISOString() });
}

const approveFile = (root, id, slug) => join(dirOf(root, id, slug), 'approve.json');

/** { [brief slug]: { at, status } } for the briefs the user approved on the board. */
export async function readApprovals(root, id, unread = []) {
  const base = join(root, 'data', id, 'answers');
  const out = {};
  // `readAnswers` names a folder that can't be opened, so this one does not say it again.
  for (const slug of await readFolders(base)) {
    const line = (name, why) => `The approval ${name} of the brief “${slug}” ${why}, so the lead does not get it.`;
    const approval = await readJsonFile(approveFile(root, id, slug), { check: (a) => (a?.at ? null : 'has no time'), line, unread });
    if (approval) out[slug] = approval;
  }
  return out;
}

/** Saves "the user approved this brief". Only this file is written; the brief itself never changes. */
export async function writeApproval(root, id, slug, approval) {
  await mkdir(dirOf(root, id, slug), { recursive: true });
  await saveJson(approveFile(root, id, slug), approval);
}

/** Only the status changes. */
export async function markApproval(root, id, slug, status) {
  const approval = JSON.parse(await readFile(approveFile(root, id, slug), 'utf8').catch(() => { throw new Error(`There is no approval for the brief "${slug}".`); }));
  await saveJson(approveFile(root, id, slug), { ...approval, status, doneAt: new Date().toISOString() });
}
