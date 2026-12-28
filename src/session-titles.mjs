// The titles the team gives its sessions, made and read back in one place. Pure: only the title is looked at,
// never anything that was said in a chat.

/** Claude desktop gets a title of at most this many characters. */
const CUT = 59;

/** job -> the role whose session it is (null: none of the roles that have a turn of their own here) and what its title starts with. */
const NAMED = {
  plan: ['architect', 'Plan: '],
  map: ['architect', 'Specs map: '],
  lookback: ['architect', 'Look-back: '],
  design: ['designer', 'Design: '],
  securityPlan: ['security', 'Security plan: '],
  security: ['security', 'Security: '],
  threatModel: ['security', 'Threat model: '],
  status: [null, 'Status: '],
};
const PULL = {
  review: ['reviewer', 'Review of PR #', /^Review of PR #(\d+)\b/i],
  securityReview: ['security', 'Security review of PR #', /^Security review of PR #(\d+)\b/i],
};

/**
 * The title of a session for one job. `subject` is the name of the brief or the project, or the number of the pull request.
 * A request is `{ n, title }`; a ticket or a bundle ("ticket") is its whole title already.
 */
export function titleOf(job, subject) {
  const text = PULL[job] ? `${PULL[job][1]}${subject}`
    : job === 'request' ? `Request ${subject.n}: ${subject.title}`
    : job === 'ticket' ? subject
    : `${NAMED[job][1]}${subject}`;
  return text.slice(0, CUT);
}

/**
 * What the title of a session says: { role, job, about }. `role` is 'architect', 'designer', 'reviewer', 'security' or null.
 * `about` is { pr } or { name }, the name as far as the title holds it (it may be cut off; `isFor` compares with that).
 * The title of a chat the user started, of a coder, of the scrum assistant and of a request gives no role.
 */
export function roleOf(session) {
  const title = session?.title ?? '';
  for (const [job, [role, , re]] of Object.entries(PULL)) {
    const pr = Number(re.exec(title)?.[1]);
    if (pr) return { role, job, about: { pr } };
  }
  for (const [job, [role, start]] of Object.entries(NAMED)) {
    if (title.startsWith(start)) return { role, job, about: { name: title.slice(start.length) } };
  }
  return { role: null, job: null, about: null };
}

/** Is this the session of `job` for `subject`? The subject is cut the way the title was. */
export const isFor = (session, job, subject) => (session?.title ?? '').trimEnd() === titleOf(job, subject).trimEnd();
