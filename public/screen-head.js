// The head every screen under Context starts with: its title, two sentences on what it is, and where it reads from.
// The words are the board's own; a project does not write them.
import { esc } from './markdown.js';

const HEADS = {
  releases: {
    title: 'Releases',
    text: () => 'Per environment: the latest build that was merged, what is merged and in no build yet, and what you can click through. The board sees when something was merged under the path of an environment, not whether the rollout worked.',
    source: 'Source: docs/releases.md and what was merged on GitHub.',
  },
  tests: {
    title: 'Tests',
    text: () => 'Whether it works: what the tester saw when walking through the screens, as you would. The board only reads the report. It starts no test.',
    source: 'Source: the tester’s reports on this computer and docs/testing.md.',
  },
  team: {
    title: 'Team',
    text: (name) => `Which agents work on ${name} now, in which role and on what. It says how the work runs, and is no score for a person or an agent.`,
    source: 'Source: the names, branches and times of the sessions of Claude and the test runs on this computer, and for the last 14 days the merged pull requests on GitHub and the review reports.',
  },
  // The screen Input keeps the id and the address of the tab Feedback.
  feedback: {
    title: 'Input',
    text: (name) => `Everything you and the users of ${name} want from it: ideas, feedback and bug reports, in one list. Your stars set the order, and the lead reads the list from the top.`,
    source: 'Source: the issues with the label feedback or idea, and the tester’s reports on this computer.',
  },
  // Input of a project whose repository is not known to be private: only what is on this computer.
  feedbackLocal: {
    title: 'Input',
    text: (name, d) => `What the tester is sure is a bug, and the points you sent from Tests. No report or idea from GitHub is shown here, because the repository is not known to be private. ${d.repo ? 'Of a point, nothing goes there until you click “Make ticket”.' : 'Nothing goes there.'}`,
    source: 'Source: the tester’s reports on this computer.',
  },
  adr: {
    title: 'ADR',
    text: (name) => `Each card is one decision about how ${name} is built. The agents read the whole file behind it before they build, and the reviewer checks every pull request against it.`,
    source: 'Source: the files in docs/adr/.',
  },
  designs: {
    title: 'Designs',
    text: () => 'Each design is the series of screens drawn for one subject, with one status. You look at the series as a whole, not at one screen on its own.',
    source: 'Source: the folders with sketches on this computer.',
  },
  plans: {
    title: 'Team',
    text: () => 'One plan at a time: its numbers, next to what the architect learned from it. Plans differ in size, so the board does not compare them.',
    source: 'Source: the plans and look-backs on this computer.',
  },
  // No source line here: the card "These stories" on the screen says where they come from.
  prototype: {
    title: 'Prototype',
    text: (name) => `What the prototype of ${name} can do, story by story, and which stories are built in the product.`,
  },
  design: {
    title: 'Design system',
    text: (name) => `Each card is one rule for how ${name} looks and behaves on the screen. The designer and the coders read the whole file before they draw or build.`,
    source: 'Source: docs/design/.',
  },
  security: {
    title: 'Security',
    text: (name) => `What can go wrong in ${name} and what is done against it, written by the security specialist. The agents build against it; you decide what changes.`,
    source: 'Source: docs/security.md.',
  },
  specs: {
    title: 'Specs',
    text: (name) => `How ${name} works, in one drawing of the whole product and views that each answer one question. A click puts a part in the middle. The agents read the whole map behind it before they plan and build.`,
    source: 'Source: every view is drawn from docs/map.md; “What it is” and the story come from the README.',
  },
};

/** `screen`: the id of a screen; `d`: the project. A screen without a text gives nothing. */
export function screenHeadHtml(screen, d) {
  if (!Object.hasOwn(HEADS, screen)) return '';
  const { title, text, source } = HEADS[screen];
  // A map with pieces comes from the folder too.
  const from = screen === 'specs' && d.map?.folder ? source.replace('docs/map.md', 'docs/map.md and docs/map/') : source;
  return `<header class="screen-head"><h1>${esc(title)}</h1><p>${text(esc(d.name), d)}</p>${from ? `<p class="muted">${esc(from)}</p>` : ''}</header>`;
}
