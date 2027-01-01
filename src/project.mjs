// Reads everything about one project and turns it into a board. Used by the server and by team.mjs.
import { readFile, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { buildBoard, externalRefs, rememberChecks, ticketSays, withFoundEpics } from './board.mjs';
import { split, writersOf } from './writers.mjs';
import { readExternal, readDocsAndFolder, readMapFile, readMapFolder, readReadme, readReleases, readRepo } from './github.mjs';
import { piecesOf, withPieces } from './map-files.mjs';
import { readAnswers, readApprovals } from './answers.mjs';
import { brokenFixes, readFixes } from './fixes.mjs';
import { readReviewAnswers } from './review-answers.mjs';
import { readRequests, requestsOnPage } from './requests.mjs';
import { readChoiceFiles } from './choices.mjs';
import { readAsks } from './prototype-asks.mjs';
import { readDecisions } from './prototype-decisions.mjs';
import { readIdeaRequests } from './idea-requests.mjs';
import { pauseWithTeam, readPause } from './pause.mjs';
import { readBriefs, readReports, readSessions } from './local.mjs';
import { readDesigns, withDesigner } from './designs.mjs';
import { readPlans } from './start.mjs';
import { outcomeProblems, outcomesByPr, waitingForArchitect } from './outcomes.mjs';
import { reviewStats } from './review-stats.mjs';
import { POINTS, momentReached, setupOf, toAsk } from './setup-points.mjs';
import { readSetupAnswers, saveSetupAnswer } from './setup-answers.mjs';
import { isGitHubTrouble, partNames, roleOn, testerWaiting, documentRows } from './team.mjs';
import { roleOf } from './session-titles.mjs';
import { proveReports, takeReports } from './found-reports.mjs';
import { partsFor } from './added-parts.mjs';
import { readAttempts, readMerges, readSensitive, readStuck, readSwitches, remember } from './auto.mjs';
import { applyAutoFix } from './auto-fix.mjs';
import { autoMergeBlocks, bodyNamesMergingRules, mainBlock } from './actions.mjs';
import { applyOwnTickets, readOwnTickets } from './own-tickets.mjs';
import { readTestPoints, ticketsOfPoints } from './test-points.mjs';
import { readTests } from './test-reports.mjs';
import { holdWaits, readWaits } from './waits.mjs';
import { placeCards, readOrders } from './merge-order.mjs';
import { pageQueue } from './test-runs.mjs';
import { createMemory } from './github-memory.mjs';
import { noteEnd, readPriority } from './priority.mjs';

export const readSettings = async (root) => JSON.parse(await readFile(join(root, 'team', 'settings.json'), 'utf8'));

/** A project that has no repository yet works from its own folder in data/. */
export const dirOf = (project, root) => project.dir ?? join(root, 'data', project.id);

/** Where the designs of a project are: its own folder in data/, and the one config.json names, if any. */
export const designPlaces = (project, root) => ({ own: join(root, 'data', project.id, 'designs'), configured: project.designs ? join(dirOf(project, root), project.designs) : null });

/** A map that is not in the repository yet. */
export const mapFile = (root, id) => join(root, 'data', id, 'map.md');
/** The map the Specs tab shows: the repository's own, otherwise the draft on this computer. Not the draft when the repository's could not be read (`unread`). */
export function mapOf({ repo }, map, draft, unread = null) {
  if (unread) return null;
  if (map) return { text: map.text, url: map.url, base: map.url, draft: false, ...(map.folder && { folder: true }) };
  return draft ? { text: draft, url: null, base: repo ? `https://github.com/${repo}/blob/HEAD/docs/map.md` : null, draft: true } : null;
}

/**
 * What auto-fix does on a board that was just built (src/auto-fix.mjs): the columns and marks of the cards, and the decisions
 * that need a request. `attempts` can be given by the demo, which writes nothing. `blocked` and `failed` as in `applyAutoFix`.
 * Gives { send, notices, ownTickets, attempts, broken }: the last two are what `setAutoMerge` goes by.
 */
async function autoFix(cards, { project, root, on, fixes, attempts = null, ownTickets = null, blocked = false, failed = null, pause }) {
  // Before anything that goes by the findings: one with its own ticket doesn't go back and doesn't count (D95).
  const own = ownTickets ? { records: ownTickets, notices: [] } : await readOwnTickets(root, project.id);
  applyOwnTickets(cards, own.records);
  const read = attempts ? { attempts, broken: new Set(), notices: [] } : await readAttempts(root, project.id);
  if (!attempts) {
    const fixFiles = await brokenFixes(root, project.id);
    for (const pr of fixFiles.broken) read.broken.add(pr);
    read.notices.push(...fixFiles.unread);
  }
  const send = applyAutoFix(cards, { on, attempts: read.attempts, fixes, code: project.code ?? project.id, blocked, failed: failed ?? (await readStuck(root, project.id)), broken: read.broken, pause });
  // Only auto-fix goes by these: no part of a card that a page gets.
  for (const card of cards) delete card.ownRecords;
  return { send, notices: [...read.notices, ...own.notices], ownTickets: own.records, attempts: read.attempts, broken: read.broken };
}

/**
 * Puts on every card in "Your review" whether the board may merge it by itself: `card.autoMerge` = { on, blocks }. For the page and for
 * `status`, after `autoFix` (`fixing` is what that gave) and `holdWaits`. `releases` is what docs/releases.md says, null without one.
 * `circles` is what `holdWaits` gave, `waitsUnread` whether some advice to wait can't be read. `merging` is what `readMerging` gave, and
 * `again` by pull request why the last look could not go on. `main` is what `withLastMerge` gave; does a check fail there,
 * then the card has `mainFails`, also with auto-merge off. A ticket in Done that the board merged gets `mergedByBoard`: when.
 * `position`, `own` and `specialist` are for `autoMergeBlocks` (AB-258); what is missing of them holds.
 */
export function setAutoMerge(cards, { on, position, own, specialist, fixing, pause, releases = null, releasesUnread = null, waitsUnread = false, circles = [], blocked = false, merging = NO_MERGING, again = {}, main = null }) {
  // A document that is there without its text says nothing about its environments.
  const unread = blocked || waitsUnread || merging.sensitiveUnread || Boolean(releasesUnread) || Boolean(releases && releases.doc?.text == null);
  const onMain = mainBlock(main);
  for (const card of cards.filter((c) => c.column === 'review' && c.pr)) {
    if (onMain?.failing) card.mainFails = `A check on ${main.name} fails.`;
    const { number } = card.pr;
    const facts = { cards, goesBack: fixing.send.has(number), attempts: fixing.attempts[number], pause, environments: [...(releases?.environments ?? []), ...(releases?.unreadable ?? [])], round: circles.some((c) => c.prs.includes(number)), unread: unread || fixing.broken.has(number) || merging.broken.has(number),
      sensitiveSeen: merging.sensitive, largeSeen: merging.large, own, specialist, rulesSeen: merging.rules, tried: merging.merges[number]?.findLast((m) => m.headSha === card.pr.headSha), again: again[number], main: onMain };
    const blocks = (at) => autoMergeBlocks(card, { ...facts, position: at });
    // `goes`: whether it would merge on each position, for the question before a wider one. As `mayMerge`: `again` alone holds nothing.
    const goes = (at) => blocks(at).every((b) => b.id === 'again');
    card.autoMerge = { on: Boolean(on), position, specialist, blocks: blocks(position), goes: { ordinary: goes('ordinary'), all: goes('all') } };
  }
  for (const card of cards.filter((c) => c.column === 'done' && c.pr?.state === 'MERGED')) {
    const merged = merging.merges[card.pr.number]?.find((m) => m.result === 'merged');
    if (!merged) continue;
    card.mergedByBoard = merged.doneAt ?? merged.at;
    // What the file of the try says, for the line in the panel (AB-258). One from before has none of it.
    const ticket = merged.tickets?.find((t) => t.number === card.number);
    card.mergedRecord = { position: merged.position, sensitive: ticket?.sensitive === true, large: ticket?.large === true, securityReport: merged.securityReport === true, specialist: merged.specialist };
  }
}

/** The default branch as GitHub gave it, with when the last pull request was merged into it: what `mainBlock` goes by. */
export const withLastMerge = (main, prs) => (main ? { ...main, mergedAt: prs.filter((p) => p.intoMain && p.mergedAt).map((p) => p.mergedAt).sort().at(-1) ?? null } : null);

const NO_MERGING = { merges: {}, broken: new Set(), sensitive: [], large: [], rules: [], sensitiveUnread: false, notices: [] };

/** What each ticket says, for the memory of the sensitive and large ones. */
export const saidByTickets = (issues) => issues.map((i) => [i.number, { ...ticketSays(i), rules: bodyNamesMergingRules(i.body) }]);

/** The memory without saving it, as `status` reads it. */
export async function readRemembered(root, id, issues) {
  const { saved, unread } = await readSensitive(root, id);
  return { tickets: remember(saved, issues && saidByTickets(issues)), unread };
}

/** The numbers the memory has as `key`: 'sensitive' or 'large'. */
const numbersOf = (tickets, key) => Object.entries(tickets).filter(([, t]) => t[key] != null).map(([n]) => Number(n));

/**
 * What `setAutoMerge` needs of the merges the board tried and of the tickets that were ever sensitive or large. The server and the
 * demo give what they keep themselves.
 */
export async function readMerging(root, id, { read = readMerges(root, id), sensitive = readRemembered(root, id, null) } = {}) {
  const [{ merges, broken = new Set(), notices = [] }, seen] = await Promise.all([read, sensitive]);
  return { merges, broken, sensitive: numbersOf(seen.tickets, 'sensitive'), large: numbersOf(seen.tickets, 'large'), rules: numbersOf(seen.tickets, 'rules'), sensitiveUnread: Boolean(seen.unread), notices: [...notices, ...(seen.unread ? [seen.unread] : [])] };
}

/** Whether the project's folder is the board's own, as far as that can be told: not knowing counts as yes (AB-258). */
async function isBoardsOwn(project, root) {
  try {
    const [a, b] = await Promise.all([realpath(dirOf(project, root)), realpath(root)]);
    const [x, y] = await Promise.all([stat(a), stat(b)]);
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return true;
  }
}

/** What `setAutoMerge` needs to know of the project itself for the position of auto-merge. */
async function mergeFacts(project, root, auto) {
  // Settings that can't be read count as a specialist: then a sensitive ticket waits for that report.
  const specialist = await readSettings(root).then((settings) => roleOn(project, 'security', settings), () => true);
  return { position: auto.merge.all === true ? 'all' : 'ordinary', own: await isBoardsOwn(project, root), specialist };
}

/** What `applyRules` can't do without. A fact that is not there would read as "no", and a rule for merging would let through what it should hold. */
const NEEDED = ['project', 'root', 'board', 'local', 'auto', 'pause', 'blocked', 'remembered', 'releases', 'releasesUnread', 'main'];

/**
 * Puts the rules on a board that was just built, the one place for the page and for `status` (D283): what goes back to the coder, what is
 * advised to wait and what may merge by itself, in this order, and each brief with the epic the board found. Changes the cards.
 * Both give all of `NEEDED`, null for what is not there: `local` is what `readLocal` gave, `auto` the switches, `pause` the pause, `blocked`
 * whether something of the project could not be read, `remembered` which tickets were ever sensitive or large, `releases` and `releasesUnread`
 * docs/releases.md or why it can't be read, `main` what `withLastMerge` gave.
 * What only the server knows: `old`, what it has of GitHub was saved before this start, so nothing goes by itself (AB-249, AB-265);
 * `failed`, why its last try to send something back failed, which `status` reads from disk; `again`, by pull request why its last look
 * could not go on. The demo writes nothing: `invented` is its own { attempts, ownTickets, merges }.
 * Gives { fixing, circles, merging, briefs }: what `autoFix`, `holdWaits`, `readMerging` and `withFoundEpics` gave.
 */
export async function applyRules(given) {
  const missing = NEEDED.filter((name) => given[name] === undefined);
  if (missing.length) throw new TypeError(`The rules of the board need ${missing.join(', ')}.`);
  const { project, root, board, local, auto, pause, blocked, remembered, releases, releasesUnread, main, old = false, failed = null, again = {}, invented = null } = given;
  // Before anything that goes by the column: a card that goes back to the coder is in Building at once (D90).
  const fixing = await autoFix(board.cards, { project, root, on: auto.fix.on && !old, fixes: local.fixes, attempts: invented?.attempts, ownTickets: invented?.ownTickets, blocked, failed, pause });
  // Which pull requests the lead advised to merge later (AB-206).
  const circles = holdWaits(board.cards, local.waits, board.closed);
  // The one sequence of the pull requests, with the orders of the lead (AB-278).
  placeCards(board.cards, local.mergeOrder, local.waits);
  // Whether each may merge by itself, and why not (D76, D77).
  const merging = await readMerging(root, project.id, { ...(invented && { read: invented.merges }), sensitive: remembered });
  // Old data: what was known then of the checks on the main branch counts as not known (AB-249).
  setAutoMerge(board.cards, { on: auto.merge.on && !old, ...(await mergeFacts(project, root, auto)), fixing, pause, releases, releasesUnread, waitsUnread: local.waitsUnread, circles, blocked, merging, again, main: old ? null : main });
  return { fixing, circles, merging, briefs: withFoundEpics(local.briefs, board.forgotten) };
}

/** What a project has as files on its default branch. `complete` is false when a part could not be read. */
export async function readFiles({ repo, account }) {
  let complete = true;
  // What could not be read does not stop the rest, and `…Unread` says why. A used up limit does stop: it is no answer at all.
  const orElse = (value, say) => (e) => {
    if (e.limitUntil) throw e;
    complete = false;
    say?.(e.message);
    return value;
  };
  let mapUnread = null;
  let docsUnread = null;
  let releasesUnread = null;
  const [readme, file, asked, releases] = await Promise.all([
    readReadme(repo, account).catch(orElse(null)),
    readMapFile(repo, account).catch(orElse(null, (m) => (mapUnread = m))),
    readDocsAndFolder(repo, account).catch(orElse(null, (m) => (docsUnread = m))),
    readReleases(repo, account).catch(orElse(null, (m) => (releasesUnread = m))),
  ]);
  const docs = asked?.docs ?? [];
  const baselines = asked?.baselines ?? null;
  let map = file;
  if (file) {
    // The pieces of the map come with the documents. That question failed? Then the folder is asked alone: never half a map.
    try {
      map = withPieces(file, piecesOf(asked ? asked.mapFolder : await readMapFolder(repo, account)));
    } catch (e) {
      map = orElse(null, (m) => (mapUnread = m))(e);
    }
  }
  if (releases?.error || releases?.incomplete) complete = false;
  // Null also when the question failed: `docsUnread` says that.
  return { readme, map, mapUnread, docs, baselines, docsUnread, conventions: asked?.conventions ?? null, testingDoc: asked?.testingDoc ?? null, testing: asked?.testing ?? null, docsCommit: asked?.docsCommit ?? null, releases, releasesUnread, complete };
}

export async function readGitHub(project) {
  const { repo, account } = project;
  if (!repo) return { issues: [], prs: [], isPrivate: false, external: {}, readme: null, map: null, docs: [], baselines: null, releases: null };
  const [{ issues, prs, isPrivate, viewer, main }, { complete, ...files }] = await Promise.all([readRepo(repo, account), readFiles({ repo, account })]);
  return { issues, prs, isPrivate, viewer, main, ...files, external: await readExternal(externalRefs(split(issues, [], writersOf(project, { viewer, isPrivate })).issues, repo), account) };
}

/** `projects` are all projects of the board: a chat belongs to one of them, so its folder must be weighed against the others'. */
export async function readLocal(project, root, projects = [project]) {
  const data = join(root, 'data', project.id);
  // One list per reader, so the lines come in the same order every time, however the reads end.
  const unread = { answers: [], approvals: [], requests: [], reviewAnswers: [], ideas: [], asks: [], decisions: [] };
  // The queue of the test runs is the computer's. Asked at once, so the projects of one round share one reading.
  const [testQueue, sessions, review, briefs, fixes, answers, approvals, plans, mapDraft, requests, reviewAnswers, choices, { waits, notices: waitNotices }, asks, decisions, priority] = await Promise.all([pageQueue(root, projects), readSessions(dirOf(project, root), projects.map((p) => dirOf(p, root))), readReports(join(data, 'reviews')), readBriefs(join(data, 'briefs')), readFixes(root, project.id), readAnswers(root, project.id, unread.answers), readApprovals(root, project.id, unread.approvals), readPlans(root, project.id), readFile(mapFile(root, project.id), 'utf8').catch(() => null), readRequests(root, project.id, unread.requests), readReviewAnswers(root, project.id, unread.reviewAnswers), readChoiceFiles(root, project.id), readWaits(root, project.id), readAsks(root, project.id, unread.asks), readDecisions(root, project.id, unread.decisions),
    // Which epic goes first (AB-209).
    readPriority(root, project.id),
    // Nothing on the page comes from the new ideas; they are read so that a broken one is named.
    readIdeaRequests(root, project.id, unread.ideas)]);
  const [tests, found, testPointsSaved] = await Promise.all([readTests(join(data, 'tests')), readDesigns(designPlaces(project, root), briefs), readTestPoints(join(data, 'test-points'))]);
  const outcomes = outcomeProblems(plans);
  const mergeOrder = await readOrders(root, project.id);
  // `status` names a run that can't be read itself (`runsText`), so that line is only for the page.
  // The board uses the runs of this project.
  const testRuns = testQueue.runs.filter((r) => r.project === project.id);
  const runsUnread = testQueue.by.get(project.id) ?? [];
  // Every file of data/ that could not be read. The fix requests, own tickets and attempts are read, and named, by `autoFix`.
  const files = [...review.notices, ...review.noteNotices, ...choices.unread, ...Object.values(unread).flat(), ...tests.problems, ...testPointsSaved.problems, ...outcomes, ...waitNotices, ...mergeOrder.notices, ...priority.notices];
  // What the architect can do something with: a report or an outcomes file.
  const architectUnread = [...review.notices, ...outcomes];
  return { ...sessions, designsFact: await designsFact(project, root, found), tests, testPoints: testPointsSaved.saved, testPointsUnread: testPointsSaved.problems.length > 0, links: ticketsOfPoints(testPointsSaved.saved), designs: withDesigner(found.designs, briefs, sessions.sessions), reports: review.reports, security: review.security, notes: review.notes, fromReviewer: review.fromReviewer, fromSpecialist: review.fromSpecialist, unreadableSecurity: review.unreadableSecurity, unreadReports: review.unreadableReviews, problems: [], unread: [...files, ...found.notices], architectUnread, notices: [...files, ...found.notices, ...runsUnread], testRuns, testQueue, waits, waitsUnread: waitNotices.length > 0, mergeOrder, briefs, fixes, answers, approvals, plans, mapDraft, requests, reviewAnswers, choices: choices.choices, asks, leftOut: decisions?.leftOut ?? {}, priority: priority.choice };
}

/**
 * The board of a project, with the review reports that are ready taken over from the reviewers' folders (and written
 * into data/, so `local` changes too). `take` false when GitHub did not say what the newest commits are.
 */
export async function buildWithReports({ project, root, gh, local, memory = {}, take = true }) {
  const map = mapOf(project, gh.map, local.mapDraft, gh.mapUnread);
  // `map` of GitHub is not what `buildBoard` takes: it gets the text of the map that is shown, for the modules.
  const writers = writersOf(project, gh);
  const build = (more) => buildBoard({ repo: project.repo ?? '', ...gh, writers, ...local, outcomes: outcomesByPr(local.plans), mapText: map?.text, securityRole: roleOn(project, 'security'), memory, ...more });
  const board = build();
  // Also a part the pull request itself adds to the map (AB-300).
  const partsOf = (card, report) => partsFor({ project, pr: card.pr, report, parts: partNames({ map, mapUnread: gh.mapUnread, epics: board.epics }, card) });
  // Who wrote each report, for auto-merge (D77).
  const proven = async (made, notes) => {
    await proveReports({ root, id: project.id, cards: made.cards, notes, sessions: local.folderSessions, partsOf, renew: take });
    return made;
  };
  if (!take || !local.reviewSessions?.length) return proven(board, local.notes);
  const taken = await takeReports({ root, id: project.id, cards: board.cards, sessions: local.reviewSessions, partsOf });
  Object.assign(local, {
    reports: { ...local.reports, ...taken.reports },
    security: { ...local.security, ...taken.security },
    fromReviewer: { ...local.fromReviewer, ...taken.fromReviewer },
    fromSpecialist: { ...local.fromSpecialist, ...taken.fromSpecialist },
    notices: [...(local.notices ?? []), ...taken.notices],
    // A report that could not be taken over is as good as one that could not be read.
    unread: [...(local.unread ?? []), ...taken.notices],
    architectUnread: [...(local.architectUnread ?? []), ...taken.notices],
  });
  const notes = { review: { ...local.notes?.review, ...taken.notes.review }, security: { ...local.notes?.security, ...taken.notes.security } };
  return proven(build({ atReview: taken.atReview }), notes);
}

export async function readProject(project, root, { setup = false, projects } = {}) {
  const [gh, local, auto, pause] = await Promise.all([readGitHub(project), readLocal(project, root, projects), readSwitches(root, project.id), readPause(root, project.id)]);
  // The page knows from its last reading which pull requests had checks on an earlier commit.
  gh.prs = rememberChecks(gh.prs, (await createMemory({ root }).last(project))?.data.prs);
  const remembered = await readRemembered(root, project.id, gh.issues);
  const board = await buildWithReports({ project, root, gh, local, memory: remembered.tickets });
  // For the job of the baselines: the file as the default branch has it.
  Object.assign(board, { baselinesFile: { text: gh.baselines?.text ?? null, there: Boolean(gh.baselines), unread: gh.docsUnread ?? null } });
  const blocked = local.problems.length > 0 || !local.found;
  if (board.writersProblem) local.unread.push(board.writersProblem);
  const main = withLastMerge(gh.main, gh.prs);
  const { fixing, circles, merging, briefs } = await applyRules({ project, root, board, local, auto, pause, blocked, remembered, releases: gh.releases, releasesUnread: gh.releasesUnread ?? null, main });
  await noteEnd(root, project.id, board, local.priority);
  const { notices: attemptNotices, ownTickets } = fixing;
  // The lead gave the advice, so `status` says which of it goes round.
  const adviceRound = circles.map((circle) => circle.text);
  // What waits for the architect's look-back; what could not be read is said, not left out.
  const architect = waitingForArchitect({ cards: board.cards, briefs, plans: local.plans, reports: local.reports, security: local.security, unreadable: local.architectUnread });
  local.problems.push(...attemptNotices, ...merging.notices);
  let tester = testerWaiting({ project: project.id, cards: board.cards, briefs, plans: local.plans, tests: local.tests });
  // Nothing waits for a tester that is off. The settings are only needed when something would wait.
  if (tester.length && !roleOn(project, 'tester', await readSettings(root))) tester = [];
  const shownMap = mapOf(project, gh.map, local.mapDraft, gh.mapUnread);
  // Only for `open` and `status`: what the lead asks the user now. `local` has the designs already, so nothing more is read from GitHub.
  const asking = setup ? await askingOf({ project, root, gh, briefs: local.briefs, board }) : null;
  // For `status`: an architect that is quiet is still there (AB-250).
  const architects = (local.sessions ?? []).filter((s) => !s.isArchived && roleOf(s).role === 'architect');
  return { ...(asking && { setup: asking }), main: project.repo ? mainBlock(main) : null, isPrivate: project.repo ? gh.isPrivate : null, architects, ownTickets, tester, adviceRound, documents: documentRows(gh.docs, shownMap?.text, gh.docsUnread), securityRole: roleOn(project, 'security'), auto, pause: await pauseWithTeam(root, project.id, pause, local), securityDoc: gh.docs.some((t) => t.id === 'security'), problems: local.problems, unread: [...local.unread, ...(gh.mapUnread ? [gh.mapUnread] : [])], mapUnread: gh.mapUnread ?? null, briefs, plans: local.plans, choices: local.choices, asks: local.asks, reviewStats: reviewStats(local), architect, map: shownMap, requests: requestsOnPage(local.requests, split(gh.issues, gh.prs, writersOf(project, gh)).prs, project.repo), ...board };
}

/** Whether the board finds a design, as the tab Designs does (src/designs.mjs): true, false, or { unread: why }. */
const findsDesigns = async (project, root) => designsFact(project, root, await readDesigns(designPlaces(project, root)));

async function designsFact(project, root, { designs, notices }) {
  if (designs.length) return true;
  if (notices.length) return { unread: notices.join(' ') };
  // A project folder that is not there says nothing about the designs in it.
  if (project.designs && !(await stat(dirOf(project, root)).then(() => true, () => false))) return { unread: `The project folder ${dirOf(project, root)} is not there, so its designs could not be read.` };
  return false;
}

/** Why GitHub gave nothing, as one line that says so. */
const notRead = (why) => (why.startsWith('GitHub could not be read') ? why : `GitHub could not be read: ${why}`);

/** What a project has set up: every point with where it stands, the count, and `reached`, the moment it has come to. Reads only; nothing is saved. */
export async function readSetup(project, root) {
  let gh = null;
  let githubUnread = null;
  try {
    gh = await readGitHub(project);
  } catch (e) {
    if (!isGitHubTrouble(e)) throw e;
    githubUnread = notRead((e.stderr || e.message).trim().split('\n').pop());
  }
  const [briefs, designs] = await Promise.all([readBriefs(join(root, 'data', project.id, 'briefs')), findsDesigns(project, root)]);
  const board = gh && buildBoard({ repo: project.repo ?? '', ...gh, writers: writersOf(project, gh), sessions: [], reports: {} });
  return setupFrom({ project, root, gh, githubUnread, briefs, designs, board });
}

/**
 * The same for the page of a project, from what the server has read already. `gh` is null when nothing of GitHub was read,
 * and `error` says why. `saved` stands in for the answers in data/, for the demo.
 */
export async function setupOfPage({ project, root, gh, error, briefs, designs, board, saved }) {
  const githubUnread = gh ? null : notRead(error ?? 'nothing of this project has been read yet');
  let found;
  try {
    found = await setupFrom({ project, root, gh, githubUnread, briefs, designs, board: gh ? board : null, saved });
  } catch (e) {
    // The one file read here that can stop it: a fold at the foot of Home never takes the page with it.
    if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
    return { setup: null, notice: `The board could not read team/settings.json, so Home does not show what is set up: ${e.message}` };
  }
  const { points, count, answers, reached } = found;
  // `answer` and `none` say which buttons a row can have: an answer can be taken back, a document that says `None.` cannot.
  return { setup: { points: points.map(({ id, name, gives, moment, state, note, none }) => ({ id, name, gives, moment, state, ...(note && { note }), ...(answers[id] && { answer: answers[id].answer }), ...(none && { none }) })), count, reached } };
}

/** `open` and `status`: the count, what to ask now and what was agreed but is not there. docs/testing.md only adds a note. */
async function askingOf({ project, root, gh, briefs, board }) {
  const designs = await findsDesigns(project, root);
  const { points, count, answers, broken, reached } = await setupFrom({ project, root, gh, githubUnread: null, briefs, designs, board });
  const hasTickets = board.cards.some((c) => c.number != null);
  return { count, ask: toAsk({ points, answers, broken, reached, hasTickets }), agreed: points.filter((p) => p.state === 'agreed'), broken: Object.values(broken) };
}

/** The setup of a project from what was read. `board` is null when GitHub did not say. */
async function setupFrom({ project, root, gh, githubUnread, briefs, designs, board, saved }) {
  const [{ answers, broken }, settings] = await Promise.all([saved ?? readSetupAnswers(root, project.id), readSettings(root)]);
  const finished = Boolean(board?.epics.some((e) => {
    const tickets = board.cards.filter((c) => c.epic === e.number);
    return tickets.length && tickets.every((c) => c.column === 'done');
  }));
  const releasesUnread = githubUnread ?? gh.releasesUnread;
  const docsUnread = githubUnread ?? gh.docsUnread;
  // A document that is there but too large to show, or not text, has no text. That is not "no document".
  const releases = gh?.releases && gh.releases.doc.text == null ? { unread: 'docs/releases.md is too large, or is not text, to read.' } : gh?.releases?.doc.text ?? null;
  const conventions = docsUnread ? { unread: docsUnread } : gh?.conventions ?? null;
  const facts = {
    // The roles that are on for this project.
    roles: Object.keys(settings.roles).filter((r) => roleOn(project, r, settings)),
    // Whether docs/testing.md is on the default branch: true, false, or null when GitHub did not say.
    testingDoc: docsUnread ? null : Boolean(gh.testingDoc),
    hasRepo: Boolean(project.repo),
    isPrivate: gh?.isPrivate,
    prototype: project.prototype,
    securityDoc: docsUnread ? null : gh.docs.some((t) => t.id === 'security'),
    designs,
    conventions,
    releases: releasesUnread ? { unread: releasesUnread } : releases,
    // As the releases document: there and without a text is not "no document".
    baselines: docsUnread ? { unread: docsUnread } : gh.baselines && gh.baselines.text == null ? { unread: 'docs/security-baselines.md is too large, or is not text, to read.' } : gh.baselines?.text ?? null,
    githubUnread,
  };
  // What GitHub did not say counts as not reached: a repository is there all the same.
  const reached = momentReached({ approved: briefs.some((b) => b.status === 'approved'), hasRepo: facts.hasRepo, finished });
  return { ...setupOf({ facts, answers, broken, reached }), facts, reached, answers, broken, githubUnread };
}
