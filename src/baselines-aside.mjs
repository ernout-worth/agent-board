// "Put aside" on the advice to compare with the baselines again: kept on this computer only, in
// data/<project>/baselines-aside.json, as { at, compared }: when, and the latest day of a comparison at that moment.
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseBaselines } from '../public/baselines.js';
import { counts } from '../public/baselines-again.js';
import { Refused } from './requests.mjs';
import { readJsonFile, saveJson } from './store.mjs';

export const asideFile = (root, id) => join(root, 'data', id, 'baselines-aside.json');

const isAside = (x) => typeof x?.at === 'string' && !Number.isNaN(Date.parse(x.at)) && /^\d{4}-\d{2}-\d{2}$/.test(x?.compared ?? '');

/** What is kept, or null: nothing is, or the file can't be read. Then the advice shows again. */
export const readAside = async (root, id, unread = []) => (await readJsonFile(asideFile(root, id), { check: (x) => (isAside(x) ? null : 'is not in this form'), line: (name, why) => `${name} ${why}, so the advice to compare again is not put aside.`, unread })) ?? null;

async function writeAside(root, id, kept) {
  const file = asideFile(root, id);
  await mkdir(dirname(file), { recursive: true });
  await saveJson(file, kept);
}

/** Does the job "The baselines" have a model of its own in team/settings.json, other than the specialist's? Without the file the board says nothing of it. */
export async function baselinesJob(file) {
  const role = (await readJsonFile(file))?.roles?.security;
  return { strong: Boolean(role?.jobs?.baselines?.model) && role.jobs.baselines.model !== role.model };
}

/** A click on "Put aside", checked against the comparison as GitHub has it now. Throws `Refused` with the reason. */
export async function putAside({ root, project, body, securityRole, load, now = new Date(), save = (kept) => writeAside(root, project.id, kept) }) {
  const no = (why) => new Refused(`Nothing was put aside: ${why}`);
  if (!securityRole) throw no('the security specialist is not on for this project.');
  const entry = await load();
  if (entry.error) throw no(entry.error);
  const { isPrivate, baselines = null } = entry.data ?? {};
  if (isPrivate !== true) throw no('this is only done for a project with a private repository.');
  if (!baselines?.text || baselines.version !== body?.version) throw no('the comparison changed since you opened it. Read it again.');
  const compared = parseBaselines(baselines.text).lists.filter((l) => counts(l) && l.compared).map((l) => l.compared).sort().at(-1);
  if (!compared) throw no('no baseline in it was compared.');
  await save({ at: now.toISOString(), compared });
  return { message: 'Put aside.' };
}
