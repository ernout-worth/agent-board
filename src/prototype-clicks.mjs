// The two clicks of the tab Prototype that save something: ask a plan for the ticked stories, and leave a story out or
// bring it back. The server has checked the host, the page and the form. Nothing here writes on GitHub. The demo keeps
// what was chosen in memory and writes no file.
import { bringBack, leaveOut, makeAsk } from './prototype-asks.mjs';
import { withChoices } from './prototype-decisions.mjs';
import { prototypeView } from './prototype.mjs';
import { Refused } from './requests.mjs';

const NOT_VALID = 'The request is not valid. Reload the page.';
const NOT_SAVED = 'The board could not save it on this computer.';
const MOST_AT_ONCE = 500;

const isStory = (s) => typeof s === 'string' && /^P[1-9]\d*$/.test(s);

/** What was clicked, as the page sends it, or a refusal. `version` is the version of the stories the user saw. */
function clicked(what, body) {
  const plan = what === 'plan';
  const stories = plan ? body.stories : [body.story];
  if (!Array.isArray(stories) || stories.length > MOST_AT_ONCE || !stories.every(isStory)) throw new Refused(NOT_VALID);
  if (!stories.length) throw new Refused('No story is chosen.');
  if (!plan && typeof body.out !== 'boolean') throw new Refused(NOT_VALID);
  const back = !plan && !body.out;
  if (!back && !Number.isInteger(body.version)) throw new Refused(NOT_VALID);
  return { plan, back, stories, version: back ? null : body.version };
}

/** The same in the demo: what the page shows decides, and the choice stays in memory. */
async function inDemo(demo, project, { plan, back, stories, version }, tickets) {
  const found = demo.prototype(project.id);
  const { issues, stillWork } = await tickets();
  const view = withChoices(prototypeView(found, { issues, stillWork }), demo.prototypeChoices());
  if (back) {
    if (!demo.prototypeChoices().leftOut[stories[0]]) throw new Refused(`Story ${stories[0]} was not left out.`);
    return demo.leaveStory(stories[0], false);
  }
  if (version !== view.version) throw new Refused('There is a newer version of the stories. Read them again and choose again.');
  const todo = new Set(view.epics.flatMap((e) => e.stories).filter((s) => s.state === 'todo').map((s) => s.id));
  const not = stories.find((s) => !todo.has(s));
  if (not) throw new Refused(`Story ${not} is not there to be chosen any more.`);
  if (plan) demo.askStories(stories);
  else demo.leaveStory(stories[0], true);
}

/**
 * Does a click (`what` is 'plan' or 'left-out') and gives the sentence for the page, or refuses with one. `tickets`
 * reads GitHub now and gives { issues, stillWork } of the user's own tickets; it throws when GitHub can't be read.
 */
export async function prototypeClick(what, body, { root, project, tickets, demo = null }) {
  if (!project.prototype) throw new Refused(`${project.name} has no prototype.`);
  const click = clicked(what, body);
  const { plan, back, stories, version } = click;
  const done = plan ? 'Asked.' : back ? `Story ${stories[0]} is back.` : `Story ${stories[0]} is left out.`;
  if (demo) {
    await inDemo(demo, project, click, tickets);
    return done;
  }
  try {
    if (plan) await makeAsk(root, project, stories, { tickets, version });
    else if (back) await bringBack(root, project, stories[0]);
    else await leaveOut(root, project, stories[0], { tickets, version });
  } catch (e) {
    // A disk that is full or a folder that can't be written: what the system says is no use to the user.
    if (e instanceof Refused || !e.code) throw e;
    console.error(`The tab Prototype of ${project.name}: ${e.message}`);
    throw new Refused(NOT_SAVED);
  }
  return done;
}
