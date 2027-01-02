// The issue for a request to change a decision, in a private repository: what it is called and what it says. Pure functions only.
// Only this goes to GitHub: what the user chose or typed, the document's path with a link, and nothing of this computer.
import { ASKS } from '../public/request.js';
import { ideaTitle } from './ideas.mjs';
import { privateOnly } from './private-only.mjs';

/** Why a request can't be made an issue in this repository, or null. Only a repository that is known to be private gets one. */
export const requestBlocks = (isPrivate) => privateOnly(isPrivate, 'request');

/** `Board request: <Change|Withdraw|Delete|Answer> · <title of the decision>`, at most 100 characters, no backticks. */
export const requestTitle = ({ kind, title, lists }) => ideaTitle(`Board request: ${lists ? 'Ask to compare again' : ASKS[kind].button} · ${String(title).replaceAll('`', '')}`);

const TAB_NAMES = { adr: 'ADR', design: 'Design system', specs: 'Specs' };
const WHAT = { change: 'What should be different', withdraw: 'Their reason to withdraw it', delete: 'Their reason to delete it' };

/** The text of a file of the project, made safe to put in an issue or a message: no HTML, no code marks, and no name that is told. */
export const plain = (s) => String(s).replace(/[<>`]/g, '').replace(/@(?=\w)/g, '@\u200b').replace(/\s+/g, ' ').trim();

const blob = (repo, path) => `https://github.com/${repo}/blob/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`;

/** The codes of a request with answers, per baseline: names and codes are all that is said of it outside the file. */
export const byBaseline = ({ lines }) => [...Map.groupBy(lines, (l) => (l.edition ? `${l.baseline}, ${l.edition}` : l.baseline))].map(([name, of]) => [name, of.map((l) => l.code)]);

/**
 * The body: the tab, what they asked in their words, and the document with a link to it on the default branch.
 * A request on a decision in the specs (`tab: 'specs'`) names the decision and links to docs/map.md, and to the ADR it links to.
 */
export function requestBody({ repo, request }) {
  // Names and codes only: what is wrong, and why an item is past, stays in the file.
  if (request.kind === 'check') {
    const safe = (s) => plain(s).replace(/#(?=\d)/g, '#\u200b').replace(/[[\]]/g, '');
    const file = `Comparison: [\`${request.path}\`](${blob(repo, request.path)})`;
    if (request.lists) return ['A request from the agent board: compare with baselines again.', request.lists.map((l) => `- ${safe(l.title)}`).join('\n'), file].join('\n\n');
    return [
      'A request from the agent board: check items of a baseline again.',
      `Baseline: ${safe(request.baseline)}${request.edition ? `, ${safe(request.edition)}` : ''}`,
      request.items.map((x) => `- ${safe(x.code)} ${safe(x.name)}`).join('\n'),
      file,
    ].join('\n\n');
  }
  // Baselines and codes only: the words of an answer are nowhere in an issue (AB-349).
  if (request.kind === 'baseline-answers') {
    return [
      'A request from the agent board: put answers to questions about a baseline in the comparison.',
      byBaseline(request).map(([name, codes]) => `- ${plain(name).replace(/#(?=\d)/g, '#\u200b').replace(/[[\]]/g, '')}: ${codes.map((c) => plain(c)).join(', ')}`).join('\n'),
      `Comparison: [\`${request.path}\`](${blob(repo, request.path)})`,
    ].join('\n\n');
  }
  if (request.kind === 'answer') {
    return [
      'A request from the agent board: answer an open question on the Specs tab.',
      `Question: ${request.title}`,
      request.choice ? `They chose: ${request.choice}${request.advised ? ' (the option the team advised)' : ''}` : `Their own answer:\n\n${request.own}`,
      `Map: [\`${request.path}\`](${blob(repo, request.path)})`,
    ].join('\n\n');
  }
  if (request.kind === 'ticket') {
    return [
      'A request from the agent board: make a ticket for a measure in the threat model.',
      request.text,
      `Threat model: [\`${request.path}\`](${blob(repo, request.path)})`,
    ].join('\n\n');
  }
  if (request.tab === 'specs') {
    return [
      `A request from the agent board: ${ASKS[request.kind].verb} a decision on the Specs tab.`,
      `${WHAT[request.kind]}:\n\n${request.text}`,
      `Decision ${request.decision}: ${request.title}`,
      `Map: [\`${request.path}\`](${blob(repo, request.path)})`,
      ...(request.linked ? [`It links to this ADR, which changes with it: [\`${request.linked}\`](${blob(repo, request.linked)})`] : []),
    ].join('\n\n');
  }
  if (request.kind === 'short') {
    return [
      `A request from the agent board: a short version for a document on the ${TAB_NAMES[request.tab]} tab.`,
      `Document: [\`${request.path}\`](${blob(repo, request.path)})`,
    ].join('\n\n');
  }
  return [
    `A request from the agent board: ${ASKS[request.kind].verb} a document on the ${TAB_NAMES[request.tab]} tab.`,
    `${WHAT[request.kind]}:\n\n${request.text}`,
    `Document: [\`${request.path}\`](${blob(repo, request.path)})`,
  ].join('\n\n');
}
