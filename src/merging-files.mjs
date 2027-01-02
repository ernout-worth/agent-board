// The files of the board itself that decide about merging (AB-258, AB-333), each with why. A change to one waits for the
// user, in the board's own project. Files that nearly every ticket changes are not on it: there the ticket says it.
// A name under test/ without an ending covers every test file that starts with it.

export const MERGING_REASONS = {
  'src/merging-files.mjs': 'this list',
  'src/actions.mjs': 'what holds a pull request',
  'src/no-review.mjs': 'what may go without a review',
  'public/no-review.js': 'what the user sees of such a change before the click',
  'src/merge-facts.mjs': 'what the board knows for that',
  'src/merge-by-itself.mjs': 'the merge without a click',
  'src/auto.mjs': 'the switches and what was tried',
  'src/live.mjs': 'whether a project is live',
  'src/found-reports.mjs': 'whose report counts',

  'src/board.mjs': 'what a ticket and a report say',
  'src/github.mjs': 'what GitHub says, and the merge itself',
  'src/auto-fix.mjs': 'what goes back first',
  'public/review.js': 'which findings and verdict hold',
  'src/pause.mjs': 'nothing merges on pause',
  'src/writers.mjs': 'whose words count',
  'src/own-record.mjs': 'what the board wrote itself',
  'src/release-asking.mjs': 'when a release is asked',
  'src/release-asks.mjs': 'what a release ask says',
  'src/release-may.mjs': 'what a lead may merge',
  'src/release-notes.mjs': 'what the lead says of a release, and hears',
  'src/release-round.mjs': 'what holds a release',
  'src/release-switches.mjs': 'the switches for releases',

  'src/private-only.mjs': 'what may go to GitHub',
  'src/post-check.mjs': 'what may go to GitHub',

  'team/rules.md': 'the rules of every role',
  'team/roles/reviewer.md': 'who judges, and by what',
  'team/roles/security.md': 'who judges, and by what',
  'team/settings.json': 'which roles judge',

  'package.json': 'what the checks run on',
  'package-lock.json': 'what the checks run on',
  '.npmrc': 'what the checks run on',
  'playwright.config.mjs': 'what the checks run on',
  'test/no-github.mjs': 'keeps tests away from GitHub',

  'test/merging-files': 'tests this list',
  'test/actions': 'tests the holds',
  'test/no-review': 'tests what may go without a review',
  'test/merge-by-itself': 'tests the merge without a click',
  'test/project-rules': 'tests the facts',
  'test/auto.test.mjs': 'tests the switches',
  'test/live': 'tests whether a project is live',
  'test/auto-merge': 'tests merging by itself',
  'test/auto-fix': 'tests what goes back',
  'test/found-report': 'tests whose report counts',
  'test/board.test.mjs': 'tests the reading of tickets',
  'test/github-': 'tests the calls to GitHub',
  'test/security-verdict': 'tests the verdict',
  'test/pause': 'tests the pause',
  'test/writers': 'tests whose words count',
  'test/own-record': 'tests what the board wrote',
  'test/release-ask': 'tests release asks',
  'test/release-round': 'tests what holds a release',
  'test/release-may': 'tests what a lead may merge',
  'test/release-notes': 'tests what the lead says of a release',
  'test/release-watch': 'tests what the lead hears of a release',
  'test/release-switch': 'tests the release switches',
  'test/private-only': 'tests what may go to GitHub',
  'test/post-check': 'tests what may go to GitHub',
};

export const MERGING_FILES = Object.keys(MERGING_REASONS);

/** What the files on the list use from src/ and public/ and is not on it itself, with why. A test keeps the two together. */
export const NOT_ON_THE_LIST = {
  'src/project.mjs': 'changes too often: there the ticket says it',
  'src/team.mjs': 'changes too often: there the ticket says it',
  'public/decision.js': 'only words and the line with the reason of a grey button are taken from it, and it changes with Home',
  'public/brief.js': 'only for the button that approves a brief',
  'src/feedback.mjs': 'only for the buttons of feedback',
  'src/ideas.mjs': 'only for the buttons of ideas',
  'src/stars.mjs': 'only for stars',
  'public/shared.js': 'words for how long ago, links and drawing the page again; it decides no merge',
  'public/markdown.js': 'only makes text safe to show; changes with every screen that shows text',
  'public/parts.js': 'only which part a ticket is about',
  'public/map.js': 'only the folder of the map',
  'src/map-files.mjs': 'only puts the files of the map together',
  'src/turns.mjs': 'only whose turn a card shows; no hold reads it',
  'src/requests.mjs': 'only the error of a refused click is taken from it',
  'src/request-issue.mjs': 'only the text of a request about the specs',
  'src/rounds.mjs': 'only keeps copies of earlier review rounds',
  'src/store.mjs': 'only reads and writes the files; what they say is judged elsewhere',
  // Each of these gives a part of the answer. It changes too often for the list, or what it adds is a hold.
  'src/local.mjs': 'which chats are busy and what lies ready; changes too often',
  'src/releases.mjs': 'which paths roll out, which holds a merge and counts in a yes to a release, and reads whether a project is live; changes too often',
  'src/priority.mjs': 'only which pull request goes first, never whether one may',
  'src/merge-order.mjs': 'an order of merging only adds holds',
  'src/waits.mjs': 'advice to wait only adds a hold',
  'src/own-tickets.mjs': 'which minor findings do not go back; an important one holds all the same',
  'public/own-tickets.js': 'which finding may get its own ticket; only a minor one',
  'src/fixes.mjs': 'what was asked on a commit, which holds it',
  'src/session-titles.mjs': 'which chat is a reviewer; whose report counts is proven on the list',
  'src/docs.mjs': 'how docs/releases.md is fetched and read; changes with the documents',
  'src/release-reports.mjs': 'how far a release is, which counts in a yes to one; changes too often',
};

/** Of these files on the second list only these names may be taken: something else from them could decide about merging. */
export const ONLY_THESE_NAMES = { 'public/decision.js': ['keysText', 'ticketsText', 'MERGED_HERE', 'reasonHtml', 'sentence'] };

/** Whether a path of a pull request, in small letters, is on the list. */
export const isMergingFile = (path) => MERGING_FILES.some((name) => (/\.[a-z]+$/.test(name) ? path === name : path.startsWith(name)));
