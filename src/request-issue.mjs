// The issue for a request to change a decision, in a private repository: what it is called and what it says. Pure functions only.
// Only this goes to GitHub: what the user chose or typed, the document's path with a link, and nothing of this computer.
import { ASKS } from '../public/request.js';
import { ideaTitle } from './ideas.mjs';

/** Why a request can't be made an issue in this repository, or null. Only a repository that is known to be private gets one. */
export const requestBlocks = (isPrivate) => (isPrivate === true ? null : 'This repository is not private, so the board makes no issue in it.');

/** `Board request: <Change|Withdraw|Delete|Answer> · <title of the decision>`, at most 100 characters, no backticks. */
export const requestTitle = ({ kind, title }) => ideaTitle(`Board request: ${ASKS[kind].button} · ${String(title).replaceAll('`', '')}`);

const TAB_NAMES = { adr: 'ADR', design: 'Design system' };
const WHAT = { change: 'What should be different', withdraw: 'Their reason to withdraw it', delete: 'Their reason to delete it' };

/** The body: the tab, what they asked in their words, and the document with a link to it on the default branch. */
export function requestBody({ repo, request }) {
  const link = `https://github.com/${repo}/blob/HEAD/${request.path.split('/').map(encodeURIComponent).join('/')}`;
  return [
    `A request from the agent board: ${ASKS[request.kind].verb} a document on the ${TAB_NAMES[request.tab]} tab.`,
    `${WHAT[request.kind]}:\n\n${request.text}`,
    `Document: [\`${request.path}\`](${link})`,
  ].join('\n\n');
}
