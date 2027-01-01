// The overview: what waits for the user in every project, side by side. Nothing is worked out here that a project's own data doesn't have.
import { laterOf, unreadOf, waitingOf } from '../public/decision.js';
import { OVERVIEW_ID } from './setup.mjs';

/** The projects the board can show: one with the id of the overview would have no address. */
export const usable = (projects) => projects.filter((p) => p.id !== OVERVIEW_ID);

/**
 * One project as the overview holds it: only what `waitingOf` lists, so the page draws the rows Home draws. A chat's line is in it, like in the project's own data.
 * `d` is what the server answers for the project.
 */
export function waitingPart(d) {
  const waiting = waitingOf(d);
  // What is better merged later is not waiting, but the overview says how many there are and shows them.
  const cards = [...waiting.filter((x) => x.card).map((x) => x.card), ...laterOf(d)];
  return {
    id: d.id,
    name: d.name,
    auto: d.auto,
    pause: d.pause,
    atWork: d.atWork,
    readAt: d.readAt ?? null,
    ...(d.reading && { reading: true }),
    cards,
    briefs: d.briefs.filter((b) => cards.some((c) => c.id === `brief-${b.slug}`)),
    chats: waiting.filter((x) => x.chat).map((x) => x.chat),
    choices: waiting.filter((x) => x.choice).map((x) => x.choice),
    // Only the number: the map stays with the project.
    specQuestions: waiting.find((x) => x.specs)?.specs ?? 0,
    // Only the number: a question is somebody's text and stays with the project.
    baselineQuestions: waiting.find((x) => x.baselineQuestions !== undefined)?.baselineQuestions ?? 0,
    ...(waiting.some((x) => x.baselineUnsent) && { baselineUnsent: waiting.find((x) => x.baselineUnsent).baselineUnsent }),
    // The built stories of the prototype to choose about, with their titles.
    prototypeChanged: waiting.find((x) => x.prototype)?.prototype ?? [],
    // The first thing that could not be read and could hold work, in one line. The rows that could be read still show.
    problem: unreadOf(d),
  };
}

/** A project that could not be read: its reason, and its pause when the board knows it. */
const failed = ({ id, name }, reason, pause) => ({ id, name, ...(pause && { pause }), error: String(reason?.message ?? reason ?? 'Unknown error').split('\n')[0] });

/** All projects read side by side. One that cannot be read has `error` and the others still show. `read(project)` gives the data of one project, `pauseOf(project)` its pause, which is there also then. */
export async function overviewOf(projects, read, pauseOf = async () => undefined) {
  const settled = await Promise.allSettled(projects.map((p) => read(p)));
  const list = await Promise.all(settled.map(async (s, i) => (s.status === 'fulfilled' ? waitingPart(s.value)
    : failed(projects[i], s.reason, await pauseOf(projects[i]).catch(() => undefined)))));
  const times = list.map((p) => p.readAt).filter(Boolean);
  return { projects: list, readAt: times.length ? Math.min(...times) : null, ...(list.some((p) => p.reading) && { reading: true }) };
}
