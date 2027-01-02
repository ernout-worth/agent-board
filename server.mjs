// The board's local server. Listens on this computer only. Four things change something, after a
// click on the page: merging a PR, writing down which findings must be fixed, deciding on a report
// from the app (accept, or reject with a reason) and adding
// an idea (an issue with the label idea, in a private repository only), and your stars (one label on the issue).
// And the two switches per project, auto-fix and auto-merge: only the user sets them, on the page (src/auto.mjs).
// The projects window also changes config.json, and Home can add a diagram file to a brief.
// "Put aside" under the advice to compare with the baselines again writes one small file in data/ (src/baselines-aside.mjs).
// With auto-fix on, one timer asks the coder to fix what has to be fixed now (src/auto-fix.mjs): a request file, nothing on GitHub.
// With auto-merge on, the same timer merges what may merge by itself, one pull request per project per look, and never the same commit twice.
// Without a click the board only writes in data/: when a ticket changed column (src/recorder.mjs), copies of reports and
// requests (src/rounds.mjs), a request of auto-fix and its attempt (only with the switch on), what auto-merge tried and which tickets were ever sensitive (src/auto.mjs), what it last read of GitHub (src/github-memory.mjs), the older versions of docs/security-baselines.md (src/baseline-history.mjs), a review report it takes over from the reviewer's folder (src/found-reports.mjs), and both
// switches as off when their file was changed outside the board. With "Release by itself" on, the same timer writes down
// that a release is asked (src/release-asking.mjs); it merges and rolls out nothing for that.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerRequest, approveRequest, fixInstructions, fixRequest, mayMerge, mergeBlocks, releaseWords, reviewedSignal, squashMessage, starArgs, unreviewedBlocks } from './src/actions.mjs';
import { changePrint, factsFor, noReviewListOf, saveUnreviewedMerge, shownChange } from './src/no-review.mjs';
import { buildBoard, rememberChecks } from './src/board.mjs';
import { buildFeedback, cleanReason, feedbackBlocks, isFeedback } from './src/feedback.mjs';
import { addFile, MAX_FILE, readDiagram, removeFile } from './src/files.mjs';
import { readAnswers, readApprovals, writeAnswer, writeApproval } from './src/answers.mjs';
import { readFixes, removeFix, writeFix } from './src/fixes.mjs';
import { giveReviewAnswer, readReviewAnswers, writeReviewAnswer } from './src/review-answers.mjs';
import { answerClick, linesOut, linesToSend, readBaselineAnswers, sendClick } from './src/baseline-answers.mjs';
import { baselinesJob, putAside, readAside } from './src/baselines-aside.mjs';
import { checkPriority, noteEnd, removePriority, setPriority } from './src/priority.mjs';
import { parseBaselines } from './public/baselines.js';
import { keyOf } from './public/baseline-questions-tab.js';
import { askAbout, readRequests, Refused, requestsOnPage, requestState, writeRequest } from './src/requests.mjs';
import { addIdea, addRequestIssue, clock, commitMessages, decideFeedback, ideaToTicket, limitLow, limitUntil, mergePr, readAccounts, readBeforeAsk, readBaselineTexts, readBaselineVersions, readChange, readCompare, readDocsAndFolder, readIssue, readPrivate, readPull, readPullAndTickets, sortIdea } from './src/github.mjs';
import { createMemory } from './src/github-memory.mjs';
import { writeIdeaRequest } from './src/idea-requests.mjs';
import { cleanIdea, cleanKind, ideaBlocks, ideaTicketBlocks, partLine } from './src/ideas.mjs';
import { mapWithModules } from './public/parts.js';
import { keepSessions, readBriefs } from './src/local.mjs';
import { designFile } from './src/designs.mjs';
import { mergeByItself } from './src/merge-by-itself.mjs';
import { keepFixes, keepReports } from './src/rounds.mjs';
import { readOrder } from './src/order.mjs';
import { cleanStars } from './src/stars.mjs';
import { outcomesByPr } from './src/outcomes.mjs';
import { compareAll } from './src/compare.mjs';
import { planNumbers, planTickets } from './src/plan-numbers.mjs';
import { conflictPeriods, prsForTokens, teamNumbers, ticketsForWaiting, tokenNumbers, waitingPeriods } from './src/team-numbers.mjs';
import { readCounted } from './src/tokens.mjs';
import { readRounds } from './src/rounds.mjs';
import { overviewOf, usable } from './src/overview.mjs';
import { atWorkOf, pauseWithAgents, teamOfPage } from './src/agents.mjs';
import { planBundles } from './src/bundles.mjs';
import { portsOf, prototypeView, readPrototype } from './src/prototype.mjs';
import { ticketsIn } from './src/prototype-asks.mjs';
import { prototypeClick } from './src/prototype-clicks.mjs';
import { withChoices } from './src/prototype-decisions.mjs';
import { createLooker } from './src/prototype-running.mjs';
import { comparedAtMost, compareWithStories } from './src/prototype-git.mjs';
import { withAddresses, withTickets } from './src/releases.mjs';
import { withNone } from './src/releases-none.mjs';
import { withReports } from './src/release-reports.mjs';
import { baselineHistory, historyFile } from './src/baseline-history.mjs';
import { roleOn, privateRole } from './src/team.mjs';
import { split, writersOf } from './src/writers.mjs';
import { privateOnly } from './src/private-only.mjs';
import { createRecorder, readTurns } from './src/recorder.mjs';
import { bugsFound } from './src/bugs.mjs';
import { noteChanges } from './src/changes.mjs';
import { liveOf } from './src/live.mjs';
import { unreadText } from './public/auto-choice.js';
import { RECORD_ENV, recordDir } from './src/own-record.mjs';
import { createSensitive, createSwitches, endMerge, noteSent, readMerges, readStuck, saveBoardRequest, saveStuck, withdrawAttempt } from './src/auto.mjs';
import { boardRequest, OF } from './src/auto-fix.mjs';
import { createReleaseAsks } from './src/release-asks.mjs';
import { createAsking, freshBase, questionOf } from './src/release-asking.mjs';
import { dropReleaseState, readReleaseNotes, saveReleaseState } from './src/release-notes.mjs';
import { createPauses, pauseWithTeam } from './src/pause.mjs';
import { createReleaseSwitches, environmentsRead, withSwitches } from './src/release-switches.mjs';
import { applyRules, buildWithReports, designPlaces, dirOf, mapFile, mapOf, readLocal, saidByTickets, setupOfPage, withLastMerge, readSettings } from './src/project.mjs';
import { choicesOnPage, giveChoiceAnswer, readChoices, writeChoiceAnswer } from './src/choices.mjs';
import { startProject, startSteps } from './src/start.mjs';
import { boardVersion } from './src/version.mjs';
import { saveNext } from './src/store.mjs';
import { KIND as EXTRA_REVIEW, readExtraReview } from './src/extra-review.mjs';
import { tick, untick } from './src/ticks.mjs';
import { askRecord, dropRecord, markPoints, pickRecords, readTestPoints, testPoints, withPoints } from './src/test-points.mjs';
import { readTests, testShot, testsOfPage } from './src/test-reports.mjs';
import { compareStore, joinTested } from './src/tested.mjs';
import { accountFor, findClones, nameFor, newProject, put, readConfig, saveProjects, setRole, turnRole } from './src/setup.mjs';
import { removeSetupAnswer, saveSetupAnswer } from './src/setup-answers.mjs';
import { POINTS } from './src/setup-points.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const config = await readConfig(join(here, 'config.json'));
const demo = process.argv.includes('--demo') ? (await import('./test/demo.mjs')).demoProject() : null;
const port = Number(process.env.PORT ?? config.port) + (demo && !process.env.PORT ? 1 : 0);
let projects = demo ? demo.projects : usable(config.projects);
// A project from before there were codes gets one now.
if (!demo && projects.some((p) => !p.code)) projects = usable(await saveProjects(join(here, 'config.json'), (list) => list));

// Read at the start: the mark of the code this server runs, which travels with what the page asks for.
const versionHeaders = await boardVersion(here);

if (!demo && process.env[RECORD_ENV]) console.log(`The board keeps its record of the switches in ${recordDir()}, from ${RECORD_ENV}.`);
// Read at the start and kept here after that.
const switches = createSwitches({ root: here, demo: Boolean(demo), atStart: projects.map((p) => p.id) });

const pauses = createPauses({ root: here, demo: Boolean(demo) });
// "Release by itself" per environment (AB-313).
const releaseSwitches = createReleaseSwitches({ root: here, demo: Boolean(demo), atStart: projects.map((p) => p.id) });
if (demo) for (const environment of demo.releasesByItself) await releaseSwitches.set(demo.project.id, { environment, on: true }, environmentsRead(demo.github().releases));
const compared = comparedAtMost(config.refreshSeconds);
// The demo starts with a project on pause and one with a switch on, so each sign can be seen. In memory only.
for (const { id } of demo ? projects : []) {
  if (demo.paused.includes(id)) await pauses.set(id, true);
  if (demo.switchedOn[id]) await switches.set(id, demo.switchedOn[id], true);
  if (demo.notLive.includes(id)) await switches.notYet(id, liveOf());
}
// Asking a release (AB-314): all the server does for it stands here. It reads, and writes down that a release is asked.
const releaseAsks = createReleaseAsks({ root: here, demo: Boolean(demo) });
if (demo) for (const [environment, ask] of Object.entries(demo.releasesAsked)) await releaseAsks.change(demo.project.id, environment, (one, n) => ({ one: { ask: { ...ask, n } } }));
const invented = (project) => (project.id === demo.project.id ? demo : demo.other(project.id)).github();
/** What is known of a project without asking GitHub, or null before it was read. What was saved before this start doesn't count. */
const lastRead = (project) => {
  if (!project.repo) return null;
  let entry;
  try {
    entry = demo ? { data: invented(project) } : github.get(project.id);
  } catch {
    return null; // A project of the demo whose reading fails.
  }
  if (!entry?.data || entry.old) return null;
  const { releases, releaseReports: reports, prs = [], main, releasesUnread } = entry.data;
  return { releases, reports, prs, main: withLastMerge(main, prs), unread: Boolean(entry.error || releasesUnread) };
};
const asking = createAsking({
  switches: releaseSwitches,
  pauses,
  asks: releaseAsks,
  ports: {
    last: lastRead,
    // The one question just before an ask. The demo has nothing newer than what it shows.
    fresh: async (project, base) => {
      if (demo) return lastRead(project);
      const question = questionOf(base);
      const got = await readBeforeAsk(project.repo, project.account, question);
      const reports = memory.reported(project, question.reporting.map((e) => e.name), got.deployments);
      const entry = github.get(project.id);
      if (reports && entry?.data) entry.data = { ...entry.data, releaseReports: reports };
      const fresh = freshBase(project.repo, base, got, Date.now());
      return { ...fresh, reports: { ...fresh.reports, compares: base.reports?.compares }, main: withLastMerge(fresh.main, fresh.prs) };
    },
    compare: async (project, from, to) => (demo ? demo.compare(from, to) : readCompare(project.repo, from, to, project.account).catch(() => null)),
    // From what is read already: an ask starts no reading of its own.
    cards: async (project) => (await projectData(project, false, false, demo ? null : { ...github.get(project.id) })).cards,
    asked: demo ? (project, name, ask) => demo.asked(name, ask) : null,
    // What the lead said (AB-315), and what the lead's `watch` and `status` read. The demo writes nothing.
    notes: (project) => (demo ? demo.releaseNotes?.(project.id) : readReleaseNotes(here, project.id)),
    state: demo ? null : (project, state) => saveReleaseState(here, project.id, state),
  },
});
const everSensitive = createSensitive({ root: here, demo: Boolean(demo) });

// Every change of the list goes through here: a project that is gone has both switches off (src/auto.mjs).
const setProjects = async (next) => {
  const gone = projects.filter((p) => !next.some((n) => n.id === p.id));
  projects = next;
  await Promise.all(gone.flatMap((p) => [switches.leave(p.id), releaseSwitches.leave(p.id)]));
};

// project id -> { data, readAt, error, pending, and for clicks: `seq` counts what happened, `done` is the `seq` the last
// reading started at, `asked` is what clicks asked GitHub for since then }
const github = new Map();
// How long a click that changed something waits for the reading after it, before it answers and lets that one go on.
// A shorter time is only for the tests.
const CLICK_WAIT_MS = Number(process.env.AGENT_BOARD_CLICK_WAIT_MS) || 10_000;
const memory = createMemory({ root: here });
// Which tested commit is in which build, asked beside the page (AB-165).
const compares = compareStore(readCompare);
// What changed per baseline since it was compared before (AB-308). The demo invents it.
const history = demo ? null : baselineHistory({ fileOf: (id) => historyFile(here, id), readVersions: readBaselineVersions, readTexts: readBaselineTexts });
// What is read of the sessions is kept, so that after a restart the first page does not wait for all of them (AB-282).
if (!demo) keepSessions(here, () => projects.map((p) => dirOf(p, here)));
const LIMIT = 'GitHub’s limit is used up';
// With little left of GitHub's limit, a page is read this often.
const SPARING_MS = 5 * 60_000;

/** config.json can change while the board runs: the lead adds projects there too. */
const reload = async () => {
  if (!demo) await setProjects(await readFile(join(here, 'config.json'), 'utf8').then((t) => usable(JSON.parse(t).projects)).catch(() => projects));
};

// Writes down when tickets change column, and reads the projects that no page asked for. The demo writes nothing.
const recorder = demo ? null : createRecorder({
  root: here,
  // A shorter time is only for the tests.
  every: Number(process.env.AGENT_BOARD_RECORD_MS) || undefined,
  projects: async () => (await reload(), projects),
  // As for a page, so GitHub is asked no more often than `refreshSeconds`, but it waits for that reading.
  read: (project) => projectData(project, false, true),
});

/**
 * GitHub data at most `refreshSeconds` old. After a failed read the last good data stays, with the error. With `wait`, a
 * reading that is due or running is waited for, so what comes back is never the data from before it.
 */
async function fromGitHub(project, force, wait = false, refresh = false) {
  if (demo) {
    // As on the real board: a read that fails stays with the project as its error, and the board goes on.
    try {
      return { data: (project.id === demo.project.id ? demo : demo.other(project.id)).github(), readAt: Date.now(), error: null };
    } catch (e) {
      return { data: null, readAt: 0, error: e.message };
    }
  }
  let entry = github.get(project.id);
  if (!entry) {
    github.set(project.id, (entry = blankEntry()));
    entry.loading = seed(entry, project);
  }
  await entry.loading;
  // The Refresh button: a reading that starts now or later, and reads everything.
  if (refresh) {
    entry.refresh = true;
    await readSince(entry, project, ++entry.seq);
    return entry;
  }
  const every = config.refreshSeconds * 1000;
  const stale = Date.now() - entry.triedAt > (limitLow(project.account) ? Math.max(every, SPARING_MS) : every);
  if ((stale || force) && !entry.pending) startReading(entry, project);
  if (!entry.data || force || wait) await entry.pending;
  return entry;
}

const blankEntry = () => ({ data: null, readAt: 0, triedAt: 0, error: null, pending: null, seq: 0, done: 0, refresh: false, asked: [] });

/**
 * Gives a project that has not been read since the start what was saved of it. Until the first reading is in it is `old`:
 * only for looking, so nothing is done with it or written down (AB-265).
 */
async function seed(entry, project) {
  const saved = await memory.last(project);
  if (saved) Object.assign(entry, saved, { old: true });
}

/** A list with this one in it: in its place, or where a new one of its kind goes. */
const withOne = (list, one, atEnd) => (list.some((x) => x.number === one.number) ? list.map((x) => (x.number === one.number ? one : x)) : atEnd ? [...list, one] : [one, ...list]);
const withAsked = (data, { isPrivate, main, pr, issue, issues = issue ? [issue] : [] }) => ({ ...data, isPrivate, ...(main !== undefined && { main }), ...(pr && { prs: withOne(data.prs, rememberChecks([pr], data.prs)[0]) }), ...(issues.length && { issues: issues.reduce((all, one) => withOne(all, one, true), data.issues) }) });

/** Starts the one reading of a project. Only when none is running. */
function startReading(entry, project) {
  const from = entry.seq;
  const { refresh } = entry;
  entry.refresh = false;
  entry.pending = (async () => {
    // What is merged while GitHub is being read may be missing from it (AB-259).
    const started = Date.now();
    try {
      const data = await memory.read(project, { refresh });
      // What a click asked while this reading ran is newer than what it holds.
      entry.asked = entry.asked.filter((a) => a.seq > from);
      Object.assign(entry, { data: entry.asked.reduce(withAsked, data), readAt: Date.now(), readFrom: started, error: null, old: false });
    } catch (e) {
      entry.error = e.message;
    } finally {
      entry.triedAt = Date.now();
      entry.done = from;
      entry.pending = null;
    }
  })();
  return entry.pending;
}

/** Waits for a reading that started at `seq` or later: the one that runs may have started before. */
async function readSince(entry, project, seq) {
  while (entry.done < seq) await (entry.pending ?? startReading(entry, project));
}

/**
 * After a click changed something on GitHub. What it was about is asked again first (`ask`, as for `askFresh`), so the
 * page is right about it also when the lists are slow or can't be read. Then the lists, in a reading that starts after
 * the click. Nothing here can undo the click, and it does not wait for ever.
 */
async function showWritten(project, ask) {
  const after = async () => {
    await askFresh(project, ask).catch(() => {});
    const entry = github.get(project.id);
    await readSince(entry, project, ++entry.seq);
  };
  let timer;
  await Promise.race([after(), new Promise((resolve) => (timer = setTimeout(resolve, CLICK_WAIT_MS)))]);
  clearTimeout(timer);
}

/** A time of a reading: with its day when that is not today, for what was saved before this start. */
const readWhen = (time) => (new Date(time).toDateString() === new Date().toDateString() ? clock(time) : `${clock(time)} on ${new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);

/**
 * `asked` is what a click just asked GitHub for, in place of a reading; see `askFresh`. `send` gets the pull requests auto-fix has to ask a fix for,
 * and `unreadReports`, by pull request, the line about a review report that can't be read: for a click, not for the page.
 */
async function projectData(project, force, wait, asked = null, send = new Map(), unreadReports = new Map(), facts = {}) {
  const startedAt = Date.now();
  const [gh, local] = await Promise.all([
    // Only the page asks a project's data with `force`: its Refresh button.
    // A copy: a reading that ends while the rest is put together must not make what was taken from it look newer (AB-265).
    asked ?? fromGitHub(project, force, wait, force).then((entry) => ({ ...entry })),
    demo && project.id !== demo.project.id ? { extraReview: demo.extraReview(project.id), ...demo.other(project.id).local(), testPoints: demo.testPoints(project.id), priority: demo.priority(project.id) } : demo ? { extraReview: demo.extraReview(project.id), sessions: demo.sessions(), chats: demo.chats(), found: true, reports: demo.reports(), problems: [], briefs: demo.briefs(), fixes: demo.fixes, answers: demo.answers(), approvals: demo.approvals(), plans: demo.plans(), security: demo.security(), requests: demo.requests(), reviewAnswers: demo.reviewAnswers(), tests: demo.tests(), testPoints: demo.testPoints(demo.project.id), links: demo.links(), choices: demo.choices(), waits: demo.waits(), mergeOrder: demo.mergeOrder(), atReview: demo.atReview(), fromReviewer: demo.fromReviewer(), fromSpecialist: demo.fromSpecialist(), testRuns: [], priority: demo.priority(project.id), noReviewWords: demo.noReviewWords(), noReviewMerged: demo.noReviewMerged(), conventions: demo.conventions(), own: false } : readLocal(project, here, projects),
  ]);
  const designs = demo ? demo.designs(project.id) : local.designs;
  for (const [number, line] of Object.entries(local.unreadReports ?? {})) unreadReports.set(Number(number), line);
  const problems = [...local.problems];
  const notices = [];
  // Each reading of the project looks whether their file was changed outside the board.
  let auto = await switches.look(project.id);
  const pause = await pauses.look(project.id);
  // A second review overwrites the report, and a second request the first, so each one that is read gets a copy of its own.
  if (!demo) notices.push(...(await keepReports(here, project.id, local)), ...(await keepFixes(here, project.id, local.fixes)));
  const until = !demo && project.repo ? limitUntil(project.account) : null;
  // The used up limit is said once, with how old the page is, and not again in GitHub's own words.
  if (until) problems.push(`${LIMIT}: the board asks again at ${clock(until)}. ${gh.readAt ? `What you see of GitHub was read at ${readWhen(gh.readAt)}.` : 'Nothing of this project has been read from GitHub yet.'}`);
  else if (gh.error) problems.push(gh.error);
  const mapUnread = gh.data?.mapUnread ?? null;
  // A line about a file stops no click, and the map is such a file: `problems` holds only what stops all of them.
  if (mapUnread) notices.push(mapUnread);
  if (!local.found) problems.push('No Claude desktop sessions were found on this computer, so tickets show no agent.');
  const { issues = [], prs = [], isPrivate = false, external = {}, readme = null, map = null, docs = [], baselines = null, releases = null } = gh.data ?? {};
  const releasesUnread = project.repo && gh.error && !gh.data ? gh.error : gh.data?.releasesUnread;
  // Whether the project is live (AB-259). What was not read lately counts as not read. Each reading may put auto-merge
  // back to ordinary tickets, before anything is decided about a merge.
  const late = !demo && project.repo && (!gh.data || gh.old || (gh.stale ?? gh.error));
  const live = liveOf({ releases, releasesUnread: releasesUnread ?? (late ? 'not read lately' : null), notLive: auto.notLive });
  await switches.followLive(project.id, live);
  if (live.line) notices.push(unreadText(live.line));
  auto = await switches.look(project.id);
  const order = demo ? demo.order : await readOrder(here, project.id);
  // Asked beside the page, and never on a reading from before this start: that may say private of a repository that is public now.
  const trends = history && baselines && !gh.old ? await history.look(project, { isPrivate, security: roleOn(project, 'security'), file: baselines, refresh: force }) : null;
  // What the advice to compare with the baselines again needs of this computer (AB-311).
  const advised = baselines && roleOn(project, 'security');
  const baselinesAside = advised ? (demo ? demo.baselinesAside(project.id) : await readAside(here, project.id, notices)) : null;
  // The user's answers to the questions about a baseline (AB-348). A file that can't be read is said with or without the block.
  const answers = demo ? demo.baselineAnswers(project.id).read() : await readBaselineAnswers(here, project.id, notices);
  const strongJob = advised ? await baselinesJob(join(here, 'team', 'settings.json')) : null;
  const shownMap = mapOf(project, map, local.mapDraft, mapUnread);
  // What changed lately (AB-154). Only a reading of GitHub that went well is written down, and never a draft of the map.
  const changes = demo ? { marks: demo.changes(project.id) } : project.repo ? await noteChanges(here, project.id, { fresh: Boolean(gh.data && !gh.old && !(gh.stale ?? gh.error) && !gh.data.docsUnread && !mapUnread), readAt: gh.readAt, docs, map: map?.text, commit: gh.data?.docsCommit }) : { marks: null };
  if (changes.notice) notices.push(changes.notice);
  const marks = changes.marks;
  // Which tickets were ever sensitive or large: the cards are built with it, so the word, the column, the security review and
  // auto-merge agree. A list from before is only taken over once GitHub has been read, and a kept
  // reading (AB-249) adds nothing: what it says may no longer be so.
  const remembered = await everSensitive(project.id, gh.data && !gh.old ? saidByTickets(issues) : null);
  // What was once sensitive is not known: then nothing goes without a review (D346).
  local.noReviewUnread = Boolean(remembered.unread);
  // Whose work each one is (src/writers.mjs): what is not the user's goes into no number, list or record below.
  const writers = writersOf(project, { viewer: gh.data?.viewer, isPrivate });
  const yours = split(issues, prs, writers);
  // What Input holds: a report of the app counts there whoever wrote it, also in the number of bugs on Team.
  const onInput = issues.filter((i) => isFeedback(i) || yours.issues.includes(i));
  // The demo invents where its reviewers are. Otherwise the reports that are ready are taken over, only when GitHub just said what the newest commits are.
  const board = demo
    ? buildBoard({ mapText: shownMap?.text, repo: project.repo ?? '', issues, prs, writers, external, ...local, outcomes: outcomesByPr(local.plans), securityRole: roleOn(project, 'security'), memory: remembered.tickets })
    : await buildWithReports({ project, root: here, gh: { issues, prs, isPrivate, viewer: gh.data?.viewer, external, map, mapUnread, conventions: gh.data?.conventions ?? null }, local, memory: remembered.tickets, take: Boolean(gh.data && !gh.old && !(gh.stale ?? gh.error)) });
  demo?.prove(board.cards);
  Object.assign(facts, board.noReviewFacts);
  // Only now: taking the reports over adds notices of its own (AB-208).
  notices.unshift(...(local.notices ?? []));
  if (board.writersProblem) notices.push(board.writersProblem);
  const blocked = !demo && problems.length > 0;
  // The same function as for `status` (D283). What only the server and the demo know goes along.
  const { fixing, circles, merging, briefs } = await applyRules({
    project, root: here, board, local, auto, pause, blocked, remembered, releases, releasesUnread: releasesUnread ?? null, main: withLastMerge(gh.data?.main, prs),
    old: gh.old, failed: await stuckOf(project), again: again.get(project.id),
    invented: demo && { attempts: demo.attempts(project.id), ownTickets: demo.ownTickets(project.id), merges: demo.merges(project.id) },
  });
  notices.push(...fixing.notices);
  // Before any click or request of this round can write over a request that was sent (D95).
  if (!demo) notices.push(...(await noteSent(here, project.id, local.fixes)));
  for (const [number, what] of fixing.send) send.set(number, what);
  // The tab Prototype (AB-112). Without any reading of GitHub nothing is said about what is built; an older reading
  // counts, with the time it was made.
  const found = project.prototype ? (demo ? demo.prototype(project.id) : await readPrototype(here, project)) : null;
  // Whether it changed since its stories, from Git on this computer (AB-117). The demo brings its own and starts no Git.
  if (!demo && found?.read?.stories) found.compared = await compared(project, found.read.stories.commit);
  const stories = found ? prototypeView(found, {
    issues: yours.issues,
    stillWork: board.cards.filter((c) => c.closedOpenPr).map((c) => c.number),
    unread: Boolean(project.repo && !gh.data),
    asOf: project.repo && gh.data && (gh.old || (gh.stale ?? gh.error)) ? gh.readAt : null,
  }) : null;
  // With what the user chose and left out (AB-116).
  const prototype = stories && withChoices(stories, demo ? demo.prototypeChoices() : { asks: local.asks, leftOut: local.leftOut });
  // Which tickets a plan builds together, and a line of a plan the board does not understand (AB-202).
  notices.push(...planBundles(board.cards, local.plans));
  notices.push(...circles.map((circle) => circle.notice));
  notices.push(...merging.notices);
  // Only a reading of GitHub that went well is written down.
  if (recorder && project.repo && gh.data && !gh.old && !(gh.stale ?? gh.error)) notices.push(...(await recorder.look(project, { startedAt, cards: board.cards, issues: yours.issues, prs: yours.prs })));
  // The choice of priority that has ended is written down, by the same rule: only on a reading that went well (AB-209).
  if (!demo && gh.data && !gh.old && !(gh.stale ?? gh.error)) await notePriorityEnd(project, board, local.priority).catch((e) => notices.push(`The board can’t write down that the priority ended: ${e.message}`));
  // What the project has set up, for the foot of Home: the same function as `node team.mjs setup` asks (AB-213).
  const { setup: setUp, notice: setupNotice } = await setupOfPage({ project, root: here, gh: gh.data, error: gh.error, briefs: local.briefs, designs: demo ? designs.length > 0 : local.designsFact, board, saved: demo?.setup(project.id) });
  if (setupNotice) notices.push(setupNotice);
  for (const card of board.cards) {
    // When a session was in a turn is for this computer only, and decided above.
    for (const list of ['sessions', 'reviewers', 'securitySessions']) if (card[list]) card[list] = card[list].map(({ work, ...s }) => s);
    // Which report the page shows: a click for another one is refused.
    if (card.pr) Object.assign(card, { reportSeen: seen(card.report, card.reviewerWork), securitySeen: seen(card.securityReport, card.securityWork) });
    // Without a review (D346) the button also waits for the change, which the page asks when the card is opened.
    if (card.noReview) card.noReview.releases = releaseWords(card.pr.files, releases, releasesUnread);
    if (card.column === 'review') card.mergeBlocks = card.noReview ? unreviewedBlocks(card, factsFor(board.noReviewFacts, card.pr, board.cards)).filter((b) => b.id !== 'unshown').map((b) => b.text) : mergeBlocks(card.pr, card.report, null, card.checksWait);
    if (card.fix && card.fix.kind !== 'reviewed') card.fixMessage = fixInstructions({ project, card, fix: card.fix, boardDir: here.replaceAll('\\', '/') }).message;
  }
  const shownPause = demo ? demo.withTeam(project.id, pause) : await pauseWithTeam(here, project.id, pause, local);
  // "The last 14 days" on Team (AB-127). Counted on every reading, so also after midnight. Without any reading of GitHub
  // nothing is known; an older one counts, with the time it was made.
  const rounds = demo ? { byPr: demo.rounds(project.id), notices: [] }
    : await readRounds(here, project.id, local, new Set([...prsForTokens(board.cards), ...planTickets(board.cards, briefs, local.plans).prs])).catch((e) => ({ byPr: {}, unread: true, notices: [`The board can’t read the kept review rounds: ${e.message}`] }));
  notices.push(...rounds.notices);
  const unreadableReports = [...Object.keys(local.unreadReports ?? {}), ...(local.unreadableSecurity ?? [])];
  const numbers = project.repo && !gh.data ? null : teamNumbers({ cards: board.cards, reports: local.reports, security: local.security, byPr: rounds.byPr, roundsUnread: rounds.unread, unreadable: unreadableReports });
  // What the numbers of each plan (AB-134) are counted from, once the tokens and the times are read.
  let ofPlans = null;
  // Where the tokens went (AB-129). Without any reading of GitHub nobody knows the tickets, so it goes along with the numbers.
  if (numbers) {
    const tokens = demo ? demo.tokens(project.id) : { sessions: local.teamSessions, found: local.found, unread: Boolean(local.unreadAt), counted: await readCounted(here, project.id).catch((e) => void notices.push(`The board can’t read the tokens it counted: ${e.message}`)) };
    numbers.tokens = tokenNumbers({ ...tokens, cards: board.cards, byPr: rounds.byPr, roundsUnread: rounds.unread, unreadable: unreadableReports, code: project.code });
    // What work waits on (AB-130), with the times the recorder wrote down.
    const { finished, open } = ticketsForWaiting(board.cards);
    const times = demo ? demo.turns(project.id, board.cards) : await readTurns(here, project.id, [...new Set([...[...finished, ...open].map((t) => t.id), ...planTickets(board.cards, briefs, local.plans).ids])]);
    numbers.waiting = waitingPeriods({ cards: board.cards, ...times, counted: tokens.counted });
    // And which of the finished tickets had a merge conflict (AB-128).
    numbers.conflicts = conflictPeriods({ cards: board.cards, ...times, prs: yours.prs });
    ofPlans = { tokens, times };
  }
  const numbersAsOf = project.repo && gh.data && (gh.old || (gh.stale ?? gh.error)) ? gh.readAt : null;
  // Who works on what (AB-123). Every "at work" on the page counts by this.
  const team = teamOfPage({ project, local: demo ? { ...local, ...demo.teamOf(project.id, shownPause) } : local, cards: board.cards, designs });
  // The tickets of each build are joined to what the board knows, on every reading; nothing of it is kept.
  // Without any data of the project there is no telling whether it has releases: the tab says that it could not read them.
  // The same when only the releases document could not be read.
  const builds = releasesUnread ? { doc: null, environments: [], error: releasesUnread } : withAddresses(withTickets(releases, { cards: board.cards, epics: board.epics, prs }), project.addresses);
  // How far a release is, where the project reports it (AB-312).
  const reported = withReports(builds, gh.data?.releaseReports, { cards: board.cards, epics: board.epics, prs, unread: gh.stale ?? gh.error });
  // Whether an environment releases by itself (AB-313). Only a document that was just read says who may.
  const byItself = await releaseSwitches.look(project.id, project.repo && !releasesUnread && justRead(gh) ? environmentsRead(builds) : null);
  // And what of it was tested, through the commit (AB-165).
  const tested = joinTested({ releases: reported, tests: testsOfPage({ project, tests: local.tests, ...testingDocOf(project, gh) }), compare: demo ? demo.compare : compares(project.repo, project.account), cards: board.cards, prs, issues, links: local.links, dropped: (local.testPoints ?? []).filter((r) => r.status === 'dropped') });
  // The bugs that were found after merging (AB-131). A tester that is off may still have left reports, and they count.
  if (numbers) numbers.bugs = bugsFound({ issues: onInput, isPrivate: gh.data?.isPrivate ?? null, hasRepo: Boolean(project.repo), cards: board.cards, tester: demo ? roleOn(project, 'tester') : await readSettings(here).then((s) => roleOn(project, 'tester', s), () => roleOn(project, 'tester')), tests: tested.tests, saved: local.testPoints, savedUnread: local.testPointsUnread });
  if (numbers) numbers.plans = planNumbers({ ...ofPlans, cards: board.cards, briefs, plans: local.plans, reports: local.reports, security: local.security, byPr: rounds.byPr, roundsUnread: rounds.unread, unreadable: unreadableReports, prs: yours.prs, tests: tested.tests.reports, testsUnread: Boolean(tested.tests.unread), saved: local.testPoints, code: project.code });
  // What is clearly better or worse than before (AB-132), from the numbers the rows show.
  if (numbers) numbers.compare = compareAll(numbers);
  // The sure bugs of the tester that stand on Input, and on Tests where each of them is (AB-69).
  const fromTests = testPoints({ reports: tested.tests.reports, saved: local.testPoints, briefs, epics: board.epics });
  notices.push(...fromTests.problems);
  // The page gets each brief with its epic; what was found is for `status`.
  const { forgotten: _, closed: __, accounts: ___, writersProblem: ____, onInput: _____, noReviewFacts: ______, ...shown } = board;
  return {
    id: project.id,
    name: project.name,
    code: project.code ?? null,
    // "Extra review" on Tests (AB-261).
    extraReview: local.extraReview,
    repo: project.repo ?? null,
    readAt: project.repo ? gh.readAt : null,
    // What the page shows was saved before this start, and the first new reading runs.
    ...(gh.old && gh.pending && { reading: true }),
    // The lead can add a project or connect a repository too, so the page hears about it here.
    projects: projects.map(({ id, name }) => ({ id, name })),
    readme,
    prototype: project.prototype ?? null,
    prototypeView: prototype,
    docs: marks ? docs.map((t) => ({ ...t, docs: t.docs.map((x) => (marks.docs[x.path] ? { ...x, changed: marks.docs[x.path] } : x)) })) : docs,
    ...(marks && { changes: { since: marks.since, decisions: marks.decisions } }),
    baselines: trends ? { ...baselines, trends } : baselines,
    // Only there while the advice was put aside.
    ...(baselinesAside && { baselinesAside }),
    // Words of the user: only beside the block that shows them.
    ...(advised && isPrivate === true && (answers.length || local.requests.some((r) => r.kind === 'baseline-answers')) && sendable(baselines, answers, local.requests, yours.prs)),
    baselinesJob: strongJob,
    setup: setUp,
    tests: markPoints(tested.tests, fromTests),
    releases: withNone(await asking.onPage(project, withSwitches(tested.releases, byItself), lastRead(project))),
    feedback: withPoints(buildFeedback({ issues: onInput, isPrivate, cards: board.cards, order, epics: board.epics }), fromTests.points, tested.tests.reports.length > 0),
    map: shownMap,
    mapUnread,
    // Answers that the lead has put in the brief are no longer shown: the decision is in the brief then.
    briefs: briefs.map(({ slug, name, status, epic, body, files = [], updatedAt }) => ({ slug, name, status, epic, body, files, updatedAt, answers: (local.answers[slug] ?? []).filter((a) => a.status === 'new'), approval: local.approvals?.[slug]?.status === 'new' ? local.approvals[slug] : null })),
    plans: local.plans,
    // Requests to change an ADR or a design rule that have not ended, each with where it stands.
    requests: requestsOnPage(local.requests, yours.prs, project.repo, board.cards),
    // Only for the sentence under the field: the server decides again, on a fresh read, whether a request becomes an issue.
    privateRepo: privateOnly(isPrivate, 'request') === null,
    securityRole: roleOn(project, 'security'),
    auto,
    live,
    pause: pauseWithAgents(shownPause, team),
    team,
    atWork: atWorkOf(team),
    numbers,
    ...(numbersAsOf && { asOf: numbersAsOf }),
    // Without the project's data there is no telling which steps are done.
    steps: gh.error ? null : startSteps({ project, cards: board.cards, briefs: local.briefs, plans: local.plans }),
    problems,
    // Without the sessions Home can't say who of the team has the turn.
    ...(local.found ? {} : { sessionsUnread: true }),
    // Each once: taking a report over can say what the server said already.
    notices: [...new Set(notices)],
    designs,
    // The choices the lead put to the user in the chat and that are still open, in the order he asked them.
    choices: choicesOnPage(local.choices ?? []),
    // Chats in Claude desktop that wait for the user. The line comes from a chat: it is shown, never stored or sent anywhere.
    chats: local.chats ?? [],
    ...shown,
  };
}


/** What the projects window shows: the projects, and clones that are not on the board yet. */
async function setup() {
  const [clones, accounts] = await Promise.all([findClones(projects, here), readAccounts()]);
  return {
    projects: projects.map(({ id, name, code, repo, dir }) => ({ id, name, code, repo: repo ?? null, dir: dir ?? null })),
    clones: clones.map((c) => ({ ...c, name: nameFor(c.repo), account: accountFor(c.repo, projects, accounts) })),
    accounts: accounts.map((a) => a.login),
  };
}

async function changeProjects(action, body) {
  const file = join(here, 'config.json');
  if (action === 'remove') {
    if (!projects.some((p) => p.id === body.id)) throw new Refused('That project is not on the board.');
    await setProjects(usable(await saveProjects(file, (list) => list.filter((p) => p.id !== body.id))));
    github.delete(body.id);
    return { message: 'Removed from the board.' };
  }
  if (action === 'new') {
    let started;
    try {
      started = await startProject(body, projects, here);
    } catch (e) {
      throw new Refused(e.message);
    }
    await setProjects(usable(await saveProjects(file, put(started))));
    return { message: `${started.name} is on the board.`, id: started.id };
  }
  let project;
  try {
    project = await newProject(body, projects, await readAccounts());
  } catch (e) {
    throw new Refused(e.message);
  }
  github.delete(project.id);
  // Read it once before it is saved, so a project that can't be read never gets on the board.
  const entry = await fromGitHub(project, true);
  if (entry.error) {
    github.delete(project.id);
    throw new Refused(`${entry.error}${project.account ? ` (as ${project.account})` : ''}`);
  }
  await setProjects(usable(await saveProjects(file, put(project))));
  return { message: `${project.name} is on the board.`, id: project.id };
}

/** A mark of one report as it is now, with why another one was not taken. '' for neither. Not the time or "at work". */
const seen = (report, work) => (report || work?.why ? createHash('sha1').update(JSON.stringify([report ?? null, work?.why ?? null])).digest('hex') : '');

/**
 * Asks GitHub for one thing at this moment and puts it in the last reading, for a click that must not go on what was read
 * before. `ask(repo, account)` gives { isPrivate } and `pr`, `issue` or `issues`, with a pull request also `main`. Gives what `projectData` takes: the last reading
 * with that in it, and `stale` when the rest of it could not be read again.
 */
async function askFresh(project, ask) {
  const entry = await fromGitHub(project, false);
  // What was saved before this start is only for looking: a click waits for the first new reading.
  if (entry.old) await entry.pending;
  if (!entry.data || entry.old) throw new Refused(entry.error ?? 'GitHub has not been read yet. Try again in a moment.');
  let found;
  try {
    found = await ask(project.repo, project.account);
  } catch (e) {
    throw new Refused(e.message);
  }
  // Laid over a reading that started before this and ends after it.
  entry.asked.push({ ...found, seq: ++entry.seq });
  entry.data = withAsked(entry.data, found);
  return { data: entry.data, readAt: entry.readAt, error: null, stale: Boolean(entry.error) };
}

// One line per pull request: a click starts when the one before it is done, so it reads what that one saved (AB-208).
const lines = new Map();
function inLine(key, click) {
  const done = (lines.get(key) ?? Promise.resolve()).then(click);
  lines.set(key, done.catch(() => {}));
  return done;
}

/*
 * Priority (AB-209): one line per project, so a click and the note that a choice ended never write over each other.
 */
const priorityLine = (project, work) => inLine(`${project.id}/priority`, work);
const notePriorityEnd = (project, board, choice) => priorityLine(project, () => noteEnd(here, project.id, board, choice));

/** One click on "Give priority", "Remove" or "OK": { epic } is the number of an epic, or null for none. */
async function clickPriority(project, { epic }) {
  // Read before the line, as a reading can wait in it itself.
  const board = epic === null ? null : await projectData(project, false, false);
  return priorityLine(project, async () => {
    if (epic === null) {
      if (demo) demo.setPriority(project.id, null);
      else await removePriority(here, project.id);
      return { message: 'No epic has priority now.' };
    }
    try {
      if (demo) demo.setPriority(project.id, checkPriority(board, epic).number);
      else await setPriority(here, project.id, board, epic);
    } catch (e) {
      // An error of the disk is not the user's to answer.
      if (e.code) throw e;
      throw new Refused(e.message);
    }
    return { message: 'The epic has priority now.' };
  });
}

// Why the last try for a pull request made no request, per project. Kept here, and on disk for `status`.
const stuck = new Map();
async function stuckOf(project) {
  if (!stuck.has(project.id)) stuck.set(project.id, demo ? {} : await readStuck(here, project.id));
  return stuck.get(project.id);
}
async function setStuck(project, number, why) {
  const all = await stuckOf(project);
  if ((all[number] ?? null) === why) return;
  if (why) all[number] = why;
  else delete all[number];
  // The page goes by the memory, so a disk that refuses this too only keeps it from `status`.
  if (!demo) await saveStuck(here, project.id, all).catch((e) => console.error(`The board could not save why PR #${number} of ${project.id} stays:`, e.message));
}

/**
 * Saves the request of auto-fix for one pull request. Only in the line of that pull request: it reads GitHub and the disk
 * again there, so a click of the user that came first counts.
 */
async function sendBack(project, number) {
  try {
    await setStuck(project, number, await askBack(project, number));
  } catch (e) {
    await setStuck(project, number, 'failed');
    throw e;
  }
}

/** Gives null when the request is there or nothing has to go back, and otherwise why it isn't. */
async function askBack(project, number) {
  const asked = demo ? null : await askFresh(project, (repo, account) => readPull(repo, account, number));
  const send = new Map();
  const data = await projectData(project, false, false, asked, send);
  const what = send.get(number);
  if (!demo && data.problems.length) return 'unread';
  if (!what) return null;
  const card = data.cards.find((c) => c.pr?.number === number);
  const fix = what.send?.request ?? boardRequest(card, what);
  const attempt = what.send ? null : { pr: number, n: what.n, of: OF, headSha: fix.headSha, requestedAt: fix.requestedAt, minorOnly: what.points.minorOnly, request: fix };
  // The pause is looked at once more, and a click on Pause waits for the save or comes before it.
  const save = await pauses.whilePlaying(project.id, async () => {
    if (!demo) return saveBoardRequest(here, project.id, attempt, fix);
    if (attempt) demo.attempt(attempt);
    demo.fixes[number] = fix;
    return true;
  });
  return save.held || save.value ? null : 'failed';
}

// Why the last look could not go on with a merge, by pull request, per project. Memory only: the next look tries again.
const again = new Map();
const setAgain = (project, number, why) => again.set(project.id, { ...again.get(project.id), [number]: why });

/** An attempt this old that did not end was cut off: `gh` itself never takes longer than a minute. */
const CUT_OFF_MS = 2 * 60_000;

/** What GitHub says of a merge that was tried: `merged`, or what `otherwise` gives. Asks only this pull request. */
async function endOf(project, merge, otherwise) {
  const { data } = await askFresh(project, (repo, account) => readPull(repo, account, merge.pr));
  const pr = data.prs.find((p) => p.number === merge.pr);
  const end = pr.state === 'MERGED' && pr.headSha === merge.headSha ? { result: 'merged', doneAt: pr.mergedAt, reason: undefined } : otherwise;
  if (end) await endMerge(here, project.id, { ...merge, ...end });
}

/** Attempts that never ended: the board stopped while it merged, or GitHub could not be asked after it. One with a `reason` was refused. None is tried again. */
async function endCutOff(project) {
  if (demo) return;
  const { merges } = await readMerges(here, project.id);
  for (const merge of Object.values(merges).flat().filter((m) => m.result === 'merging' && Date.now() - Date.parse(m.at) > CUT_OFF_MS)) {
    await inLine(`${project.id}/${merge.pr}`, () => endOf(project, merge, merge.reason ? { result: 'refused' } : { result: 'interrupted', reason: 'The board stopped while merging. Merge it yourself.' }))
      .catch((e) => console.error(`The board could not ask what came of merging PR #${merge.pr} of ${project.id}:`, e.message));
  }
}

/** Whether this is a reading from GitHub that went well, and not one kept from before. */
const justRead = (gh) => Boolean(gh?.data && !gh.old && !(gh.stale ?? gh.error) && !gh.data.releasesUnread);

/**
 * One click on a switch: auto-merge has three positions (AB-258). "On" without one, as a page from before sends it, is the
 * narrow one. For the widest position, and for "Not yet" (AB-259), the board first looks whether the project is live.
 */
async function setSwitch(project, which, { on, position, accepted, saidLive, notYet, seen }) {
  const now = () => projectData(project, false, true);
  const liveNow = async () => (await now()).live;
  if (which === 'merge' && seen === true) {
    await switches.seenBack(project.id);
    return 'Done.';
  }
  if (which === 'merge' && notYet === true) {
    // The answer is made of this one reading, and counts from when it started. That time stays in the server.
    const read = demo ? null : { ...(await fromGitHub(project, false, true)) };
    const { live } = await projectData(project, false, false, read);
    return switches.notYet(project.id, live, project.repo ? (read?.readFrom ?? read?.readAt) : null);
  }
  if (which !== 'merge' || position === undefined) return switches.set(project.id, which, on);
  return switches.setPosition(project.id, position, position === 'all' ? { live: await liveNow(), accepted, saidLive } : undefined);
}

/** What `mergeByItself` needs of the server (src/merge-by-itself.mjs). */
const mergeNeeds = {
  root: here, demo, askFresh, projectData, setAgain, endOf, pauses, switches,
  readAgain: async (project) => {
    const entry = github.get(project.id);
    await readSince(entry, project, ++entry.seq);
  },
};

/** What may merge by itself, in the one sequence of the pull requests (AB-278). */
function inSequence(ready, cards) {
  const placeOf = new Map(cards.filter((c) => c.pr).map((c) => [c.pr.number, c.place]));
  return [...ready].sort(([a], [b]) => placeOf.get(a) - placeOf.get(b));
}

let autoRunning = false;
/** The timer's look at the projects with a switch on, one at a time: it asks for what has to be fixed now, and then merges at most one pull request. */
async function autoRound() {
  if (autoRunning) return;
  autoRunning = true;
  try {
    await reload();
    for (const project of projects) {
      try {
        if (project.repo) await endCutOff(project);
        // The daily moment and what is on its way (AB-314), also without a switch of the pull requests.
        if (project.repo) await asking.round(project).catch((e) => console.error(`The board could not look at the releases of ${project.id}:`, e));
        const auto = await switches.look(project.id);
        if (!project.repo || (!auto.fix.on && !auto.merge.on) || (await pauses.look(project.id)).paused) continue;
        const send = new Map();
        const data = await projectData(project, false, true, null, send);
        if (!demo && data.problems.length) continue;
        // What has nothing to send any more stays for no reason.
        for (const number of Object.keys(await stuckOf(project))) if (!send.has(Number(number))) await setStuck(project, number, null);
        for (const number of send.keys()) await inLine(`${project.id}/${number}`, () => sendBack(project, number)).catch((e) => console.error(`The board could not send PR #${number} of ${project.id} back:`, e.message));
        const ready = new Map(); // a pull request can stand on more than one card
        for (const card of data.cards) if (card.column === 'review' && mayMerge(card)) ready.set(card.pr.number, [...(ready.get(card.pr.number) ?? []), ...(card.number == null ? [] : [card.number])]);
        for (const [number, tickets] of inSequence(ready, data.cards)) {
          const tried = await inLine(`${project.id}/${number}`, () => mergeByItself(mergeNeeds, project, { number, tickets })).catch((e) => console.error(`The board could not merge PR #${number} of ${project.id} by itself:`, e.message));
          if (tried) break;
        }
      } catch (e) {
        console.error(`The board could not look at ${project.id} by itself:`, e);
      }
    }
  } finally {
    autoRunning = false;
  }
}

/** One click on the page. Everything is checked again here, on fresh GitHub data. */
async function act(project, number, action, body) {
  let asked = null;
  if (!demo && project.repo) {
    // Taking a request back is about a file here. So is answering a question while nothing can be asked.
    if (action === 'withdraw' || (action === 'answer' && limitUntil(project.account))) asked = { ...(await fromGitHub(project, false)), error: null, stale: true };
    else asked = await askFresh(project, (repo, account) => readPull(repo, account, number));
  }
  const unreadReports = new Map();
  const facts = {};
  let data = await projectData(project, false, false, asked, new Map(), unreadReports, facts);
  const local = action === 'withdraw' || action === 'answer';
  // Nor does a used up limit stop what stays on this computer.
  const stops = data.problems.find((p) => !(local && p.startsWith(LIMIT)));
  if (stops && !demo) throw new Refused(stops);
  // A file that can't be read stops only what needs it: the review report of this pull request.
  if (unreadReports.has(number)) throw new Refused(unreadReports.get(number));
  let card = data.cards.find((x) => x.pr?.number === number);
  if (!card) throw new Refused(`PR #${number} is not on this board.`);
  // Nobody reviewed this one: its tickets are read again too, so the limit is checked on what holds now (D346).
  // The page sends what it showed of a change: such a click is judged by this limit, also when the card has left it since.
  const unreviewed = action === 'merge' && (Boolean(card.noReview) || typeof body.change === 'string');
  if (unreviewed && !demo) {
    const tickets = data.cards.filter((c) => c.pr?.number === number && c.number != null).map((c) => c.number);
    asked = await askFresh(project, (repo, account) => readPullAndTickets(repo, account, number, tickets));
    data = await projectData(project, false, false, asked, new Map(), unreadReports, facts);
    card = data.cards.find((x) => x.pr?.number === number);
    if (!card) throw new Refused(`PR #${number} is not on this board.`);
  }
  const { pr, report } = card;

  if (action === 'withdraw') {
    const fix = demo ? demo.fixes[number] : (await readFixes(here, project.id))[number];
    // Written in the attempt first: the board does not ask again about a commit whose request you withdrew.
    if (fix?.by === 'board') {
      if (demo) demo.withdrawAttempt(number, fix.headSha);
      else await withdrawAttempt(here, project.id, number, fix.headSha);
    }
    if (demo) delete demo.fixes[number];
    else await removeFix(here, project.id, number);
    return { message: fix?.status === 'sent' && fix.kind !== 'reviewed' ? 'Withdrawn here. The agent already has the request, so tell it to stop if it should.' : 'Withdrawn.' };
  }
  if (body.headSha !== pr.headSha) throw new Refused('The PR has new commits since you opened it. Look at it again.');
  // Reading for this click can bring in a newer report. Choosing fixes and merging count only for the one that was on the page.
  if (action === 'fix' || action === 'merge') {
    const changed = body.report !== card.reportSeen ? 'review' : body.securityReport !== card.securitySeen ? 'security' : null;
    const why = changed && (changed === 'review' ? card.reviewerWork : card.securityWork)?.why;
    if (changed) throw new Refused(`The ${changed} report is not the one you were looking at${why ? `, or another one was not taken: ${why}` : ''}. Look at it again.`);
  }
  if (action === 'reviewed') {
    let signal;
    try {
      signal = reviewedSignal(pr);
    } catch (e) {
      throw new Refused(e.message);
    }
    if (card.fix && card.fix.kind !== 'reviewed') throw new Refused('A fix was asked for on this commit. Withdraw that first.');
    if (demo) demo.fixes[number] = signal;
    else await writeFix(here, project.id, signal);
    return { message: 'The lead gets the signal.' };
  }
  if (action === 'answer') {
    // An answer is saved on this computer, next to the report. The report stays as it is, and nothing is written to GitHub.
    try {
      await giveReviewAnswer({
        project: project.id, pr, report, body,
        list: async () => (demo ? demo.reviewAnswers() : await readReviewAnswers(here, project.id))[number] ?? [],
        save: async (answer) => (demo ? demo.reviewAnswer(answer) : await writeReviewAnswer(here, project.id, answer)),
      });
    } catch (e) {
      throw new Refused(e.message);
    }
    return { message: 'Your answer is saved.' };
  }
  if (action === 'fix') {
    if (card.fix?.by === 'board') throw new Refused('The board already sent this back to the coder. Withdraw that first if you want to ask something else.');
    // Read now, not with the rest of the project: an answer may have been saved since.
    const answers = (demo ? demo.reviewAnswers() : await readReviewAnswers(here, project.id))[number] ?? [];
    let fix;
    try {
      fix = fixRequest({ pr, report, picked: body.findings, note: body.note, answers, pickedSecurity: body.securityFindings, securityReport: card.securityReport, conflict: body.conflict === true });
    } catch (e) {
      throw new Refused(e.message);
    }
    if (demo) demo.fixes[number] = fix;
    else await writeFix(here, project.id, fix);
    return { message: 'Asked for.' };
  }
  // By what is read now the card may have stopped waiting without a review: then the limit says why.
  const why = unreviewed ? await holdsNow(project, card, data.cards, facts, body.change) : mergeBlocks(pr, report, card.fix, card.checksWait);
  if (unreviewed && !card.noReview && !why.length) why.push('This pull request no longer waits without a review. Look at it again.');
  if (why.length) throw new Refused(why.join(' '));
  try {
    if (demo) demo.merge(number);
    else await mergePr(project, { number, headSha: pr.headSha, ...squashMessage(pr, await commitMessages(project, number)) });
  } catch (e) {
    throw new Refused(e.message);
  }
  if (card.noReview) {
    const record = { pr: number, headSha: pr.headSha, why: card.noReview.why };
    // The merge has happened: a record that can't be written is said, and changes nothing of that.
    if (demo) demo.unreviewedMerged(record);
    else await saveUnreviewedMerge(here, project.id, record).catch((e) => console.error(`The board could not write down that PR #${number} of ${project.id} was merged without a review:`, e.message));
  }
  if (!demo) await showWritten(project, (repo, account) => readPull(repo, account, number));
  return { message: card.noReview ? 'Merged without a review.' : 'Merged.' };
}

/**
 * Why a pull request without a review can't be merged now. Right before the merge the board reads the change and the list of
 * the project itself: nothing the page sent, and nothing kept from when the card was opened, says yes.
 */
async function holdsNow(project, card, cards, facts, seen) {
  let change = demo ? demo.change(card.pr.number) : null;
  let list = facts.list;
  if (!demo) {
    try {
      const [files, documents] = await Promise.all([readChange(project.repo, card.pr, project.account, { fresh: true }), readDocsAndFolder(project.repo, project.account)]);
      change = files;
      list = noReviewListOf(documents.conventions);
    } catch (e) {
      throw new Refused(`GitHub did not give the change of this pull request or the list of the project: ${e.message.split('\n')[0]}`);
    }
  }
  const why = unreviewedBlocks(card, { ...factsFor(facts, card.pr, cards), list, change }).map((b) => b.text);
  // The same commit can have another change, such as with another branch to go into: only the one the user saw is merged.
  if (!why.length && seen !== changePrint(change, card.pr)) why.push('The change is not the one you were looking at. Look at it again.');
  return why;
}

/** The change of a pull request nobody reviewed, as its card shows it: asked when the card is opened, once per commit (D346). */
async function changeOf(project, number) {
  const facts = {};
  const data = await projectData(project, false, false, null, new Map(), new Map(), facts);
  const card = data.cards.find((c) => c.pr?.number === number && c.noReview);
  if (!card) return null;
  // Not given is not shown: the page then links to GitHub and has no button.
  const change = demo ? demo.change(number) : await readChange(project.repo, card.pr, project.account).catch(() => null);
  const files = shownChange(change, card.pr);
  return { headSha: card.pr.headSha, print: files && changePrint(files, card.pr), files: files && files.map(({ path, patch }) => ({ path, patch })) };
}

const dropping = new Set();

/**
 * One click that saves something about points from a test. `save` gets the reports and the saved points as they are now,
 * and `keep`, which writes one file. A project is busy with one such click at a time: two could both pass the checks.
 */
async function onPoints(project, save) {
  const invented = demo && (project.id === demo.project.id ? demo : demo.other(project.id));
  const dir = join(here, 'data', project.id, 'test-points');
  if (dropping.has(project.id)) throw new Refused('Your other point is still being saved. Try again in a moment.');
  dropping.add(project.id);
  try {
    const tests = invented ? (project.id === demo.project.id ? demo.tests() : invented.local().tests) : await readTests(join(here, 'data', project.id, 'tests'));
    const saved = invented ? demo.testPoints(project.id) : (await readTestPoints(dir)).saved;
    const keep = async (record) => {
      if (invented) return demo.savePoint(project.id, record);
      await mkdir(dir, { recursive: true });
      await saveNext(dir, 1, record);
    };
    // What the demo says after what it did: it saves nothing.
    const kept = invented ? ' The demo keeps nothing: after a restart it is back.' : null;
    return await save({ reports: testsOfPage({ project, tests }).reports, saved, keep, kept });
  } finally {
    dropping.delete(project.id);
  }
}

/** A click on "Looked at" (AB-261): only for a ticket on the list of this project, and only a file on this computer. */
async function clickTick(project, name, { ticked }) {
  if (typeof ticked !== 'boolean') throw new Refused('The request is not valid.');
  const { rows } = demo ? demo.extraReview(project.id) : await readExtraReview(here, project.id);
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Refused('That ticket is not on the list. Reload the page.');
  if (demo) demo.tick(project.id, name, ticked);
  else if (ticked) await tick(here, project.id, EXTRA_REVIEW, name, { pr: row.pr, ticket: row.number });
  else await untick(here, project.id, EXTRA_REVIEW, name);
  return { message: ticked ? 'Ticked off.' : 'The tick is off.' };
}

/** The checks of src/test-points.mjs, as a refusal of the click. */
const checked = (make) => {
  try {
    return make();
  } catch (e) {
    throw new Refused(e.message);
  }
};

/** "Drop" or "Make ticket" on a point from a test: saved on this computer, nothing is asked of or sent to GitHub. The point is checked on the reports as they are now. */
async function savePoint(project, report, body, action) {
  if (action === 'ticket' && !project.repo) throw new Refused('This project has no repository on GitHub.');
  return onPoints(project, async ({ reports, saved, keep, kept }) => {
    await keep(checked(() => (action === 'ticket' ? askRecord : dropRecord)({ reports, saved, report, title: body.title, reason: body.reason })));
    const [done, more] = action === 'ticket' ? ['The lead is writing the ticket.', ''] : ['Dropped.', ' Tests says so.'];
    return { message: `${done}${kept ?? more}` };
  });
}

/** "Send to Input" on Tests: the ticked points of the latest report, one file for each, saved on this computer only. */
async function pickPoints(project, report, body) {
  return onPoints(project, async ({ reports, saved, keep, kept }) => {
    const records = checked(() => pickRecords({ reports, saved, report, titles: body.titles }));
    for (const record of records) await keep(record);
    return { message: `Sent to Input: ${records.length} point${records.length === 1 ? '' : 's'}.${kept ?? ''}` };
  });
}

const deciding = new Set();

/** Accept or reject a report, or make a ticket of it. Checked again here, on fresh GitHub data. */
async function decide(project, route, body) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = demo ? await fromGitHub(project, true) : await askFresh(project, (repo, account) => readIssue(repo, account, route.number));
  if (entry.error) throw new Refused(entry.error);
  const { issues = [], isPrivate = false } = entry.data ?? {};
  const { number, action } = route;
  const issue = issues.find((i) => i.number === number);
  const blocked = feedbackBlocks(action, issue, isPrivate);
  if (blocked) throw new Refused(blocked);
  let reason;
  if (action === 'reject') {
    try {
      reason = cleanReason(body.reason);
    } catch (e) {
      throw new Refused(e.message);
    }
  }
  const key = `${project.id}/${number}`;
  if (deciding.has(key)) throw new Refused('This report is being handled already.');
  deciding.add(key);
  try {
    if (demo) demo.decide(number, action, reason);
    else await decideFeedback(project, { isPrivate, number, action, reason, title: issue.title, labels: issue.labels });
  } catch (e) {
    throw new Refused(e.message);
  } finally {
    deciding.delete(key);
  }
  if (!demo) await showWritten(project, (repo, account) => readIssue(repo, account, number));
  return { message: { accept: 'Accepted.', reject: 'Rejected. The reason is on the issue.', ticket: `Made a ticket: FB-${number} is on Board now.` }[action] };
}

/** Your stars on a report or on what you added: one label on its issue. Checked again here, on fresh GitHub data. */
async function giveStars(project, number, body) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = demo ? await fromGitHub(project, true) : await askFresh(project, (repo, account) => readIssue(repo, account, number));
  if (entry.error) throw new Refused(entry.error);
  const { issues = [], isPrivate = false } = entry.data ?? {};
  const key = `${project.id}/${number}`;
  if (deciding.has(key)) throw new Refused('This row is being handled already.');
  deciding.add(key);
  try {
    // Only a new item may leave them out: here nothing would mean taking them away.
    const stars = cleanStars(body.stars ?? null);
    const calls = starArgs({ repo: project.repo, isPrivate, issue: issues.find((i) => i.number === number), stars });
    if (demo) demo.stars(number, stars);
    else await sortIdea(project, calls);
    if (!demo) await showWritten(project, (repo, account) => readIssue(repo, account, number));
    const said = stars ? `${stars === 1 ? '1 star' : `${stars} stars`} for #${number}.` : `No stars for #${number} any more.`;
    return { message: demo ? `${said} The demo keeps nothing: after a restart this is gone.` : said };
  } catch (e) {
    throw new Refused(e.message);
  } finally {
    deciding.delete(key);
  }
}

const ticketing = new Set();

/** Make a ticket of an idea: the same issue, in the same private repository. Checked again on fresh GitHub data. */
async function ideaTicket(project, number) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = demo ? await fromGitHub(project, true) : await askFresh(project, (repo, account) => readIssue(repo, account, number));
  if (entry.error) throw new Refused(entry.error);
  const { issues = [], isPrivate = false } = entry.data ?? {};
  const issue = issues.find((i) => i.number === number);
  const blocked = ideaTicketBlocks(issue, isPrivate);
  if (blocked) throw new Refused(blocked);
  const key = `${project.id}/idea-${number}`;
  if (ticketing.has(key)) throw new Refused('This idea is being handled already.');
  ticketing.add(key);
  try {
    if (demo) demo.ideaTicket(number);
    else await ideaToTicket(project, { isPrivate, issue });
  } catch (e) {
    throw new Refused(e.message);
  } finally {
    ticketing.delete(key);
  }
  if (!demo) await showWritten(project, (repo, account) => readIssue(repo, account, number));
  return { message: `Made a ticket: IDEA-${number} is on Board now.` };
}

const typing = new Set();

/** The modules of the map as the page shows it: the one on GitHub, or the draft on this computer. */
async function modulesShown(project) {
  const [gh, draft] = await Promise.all([fromGitHub(project), demo ? null : readFile(mapFile(here, project.id), 'utf8').catch(() => null)]);
  return mapWithModules(mapOf(project, gh.data?.map, draft, gh.data?.mapUnread)?.text)?.modules ?? [];
}

/** A new idea, typed on the page: an issue with the label `idea` on GitHub, and a request file for the lead. Checked again on fresh GitHub data. */
async function typeIdea(project, body) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = demo ? await fromGitHub(project, true) : await askFresh(project, async (repo, account) => ({ isPrivate: await readPrivate(repo, account) }));
  if (entry.error) throw new Refused(entry.error);
  const isPrivate = entry.data?.isPrivate;
  const blocked = ideaBlocks(isPrivate);
  if (blocked) throw new Refused(blocked);
  // Only a module of the map the page shows can be chosen.
  const modules = body.part ? await modulesShown(project) : [];
  let added;
  try {
    added = { text: cleanIdea(body.text), kind: cleanKind(body.kind), part: body.part, modules, stars: cleanStars(body.stars) };
    partLine(added.part, modules);
  } catch (e) {
    throw new Refused(e.message);
  }
  if (typing.has(project.id)) throw new Refused('Your other idea is still being added. Try again in a moment.');
  typing.add(project.id);
  try {
    if (demo) return { message: demo.addIdea(added.text, added.kind, added.part, added.stars) };
    let made;
    try {
      made = await addIdea(project, { isPrivate, ...added });
    } catch (e) {
      throw new Refused(e.message);
    }
    // The note for the lead comes first, as soon as the issue exists. The new read of GitHub starts after it and is not waited for.
    let told = true;
    try {
      if (!made.number) throw new Error('no number');
      await writeIdeaRequest(here, project.id, made);
    } catch {
      told = false;
    }
    showWritten(project, (repo, account) => readIssue(repo, account, made.number)).catch(() => {});
    return { message: told ? 'Added. The lead sorts it under an epic.' : 'Added on GitHub, but the lead was not told. Tell the lead.' };
  } finally {
    typing.delete(project.id);
  }
}

const briefOf = async (project, slug) => (await readBriefs(join(here, 'data', project.id, 'briefs'))).find((b) => b.slug === slug);

async function changeFiles(project, slug, action, body) {
  if (demo) throw new Refused('The demo keeps no files.');
  const brief = await briefOf(project, slug);
  if (!brief) throw new Refused('This brief is not there any more.');
  if (brief.status === 'approved') throw new Refused('This brief is approved. Tell the lead what should change.');
  try {
    if (action === 'add') await addFile(brief.dir, body);
    else await removeFile(brief.dir, body.name);
  } catch (e) {
    throw new Refused(e.message);
  }
  return { message: `${body.name} is ${action === 'add' ? 'added' : 'removed'}.` };
}

/** docs/testing.md as this reading of GitHub has it. A question that failed is said: that is not "there is no document". */
function testingDocOf(project, gh) {
  const error = project.repo && gh.error && !gh.data ? gh.error : gh.data?.docsUnread ?? null;
  return { doc: gh.data?.testing ?? null, there: error ? null : gh.data?.testingDoc ?? null, error };
}

const SETUP_DOES = { on: 'yes', off: 'no', later: 'later', no: 'no', open: null };

/**
 * A button in a row of "Set up" on Home. Only a point of the list, and only a point that is a role is turned on or off:
 * nothing the page sends names a role itself. Nothing is started, and nothing goes to GitHub.
 */
async function answerSetup(project, id, body) {
  const point = POINTS.find((p) => p.id === id);
  if (!point) throw new Refused('That is no point of the list. Reload the page.');
  const does = typeof body.do === 'string' && Object.hasOwn(SETUP_DOES, body.do) ? body.do : null;
  if (!does) throw new Refused('Choose on, off, later, no or open.');
  const [role] = point.covers.roles;
  const turns = does === 'on' || does === 'off';
  if (turns && !role) throw new Refused(`${point.name} is not a role, so it can’t be turned on or off.`);
  // As `node team.mjs setup`: the answer keeps the moment the project has come to, so "later" comes back after it.
  const { setup } = await projectData(project, false);
  if (turns) return turnFromPage(project, point, role, does, setup?.reached ?? null);
  if (!setup) throw new Refused('Nothing changed: the board could not read what is set up.');
  // An old page: the role was turned on elsewhere in the meantime, and these two would leave it on.
  if (role && does !== 'open' && setup.points.find((p) => p.id === id).state === 'there') {
    throw new Refused(`Nothing changed: the ${point.name.toLowerCase()} was turned on in the meantime. Choose “Turn off” if it is not needed.`);
  }
  if (demo) demo.answerSetup(project.id, id, SETUP_DOES[does]);
  else if (does === 'open') await removeSetupAnswer(here, project.id, id);
  else await saveSetupAnswer(here, project.id, id, SETUP_DOES[does], setup.reached);
  return { message: { later: `${point.name}: later.`, no: `${point.name}: not needed.`, open: `${point.name} is put back.` }[does] };
}

/** The private check is made with what GitHub says now, never with what was read before. */
async function turnFromPage(project, point, role, does, reached) {
  const settings = JSON.parse(await readFile(join(here, 'team', 'settings.json'), 'utf8'));
  const asks = does === 'on' && privateRole(role, settings);
  if (asks && !project.repo) {
    if (demo) demo.answerSetup(project.id, point.id, 'yes');
    else await saveSetupAnswer(here, project.id, point.id, 'yes', reached);
    return { message: `${point.name} goes on once the repository of ${project.name} is there.` };
  }
  let isPrivate = false;
  if (asks) {
    const entry = demo ? await fromGitHub(project, true) : await askFresh(project, async (repo, account) => ({ isPrivate: await readPrivate(repo, account) }))
      .catch((e) => {
        if (e instanceof Refused) throw new Refused(`Nothing changed. ${e.message}`);
        throw e;
      });
    if (entry.error) throw new Refused(`Nothing changed. ${entry.error}`);
    isPrivate = entry.data?.isPrivate;
  }
  try {
    if (demo) {
      await setProjects(projects.map((p) => (p.id === project.id ? setRole(p, role, does, settings, isPrivate) : p)));
      demo.answerSetup(project.id, point.id, SETUP_DOES[does]);
    } else await turnRole({ root: here, project, role, state: does, settings, isPrivate, moment: reached });
  } catch (e) {
    // A refusal of `setRole` is a sentence for the user; what the disk refuses is not.
    if (e.code) throw e;
    throw new Refused(e.message);
  }
  return { message: `${point.name} is ${does} for ${project.name}.` };
}

/** One answer to a choice of the lead. Checked against the choice as it is on disk now; nothing goes to GitHub. */
async function answerChoice(project, n, body) {
  try {
    await giveChoiceAnswer({
      project: project.id, n, body,
      list: async () => (demo ? demo.choices() : await readChoices(here, project.id)),
      save: async (answer) => (demo ? demo.answerChoice(n, answer) : await writeChoiceAnswer(here, project.id, n, answer)),
    });
  } catch (e) {
    throw new Refused(e.message);
  }
  return { message: 'The lead gets your answer.' };
}

const answering = new Set();

/** One answer to an open question of a brief. The brief itself is never changed here. */
async function answerBrief(project, slug, body) {
  const brief = demo ? demo.briefs().find((b) => b.slug === slug) : await briefOf(project, slug);
  const key = `${project.id}/${slug}`;
  if (answering.has(key)) throw new Refused('Your other answer is still being saved. Try again in a moment.');
  answering.add(key);
  try {
    const answers = demo ? demo.answers()[slug] ?? [] : (await readAnswers(here, project.id))[slug] ?? [];
    let answer;
    try {
      answer = answerRequest({ brief, question: body.question, choice: body.choice, own: body.own, answers });
    } catch (e) {
      throw new Refused(e.message);
    }
    if (demo) demo.answer(slug, answer);
    else await writeAnswer(here, project.id, slug, answer);
    return { message: 'The lead gets your answer.' };
  } finally {
    answering.delete(key);
  }
}

/** "Approve the brief". Looks again at the brief and the answers as they are on disk; the brief itself is never changed here. */
async function approveBrief(project, slug) {
  const brief = demo ? demo.briefs().find((b) => b.slug === slug) : await briefOf(project, slug);
  const key = `${project.id}/${slug}`;
  if (answering.has(key)) throw new Refused('Your other answer is still being saved. Try again in a moment.');
  answering.add(key);
  try {
    const answers = demo ? demo.answers()[slug] ?? [] : (await readAnswers(here, project.id))[slug] ?? [];
    const approval = (demo ? demo.approvals() : await readApprovals(here, project.id))[slug] ?? null;
    let request;
    try {
      request = approveRequest({ brief, answers, approval });
    } catch (e) {
      throw new Refused(e.message);
    }
    if (demo) demo.approve(slug, request);
    else await writeApproval(here, project.id, slug, request);
    return { message: 'The lead gets your approval.' };
  } finally {
    answering.delete(key);
  }
}

/** A click on Change, Withdraw or Delete. What it reads and writes is passed in, so a test can use stand-ins. */
const askForChange = (project, body) =>
  askAbout({
    project,
    body,
    securityRole: roleOn(project, 'security'),
    load: () => fromGitHub(project, true),
    list: async () => (demo ? demo.requests() : await readRequests(here, project.id)),
    save: async (request) => (demo ? demo.request(request) : await writeRequest(here, project.id, request)),
    create: async (request, isPrivate) => (demo ? demo.requestIssue(request) : await addRequestIssue(project, { isPrivate, request })),
  });

/** A click on "Put aside" under the advice to compare with the baselines again (AB-311). */
const putBaselinesAside = (project, body) =>
  putAside({ root: here, project, body, securityRole: roleOn(project, 'security'), load: () => fromGitHub(project, true), ...(demo && { save: (kept) => demo.putBaselinesAside(project.id, kept) }) });

/** A click on a question about a baseline (AB-348), checked against the last reading: nothing is asked of GitHub. */
const clickBaselineAnswer = (project, body) =>
  answerClick({
    root: here,
    project,
    body,
    securityRole: roleOn(project, 'security'),
    load: async () => (demo ? fromGitHub(project) : lastReading(project)),
    // The demo keeps the requests of its own project only.
    list: async () => (demo ? (demo.other(project.id) ? [] : demo.requests()) : await readRequests(here, project.id)),
    ...(demo && { store: demo.baselineAnswers(project.id) }),
  });

/**
 * The answers for the page, with what is on its way (`baselineOut`) and the lines "I'm done" would send (`baselineSend`):
 * the page shows those lines and never makes one itself (AB-349).
 */
function sendable(baselines, answers, requests, prs) {
  const out = linesOut(requests, prs, baselines.version);
  // Of which questions an answer went from this computer into a pull request that was merged.
  const sentBefore = requests.filter((r) => r.kind === 'baseline-answers' && requestState(r, prs) === 'merged').flatMap((r) => r.lines.map(keyOf));
  return { baselineAnswers: answers, baselineOut: out, baselineSend: linesToSend(parseBaselines(baselines.text), answers, out), baselineSentBefore: sentBefore };
}

/** "Send" under "This is what goes out" (AB-349): GitHub is read again, and asked once more right before the first thing goes there. */
const sendAnswers = (project, body) =>
  sendClick({
    root: here,
    project,
    body,
    securityRole: roleOn(project, 'security'),
    load: () => (demo ? fromGitHub(project, true) : readAnew(project)),
    // The demo has one project whose repository became public after it was read.
    askPrivate: async () => (demo ? !demo.other(project.id)?.publicNow && (await fromGitHub(project, true)).data?.isPrivate : readPrivate(project.repo, project.account)),
    // The demo keeps the requests of its own project only.
    list: async () => (demo ? (demo.other(project.id) ? [] : demo.requests()) : await readRequests(here, project.id)),
    save: async (request) => (demo ? demo.request(request) : await writeRequest(here, project.id, request)),
    create: async (request, isPrivate) => (demo ? demo.requestIssue(request) : await addRequestIssue(project, { isPrivate, request })),
    ...(demo && { store: demo.baselineAnswers(project.id) }),
  });

/** The project in a reading that starts now, for a click that must not go on an older one: the file can have changed. */
const readAnew = async (project) => {
  const entry = await fromGitHub(project, false);
  await readSince(entry, project, ++entry.seq);
  if (!entry.data || entry.old || entry.error) return { error: entry.error ?? 'GitHub has not been read yet. Try again in a moment.' };
  return entry;
};

/** What the page was drawn from. One from before the board started may say private of a repository that is public now. */
const lastReading = (project) => {
  const entry = github.get(project.id);
  return entry?.data && !entry.old ? entry : { error: 'this project has not been read from GitHub since the board started. Try again in a moment.' };
};

/**
 * A click on the tab Prototype (AB-116). GitHub is read again first, so a story that got a ticket meanwhile is refused.
 * For "Update the stories" (AB-118) Git is asked again, not the answer kept for the page.
 */
const clickPrototype = (project, what, body) => prototypeClick(what, body, {
  root: here,
  project,
  demo,
  tickets: async () => {
    if (!project.repo) return { issues: [] };
    const gh = await fromGitHub(project, true);
    // An older reading is not good enough to save something on.
    if (!gh.data || gh.old || gh.error || gh.stale) throw new Error('GitHub could not be read');
    return ticketsIn(project, gh.data);
  },
  look: async () => {
    const found = await readPrototype(here, project);
    const stories = found.read?.stories;
    return stories ? { ...found, compared: await compareWithStories(project.dir, project.prototype, stories.commit) } : found;
  },
});

// "Send" carries every line with its question, and no number of questions is the most.
const MAX_SENT = 2_000_000;

async function readBody(req, max = 20_000) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > max) throw new Refused('That is too much text.');
  }
  try {
    return Object(JSON.parse(text));
  } catch {
    throw new Refused('The request is not valid.');
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  // The proposal next to the sketches of a design.
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

async function sendFile(res, root, path, headers = {}) {
  const file = resolve(root, path);
  const type = TYPES[extname(file).toLowerCase()];
  if (!file.startsWith(resolve(root) + sep) || !type) return send(res, 404, 'Not found');
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...headers });
    res.end(body);
  } catch {
    send(res, 404, 'Not found');
  }
}

function send(res, status, body, headers = {}) {
  const json = typeof body !== 'string';
  res.writeHead(status, { 'content-type': json ? TYPES['.json'] : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(json ? JSON.stringify(body) : body);
}

const APP_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Design files are shown as pictures: their scripts don't run.
const DESIGN_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'self'; sandbox";

const server = createServer(async (req, res) => {
  try {
    // Refuses other host names, so a website can't reach the board through a DNS trick.
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return send(res, 403, 'Forbidden');
    await reload();
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = decodeURIComponent(url.pathname);

    if (req.method === 'POST') {
      // Only the board's own page may do this. A page on another site always sends its own origin.
      if (req.headers.origin !== `http://${req.headers.host}` || req.headers['content-type'] !== 'application/json') return send(res, 403, 'Forbidden');
      const a = /^\/api\/projects\/([\w-]+)\/prs\/(\d+)\/(merge|fix|reviewed|withdraw|answer)$/.exec(path);
      const project = a && projects.find((p) => p.id === a[1]);
      const fb = /^\/api\/projects\/([\w-]+)\/feedback\/(\d+)\/(accept|reject|ticket|stars)$/.exec(path);
      const judge = fb && projects.find((p) => p.id === fb[1]);
      const change = !demo && /^\/api\/setup\/(add|new|remove)$/.exec(path)?.[1];
      const f = /^\/api\/projects\/([\w-]+)\/files\/([^/]+)\/(add|remove)$/.exec(path);
      const owner = f && projects.find((p) => p.id === f[1]);
      const idea = /^\/api\/projects\/([\w-]+)\/ideas(?:\/(\d+)\/(ticket))?$/.exec(path);
      const typer = idea && projects.find((p) => p.id === idea[1]);
      const ans = /^\/api\/projects\/([\w-]+)\/briefs\/([\w-]+)\/(answer|approve)$/.exec(path);
      const asked = ans && projects.find((p) => p.id === ans[1]);
      const rq = /^\/api\/projects\/([\w-]+)\/(requests|baselines-aside|baseline-answer|baseline-send)$/.exec(path);
      const wanter = rq && projects.find((p) => p.id === rq[1]);
      const pick = /^\/api\/projects\/([\w-]+)\/choices\/(\d+)\/answer$/.exec(path);
      const picker = pick && projects.find((p) => p.id === pick[1]);
      const sw = /^\/api\/projects\/([\w-]+)\/auto-(fix|merge)$/.exec(path);
      const switcher = sw && projects.find((p) => p.id === sw[1]);
      const stop = /^\/api\/projects\/([\w-]+)\/pause$/.exec(path);
      const prio = /^\/api\/projects\/([\w-]+)\/priority$/.exec(path);
      const ranker = prio && projects.find((p) => p.id === prio[1]);
      const rs = /^\/api\/projects\/([\w-]+)\/release-(switch|now)$/.exec(path);
      const releaser = rs && projects.find((p) => p.id === rs[1]);
      const stopper = stop && projects.find((p) => p.id === stop[1]);
      const tp = /^\/api\/projects\/([\w-]+)\/tests\/([1-9]\d*)\/(drop|ticket|ideas)$/.exec(path);
      const dropper = tp && projects.find((p) => p.id === tp[1]);
      const pt = /^\/api\/projects\/([\w-]+)\/prototype-(plan|left-out|update)$/.exec(path);
      const chooser = pt && projects.find((p) => p.id === pt[1]);
      const tk = /^\/api\/projects\/([\w-]+)\/ticks\/review\/(\d+-\d+)$/.exec(path);
      const ticker = tk && projects.find((p) => p.id === tk[1]);
      const su = /^\/api\/projects\/([\w-]+)\/setup\/([\w-]+)$/.exec(path);
      const arranger = su && projects.find((p) => p.id === su[1]);
      if (!project && !change && !owner && !judge && !asked && !typer && !wanter && !picker && !switcher && !releaser && !stopper && !arranger && !dropper && !chooser && !ranker && !ticker) return send(res, 404, 'Not found');
      try {
        // Only the switch of this address changes. Only the widest position and “Not yet” look at the project first.
        if (switcher) return send(res, 200, { message: await setSwitch(switcher, sw[2], await readBody(req)) });
        // "Release by itself" and "Release now": the first asks nothing of GitHub, the second one question and one compare.
        if (releaser) return send(res, 200, { message: await (rs[2] === 'now' ? asking.releaseNow : asking.click)(releaser, await readBody(req)) });
        if (ticker) return send(res, 200, await clickTick(ticker, tk[2], await readBody(req)));
        if (ranker) return send(res, 200, await clickPriority(ranker, await readBody(req)));
        // Only the page pauses and plays, and nothing is asked of GitHub.
        if (stopper) return send(res, 200, { message: await pauses.set(stopper.id, (await readBody(req)).paused) });
        if (chooser) return send(res, 200, { message: await clickPrototype(chooser, pt[2], await readBody(req, 12_000)) });
        if (arranger) return send(res, 200, await answerSetup(arranger, su[2], await readBody(req)));
        if (dropper && tp[3] === 'ideas') return send(res, 200, await pickPoints(dropper, Number(tp[2]), await readBody(req)));
        if (dropper) return send(res, 200, await savePoint(dropper, Number(tp[2]), await readBody(req), tp[3]));
        if (picker) return send(res, 200, await answerChoice(picker, Number(pick[2]), await readBody(req, 12_000)));
        if (wanter) return send(res, 200, await { requests: askForChange, 'baselines-aside': putBaselinesAside, 'baseline-answer': clickBaselineAnswer, 'baseline-send': sendAnswers }[rq[2]](wanter, await readBody(req, rq[2] === 'baseline-send' ? MAX_SENT : 13_000)));
        if (typer && idea[3]) return send(res, 200, await ideaTicket(typer, Number(idea[2])));
        if (typer) return send(res, 200, await typeIdea(typer, await readBody(req, 13_000)));
        if (asked && ans[3] === 'approve') return send(res, 200, await approveBrief(asked, ans[2]));
        if (asked) return send(res, 200, await answerBrief(asked, ans[2], await readBody(req, 12_000)));
        if (judge && fb[3] === 'stars') return send(res, 200, await giveStars(judge, Number(fb[2]), await readBody(req)));
        if (judge) return send(res, 200, await decide(judge, { number: Number(fb[2]), action: fb[3] }, await readBody(req)));
        if (change) return send(res, 200, await changeProjects(change, await readBody(req, change === 'new' ? MAX_FILE * 2 : undefined)));
        // Quotes and line ends take two characters in JSON.
        if (owner) return send(res, 200, await changeFiles(owner, f[2], f[3], await readBody(req, MAX_FILE * 2)));
        const body = await readBody(req);
        return send(res, 200, await inLine(`${project.id}/${Number(a[2])}`, () => act(project, Number(a[2]), a[3], body)));
      } catch (e) {
        if (e instanceof Refused) return send(res, 409, e.message);
        throw e;
      }
    }
    if (req.method !== 'GET') return send(res, 405, 'Not allowed');

    if (path === '/api/guide') return send(res, 200, { text: await readFile(join(here, 'GUIDE.md'), 'utf8') });
    if (path === '/api/setup' && !demo) return send(res, 200, await setup());
    // What waits for the user in every project. Each project is read as its own page reads it, side by side.
    if (path === '/api/overview') return send(res, 200, await overviewOf(projects, (p) => projectData(p, url.searchParams.has('refresh')), (p) => pauses.look(p.id)), await versionHeaders());
    if (path === '/api/projects') return send(res, 200, projects.map(({ id, name }) => ({ id, name })), await versionHeaders());
    // Asked by `may-release`, and by a script of a project (AB-315). It only reads.
    const release = /^\/api\/projects\/([\w-]+)\/release$/.exec(path);
    if (release) {
      const project = projects.find((p) => p.id === release[1]);
      const environment = url.searchParams.get('environment');
      return project && environment ? send(res, 200, await asking.answer(project, environment)) : send(res, 404, 'Unknown project or environment');
    }
    const diff = /^\/api\/projects\/([\w-]+)\/prs\/(\d+)\/change$/.exec(path);
    if (diff) {
      const project = projects.find((p) => p.id === diff[1]);
      const found = project && (await changeOf(project, Number(diff[2])));
      return found ? send(res, 200, found) : send(res, 404, 'There is no change to show for this pull request.');
    }
    const api = /^\/api\/projects\/([\w-]+)$/.exec(path);
    if (api) {
      const project = projects.find((p) => p.id === api[1]);
      // Only here, where its own page reads a project: whether something runs on the port of its prototype (AB-121).
      return project ? send(res, 200, await withRunning(await projectData(project, url.searchParams.has('refresh'))), await versionHeaders()) : send(res, 404, 'Unknown project');
    }
    const file = /^\/api\/projects\/([\w-]+)\/files\/([^/]+)\/([^/]+)$/.exec(path);
    if (file) {
      const project = projects.find((p) => p.id === file[1]);
      const brief = !demo && project && (await briefOf(project, file[2]));
      const text = demo ? demo.briefFile(file[1], file[2], file[3]) : brief ? await readDiagram(brief.dir, file[3]) : null;
      return text == null ? send(res, 404, 'This file is not there any more.') : send(res, 200, { text });
    }
    const design = /^\/designs\/([\w-]+)\/(.+)$/.exec(path);
    if (design) {
      if (demo) {
        const html = demo.designFile(design[1], design[2]);
        if (html == null) return send(res, 404, 'Not found');
        res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'content-security-policy': DESIGN_CSP });
        return res.end(html);
      }
      const project = projects.find((p) => p.id === design[1]);
      const file = project && (await designFile(designPlaces(project, here), design[2]));
      if (!file) return send(res, 404, 'Not found');
      return sendFile(res, file.root, file.path, { 'content-security-policy': DESIGN_CSP });
    }
    // A screenshot of a test report: only a picture, only from the folder of that report.
    const shot = /^\/tests\/([\w-]+)\/([1-9]\d*)\/(.+)$/.exec(path);
    if (shot) {
      const headers = { 'content-security-policy': "default-src 'none'" };
      if (demo) {
        const picture = demo.testShot(shot[1], Number(shot[2]), shot[3]);
        if (!picture) return send(res, 404, 'Not found');
        res.writeHead(200, { 'content-type': TYPES['.png'], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...headers });
        return res.end(picture);
      }
      const project = projects.find((p) => p.id === shot[1]);
      const file = project && testShot(join(here, 'data', project.id, 'tests'), shot[2], shot[3]);
      return file ? sendFile(res, file.root, file.path, headers) : send(res, 404, 'Not found');
    }
    // Never from the browser's copy: on Back and in a tab it reopens, Chrome would run an old page without asking, and that
    // page would take the mark of the new board for its own (public/version.js).
    return sendFile(res, join(here, 'public'), path === '/' ? 'index.html' : path.slice(1), { 'content-security-policy': APP_CSP, 'cache-control': 'no-store' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, 'The board hit an error. See the window it runs in.');
  }
});

// Never the board's own port, also when it runs on another one than the settings say.
const withRunning = createLooker({ ownPorts: () => [server.address().port, ...portsOf(config.port)] });

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. The board may already be running: http://localhost:${port}` : e);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Agent board: http://localhost:${port}${demo ? ' (demo data)' : ''}`);
  // Only a board that has its port: a second one that could not start writes nothing.
  switches.forgetOthers(projects.map((p) => p.id)).catch((e) => console.error(e));
  for (const p of projects) switches.look(p.id).catch((e) => console.error(e));
  for (const p of projects) pauses.look(p.id).catch((e) => console.error(e));
  releaseSwitches.forgetOthers(projects.map((p) => p.id)).catch((e) => console.error(e));
  for (const p of projects) releaseSwitches.look(p.id).catch((e) => console.error(e));
  if (!demo) for (const p of projects) dropReleaseState(here, p.id).catch((e) => console.error(e));
  recorder?.start();
  // Also without an open page.
  const every = (config.refreshSeconds * 1000) / (demo?.pace ?? 1);
  setTimeout(autoRound, Math.min(2000, every)).unref();
  setInterval(autoRound, every).unref();
});
