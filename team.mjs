// The lead's tool. Reads GitHub and local files; writes only in data/ and, for new,
// connect and prototype, the list of projects in config.json.
import { factsFor, noReviewBlocks, saveNoReview } from './src/no-review.mjs';
import { mkdir, readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMap } from './public/map.js';
import { parseSecurity } from './public/security.js';
import { baselineLines, parseBaselines, withAnswers } from './public/baselines.js';
import { specQuestionsOf } from './public/decision.js';
import { mergedInstructions, seenName, unseenMerges, answerInstructions, approveInstructions, choiceInstructions, fixInstructions, releaseInstructions, ideaInstructions, openEpics, reviewAnswerInstructions, reviewedInstructions, sortIdeaArgs, waitingReviewAnswers } from './src/actions.mjs';
import { answeredLines, choiceFrom, chatOf, choiceLines, finishChoice, givenWords, readChoiceFiles, readChoices, writeChoice } from './src/choices.mjs';
import { markAnswers, markApproval, readAnswers, readApprovals } from './src/answers.mjs';
import { brokenFixes, readFixes, removeFix, writeFix } from './src/fixes.mjs';
import { markShort } from './src/short.mjs';
import { markReviewAnswer, readReviewAnswers } from './src/review-answers.mjs';
import { keepReport } from './src/rounds.mjs';
import { addIdea, addTestTicket, readAccounts, readHead, readMap, readRepo, readSecurityDoc, sortIdea } from './src/github.mjs';
import { createMemory, patient } from './src/github-memory.mjs';
import { postTestTicket, testTicketRequests, testTicketRows } from './src/test-ticket.mjs';
import { markIdeaRequest, readIdeaRequests } from './src/idea-requests.mjs';
import { readAllSessions, readBriefs, readReports, readSessions, sessionStates } from './src/local.mjs';
import { lookbackProblems } from './src/outcomes.mjs';
import { readHandoffs } from './src/handoffs.mjs';
import { playWaits, readNotes, readPause, readPlayTaken, removeNote, savePlayTaken, writeNote } from './src/pause.mjs';
import { markRequest, prPatch, readRequests, requestInstructions, takenPatch, ticketPatch, waitingRequests, requestState } from './src/requests.mjs';
import { privateOnly } from './src/private-only.mjs';
import { readMapFiles } from './src/map-files.mjs';
import { dirOf, mapFile, readMerging, readProject, readSetup, readGitHub } from './src/project.mjs';
import { ownTicketChoice, ownTicketRefusal, readOwnTickets, REFUSED, saveOwnTicket } from './src/own-tickets.mjs';
import { createJson } from './src/store.mjs';
import { readTestQueue, runsText, takeTurn, testRunsOf } from './src/test-runs.mjs';
import { advicePairs, dependsPairs, readWaits, removeWait, waitFor, writeWait } from './src/waits.mjs';
import { itemsOf, readOrders, saveOrders, withOrder, withoutPr } from './src/merge-order.mjs';
import { checkSetupAnswer, readSetupAnswers, removeSetupAnswer, saveSetupAnswer } from './src/setup-answers.mjs';
import { knownOf, markTold, noteRelease, readReleaseNotes, readReleaseState, readTold, releaseStatus, takeRelease, wantRelease, warnRelease } from './src/release-notes.mjs';
import { askBoard, mayReleaseNow } from './src/release-may.mjs';
import { STANDINGS, arrangeOf, setupOf } from './src/setup-points.mjs';
import { findProject, newProject, put, setPrototype, readConfig, saveProjects, turnRole } from './src/setup.mjs';
import { checkStories, storiesJob } from './src/prototype.mjs';
import { askCommand, askLines, askRequests } from './src/prototype-asks.mjs';
import { partsFor } from './src/added-parts.mjs';
import { reportTold } from './src/refused-reports.mjs';
import { priorityRequests, tellPriority } from './src/priority.mjs';
import { refusedReader } from './src/refused-watch.mjs';
import { codeWatch, endOutright, guardedLooks, waitingReader, watchUntil } from './src/watch-guard.mjs';
import { asksForTry, readTests, saveStart, testReportProblems } from './src/test-reports.mjs';
import { KEPT_IN, readyFrom, saveReady, tryPlaceOf } from './src/try-ready.mjs';
import { renameProject, startProject, startSteps } from './src/start.mjs';
import { findCard, isGitHubTrouble, mapSummary, openText, privateRole, roleOn, waitingAnswers, waitingIdeas, partNames, reportProblems, reviewerFor, settingsProblems, startInstructions, statusText, waitingReviewLines, mistakeLine, otherRefusal, pausedRefusal, pausedText, unusableLine } from './src/team.mjs';
import { split, writersOf } from './src/writers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const USAGE = `A project is its code or its id.
node team.mjs install                      makes /team available in Claude
node team.mjs open <project>               where it stands, and what the last lead left
node team.mjs status <project>
node team.mjs next <project> "<what you do next>"   every role asks this before each step (team/pause.md)
node team.mjs play-taken <project> [time of the Play]   the lead sent every agent on after Play
node team.mjs priority-told <project> <epic|none>         the lead heard which epic has priority now
node team.mjs turn [--light] <project> <ticket> -- <command>   runs a test command when it is its turn (team/pause.md)
node team.mjs start <architect|designer|coder|reviewer|security|scrum> <project> [ticket, pr-<number> or brief] [--hard]
node team.mjs start <architect|designer|security> <project> request <number>
node team.mjs start tester <project> [<brief>]   without a brief: the user asked for the test
node team.mjs start coder <project> <ticket> <ticket> [...]   one coder builds a bundle
node team.mjs check-report <project> <PR number> [security] [--in <folder of the reviewer>]
node team.mjs report-told <project> <PR number>-<review|security> <mark>   the lead has the notice of a refused report
node team.mjs check-lookback <project> <plan>   checks the outcomes of a plan against the reports
node team.mjs check-test-report <project> <n>   checks the report of the tester
node team.mjs prototype <project> <folder | none>   names the folder of the prototype, or takes it away
node team.mjs check-prototype <project> [file]   checks the stories of the prototype, without a file the newest
node team.mjs prototype-build <project> P12 [P13 …]   the user chose stories to have built: saves the choice, a go for a plan only
node team.mjs prototype-brief <project> <n>   writes the brief of that choice for the architect
node team.mjs prototype-taken <project> <n>   you picked up the click "Update the stories"; watch does not hand it out again
node team.mjs prototype-drop <project> <n> [P12 …]   gives the whole choice, or some of its stories, free again
node team.mjs start reviewer <project> <ticket> [...] ready   the reviewer stands by, before there is a pull request
node team.mjs start architect <project> lookback   one look-back over what waits "For the architect" in status
node team.mjs start architect <project> map
node team.mjs start architect <project> context   one proposal for the modules and short versions of what is there
node team.mjs start architect <project> prototype-stories   the architect writes the stories of the prototype
                                        add: --lead <your model> <your effort>
node team.mjs map <project> [file]         checks the map of the specs, with the folder map/ next to a map.md
node team.mjs short <project> <file>       writes the line "Short text checked" under "## In short" of an ADR or design rule
node team.mjs security <project> [file]    checks the threat model in docs/security.md
node team.mjs start security <project> threat-model
node team.mjs baselines <project> [file]   checks the comparison with the baselines in docs/security-baselines.md
node team.mjs baselines <project> <file> answers <n>   puts the answers of request <n> under their questions
node team.mjs start security <project> baselines
node team.mjs new ["<name>"]             starts a project without a repository, with an empty brief
node team.mjs setup <project>              what the project has set up, and where each point stands
node team.mjs setup <project> <point> yes|later|no|open   saves your answer; open takes it away. It turns nothing on
node team.mjs role <project> <role> on|off  turns a per-project role on or off: security (private repository only), tester (on until off)
node team.mjs name <project> "<name>"
node team.mjs connect <project> <folder> [GitHub account]
node team.mjs watch [project]            waits until a report of a reviewer lies refused, or the user asks for a fix, answers a question or a choice, approves a brief, types an idea or asks to change a decision on the board, stories of a prototype are chosen, or the board merged by itself, or which epic has priority changes
node team.mjs merged-seen <project> <PR number> [commit]   the lead handled what the board merged, or did not merge, by itself
node team.mjs fix-sent <project> <PR number>
node team.mjs may-release <project> <environment> <n> [--pr <number>]   asks the running board whether release n may begin; with --pr whether that pull request may be merged for it
node team.mjs release <project> <environment> "<reason>"   a good moment for a release: the board decides at its next look
node team.mjs release-taken <project> <environment> <n>   the lead has that release
node team.mjs release-note <project> <environment> <n> "<why>"   why it hasn't begun, or what went wrong: the card shows it
node team.mjs release-warn <project> <environment> "<what changes>" | off   the next release may change or remove test data
node team.mjs own-ticket <project> <PR number> <ticket>   gives the open minor findings to fix now one ticket of their own; the pull request goes on
node team.mjs no-review <project> <PR number> "<why>"   a small change of text goes to "Your review" without a review; newest commit only
node team.mjs wait <project> <PR number> <ticket> "<reason>"   advises to merge that ticket first: the board asks only for an important finding
node team.mjs wait <project> <PR number> step "<what has to happen first>"   the same, for a step of the user, until "off"
node team.mjs wait <project> <PR number> off
node team.mjs order <project> <PR> <PR> [...] "<reason>"   the order of merging, first to last: every list of pull requests follows it, and so does the board when it merges
node team.mjs order <project> <PR> off    takes a pull request out of its order
node team.mjs brief-done <project> <brief> <answer number | approve>
node team.mjs review-answer-done <project> <PR number> <answer number>
node team.mjs ask <project>               puts a choice for the user on the board; the question comes on stdin, as a question in a brief
node team.mjs try-ready <project> <brief|main>   notes what is ready for the user to try; the list comes on stdin, in the form of team/templates/try-ready.json
node team.mjs choice-done <project> <number>   takes a choice off the board: the lead handled the answer, the user answered in the chat, or it no longer applies
node team.mjs request-taken <project> <request number>   the lead took a request to change an ADR or design rule
node team.mjs request-pr <project> <request number> <PR number | none>   the pull request for it, or none when the user drops it
node team.mjs answer-ticket <project> <request number> <ticket | none>   the answer goes along with that ticket, which is still to be started; none takes it off
node team.mjs add-idea <project> "<text>"   writes an idea to GitHub (private repository only)
node team.mjs sort-idea <project> <idea number> <epic number | none>   writes labels to GitHub (private repository only)
node team.mjs post-test-ticket <project> <n> <ticketfile>   writes the ticket of a point from a test to GitHub, also a public repository, after the check on its text`;

// A linked copy of the board has a data/ of its own: `next` would say "go on" wrongly, and `turn` would have a queue of its own.
async function ownFolder(usage) {
  const gitFile = await readFile(join(here, '.git'), 'utf8').catch(() => null);
  if (gitFile === null) return;
  const main = /^gitdir: (.*?)[\\/]\.git[\\/]worktrees[\\/]/.exec(gitFile)?.[1];
  throw new Error(`This is a linked copy of the board, which does not know about a pause. Run it in the board's own folder: node ${main ? `"${main.replaceAll('\\', '/')}/team.mjs"` : 'team.mjs'} ${usage}`);
}

/** The issues of the project that are the user's (src/writers.mjs), with what GitHub says of the repository. */
async function readYours(project) {
  const { isPrivate, viewer, issues, prs } = await readRepo(project.repo, project.account);
  return { isPrivate, prs, issues: split(issues, [], writersOf(project, { viewer, isPrivate })).issues };
}

/** `turn`: read before the other commands, so no word after `--` is taken for an option of this one. */
async function turn(words) {
  const usage = 'Use: node team.mjs turn [--light] <project> <ticket> -- <command>';
  const at = words.indexOf('--');
  if (at < 0 || at === words.length - 1) throw new Error(usage);
  const own = words.slice(0, at);
  const [id, ticket, ...more] = own.filter((w) => w !== '--light');
  if (!ticket || more.length) throw new Error(usage);
  await ownFolder('turn <project> <ticket> -- <command>');
  const { projects } = await readConfig(join(here, 'config.json'));
  const project = findProject(projects, id);
  if (!project) throw new Error(`Unknown project "${id}". Choose from ${projects.map((x) => `${x.code ?? x.id} (${x.name})`).join(', ')}.`);
  // Settings that can't be read count as none: one run at a time.
  const { runs, problem } = testRunsOf(await json(join(here, 'team', 'settings.json')).catch(() => null));
  for (const line of [problem, (await readTestQueue(here)).problem]) if (line) console.error(line);
  process.exitCode = await takeTurn({ root: here, project, ticket, command: words.slice(at + 1), cwd: process.cwd(), light: own.includes('--light'), max: runs, session: chatOf() });
}

async function main() {
  if (process.argv[2] === 'turn') return turn(process.argv.slice(3));
  const args = process.argv.slice(2).filter((a) => a !== '--hard');
  // --lead <model> <effort>: what the session that starts the role runs on.
  const at = args.indexOf('--lead');
  const [, model, effort] = at < 0 ? [] : args.splice(at, 3);
  const lead = at < 0 ? undefined : { model, effort };
  // --in <folder>: check-report reads the report a reviewer has in that folder.
  const inAt = args.indexOf('--in');
  const own = inAt < 0 ? null : args.splice(inAt, 2)[1];
  if (inAt > -1 && !own) throw new Error('Give the folder after --in.');
  const [command, ...rest] = args;
  const { projects, port } = await readConfig(join(here, 'config.json'));
  const projectOf = (id) => {
    const p = findProject(projects, id);
    if (!p) throw new Error(`Unknown project "${id ?? ''}". Choose from ${projects.map((x) => `${x.code ?? x.id} (${x.name})`).join(', ')}.`);
    return p;
  };

  const pointLines = (p, project) => [`${p.name} (${p.id}): ${STANDINGS[p.state]}`, `  ${p.gives}`, ...(p.note ? [`  ${p.note}`] : []), ...(p.state === 'agreed' ? [`  Yes: ${arrangeOf(p, project)}`] : [])];

  // Waiting answers of the board: to a brief, an approval, to a question of a review report and to a choice.
  const waitingForLead = async (project, board) => [...waitingAnswers(board.briefs, await readAnswers(here, project.id), await readApprovals(here, project.id)), ...waitingReviewLines(waitingReviewAnswers(await readReviewAnswers(here, project.id))), ...answeredLines(await readChoices(here, project.id))];

  // The briefs as the board's page has them, so the status and the page agree on what waits for the user.
  const briefsOnPage = async (project, board) => {
    const [answers, approvals] = await Promise.all([readAnswers(here, project.id), readApprovals(here, project.id)]);
    return board.briefs.map(({ slug, status, body }) => ({ slug, status, body, answers: (answers[slug] ?? []).filter((a) => a.status === 'new'), approval: approvals[slug]?.status === 'new' ? approvals[slug] : null }));
  };

  // What the board merged by itself, or tried to, that the lead did not mark as seen yet (D79). Reads only.
  const seenDir = (project) => join(here, 'data', project.id, 'merged-seen');
  const boardMerges = async (project) => {
    // One after another: of two folders that can't be opened the same one is named each time.
    const { merges, notices } = await readMerging(here, project.id);
    const seen = await readdir(seenDir(project)).catch((e) => { if (e.code !== 'ENOENT') throw e; return []; });
    const own = await readOwnTickets(here, project.id);
    return { requests: unseenMerges(merges, new Set(seen)).map((merge) => mergedInstructions({ project, merge, records: own.records[merge.pr] })), notices: [...notices, ...own.notices] };
  };

  // `mistakes` and `setup` off: `open` names them itself.
  const status = async (project, board, { mistakes = true, setup = true, pauseSaid = false } = {}) => {
    const file = join(here, 'data', project.id, 'last-status.json');
    const last = await json(file).catch(() => null);
    const text = [statusText({ name: project.name, ...board, briefs: await briefsOnPage(project, board), before: last?.columns, answers: await waitingForLead(project, board), merged: (await boardMerges(project)).requests.map((r) => r.message), ideas: waitingIdeas(await readIdeaRequests(here, project.id)), testTickets: await testTicketRows(here, project), requests: waitingRequests(await readRequests(here, project.id), board.cards, board.map), stats: board.reviewStats, choices: choiceLines(board.choices), asks: askLines(project, board.asks), specQuestions: specQuestionsOf(board), mapProblems: mistakes ? board.map && parseMap(board.map.text).problems : null, setup: setup ? board.setup : null, pauseSaid, releaseRows: releaseStatus(await readReleaseState(here, project.id), (await readReleaseNotes(here, project.id)).environments) }), ...(last ? [`Last time: ${last.at}`] : []), ...[...new Set([...board.problems, ...board.unread])].map((p) => `Problem: ${p}`)].join('\n\n');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ at: new Date().toISOString(), columns: Object.fromEntries(board.cards.map((c) => [c.id, c.column])) }));
    return text;
  };

  /** The title of each session on this computer, by id. */
  const titles = async () => new Map((await readAllSessions()).all.filter(Boolean).map((s) => [s.id, s.title]));
  const withTitles = async (board) => {
    if (!board.pause.notes.length) return board;
    const known = await titles();
    return { ...board, pause: { ...board.pause, notes: board.pause.notes.map((n) => ({ ...n, title: known.get(n.session) })) } };
  };

  if (command === 'next') {
    await ownFolder('next <project> "<what you do next>"');
    const project = projectOf(rest[0]);
    const step = rest.slice(1).join(' ').trim();
    if (!step) throw new Error('Use: node team.mjs next <project> "<what you do next>"');
    const session = chatOf();
    const pause = await readPause(here, project.id);
    if (!pause.paused) {
      // A note that can't be removed says nothing about the pause, so the agent goes on.
      if (session) await removeNote(here, project.id, session).catch((e) => {
        if (!e.code) throw e;
        console.error(`Your note of the pause could not be removed (${e.code}). That does not hold you back.`);
      });
      return console.log('Go on.');
    }
    // A note that can't be saved changes nothing about the pause: the agent does not begin and names the step itself.
    let unnoted = session ? '' : ' Name your next step in your report.';
    if (session) await writeNote(here, project.id, { session, step }).catch((e) => {
      if (!e.code) throw e;
      unnoted = ` Your next step could not be noted on the board (${e.code}): name it in your report.`;
    });
    throw new Error(`${pausedText(project.name, pause)}. Do not begin this: save what you have and end your turn. The lead tells you when it goes on.${unnoted}${pause.notice ? ` ${pause.notice}` : ''}`);
  } else if (command === 'priority-told') {
    const project = projectOf(rest[0]);
    // The epic the lead was handed: a choice made since then stays to be told.
    const epic = rest[1] === 'none' ? null : Number(rest[1]);
    if (epic !== null && !(Number.isSafeInteger(epic) && epic > 0)) throw new Error('Run the command under "after", as printed.');
    await tellPriority(here, project.id, epic);
  } else if (command === 'play-taken') {
    const project = projectOf(rest[0]);
    const pause = await readPause(here, project.id);
    if (pause.paused || !pause.changedAt) throw new Error(`There is no Play to take for ${project.name}.`);
    // The Play the lead was handed: a later one, made while the lead was still sending, stays to be taken.
    const taken = rest[1] ?? pause.changedAt;
    if (Number.isNaN(Date.parse(taken))) throw new Error('Run the command under "after", as printed.');
    await savePlayTaken(here, project.id, taken);
    // The note of a session that is archived or gone: the lead has put another one in its place, and only its own `next` would remove it.
    if (taken === pause.changedAt) {
      const { notes } = await readNotes(here, project.id);
      const { all, unreadAt } = await readAllSessions();
      const state = sessionStates(all);
      // Where a session file can't be read, "gone" is not known.
      for (const { session } of notes) if (state.get(session) === 'archived' || (!state.has(session) && !unreadAt && state.size)) await removeNote(here, project.id, session);
    }
    console.log('Noted on the board.');
  } else if (command === 'install') {
    const file = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'skills', 'team', 'SKILL.md');
    const old = await readFile(file, 'utf8').catch(() => null);
    if (old && !old.includes('You are the lead of the user')) throw new Error(`There is already another skill called "team" in ${dirname(file)}. Nothing was changed.`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, (await readFile(join(here, 'team', 'skill', 'SKILL.md'), 'utf8')).replaceAll('{{BOARD}}', here.replaceAll('\\', '/')));
    console.log(`Installed: ${file}\nOpen a new session in Claude and type /team.`);
  } else if (command === 'status') {
    const project = projectOf(rest[0]);
    const text = await status(project, await withTitles(await readProject(project, here, { setup: true, projects })));
    console.log([text, testRunsOf(await json(join(here, 'team', 'settings.json')).catch(() => null)).problem, (await readTestQueue(here)).problem, await runsText(here, project.id)].filter(Boolean).join('\n\n'));
  } else if (command === 'open') {
    const project = projectOf(rest[0]);
    const board = await withTitles(await readProject(project, here, { setup: true, projects }));
    const lead = await readFile(join(here, 'data', project.id, 'handoffs', 'lead.md'), 'utf8').catch(() => null);
    console.log(openText({ answers: await waitingForLead(project, board), choices: choiceLines(board.choices), asks: askLines(project, board.asks), requests: waitingRequests(await readRequests(here, project.id), board.cards, board.map), project, steps: startSteps({ project, ...board }), briefs: board.briefs, plans: board.plans, lead, mapProblems: board.map && parseMap(board.map.text).problems, status: board.cards.some((c) => c.number != null) || board.others.length || board.pause.stands || board.pause.notes.length || board.pause.unread.length ? await status(project, board, { mistakes: false, setup: false, pauseSaid: true }) : '', boardDir: here.replaceAll('\\', '/'), setup: board.setup, pause: board.pause }));
  } else if (command === 'map') {
    const project = projectOf(rest[0]);
    const board = rest[1] ? null : await readProject(project, here);
    if (board?.mapUnread) throw new Error(board.mapUnread);
    const text = rest[1] ? await readMapFiles(rest[1]) : board.map?.text;
    if (!text) throw new Error(`${project.name} has no map yet.`);
    const map = parseMap(text);
    if (map.problems.length) throw new Error(`The map is not right yet:\n${map.problems.map((p) => `- ${mistakeLine(p)}`).join('\n')}`);
    console.log(mapSummary(map));
  } else if (command === 'short') {
    projectOf(rest[0]);
    if (rest.length !== 2) throw new Error('Use: node team.mjs short <project> <file>');
    console.log(await markShort(rest[1]));
  } else if (command === 'security') {
    const project = projectOf(rest[0]);
    const file = rest[1];
    if (!file && !project.repo) throw new Error(`${project.name} has no repository on GitHub. Give the file: node team.mjs security ${project.id} <file>`);
    const text = file ? await readFile(file, 'utf8') : await readSecurityDoc(project.repo, project.account);
    // GitHub says "not found" for a missing file and for a repository this account may not see.
    if (text === null) throw new Error(`GitHub gives no docs/security.md for ${project.name}: it is not on the default branch yet, or this account can't see the repository.`);
    // The map next to the file goes first: a branch may change both.
    let unread = '';
    const mapText = async () => {
      const next = file && join(dirname(file), 'map.md');
      // Only a map.md that is not there may be skipped: a piece next to it that can't be read is said.
      if (next && await stat(next).then(() => true, (e) => { if (e.code !== 'ENOENT') throw e; return false; })) return readMapFiles(next);
      const onGitHub = project.repo ? await readMap(project.repo, project.account) : null;
      return onGitHub?.text ?? await readFile(mapFile(here, project.id), 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return null; });
    };
    const map = await mapText().catch((e) => { unread = e.message; return null; });
    const model = parseSecurity(text, { parts: map === null ? null : parseMap(map).parts.map((p) => p.name) });
    const unchecked = map === null ? `The parts of the risks could not be checked. ${unread || `${project.name} has no map yet.`}` : '';
    if (model.problems.length) throw new Error([`docs/security.md is not right yet:`, ...model.problems.map((p) => `- Line ${p.line}: ${p.text}`), ...(unchecked ? [unchecked] : [])].join('\n'));
    const estimated = model.risks.filter((r) => r.number !== null).length;
    console.log([`docs/security.md is right: ${model.risks.length} ${model.risks.length === 1 ? 'risk' : 'risks'}, ${estimated} in the form of the threat model.`, ...(unchecked ? [unchecked] : [])].join('\n'));
  } else if (command === 'baselines') {
    const project = projectOf(rest[0]);
    const file = rest[1];
    const path = 'docs/security-baselines.md';
    // Puts the answer lines of one request in the file, so nobody types them over (AB-349).
    if (rest[2] === 'answers') {
      const request = (await readRequests(here, project.id)).find((r) => r.n === Number(rest[3]) && r.kind === 'baseline-answers' && r.status !== 'dropped');
      if (!request || !file) throw new Error(`There is no request with answers ${rest[3] ?? ''} for ${project.name}. Use: node team.mjs baselines ${project.id} <file> answers <number>`);
      // Hours can pass after the click, so GitHub is asked again.
      const { isPrivate, prs } = await readYours(project);
      if (requestState(request, prs) === 'closed') throw new Error(`Nothing was written: the pull request of request ${request.n} was closed without a merge.`);
      if (isPrivate !== true) throw new Error(`Nothing was written: GitHub does not say that the repository of ${project.name} is private.`);
      const { text, written, gone, other } = withAnswers(await readFile(file, 'utf8'), request.lines);
      if (written.length) await writeFile(file, text);
      console.log([
        written.length ? `Written, as the line was not there word for word: ${written.join(', ')}.` : 'Every line that can be is there word for word.',
        ...(gone.length ? [`Nothing written for ${gone.join(', ')}: its question is gone or changed.`] : []),
        ...(other.length ? [`Nothing written for ${other.join(', ')}: another answer stands under its question than when this was sent. Leave it, and say so in the pull request.`] : []),
      ].join('\n'));
      return;
    }
    if (!file && !project.repo) throw new Error(`${project.name} has no repository on GitHub. Give the file: node team.mjs baselines ${project.id} <file>`);
    const ownFile = (name) => readFile(name, 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return null; });
    const text = file ? await ownFile(file) : await readSecurityDoc(project.repo, project.account, path);
    if (text === null) throw new Error(`Not compared: ${file ? `there is no file ${file}.` : `GitHub gives no ${path} for ${project.name}: it is not on the default branch yet, or this account can't see the repository.`}`);
    let model = parseBaselines(text);
    // The risks it names are those of docs/security.md: the one next to the file goes first, a branch may change both.
    let unchecked = '';
    if ([...model.lists.flatMap((l) => l.items), ...model.gaps].some((x) => x.risks.length)) {
      let unread = '';
      const threats = async () => (file ? await ownFile(join(dirname(file), 'security.md')) : null) ?? (project.repo ? await readSecurityDoc(project.repo, project.account) : null);
      const doc = await threats().catch((e) => { unread = e.message; return null; });
      if (doc === null) unchecked = `The risks it names could not be checked. ${unread || `There is no docs/security.md next to the file or on the default branch of ${project.name}.`}`;
      else model = parseBaselines(text, { risks: parseSecurity(doc).risks.map((r) => r.number) });
    }
    if (model.problems.length) throw new Error([`${path} is not right yet:`, ...model.problems.map((p) => `- Line ${p.line}: ${p.text}`), ...(unchecked ? [unchecked] : [])].join('\n'));
    console.log([...baselineLines(model), ...(unchecked ? [unchecked] : [])].join('\n'));
  } else if (command === 'name') {
    const project = await renameProject(projectOf(rest[0]), rest.slice(1).join(' '), projects, here);
    await saveProjects(join(here, 'config.json'), put(project));
    console.log(`It is called ${project.name} now. Its code stays ${project.code}.`);
  } else if (command === 'setup') {
    const [id, point, answer] = rest;
    const project = projectOf(id);
    if (point === undefined) {
      const { points, count } = await readSetup(project, here);
      console.log([`${project.name}: ${count.there} of ${count.of} set up${count.unknown ? `, ${count.unknown} not known` : ''}`, ...points.flatMap((p) => pointLines(p, project))].join('\n'));
    } else {
      checkSetupAnswer(point, answer); // a wrong point or answer is refused before anything is read
      // One read of GitHub: what is there does not change by saving an answer.
      const { facts, reached } = await readSetup(project, here);
      if (answer === 'open') await removeSetupAnswer(here, project.id, point);
      else await saveSetupAnswer(here, project.id, point, answer, reached);
      const { points } = setupOf({ facts, ...(await readSetupAnswers(here, project.id)), reached });
      console.log([answer === 'open' ? 'The answer is taken away.' : 'Saved on this computer. Nothing is turned on or changed.', ...pointLines(points.find((p) => p.id === point), project)].join('\n'));
    }
  } else if (command === 'role') {
    const [id, role, state] = rest;
    const project = projectOf(id);
    const settings = await json(join(here, 'team', 'settings.json'));
    const asked = state === 'on' && project.repo && privateRole(role, settings);
    const isPrivate = asked ? (await readRepo(project.repo, project.account)).isPrivate : false;
    await turnRole({ root: here, project, role, state, settings, isPrivate });
    console.log(`The ${role} is ${state} for ${project.name}.`);
  } else if (command === 'start') {
    // A reviewer who stands by, for a ticket (or the tickets of a bundle) without a pull request.
    const ready = rest[0] === 'reviewer' && rest.length > 3 && rest.at(-1).toLowerCase() === 'ready' && Boolean(rest.pop());
    const [role, id, ref, requestN] = rest;
    // Before anything else is read: on pause nothing starts, for any role, and no option goes around it.
    const held = projectOf(id);
    const pause = await readPause(here, held.id);
    if (pause.paused) throw new Error(pausedRefusal(held.name, pause));
    const settings = await json(join(here, 'team', 'settings.json'));
    const wrong = settingsProblems(settings);
    if (wrong.length) throw new Error(`team/settings.json: ${wrong.join('; ')}`);
    const project = projectOf(id);
    if (privateRole(role, settings) && roleOn(project, role, settings)) {
      // Such a role (the security specialist) reads the repository and writes into it: asked of GitHub again, now, not taken from what is saved.
      if (!project.repo) throw new Error(`${project.name} has no repository yet. The ${role === 'security' ? 'security specialist' : role} works from the repository.`);
      const refused = privateOnly((await readRepo(project.repo, project.account)).isPrivate, 'role', { name: project.name, role });
      if (refused) throw new Error(refused);
    }
    // The stories of a prototype come from this computer only, so nothing is asked of GitHub.
    if (role === 'architect' && ref?.toLowerCase() === 'prototype-stories') {
      const job = project.prototype ? await storiesJob(here, project) : {};
      console.log(JSON.stringify(startInstructions({ role, project, target: { storiesJob: job }, settings, boardDir: here.replaceAll('\\', '/'), hard: process.argv.includes('--hard'), lead, handoffs: await readHandoffs(here, project.id) }), null, 2));
      return;
    }
    const forRequest = ref?.toLowerCase() === 'request';
    // A request reads only its own file, so it needs nothing from GitHub.
    const board = role === 'scrum' || forRequest ? { cards: [], briefs: [] } : await readProject(project, here);
    // The reviewer is told the parts of the map. Without them there is no right instruction to give.
    if (role === 'reviewer' && board.mapUnread) throw new Error(`${board.mapUnread}\nRun the command again: the reviewer has to be told the parts of the map.`);
    const mapJob = role === 'architect' && ref?.toLowerCase() === 'map';
    const contextJob = role === 'architect' && ref?.toLowerCase() === 'context';
    const request = forRequest ? (await readRequests(here, project.id)).find((r) => r.n === Number(requestN)) ?? null : null;
    if (forRequest && !request) throw new Error(`There is no request ${requestN ?? ''} for ${project.name}. Use: node team.mjs start <architect|designer|security> <project> request <number>`);
    const threatModel = role === 'security' && ref?.toLowerCase() === 'threat-model';
    const baselines = role === 'security' && ref?.toLowerCase() === 'baselines';
    const securityJob = threatModel || baselines;
    const brief = ref && !forRequest && !securityJob && !contextJob && board.briefs.find((b) => b.slug === ref.toLowerCase());
    const lookbackJob = role === 'architect' && !brief && ref?.toLowerCase() === 'lookback';
    // The coder can take the tickets of a bundle, one after the other. One reviewer stands by for all of them.
    const together = (role === 'coder' || ready) && !forRequest && rest.length > 3 ? rest.slice(2).map((r) => {
      const found = findCard(board.cards, r);
      if (!found) throw new Error(otherRefusal(board.others ?? [], r, board.onInput) ?? `Nothing called "${r}" in ${project.name}.`);
      return found;
    }) : null;
    const card = ref && !brief && !forRequest && !contextJob && !lookbackJob && !securityJob ? findCard(board.cards, ref) : null;
    const earlierSecurity = role === 'security' && card?.pr ? Boolean(await json(join(here, 'data', project.id, 'reviews', `${card.pr.number}-security.json`)).catch(() => null)) : false;
    if (ref && !brief && !card && !mapJob && !contextJob && !lookbackJob && !forRequest && !securityJob) throw new Error(otherRefusal(board.others ?? [], ref, board.onInput) ?? `Nothing called "${ref}" in ${project.name}.`);
    const hard = process.argv.includes('--hard');
    const testing = role === 'tester' && project.repo;
    const reviewer = role === 'coder' ? reviewerFor(together ?? (card ? [card] : []), (await readSessions(dirOf(project, here))).sessions) : null;
    const tried = testing ? await readTests(join(here, 'data', project.id, 'tests')) : null;
    const testNumber = tried?.next ?? null;
    const commit = testing ? await readHead(project.repo, project.account) : null;
    const made = startInstructions({ role, project, target: { card, brief, threatModel, baselines, ...(together ? { cards: together } : {}) }, parent: card?.epic ? board.briefs.find((b) => b.epic === card.epic) : null, settings, boardDir: here.replaceAll('\\', '/'), hard, lead, earlierReport: Boolean(card?.report), mapJob, contextJob, lookbackJob, waiting: board.architect, stats: board.reviewStats, briefs: board.briefs, request, securityDoc: board.securityDoc, baselinesFile: board.baselinesFile, plan: brief && board.plans.find((p) => p.slug === brief.slug), earlierSecurity, handoffs: await readHandoffs(here, project.id), reviewAnswers: card?.reviewAnswers ?? [], parts: role === 'reviewer' ? partNames(board, card) : [], cards: board.cards, commit, testNumber, boardPort: port, answers: role === 'coder' || role === 'reviewer' ? await readRequests(here, project.id) : [], map: board.map, mapUnread: board.mapUnread, isPrivate: request?.issue ? true : board.isPrivate, ready, reviewer, ...(tried && { tried }) });
    // Only once the message is made: it asks for `try`, and `check-test-report` holds this report to it.
    if (testing) await saveStart(join(here, 'data', project.id, 'tests', String(testNumber)), { commit });
    console.log(JSON.stringify(made, null, 2));
  } else if (command === 'check-report') {
    const project = projectOf(rest[0]);
    const number = Number(rest[1]);
    if (rest[2] && rest[2] !== 'security') throw new Error('Use: node team.mjs check-report <project> <PR number> [security] [--in <your own folder>]');
    // A reviewer checks the report in its own folder, before the board takes it from there.
    // The board first: reading it can take over a newer report, and that one is then the one to check.
    const board = await readProject(project, here);
    const report = await json(join(own ?? here, 'data', project.id, 'reviews', `${number}${rest[2] ? '-security' : ''}.json`));
    const card = board.cards.find((c) => c.pr?.number === number);
    const pr = card?.pr;
    if (!pr) throw new Error(`PR #${number} is not on the board of ${project.name}.`);
    // As the board does (AB-300): also a part the pull request itself adds to the map.
    let parts = partNames(board, card);
    if (!rest[2] && report?.headSha === pr.headSha) {
      parts = await partsFor({ project, pr, report, parts }).catch((e) => { throw e.partsUnread ? new Error(`The report is not right yet:\n- ${e.message}`) : e; });
    }
    const wrong = reportProblems(report, pr, { security: Boolean(rest[2]), parts });
    // The report of the security specialist has no part.
    const unchecked = !rest[2] && board.mapUnread ? `"part" could not be checked. ${board.mapUnread}\nRun the command again to check it.` : '';
    if (wrong.length) throw new Error(`The report is not right yet:\n- ${wrong.join('\n- ')}${unchecked && `\n${unchecked}`}`);
    // The next round overwrites this report: its copy is what is left of this one.
    // A report in another folder is not the board's yet: nothing of it is kept here.
    const notKept = own ? '' : await keepReport(here, project.id, number, report, Boolean(rest[2])).then(() => '', (e) => `\nBut the board could not keep a copy of it: ${e.message}`);
    console.log(`The report is complete and about the latest commit.${unchecked && `\nBut ${unchecked}`}${notKept}`);
  } else if (command === 'report-told') {
    if (rest.length !== 3) throw new Error('Use: node team.mjs report-told <project> <PR number>-<review|security> <mark>, as the notice gives it.');
    await reportTold({ root: here, id: projectOf(rest[0]).id, key: rest[1], mark: rest[2] });
    console.log('Noted: that notice does not come again.');
  } else if (command === 'check-test-report') {
    const project = projectOf(rest[0]);
    if (!/^[1-9]\d*$/.test(rest[1] ?? '')) throw new Error('Use: node team.mjs check-test-report <project> <n>');
    const folder = join(here, 'data', project.id, 'tests', rest[1]);
    const report = await json(`${folder}.json`).catch((e) => { throw new Error(`The test report ${rest[1]} of ${project.name} is not readable: ${e.message}`); });
    // A changed name is compared with the reports from before this one; one that can't be read leaves only its form to check.
    const tests = await readTests(join(here, 'data', project.id, 'tests'));
    const earlier = tests.problems.length ? null : tests.reports.filter((r) => r.n !== Number(rest[1]) && Date.parse(r.createdAt) <= Date.parse(report?.createdAt));
    const wrong = testReportProblems(report, { boardPort: (await readConfig(join(here, 'config.json'))).port, folder, earlier, needsTry: await asksForTry(folder, report) });
    if (wrong.length) throw new Error(`The test report is not right yet:\n- ${wrong.join('\n- ')}`);
    console.log('The test report is complete.');
  } else if (command === 'prototype') {
    if (rest.length !== 2) throw new Error('Use: node team.mjs prototype <project> <folder | none>');
    const project = await setPrototype(projectOf(rest[0]), rest[1]);
    await saveProjects(join(here, 'config.json'), put(project));
    console.log(project.prototype ? `The prototype of ${project.name} is in "${project.prototype}".` : `${project.name} has no prototype now.`);
  } else if (command === 'check-prototype') {
    const { file, problems, unchecked } = await checkStories(here, projectOf(rest[0]), rest[1]);
    const skipped = unchecked.map((line) => `Not checked: ${line}.`);
    if (problems.length) throw new Error([`The stories in ${basename(file)} are not right yet:`, ...problems.map((p) => `- ${p}`), ...skipped].join('\n'));
    console.log([`The stories in ${basename(file)} are right.`, ...skipped].join('\n'));
  } else if (['prototype-build', 'prototype-brief', 'prototype-taken', 'prototype-drop'].includes(command)) {
    console.log(await askCommand(command, here, projectOf(rest[0]), rest.slice(1)));
  } else if (command === 'check-lookback') {
    const project = projectOf(rest[0]);
    if (!rest[1] || /[\\/]/.test(rest[1])) throw new Error('Use: node team.mjs check-lookback <project> <plan>');
    const file = await json(join(here, 'data', project.id, 'plans', rest[1], 'outcomes.json')).catch((e) => { throw new Error(`The outcomes of the plan ${rest[1]} are not readable: ${e.message}`); });
    const wrong = lookbackProblems(file, await readReports(join(here, 'data', project.id, 'reviews')));
    if (wrong.length) throw new Error(`The outcomes are not right yet:\n- ${wrong.join('\n- ')}`);
    console.log('The outcomes are complete and every point is in its report.');
  } else if (command === 'watch') {
    const watched = rest[0] ? [projectOf(rest[0])] : projects;
    // After Play: one request with the note of every agent that waits, until the lead ran `play-taken`.
    const play = async (project) => {
      const pause = await readPause(here, project.id);
      if (!playWaits(pause, (await readPlayTaken(here, project.id)).changedAt)) return [];
      const [{ notes, unread }, known] = [await readNotes(here, project.id), await titles()];
      for (const line of unread) console.error(`watch: ${line}`);
      return [{
        kind: 'play',
        project: project.id,
        notes: notes.map((n) => ({ to: n.session, ...(known.has(n.session) && { title: known.get(n.session) }), message: `The project plays again. Run \`next\` first, then go on with: ${n.step}` })),
        after: `node team.mjs play-taken ${project.id} ${pause.changedAt}`,
      }];
    };
    // Ends at the first request, which wakes the session that started this in the background.
    // Each kind of request has its own small reader. Another one can be added to the list.
    // What can't be opened or read of the project that is being looked at: its readers add a line here.
    let lines = [];
    // A text names the reader after it, for the line about a look that never ends.
    const readers = [
      'the fix requests',
      githubReader(async (project) => {
        const fresh = Object.values(await readFixes(here, project.id)).filter((f) => f.status === 'new');
        if (!fresh.length) return [];
        const { cards, auto, ownTickets, problems, accounts } = await readProject(project, here);
        const found = [];
        for (const fix of fresh) {
          const card = cards.find((c) => c.pr?.number === fix.pr);
          if (card?.fix) {
            const made = (fix.kind === 'reviewed' ? reviewedInstructions : fixInstructions)({ project, card, fix, accounts, boardDir: here.replaceAll('\\', '/') });
            // Only when the command would not refuse it: then the request has minor findings only.
            const allowed = !problems.length && !ownTicketRefusal({ card, cards, on: auto.fix.on, request: fix, records: ownTickets });
            found.push(allowed ? { ...made, ownTicket: `node team.mjs own-ticket ${project.id} ${fix.pr} <ticket>` } : made);
          }
          else await writeFix(here, project.id, { ...fix, status: 'outdated' });
        }
        return found;
      }, async (project) => Object.values(await readFixes(here, project.id)).filter((f) => f.status === 'new').map((f) => asked(`the fix for PR #${f.pr}`, f))),
      'the answers',
      async (project) => {
        const waiting = Object.entries(await readAnswers(here, project.id, lines)).flatMap(([slug, list]) => list.filter((a) => a.status === 'new').map((answer) => ({ slug, answer })));
        if (!waiting.length) return [];
        const briefs = await readBriefs(join(here, 'data', project.id, 'briefs'));
        return waiting.flatMap(({ slug, answer }) => {
          const brief = briefs.find((b) => b.slug === slug);
          return brief ? [answerInstructions({ project, brief, answer, boardDir: here.replaceAll('\\', '/') })] : [];
        });
      },
      'the approvals',
      async (project) => {
        const waiting = Object.entries(await readApprovals(here, project.id, lines)).filter(([, a]) => a.status === 'new');
        if (!waiting.length) return [];
        const briefs = await readBriefs(join(here, 'data', project.id, 'briefs'));
        // A brief that is approved already needs nothing more.
        return waiting.flatMap(([slug, approval]) => {
          const brief = briefs.find((b) => b.slug === slug && b.status === 'draft');
          return brief ? [approveInstructions({ project, brief, approval, boardDir: here.replaceAll('\\', '/') })] : [];
        });
      },
      'the new ideas',
      githubReader(async (project) => {
        const fresh = Object.values(await readIdeaRequests(here, project.id)).filter((r) => r.status === 'new');
        if (!fresh.length || !project.repo) return [];
        const { issues } = await readYours(project);
        const found = [];
        for (const request of fresh) {
          const instructions = ideaInstructions({ project, request, issues });
          if (instructions) found.push(instructions);
          else await markIdeaRequest(here, project.id, request.number, 'outdated');
        }
        return found;
      }, async (project) => Object.values(await readIdeaRequests(here, project.id)).filter((r) => r.status === 'new').map((r) => asked(`idea ${r.number}`, r))),
      'the points from a test',
      async (project) => testTicketRequests(here, project, lines, here.replaceAll('\\', '/')),
      // A report of a reviewer that the board refuses (AB-300).
      'the refused reports',
      githubReader(refusedReader({ root: here, projects })),
      'the files of the project',
      // Read for their lines only: the readers that ask GitHub wait after an error of GitHub, and would name these late.
      // `readBriefs` takes a folder it can't open for an empty one, and then an answer or approval waits without a word.
      async (project) => {
        await readdir(join(here, 'data', project.id, 'briefs')).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        return [];
      },
      async (project) => {
        lines.push(...(await brokenFixes(here, project.id)).unread);
        await readIdeaRequests(here, project.id, lines);
        return [];
      },
      'the other requests',
      // An answer that asks a change is not here: it goes along with the fix request.
      async (project) => waitingReviewAnswers(await readReviewAnswers(here, project.id, lines)).map((answer) => reviewAnswerInstructions({ project, answer, url: project.repo ? `https://github.com/${project.repo}/pull/${answer.pr}` : null, boardDir: here.replaceAll('\\', '/') })),
      async (project) => (await readRequests(here, project.id, lines)).filter((r) => r.status === 'new').map((request) => requestInstructions({ project, request, boardDir: here.replaceAll('\\', '/') })),
      (project) => askRequests(here, project, lines, here.replaceAll('\\', '/')),
      async (project) => {
        const { choices, unread } = await readChoiceFiles(here, project.id);
        lines.push(...unread);
        return choices.filter((c) => c.answer).map((choice) => choiceInstructions({ project, choice, answer: choice.answer, boardDir: here.replaceAll('\\', '/') }));
      },
      // Read by themselves for their lines: `boardMerges` stops at the first folder that can't be opened.
      async (project) => (lines.push(...(await readMerging(here, project.id)).notices), []),
      async (project) => (lines.push(...(await readOwnTickets(here, project.id)).notices), []),
      'the priority',
      // Which epic goes first (AB-209): on this computer only.
      async (project) => {
        const { requests, notices } = await priorityRequests(here, project.id);
        lines.push(...notices);
        return requests;
      },
      'what the board merged',
      async (project) => (await boardMerges(project)).requests,
      'the releases',
      async (project) => {
        const { events } = await readReleaseState(here, project.id);
        if (!events.length) return [];
        const told = await readTold(here, project.id);
        const { environments } = await readReleaseNotes(here, project.id);
        return events.filter((e) => !told.has(e.key) && !(e.kind === 'release' && environments[e.environment]?.taken === e.n)).map((event) => releaseInstructions({ project, event }));
      },
    ];
    /** A request that waits for GitHub, as `waitingReader` takes it. */
    function asked(name, request) {
      return { key: `${name} ${request.requestedAt}`, name, since: Date.parse(request.requestedAt) || Date.now() };
    }
    // A reader that needs GitHub: when GitHub can't be read, the others go on, it waits longer before it asks again, and
    // the error is said once until it reads again. A bug in the board's own code is not GitHub's fault: it stops here.
    // A file or folder of the project that stops it gets the same wait, or GitHub would be read again at every look. Its
    // line is added at every look, also while it waits, so it is said once.
    // With `waiting`, a request that lies on this computer is named while it waits, and a new one is tried at once (AB-305).
    function githubReader(read, waiting) {
      const trouble = {
        expected: isGitHubTrouble,
        failed: (project, e) => console.error(`watch: GitHub can't be read for ${project.name} (${(e.stderr || e.message).trim().split('\n').pop()}). Answers, approvals and requests on this computer still come through. It tries again.`),
      };
      const asks = waiting ? waitingReader(read, { ...trouble, waiting, say: (_, line) => console.error(line) }) : patient(read, trouble);
      const stopped = new Map(); // project id -> the line
      const waits = patient(async (project) => {
        stopped.delete(project.id);
        try {
          return await asks(project);
        } catch (e) {
          const line = unusableLine(here, project.id, e);
          if (line) {
            stopped.set(project.id, line);
            e.ofProject = true;
          }
          throw e;
        }
      }, { expected: (e) => e.ofProject === true, failed: () => {} });
      return async (project) => {
        const found = await waits(project);
        if (stopped.has(project.id)) lines.push(stopped.get(project.id));
        return found;
      };
    }
    // Of a project on pause nothing is handed out: it stays new, so it comes after Play. Said once for each pause.
    const said = new Set();
    const held = async (project) => {
      const pause = await readPause(here, project.id);
      if (!pause.paused) return said.delete(project.id) && false;
      if (!said.has(project.id)) console.error(`watch: ${pausedText(project.name, pause)}, so nothing of it is handed out. It comes after Play.`);
      said.add(project.id);
      return true;
    };
    // A folder or file of one project that stops a reader: that reader gives nothing for this look and the reason becomes a
    // line, so the rest goes on. Any other error is a bug and stops `watch`.
    const tried = async (project, work) => {
      try {
        return await work(project);
      } catch (e) {
        const line = unusableLine(here, project.id, e);
        if (!line) throw e;
        lines.push(line);
        return [];
      }
    };
    // Said once, and again only when it was right in between.
    const told = new Map();
    const tell = (project) => {
      for (const line of new Set(lines)) if (!told.get(project.id)?.has(line)) console.error(`watch: ${project.name}: ${line}`);
      told.set(project.id, new Set(lines));
    };
    // A look that never ends would keep every request to itself, and so would code from before a merge (AB-305).
    const looks = guardedLooks();
    const look = async () => {
      const read = [];
      for (const project of watched) {
        // A pause that can't be read counts as a pause: nothing of the project is handed out.
        const paused = () => looks.run(`the pause of ${project.name}`, () => held(project), true);
        if (await paused()) continue;
        lines = [];
        const theirs = [];
        let what;
        for (const reader of readers) {
          if (typeof reader === 'string') what = reader;
          else theirs.push(...(await looks.run(`${what} of ${project.name}`, () => tried(project, reader), [])));
        }
        tell(project);
        read.push({ project, theirs, paused });
      }
      // Looked at once more when all are read: a click on Pause while GitHub was being read counts, also for one read earlier.
      const found = [];
      for (const { project, theirs, paused } of read) {
        if (!theirs.length || (await paused())) continue;
        found.push(...theirs);
        // Told once, also after a restart: marked only when it is handed out.
        const keys = theirs.filter((one) => one.kind?.startsWith('release')).map((one) => one.key);
        if (keys.length) await markTold(here, project.id, keys);
      }
      // Play goes first, together with what waited.
      for (const { project } of read) found.unshift(...(await looks.run(`Play of ${project.name}`, () => play(project), [])));
      return found;
    };
    try {
      const code = 'the code of the board';
      const changed = await looks.run(code, () => codeWatch(here), async () => null);
      const ends = async () => looks.stuck() ?? (await looks.run(code, changed, null)) ?? looks.stuck();
      const { found, line } = await watchUntil({ look, changed: ends, pause: () => new Promise((r) => setTimeout(r, 2000)) });
      if (found) console.log(JSON.stringify(found, null, 2));
      if (!looks.stuck()) return void (line && console.error(line));
      process.stderr.write(`${looks.stuck()}\n`, () => process.stdout.write('', endOutright));
    } finally {
      // The lead is woken when the program ends, so nothing left unfinished may keep it running after its last word.
      setTimeout(endOutright, 5000).unref();
    }
  } else if (command === 'new') {
    const project = await startProject({ name: rest.join(' ') }, projects, here);
    await saveProjects(join(here, 'config.json'), put(project));
    console.log(`${project.name} is on the board with code ${project.code}. Its brief: ${join(here, 'data', project.id, 'briefs', `${project.id}.md`).replaceAll('\\', '/')}`);
  } else if (command === 'connect') {
    const [id, dir, account] = rest;
    const project = await newProject({ connect: projectOf(id).id, dir, account }, projects, await readAccounts());
    await readProject(project, here); // fails here if GitHub can't be read with this account
    await saveProjects(join(here, 'config.json'), put(project));
    console.log(`${project.name} now works with ${project.repo}, as ${project.account ?? 'the active account'}.`);
  } else if (command === 'fix-sent') {
    const project = projectOf(rest[0]);
    const fix = (await readFixes(here, project.id))[Number(rest[1])];
    if (!fix) throw new Error(`There is no fix request for PR #${rest[1]}.`);
    await writeFix(here, project.id, { ...fix, status: 'sent', sentAt: new Date().toISOString() });
    console.log('Noted on the board.');
  } else if (command === 'no-review') {
    const project = projectOf(rest[0]);
    if (rest.length !== 3 || !/^[1-9]\d*$/.test(rest[1])) throw new Error('Use: node team.mjs no-review <project> <PR number> "<why>". Put the reason between quotes.');
    const pr = Number(rest[1]);
    const { cards, noReviewFacts, problems } = await readProject(project, here);
    // What could not be read may be exactly what says no.
    if (problems.length) throw new Error(['The board can’t read everything of this project, so nothing goes without a review now.', ...problems].join('\n'));
    const card = cards.find((c) => c.pr?.number === pr);
    if (!card) throw new Error(`PR #${pr} is not on the board of ${project.name}.`);
    const why = noReviewBlocks(card, factsFor(noReviewFacts, card.pr, cards));
    if (why.length) throw new Error([`PR #${pr} needs a review:`, ...why.map((b) => `- ${b.text}`)].join('\n'));
    await saveNoReview(here, project.id, { pr, headSha: card.pr.headSha, why: rest[2].trim() });
    console.log(`Noted for commit ${card.pr.headSha.slice(0, 7)} of PR #${pr}. A new commit takes it away.${card.pr.isDraft ? ' It is still a draft, so it waits.' : card.column === 'building' ? ' Its card is in Building, so it waits there.' : ''}`);
  } else if (command === 'own-ticket') {
    const project = projectOf(rest[0]);
    if (rest.length !== 3 || !/^[1-9]\d*$/.test(rest[1])) throw new Error('Use: node team.mjs own-ticket <project> <PR number> <ticket>');
    const pr = Number(rest[1]);
    const { cards, auto, ownTickets, problems } = await readProject(project, here);
    // What could not be read may be exactly what says no.
    if (problems.length) throw new Error([REFUSED.unread, ...problems].join('\n'));
    const card = cards.find((c) => c.pr?.number === pr);
    if (!card) throw new Error(`PR #${pr} is not on the board of ${project.name}.`);
    const target = findCard(cards, rest[2]);
    // Read now: the board may have asked, or the lead may have sent it, while GitHub was read.
    const request = (await readFixes(here, project.id))[pr] ?? null;
    const refused = ownTicketRefusal({ card, cards, on: auto.fix.on, request, records: ownTickets, ticket: target?.number ?? null });
    if (refused) throw new Error(refused);
    const { record, removes } = ownTicketChoice(card, target.number, { request });
    // The record first: stopped in between, the board already leaves the request alone.
    await saveOwnTicket(here, project.id, record);
    if (removes) await removeFix(here, project.id, pr);
    console.log(`${record.titles.length === 1 ? '1 minor finding of' : `${record.titles.length} minor findings of`} PR #${pr} ${record.titles.length === 1 ? 'has' : 'have'} ticket #${record.ticket} now.${removes ? ' The board’s request is gone.' : ''}`);
  } else if (command === 'may-release') {
    const words = [...rest];
    const prAt = words.indexOf('--pr');
    const pr = prAt < 0 ? null : words.splice(prAt, 2)[1];
    const [id, environment, n, ...more] = words;
    if (!environment || more.length || !/^[1-9]\d*$/.test(n ?? '') || (prAt > -1 && !/^[1-9]\d*$/.test(pr ?? ''))) throw new Error('Use: node team.mjs may-release <project> <environment> <n> [--pr <number>]');
    const project = projectOf(id);
    const said = await mayReleaseNow({ project, environment, n: Number(n), pr: pr === null ? null : Number(pr), board: (name) => askBoard(port, project.id, name) });
    if (said.no) {
      console.log(`no: ${said.no}.`);
      process.exitCode = 1;
    } else {
      console.log(said.commit ? `yes, at commit ${said.commit}.${said.checks ? '' : ' No check ran on it: the project’s own checks decide.'}` : 'yes.');
    }
  } else if (['release', 'release-taken', 'release-note', 'release-warn'].includes(command)) {
    const [id, environment, ...more] = rest;
    const numbered = command === 'release-taken' || command === 'release-note';
    const [n, text] = numbered ? more : [null, more[0]];
    const count = command === 'release-note' ? 2 : 1;
    if (!environment || more.length !== count || (numbered && !/^[1-9]\d*$/.test(n ?? ''))) {
      throw new Error(`Use: node team.mjs ${command} <project> <environment>${numbered ? ' <n>' : ''}${command === 'release-taken' ? '' : ' "<text>"'}. Put a text between quotes.`);
    }
    const project = projectOf(id);
    const state = await readReleaseState(here, project.id);
    const known = knownOf(state);
    const about = { environment, known, n: Number(n) };
    if (command === 'release') {
      if (!state.environments.some((e) => e.name === environment && e.on)) throw new Error(`“${environment}” does not release by itself here, by what the board said last. Nothing was written.`);
      await wantRelease(here, project.id, { ...about, reason: text });
      console.log('Noted. The board decides at its next look.');
    } else if (command === 'release-taken') {
      await takeRelease(here, project.id, about);
      console.log('Noted on the board.');
    } else if (command === 'release-note') {
      await noteRelease(here, project.id, { ...about, why: text });
      console.log('Noted. The card shows it.');
    } else {
      await warnRelease(here, project.id, { ...about, what: text });
      console.log(text.trim() === 'off' ? 'The warning is gone.' : 'Noted. The card warns until a release is done.');
    }
  } else if (command === 'merged-seen') {
    const project = projectOf(rest[0]);
    const [, pr, commit] = rest;
    const waiting = (await boardMerges(project)).requests.filter((r) => String(r.pr) === pr && (!commit || r.commit === commit));
    if (!waiting.length) throw new Error(`There is no merge of the board waiting for PR #${pr ?? ''}.`);
    // In a folder of its own: where the attempts are, only the server writes.
    await mkdir(seenDir(project), { recursive: true });
    for (const r of waiting) await createJson(join(seenDir(project), seenName(r.pr, r.commit)), { pr: r.pr, headSha: r.commit, seenAt: new Date().toISOString() });
    console.log('Noted on the board.');
  } else if (command === 'wait') {
    const [id, number, ref, reason] = rest;
    const project = projectOf(id);
    const pr = Number(number);
    if (!/^[1-9]\d*$/.test(number ?? '') || !ref) throw new Error('Use: node team.mjs wait <project> <PR number> <ticket> "<reason>", wait <project> <PR number> step "<what has to happen first>", or wait <project> <PR number> off');
    if (ref === 'off') return console.log((await removeWait(here, project.id, pr)) ? `The board asks for PR #${pr} as usual again.` : `There is no advice to wait for PR #${pr}.`);
    if (rest.length > 4) throw new Error('Put the reason between quotes.');
    const { cards } = await readProject(project, here);
    const step = ref === 'step';
    const target = step ? null : findCard(cards, ref);
    if (!step && !target) throw new Error(`Nothing called "${ref}" in ${project.name}.`);
    const { waits } = await readWaits(here, project.id);
    const { orders } = await readOrders(here, project.id);
    const wait = waitFor({ cards, waits, pr, target, step, reason, orders });
    await writeWait(here, project.id, wait);
    const ends = wait.step ? `Take it away when that is done: node team.mjs wait ${project.id} ${pr} off` : `It ends by itself when ${wait.on ? `PR #${wait.on} is merged` : `${wait.ticket} is done`} or closed.`;
    // One advice per pull request: what was there is gone, so it is said.
    const had = waits[pr];
    const replaced = had ? ` This takes the place of the advice to wait for ${had.step ? 'a step of yours' : had.ticket}: ${had.reason}` : '';
    console.log(`On the board, PR #${pr} is advised to wait for ${wait.step ? 'a step of yours' : wait.ticket}. ${ends}${replaced}`);
  } else if (command === 'order') {
    const [id, ...words] = rest;
    const project = projectOf(id);
    const off = words.at(-1) === 'off';
    const numbers = words.slice(0, -1);
    // A number where the reason belongs is a reason that was left out.
    if (!numbers.length || numbers.some((n) => !/^[1-9]\d*$/.test(n)) || (off ? numbers.length > 1 : /^\d+$/.test(words.at(-1)))) throw new Error('Use: node team.mjs order <project> <PR> <PR> [...] "<reason>", first to last, or order <project> <PR> off');
    const { cards } = await readProject(project, here);
    const { orders, broken } = await readOrders(here, project.id);
    const items = itemsOf(cards);
    const refs = new Map(items.map((item) => [item.pr, item.ref]));
    const named = (pr) => (refs.get(pr) === `PR #${pr}` || !refs.has(pr) ? `PR #${pr}` : `${refs.get(pr)} (PR #${pr})`);
    // What stands in no order any more is said, so the lead sees at once what to write down again.
    const left = (loose) => (loose.length ? ` Now in no order: ${loose.map(named).join(', ')}.` : '');
    if (off) {
      const taken = withoutPr({ orders, broken, items, pr: Number(numbers[0]) });
      if (!taken.found) return console.log(`PR #${numbers[0]} is in no order.`);
      await saveOrders(here, project.id, taken.orders);
      return console.log(`PR #${numbers[0]} is out of its order.${left(taken.loose)}`);
    }
    const { waits } = await readWaits(here, project.id);
    const made = withOrder({ orders, broken, items, waits: [...advicePairs(cards, waits), ...dependsPairs(cards)], prs: numbers.map(Number), reason: words.at(-1) });
    await saveOrders(here, project.id, made.orders);
    const replaced = made.replaced.map((order) => ` This takes the place of the order ${order.prs.map((pr) => `#${pr}`).join(', ')}: ${order.reason}`).join('');
    console.log(`On the board, the order is ${numbers.map(Number).map(named).join(', then ')}.${replaced}${left(made.loose)}`);
  } else if (command === 'add-idea') {
    const project = projectOf(rest[0]);
    if (!project.repo) throw new Error(`${project.name} has no repository on GitHub.`);
    const { isPrivate, issues } = await readYours(project);
    const made = await addIdea(project, { isPrivate, text: rest.slice(1).join(' ') });
    console.log([`Added idea #${made.number} "${made.title}": ${made.url}`, 'Open epics:', ...(openEpics(issues).map((e) => `- #${e.number} ${e.name}`)), `Now: node team.mjs sort-idea ${project.id} ${made.number} <epic number or none>`].join('\n'));
  } else if (command === 'post-test-ticket') {
    const project = projectOf(rest[0]);
    if (!/^[1-9]\d*$/.test(rest[1] ?? '') || !rest[2]) throw new Error('Use: node team.mjs post-test-ticket <project> <number of the point> <ticketfile>');
    const made = await postTestTicket({ root: here, project, projects, n: rest[1], file: resolve(rest[2]), last: createMemory({ root: here }).last, read: readRepo, post: addTestTicket });
    console.log(`Posted "${made.title}": ${made.url}`);
  } else if (command === 'sort-idea') {
    const project = projectOf(rest[0]);
    const number = Number(rest[1]);
    const epic = rest[2] === 'none' ? 'none' : /^\d+$/.test(rest[2] ?? '') ? Number(rest[2]) : null;
    if (!Number.isInteger(number) || number < 1 || epic === null) throw new Error('Use: node team.mjs sort-idea <project> <idea number> <epic number | none>');
    if (!project.repo) throw new Error(`${project.name} has no repository on GitHub.`);
    const { isPrivate, issues } = await readYours(project);
    await sortIdea(project, sortIdeaArgs({ repo: project.repo, isPrivate, issues, number, epic }));
    await markIdeaRequest(here, project.id, number, 'sent');
    console.log(epic === 'none' ? `Idea #${number} is under No epic.` : `Idea #${number} is under epic #${epic}.`);
  } else if (command === 'request-taken' || command === 'request-pr') {
    const project = projectOf(rest[0]);
    const n = Number(rest[1]);
    const request = (await readRequests(here, project.id)).find((r) => r.n === n);
    const patch = command === 'request-taken' ? takenPatch(request) : prPatch(request, rest[2]);
    await markRequest(here, project.id, n, patch);
    console.log('Noted on the board.');
  } else if (command === 'answer-ticket') {
    if (rest.length !== 3) throw new Error('Use: node team.mjs answer-ticket <project> <request number> <ticket | none>');
    const project = projectOf(rest[0]);
    const request = (await readRequests(here, project.id)).find((r) => r.n === Number(rest[1]));
    // The board says whether the ticket is still to be started, and whether the one it goes with now is closed.
    const { cards, problems, map } = await readProject(project, here);
    const off = rest[2] === 'none';
    const card = off ? 'none' : findCard(cards, rest[2]);
    if (!card) throw new Error([`Nothing called "${rest[2]}" in ${project.name}.`, ...problems].join('\n'));
    const patch = ticketPatch(request, card, cards, map);
    await markRequest(here, project.id, request.n, patch);
    console.log(off ? 'Noted on the board. The answer waits again.' : `Noted on the board. The answer goes along with ${card.key ?? `#${card.number}`}.`);
  } else if (command === 'brief-done') {
    const project = projectOf(rest[0]);
    const [, slug, n] = rest;
    if (n === 'approve') {
      if ((await readApprovals(here, project.id))[slug]?.status !== 'new') throw new Error(`There is no approval waiting for the brief "${slug ?? ''}".`);
      await markApproval(here, project.id, slug, 'done');
      return console.log('Noted on the board.');
    }
    const waiting = ((await readAnswers(here, project.id))[slug] ?? []).filter((a) => a.status === 'new' && (n === String(a.n)));
    if (!waiting.length) throw new Error(`There is no answer ${n ?? ''} waiting for the brief "${slug ?? ''}".`);
    await markAnswers(here, project.id, slug, waiting[0].n, 'done');
    console.log('Noted on the board.');
  } else if (command === 'review-answer-done') {
    const project = projectOf(rest[0]);
    const [, pr, n] = rest;
    if (!waitingReviewAnswers(await readReviewAnswers(here, project.id)).some((a) => String(a.pr) === pr && String(a.n) === n)) throw new Error(`There is no answer ${n ?? ''} waiting for PR #${pr ?? ''}.`);
    await markReviewAnswer(here, project.id, pr, n, 'done');
    console.log('Noted on the board.');
  } else if (command === 'ask') {
    const project = projectOf(rest[0]);
    if (process.stdin.isTTY) throw new Error('Give the question on stdin, in the form of a question in a brief.');
    let text = '';
    for await (const part of process.stdin) text += part;
    const made = await writeChoice(here, project.id, choiceFrom(text, { chat: chatOf() }));
    console.log(`Choice ${made.n} is on the board for ${project.name}. When the user answered in the chat, or it no longer applies: node team.mjs choice-done ${project.id} ${made.n}`);
  } else if (command === 'try-ready') {
    const project = projectOf(rest[0]);
    if (rest.length !== 2) throw new Error('Use: node team.mjs try-ready <project> <brief|main>, with the list on stdin.');
    if (process.stdin.isTTY) throw new Error('Give the list on stdin, in the form of team/templates/try-ready.json.');
    let text = '';
    for await (const part of process.stdin) text += part;
    const gh = await readGitHub(project);
    if (gh.docsUnread || (gh.testing && gh.testing.text == null)) throw new Error('docs/testing.md could not be read, so where the user tries is not known. Nothing is saved.');
    const place = tryPlaceOf(gh.testing?.text);
    // What docs/releases.md says of it (AB-310). Only "production" stops: a project without the line must be able to use this.
    const kinds = place?.fill !== undefined ? (gh.releases?.environments ?? []).filter((e) => e.name.toLowerCase() === place.where.toLowerCase()).map((e) => e.kind) : [];
    if (kinds.includes('production')) throw new Error('docs/releases.md says "- kind: production" for the environment in "## Try it yourself": nothing is put ready in production, so nothing is saved.');
    const unknownKind = place?.fill !== undefined && (!kinds.length || kinds.includes(null));
    // Nothing of the list is ever printed: a password may have ended up in it.
    const tests = await readTests(join(here, 'data', project.id, 'tests'));
    const made = readyFrom(text, { brief: rest[1], reports: tests.reports, place });
    await saveReady(here, project.id, made);
    const done = made.things.filter((t) => t.ready).length;
    console.log([`Noted for ${made.brief}: ${done} ready, ${made.things.length - done} not ready.`, ...(place.note ? [place.note] : []), ...(unknownKind ? [`The board does not know what kind of environment ${place.where} is (docs/releases.md). Make sure it is not production.`] : []), ...tests.problems.map((line) => `${line}. The newest things to try may be in it.`), 'This replaces what was noted for this brief before, so give every thing each time.', `${KEPT_IN}. The check for passwords is a rough pattern and misses many: look yourself.`].join('\n'));
  } else if (command === 'choice-done') {
    const project = projectOf(rest[0]);
    const answer = await finishChoice(here, project.id, rest[1]);
    console.log(['Noted on the board.', ...(answer ? [`This choice had an answer from the board: ${givenWords(answer)}`] : [])].join('\n'));
  } else {
    throw new Error(USAGE);
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
