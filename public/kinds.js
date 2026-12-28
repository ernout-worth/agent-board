// The kinds a finding of a review can have. One list: the page and `src/team.mjs` both read it,
// and a test keeps the list in `team/roles/reviewer.md` the same as this one.

/** The key of each kind, with its name on the board and what it means (the same words as in `team/roles/reviewer.md`). */
export const KINDS = {
  ticket: 'Not as asked',
  bug: 'Breaks',
  test: 'Test missing',
  duplicate: 'Built twice',
  convention: 'Against a convention',
  security: 'Security',
  docs: 'Docs out of date',
  choice: 'Open choice',
};

export const KIND_KEYS = Object.keys(KINDS);

/** The kinds of a finding in the report of the tester (`src/test-reports.mjs`). */
export const TEST_KINDS = {
  bug: 'Bug',
  improvement: 'Improvement',
  question: 'Question',
};

/** The name of a kind on the board, or null for an older finding without one (or with one we don't know). */
export const kindLabel = (kind) => (Object.hasOwn(KINDS, kind) ? KINDS[kind] : null);
