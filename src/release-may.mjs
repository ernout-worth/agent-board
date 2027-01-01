// May this release begin, or be merged, right now (AB-315)? What `may-release` does: the running board says whether the
// switch is on and what it asked, and GitHub is read at this moment for the rest. Every doubt is a no. It only reads.
import { readBeforeAsk, readCompare, readPull, readReleases } from './github.mjs';
import { factsOf, freshBase, questionOf } from './release-asking.mjs';
import { mergedSince, NOT_NOW, notNow, prMayGo } from './release-round.mjs';
import { mayRelease } from './release-switches.mjs';
import { builtFrom } from './releases.mjs';

const ANSWER_MS = 10_000;

/** What the board says of one environment, or null: no answer, another answer than this one, or none in time. Asked where
 * the board listens and nowhere else: another program can have the same port on another address of this computer. */
export async function askBoard(port, id, environment, { timeout = ANSWER_MS } = {}) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/projects/${encodeURIComponent(id)}/release?environment=${encodeURIComponent(environment)}`, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
    const said = res.ok ? await res.json() : null;
    return said?.environment === environment && typeof said.on === 'boolean' ? said : null;
  } catch {
    return null;
  }
}

const GITHUB = { readReleases, readBeforeAsk, readPull, readCompare };

/** Why the tests of the main branch hold a release that was asked before they came to this. */
const MAIN_HOLDS = { fail: 'the tests of the main branch fail', running: 'the tests of the main branch still run' };

/**
 * Why the commit the pull request was built from is not the one of this ask, or null: it has to be the commit asked or a
 * newer one, and on the default branch. A compare that can’t be read throws.
 */
async function builtHolds({ project, github, built, asked, head }) {
  if (!asked || !head) return 'GitHub or the ask does not say which commit is asked';
  const has = async (from, to) => from.startsWith(to) || to.startsWith(from) || ['ahead', 'identical'].includes((await github.readCompare(project.repo, from, to, project.account))?.status);
  if (!(await has(asked, built))) return 'it was built from an older commit than the one asked, or from another branch';
  if (!(await has(built, head))) return 'the commit it was built from is not on the default branch';
  return null;
}

/**
 * { no: <why> }, or { yes: true, commit?, checks? }: with `pr` the commit of that pull request it looked at. `ports` are
 * the reads, for the tests: `board(environment)` as `askBoard` gives it.
 */
export async function mayReleaseNow({ project, environment, n, pr = null, board, github = GITHUB, now = Date.now() }) {
  const no = (why) => ({ no: why });
  if (!project.repo) return no('the project has no repository');
  const said = await board(environment);
  if (!said) return no('the board does not answer');
  if (!said.on) return no('Release by itself is off, or the project is on pause');
  if (!said.ask) return no(NOT_NOW.none);
  let facts, pull, releases;
  try {
    const read = await github.readReleases(project.repo, project.account);
    if (!read?.doc?.text || read.error) return no('the releases document or its history could not be read');
    const got = await github.readBeforeAsk(project.repo, project.account, questionOf({ releases: read }));
    const base = freshBase(project.repo, { releases: read, prs: [] }, got, now);
    releases = base.releases;
    facts = factsOf(base, environment, now);
    if (pr !== null) pull = (await github.readPull(project.repo, project.account, pr)).pr;
  } catch (e) {
    return no(`GitHub could not be read (${String(e.message).split('\n')[0]})`);
  }
  if (!facts.environments) return no('the releases document changed while it was read');
  if (!mayRelease(environment, facts.environments).can) return no('by the releases document this environment can’t release by itself');
  const why = notNow({ sw: said, paused: false, ask: said.ask, n, facts, now });
  if (why) return no(NOT_NOW[why]);
  if (facts.checks !== 'pass' && facts.checks !== 'none') return no(MAIN_HOLDS[facts.checks] ?? 'GitHub did not say how the tests of the main branch went');
  let go = {};
  if (pr !== null) {
    go = prMayGo(pull, environment, facts.environments);
    if (go.no) return go;
    // With reports only a deployment says it began, and the build is merged before that: one ask, one merge.
    if (mergedSince(said.ask, facts.top)) return no('something was merged under this folder since it was asked, or the ask can’t tell');
    try {
      const held = await builtHolds({ project, github, built: builtFrom(pull.body), asked: said.ask.commit, head: releases.head });
      if (held) return no(held);
    } catch (e) {
      return no(`GitHub could not be read (${String(e.message).split('\n')[0]})`);
    }
  }
  // A click on Pause or on the switch while GitHub was being read counts.
  const again = await board(environment);
  // Off and on again: the ask is from before this switch-on, also while the board has not withdrawn it yet.
  if (!again?.on || again.ask?.n !== n || again.ask.withdrawn || again.ask.unproven || Date.parse(again.ask.at) < Date.parse(again.since)) return no('the board said something else after GitHub was read');
  return { yes: true, ...go };
}
