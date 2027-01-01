// A pull request nobody reviewed, in "Your review" (D346): the reason of the lead, the change itself and the button.
// The change is asked from GitHub, by the server, when the card is opened, and once per commit.
import { MERGED_HERE, reasonHtml, sentence } from './decision.js';
import { esc } from './markdown.js';
import { link, render } from './shared.js';

const asked = new Map();
const keyOf = (project, card) => `${project}|${card.pr.number}|${card.pr.headSha}|${card.pr.baseRefName}`;

/** An answer about another commit is not this one's change. */
export const ofCommit = (got, pr) => (got.headSha === pr.headSha ? got : { files: null });

/** What the click sends along: which change was on the page. */
export const printOf = (project, card) => asked.get(keyOf(project, card))?.print;

/** After a refused click the change is asked again. */
export const forgetChange = (project, card) => asked.delete(keyOf(project, card));

/** What the server gave for this commit: null while it is on its way, `{ files: null }` when the change can't be shown. */
function changeOf(project, card) {
  const key = keyOf(project, card);
  if (!asked.has(key)) {
    asked.set(key, null);
    fetch(`/api/projects/${project}/prs/${card.pr.number}/change`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('not given'))))
      .then((got) => asked.set(key, ofCommit(got, card.pr)))
      .catch(() => asked.set(key, { files: null }))
      .then(render);
  }
  return asked.get(key);
}

/** The panel was closed: a change that could not be shown is asked again the next time. */
export function forgetMissed() {
  for (const [key, got] of asked) if (got && !got.files) asked.delete(key);
}

/** Characters that can't be seen, or turn the text around, are written out: this is the only reading the change gets. */
const HIDDEN = /(?![\t\n ])[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const code = (c) => `‹U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}›`;
const seen = (line) => line.replace(HIDDEN, code);
/** A line of the change: there the spaces at the end of an added or removed line count too. */
const seenLine = (line) => seen(/^[+-]/.test(line) ? line[0] + line.slice(1).replace(/ +$/, (spaces) => code(' ').repeat(spaces.length)) : line);
const KINDS = { '+': 'added', '-': 'removed', '@': 'at' };
const lineHtml = (line) => `<span${KINDS[line[0]] ? ` class="${KINDS[line[0]]}"` : ''}>${esc(seenLine(line))}</span>`;

/** The lines of the change, file by file, as text. */
export const filesHtml = (files) => files.map((f) => `<h4 class="change-file"><code>${esc(seen(f.path))}</code></h4><pre class="change">${f.patch.split('\n').map(lineHtml).join('\n')}</pre>`).join('');

/**
 * What stands under "Your decision". `x` is what the panel keeps of your clicks, `merged` says you just merged it here.
 * There is no button before the whole change is on the page.
 */
export function noReviewHtml(card, { project, x, merged, change = changeOf(project, card) }) {
  const { pr } = card;
  const said = `<div class="notice no-review"><p><strong>Nobody reviewed this.</strong> The lead says: ${esc(seen(sentence(card.noReview.why)))}</p></div>`;
  if (merged) return `${said}<p>${MERGED_HERE}</p>`;
  if (!change) return `${said}<p class="muted">Getting the change from GitHub…</p>`;
  const error = x.error ? `<p class="notice" role="alert">${esc(x.error)}</p>` : '';
  if (!change.files) return `${said}<p>The board can’t show this change, so you can’t merge it from here. ${link(pr.url, 'Read it on GitHub')}.</p>${error}`;
  // The card's own holds, from each reading of the board: kept with the change they would grow old.
  const blocks = card.mergeBlocks ?? [];
  const off = x.busy ? ' disabled' : '';
  const releases = (card.noReview.releases ?? []).map((line) => `<p class="notice">${esc(seen(line))}</p>`).join('');
  if (x.confirm && !blocks.length) {
    return `${said}${filesHtml(change.files)}${releases}<div class="confirm" role="group" aria-labelledby="confirm-text"><p id="confirm-text"><strong>Merge PR #${pr.number} into ${esc(pr.baseRefName)} without a review?</strong> The commits become one commit. You can't undo this here.</p>
      <p class="actions"><button type="button" id="merge-now" data-act="merge"${off}>${x.busy ? 'Merging…' : 'Merge now'}</button><button type="button" class="quiet" data-cancel${off}>Cancel</button></p></div>${error}`;
  }
  return `${said}${filesHtml(change.files)}${releases}
    <p class="actions"><button type="button" id="approve" data-confirm${blocks.length ? ' disabled aria-describedby="panel-why-' + esc(card.id) + '"' : off}>Merge without a review</button></p>
    ${reasonHtml(card, 'panel')}${error}`;
}

/** In Pre-review: an earlier review is why this one can't skip it. */
export const noReviewHeldHtml = (card) => (card.noReviewHeld ? `<p class="muted">Needs a review: ${esc(card.noReviewHeld)}</p>` : '');

/** On a merged ticket: that nobody reviewed it, so it can be found back. */
export const mergedUnreviewedHtml = (card) => (card.mergedUnreviewed ? `<p class="muted">Merged without a review. The lead said: ${esc(seen(sentence(card.mergedUnreviewed.why)))}</p>` : '');

/** On the card and under a bundle. */
export const noReviewMarkHtml = (card) => (card.noReview ? '<span class="tag state-review">Nobody reviewed this</span>' : '');
