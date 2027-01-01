// The step that merges one pull request without a click (AB-333): it looks once more, and only then merges. Besides the
// button on the page this is the one place that merges on GitHub. The server gives it what only it has.
import { mayMerge, mergeRecord, squashMessage } from './actions.mjs';
import { createMerge, endMerge } from './auto.mjs';
import { commitMessages, mergePr, readPullAndTickets, readRollouts } from './github.mjs';
import { readRemembered } from './project.mjs';
import { attachCompares } from './releases.mjs';

/** What goes into the file of a try, for a later look back (AB-258). The demo has no memory of its own to add. */
async function recordOf({ root, demo }, project, card, cards, position) {
  const memory = demo ? {} : (await readRemembered(root, project.id, null)).tickets;
  return mergeRecord(card, { cards, position, specialist: card.autoMerge.specialist, memory });
}

/**
 * Merges one pull request without a click, in its line. Everything is read again: it and its tickets from GitHub, the rest from
 * this computer. On the widest position (AB-259) also the releases document and what was merged under its paths. Then, in one go that a click on Pause or on the switch comes before or after: write down the attempt, and merge.
 * Gives true when it was tried.
 *
 * `server` is what only the server has: `root` and `demo`, `askFresh`, `projectData` and `endOf` as the server uses them
 * itself, `setAgain` for why the look could not go on, `readAgain` to read GitHub anew after a merge, and the `pauses`
 * and `switches`.
 */
export async function mergeByItself(server, project, { number, tickets }) {
  const { root, demo, askFresh, projectData, setAgain, endOf, readAgain, pauses, switches } = server;
  let asked = null;
  let messages = [];
  const wide = !demo && (await switches.look(project.id)).merge.all === true;
  if (!demo) {
    try {
      // First what takes time and decides nothing, so little can change after the last look.
      messages = await commitMessages(project, number);
      asked = await askFresh(project, (repo, account) => readPullAndTickets(repo, account, number, tickets));
      // Only here, right before a merge: GitHub is asked sparingly. What was read stays with this look.
      if (wide) {
        const rollouts = await readRollouts(project.repo, project.account);
        // What was merged not known: the card says so, and a later look tries again.
        if (rollouts?.error) throw new Error(rollouts.error);
        asked = { ...asked, data: { ...asked.data, releases: rollouts && attachCompares(rollouts, new Map()), releasesUnread: null } };
      }
    } catch (e) {
      setAgain(project, number, 'The board could not read this pull request and its tickets again just before merging. It tries again.');
      throw e;
    }
  }
  setAgain(project, number, null);
  const data = await projectData(project, false, false, asked);
  const card = data.cards.find((c) => c.pr?.number === number);
  // `stale`: the rest of the project could not be read lately.
  if ((!demo && (asked.stale || data.problems.length)) || !card || card.column !== 'review' || !mayMerge(card)) return false;
  const { pr } = card;
  const { position } = card.autoMerge;
  // Chosen while this look was reading: the next look reads for it.
  if (!demo && position === 'all' && !wide) return false;
  const merge = { pr: number, headSha: pr.headSha, ticket: card.key ?? null, at: new Date().toISOString(), result: 'merging', ...(await recordOf(server, project, card, data.cards, position)) };
  let refused = null;
  const tried = await pauses.whilePlaying(project.id, () => switches.whileOn(project.id, 'merge', async () => {
    if (demo) return demo.mergeByItself(merge);
    if (!(await createMerge(root, project.id, merge))) return false;
    await mergePr(project, { number, headSha: pr.headSha, ...squashMessage(pr, messages) }).catch((e) => (refused = e));
    return true;
  }, position));
  if (!tried.value?.value) return false;
  if (demo) return true;
  try {
    // Only what GitHub says counts. Not merged, and no refusal either? Then a later look finds out (`endCutOff`).
    if (refused && !refused.cut) {
      // GitHub's reason first: the question after it can fail, and then a later look still has it.
      merge.reason = refused.message;
      await endMerge(root, project.id, merge);
    }
    await endOf(project, merge, merge.reason ? { result: 'refused' } : null);
    // The tickets it closed, and what now conflicts.
    await readAgain(project);
  } catch (e) {
    console.error(`The board could not ask what came of merging PR #${number} of ${project.id}:`, e.message);
  }
  return true;
}
