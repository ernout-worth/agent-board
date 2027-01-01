// Whether a project is live (AB-259): real users work with what it makes. Pure: everything it goes by is given. The board
// never looks whether something runs, and no address is asked: only the releases document, what was merged, and what the
// user said with a click.

import { liveSaid } from './releases.mjs';

const PRODUCTION = ['production', 'prod', 'productie', 'live'];

/**
 * Whether a build for this environment counts: `kind: production`, a `kind` line that can't be read, or no such line and a
 * name people give to production. The name counts only here, where it does no more than put auto-merge back to ordinary tickets.
 */
const isProduction = (env) => (env.kind ? env.kind === 'production' : env.kindOdd || PRODUCTION.includes(env.name.toLowerCase()));

/** Whether what was merged under a path since `at` can't be told: the question failed, or older commits were left out. */
const hidden = (env, at) => Boolean(env.error) || Boolean(env.more && env.rows?.length && env.rows.every((r) => Date.parse(r.at) > at));

function judged({ releases = null, releasesUnread = null, notLive = null } = {}) {
  const listed = releases?.environments ?? [];
  const said = liveSaid(releases?.doc?.text);
  if (said === 'yes' || [...listed, ...(releases?.unreadable ?? [])].some((e) => e.live)) return { is: 'live', why: 'document', unread: false };
  const noDocument = Boolean(releasesUnread) || Boolean(releases && releases.doc?.text == null);
  // Something is written about being live and the board can't tell what: then it isn't sure, whatever was said before.
  if (said === 'unclear') return { is: 'unsure', why: 'line', unread: false };
  if (!notLive) return { is: 'unsure', why: null, unread: noDocument };
  const at = Date.parse(notLive);
  const production = listed.filter((e) => e.path && isProduction(e));
  if (production.some((e) => e.rows?.some((r) => Date.parse(r.kind === 'build' ? r.at : r.buildMergedAt) > at))) return { is: 'unsure', why: 'build', unread: false };
  const unread = noDocument || Boolean(releases?.error && production.length) || production.some((e) => hidden(e, at));
  return { is: 'not-live', why: null, unread };
}

/**
 * { is: 'live' | 'not-live' | 'unsure', why: 'document' | 'build' | 'line' | null, unread }. `releases` is what `releasesOf` gave, or null
 * without the document, `releasesUnread` why it could not be asked, `notLive` since when the user says it isn't live.
 * `unread`: the document or the builds could not be read, so nothing is decided from their absence.
 * `blind`, only when there is one: the environments for production without a `path`, where the board sees no build.
 */
export function liveOf(given = {}) {
  const live = judged(given);
  const blind = (given.releases?.environments ?? []).filter((e) => !e.path && isProduction(e)).map((e) => e.name);
  return live.is !== 'live' && blind.length ? { ...live, blind } : live;
}
