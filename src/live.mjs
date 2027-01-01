// Whether a project is live (AB-259): real users work with what it makes. Pure: everything it goes by is given. The board
// never looks whether something runs, and no address is asked: only the releases document, what was merged, and what the
// user said with a click.

const PRODUCTION = ['production', 'prod', 'productie', 'live'];

/**
 * Whether a build for this environment counts: `kind: production`, or no kind and a name people give to production. The name
 * counts only here, where it does no more than put auto-merge back to ordinary tickets.
 */
const isProduction = (env) => (env.kind ? env.kind === 'production' : PRODUCTION.includes(env.name.toLowerCase()));

/** Whether what was merged under a path since `at` can't be told: the question failed, or older commits were left out. */
const hidden = (env, at) => Boolean(env.error) || Boolean(env.more && env.rows?.length && env.rows.every((r) => Date.parse(r.at) > at));

/**
 * { is: 'live' | 'not-live' | 'unsure', why: 'document' | 'build' | null, unread }. `releases` is what `releasesOf` gave, or null
 * without the document, `releasesUnread` why it could not be asked, `notLive` since when the user says it isn't live.
 * `unread`: the document or the builds could not be read, so nothing is decided from their absence.
 */
export function liveOf({ releases = null, releasesUnread = null, notLive = null } = {}) {
  const listed = releases?.environments ?? [];
  if ([...listed, ...(releases?.unreadable ?? [])].some((e) => e.live)) return { is: 'live', why: 'document', unread: false };
  const noDocument = Boolean(releasesUnread) || Boolean(releases && releases.doc?.text == null);
  if (!notLive) return { is: 'unsure', why: null, unread: noDocument };
  const at = Date.parse(notLive);
  const production = listed.filter((e) => e.path && isProduction(e));
  if (production.some((e) => e.rows?.some((r) => Date.parse(r.kind === 'build' ? r.at : r.buildMergedAt) > at))) return { is: 'unsure', why: 'build', unread: false };
  const unread = noDocument || Boolean(releases?.error && production.length) || production.some((e) => hidden(e, at));
  return { is: 'not-live', why: null, unread };
}
