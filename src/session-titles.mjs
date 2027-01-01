// The titles the team gives its sessions, made and read back in one place. Pure: only the title is looked at,
// never anything that was said in a chat.

/** Claude desktop gets a title of at most this many characters. */
const CUT = 59;

/** job -> the role whose session it is and what its title starts with. */
const NAMED = {
  plan: ['architect', 'Plan: '],
  map: ['architect', 'Specs map: '],
  context: ['architect', 'Context: '],
  lookback: ['architect', 'Look-back: '],
  stories: ['architect', 'Prototype stories: '],
  design: ['designer', 'Design: '],
  securityPlan: ['security', 'Security plan: '],
  security: ['security', 'Security: '],
  threatModel: ['security', 'Threat model: '],
  baselines: ['security', 'Baselines: '],
  test: ['tester', 'Test: '],
  status: ['scrum', 'Status: '],
};
const PULL = {
  review: ['reviewer', 'Review of PR #', /^Review of PR #(\d+)\b/i],
  securityReview: ['security', 'Security review of PR #', /^Security review of PR #(\d+)\b/i],
};
/**
 * A reviewer who waits for a pull request, whatever follows those words. The ticket is the number after "ticket", never its key:
 * with a key the board takes the session for the coder's.
 */
const STANDS_BY = /^Reviewer standing by\b(.*)$/i;
const TICKET_NUMBER = /\bticket\s+#?(\d+)/i;
/** A test without a brief has its number in the title. */
const NUMBERED_TEST = /^Test (\d+): (.*)$/i;
/** A request says in its title which one it is, not who works on it: that follows from the tab it is about (src/agents.mjs). */
const REQUEST = /^Request (\d+): (.*)$/i;
/** A coder: the key of each ticket and then the dot, exactly as `startInstructions` writes it. */
const TICKET = /^([A-Z][A-Z0-9]*-\d+(?:, [A-Z][A-Z0-9]*-\d+)*) · /;

/** The keys a title of the team starts with: "LS-1, LS-2 · Two things" gives both, anything else none. */
export const keysAtStart = (title) => TICKET.exec(title)?.[1].split(', ') ?? [];

/** Every title is cut with this, where it leaves `startInstructions`, and compared with the same cut. */
export const cutTitle = (title) => title.slice(0, CUT);

/**
 * The title of a session for one job. `subject` is the name of the brief or the project, or the number of the pull request
 * ("standBy": of the ticket).
 * A request is `{ n, title }`, a test without a brief ("numberedTest") `{ n, name }`; a ticket or a bundle ("ticket") is its whole
 * title already. The title is not cut yet: `cutTitle` does that.
 */
export function titleOf(job, subject) {
  if (PULL[job]) return `${PULL[job][1]}${subject}`;
  if (job === 'standBy') return `Reviewer standing by (ticket ${subject})`;
  if (job === 'request') return `Request ${subject.n}: ${subject.title}`;
  if (job === 'numberedTest') return `Test ${subject.n}: ${subject.name}`;
  return job === 'ticket' ? subject : `${NAMED[job][1]}${subject}`;
}

/**
 * What the title of a session says: { role, job, about }. `role` is 'architect', 'designer', 'coder', 'reviewer', 'security', 'tester',
 * 'scrum' or null. `about` is { pr }, { ticket }, { keys }, { name } or { n, name }, the name as far as the title holds it (it may be
 * cut off; `isFor` compares with that). A request has a job and no role. The title of a chat the user started gives neither: a role is
 * never guessed.
 */
export function roleOf(session) {
  const title = session?.title ?? '';
  for (const [job, [role, , re]] of Object.entries(PULL)) {
    const pr = Number(re.exec(title)?.[1]);
    if (pr) return { role, job, about: { pr } };
  }
  const standsBy = STANDS_BY.exec(title);
  if (standsBy) {
    const ticket = Number(TICKET_NUMBER.exec(standsBy[1])?.[1]);
    return { role: 'reviewer', job: 'standBy', about: ticket ? { ticket } : {} };
  }
  const test = NUMBERED_TEST.exec(title);
  if (test) return { role: 'tester', job: 'numberedTest', about: { n: Number(test[1]), name: test[2] } };
  for (const [job, [role, start]] of Object.entries(NAMED)) {
    if (title.toLowerCase().startsWith(start.toLowerCase())) return { role, job, about: { name: title.slice(start.length) } };
  }
  const request = REQUEST.exec(title);
  if (request) return { role: null, job: 'request', about: { n: Number(request[1]), name: request[2] } };
  const keys = keysAtStart(title);
  if (keys.length) return { role: 'coder', job: 'ticket', about: { keys } };
  return { role: null, job: null, about: null };
}

/** Is this the session of `job` for `subject`? The subject is cut the way the title was; capitals make no difference. */
export const isFor = (session, job, subject) => (session?.title ?? '').trimEnd().toLowerCase() === cutTitle(titleOf(job, subject)).trimEnd().toLowerCase();
