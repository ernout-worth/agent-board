// Answers to the open questions of a brief, on disk: data/<project>/answers/<brief>/<n>.json
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dirOf = (root, id, slug) => join(root, 'data', id, 'answers', slug);

/** { [brief slug]: [answer] }, each list in the order the answers were given. */
export async function readAnswers(root, id) {
  const base = join(root, 'data', id, 'answers');
  const out = {};
  for (const slug of await readdir(base).catch(() => [])) {
    const list = [];
    for (const name of (await readdir(join(base, slug)).catch(() => [])).filter((n) => /^\d+\.json$/.test(n))) {
      const answer = await readFile(join(base, slug, name), 'utf8').then(JSON.parse).catch(() => null);
      if (answer?.n) list.push(answer);
    }
    if (list.length) out[slug] = list.sort((a, b) => a.n - b.n);
  }
  return out;
}

/** Saves the answer under the next free number. A file is never replaced. */
export async function writeAnswer(root, id, slug, answer) {
  const dir = dirOf(root, id, slug);
  await mkdir(dir, { recursive: true });
  for (let n = answer.n; ; n++) {
    try {
      await writeFile(join(dir, `${n}.json`), JSON.stringify({ ...answer, n }, null, 2), { flag: 'wx' });
      return { ...answer, n };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

/** Only the status changes. The answer's other words stay as they were given. */
export async function markAnswers(root, id, slug, n, status) {
  const file = join(dirOf(root, id, slug), `${n}.json`);
  const answer = JSON.parse(await readFile(file, 'utf8').catch(() => { throw new Error(`There is no answer ${n} for the brief "${slug}".`); }));
  await writeFile(file, JSON.stringify({ ...answer, status, doneAt: new Date().toISOString() }, null, 2));
}
