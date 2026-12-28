// Reads everything about one project and turns it into a board. Used by the server and by team.mjs.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildBoard, externalRefs } from './board.mjs';
import { readExternal, readDocs, readMap, readReadme, readReleases, readRepo } from './github.mjs';
import { readAnswers, readApprovals } from './answers.mjs';
import { readFixes } from './fixes.mjs';
import { readReviewAnswers } from './review-answers.mjs';
import { readRequests, requestsOnPage } from './requests.mjs';
import { readChoiceFiles } from './choices.mjs';
import { readBriefs, readReports, readSessions } from './local.mjs';
import { readDesigns } from './designs.mjs';
import { readPlans } from './start.mjs';
import { outcomeProblems, outcomesByPr, waitingForArchitect } from './outcomes.mjs';
import { reviewStats } from './review-stats.mjs';
import { testerWaiting } from './team.mjs';
import { readTests } from './test-reports.mjs';

/** A project that has no repository yet works from its own folder in data/. */
export const dirOf = (project, root) => project.dir ?? join(root, 'data', project.id);

/** Where the designs of a project are: its own folder in data/, and the one config.json names, if any. */
export const designPlaces = (project, root) => ({ own: join(root, 'data', project.id, 'designs'), configured: project.designs ? join(dirOf(project, root), project.designs) : null });

/** A map that is not in the repository yet. */
export const mapFile = (root, id) => join(root, 'data', id, 'map.md');
/** The map the Specs tab shows: the repository's own, otherwise the draft on this computer. Not the draft when the repository's could not be read (`unread`). */
export function mapOf({ repo }, map, draft, unread = null) {
  if (unread) return null;
  if (map) return { text: map.text, url: map.url, base: map.url, draft: false };
  return draft ? { text: draft, url: null, base: repo ? `https://github.com/${repo}/blob/HEAD/docs/map.md` : null, draft: true } : null;
}

export async function readGitHub({ repo, account }) {
  if (!repo) return { issues: [], prs: [], isPrivate: false, external: {}, readme: null, map: null, docs: [], releases: null };
  // A map that could not be read does not stop the rest: `mapUnread` says why.
  let mapUnread = null;
  const askMap = readMap(repo, account).catch((e) => {
    mapUnread = e.message;
    return null;
  });
  const [{ issues, prs, isPrivate }, readme, map, docs, releases] = await Promise.all([readRepo(repo, account), readReadme(repo, account), askMap, readDocs(repo, account), readReleases(repo, account)]);
  return { issues, prs, isPrivate, readme, map, mapUnread, docs, releases, external: await readExternal(externalRefs(issues, repo), account) };
}

/** `projects` are all projects of the board: a chat belongs to one of them, so its folder must be weighed against the others'. */
export async function readLocal(project, root, projects = [project]) {
  const data = join(root, 'data', project.id);
  const [sessions, review, briefs, fixes, answers, approvals, plans, mapDraft, requests, reviewAnswers, choices] = await Promise.all([readSessions(dirOf(project, root), projects.map((p) => dirOf(p, root))), readReports(join(data, 'reviews')), readBriefs(join(data, 'briefs')), readFixes(root, project.id), readAnswers(root, project.id), readApprovals(root, project.id), readPlans(root, project.id), readFile(mapFile(root, project.id), 'utf8').catch(() => null), readRequests(root, project.id), readReviewAnswers(root, project.id), readChoiceFiles(root, project.id)]);
  const [tests, found] = await Promise.all([readTests(join(data, 'tests')), readDesigns(designPlaces(project, root), briefs)]);
  return { ...sessions, tests, designs: found.designs, reports: review.reports, security: review.security, problems: [...review.problems, ...choices.problems], notices: [...review.notices, ...outcomeProblems(plans), ...choices.notices, ...found.notices], briefs, fixes, answers, approvals, plans, mapDraft, requests, reviewAnswers, choices: choices.choices };
}

export async function readProject(project, root) {
  const [gh, local] = await Promise.all([readGitHub(project), readLocal(project, root)]);
  const board = buildBoard({ repo: project.repo ?? '', ...gh, ...local, outcomes: outcomesByPr(local.plans) });
  // What waits for the architect's look-back; what could not be read is said, not left out.
  const architect = waitingForArchitect({ cards: board.cards, briefs: local.briefs, plans: local.plans, reports: local.reports, security: local.security, unreadable: [...local.problems, ...local.notices] });
  const tester = testerWaiting({ project: project.id, cards: board.cards, briefs: local.briefs, plans: local.plans, tests: local.tests });
  return { tester, securityRole: Boolean(project.roles?.includes('security')), securityDoc: gh.docs.some((t) => t.id === 'security'), problems: [...local.problems, ...(gh.mapUnread ? [gh.mapUnread] : [])], mapUnread: gh.mapUnread ?? null, briefs: local.briefs, plans: local.plans, choices: local.choices, reviewStats: reviewStats(local), architect, map: mapOf(project, gh.map, local.mapDraft, gh.mapUnread), requests: requestsOnPage(local.requests, gh.prs, project.repo), ...board };
}
