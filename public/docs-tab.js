// The tabs with documents: Specs, ADR, Design system and Security. What each draws is in specs.js and docs.js.
import { docsHtml } from './docs.js';
import { releasesHtml } from './releases.js';
import { specsHtml } from './specs.js';
import { requestDraft } from './request-tab.js';
import { answerParams } from './brief-view.js';
import { answerSays } from './request.js';
import { $, ago, foldsOf, href, ic, render, route, sayHtml } from './shared.js';

/** What the page lends to the Specs tab. */
export const drawSpecs = (d, r) => specsHtml(d, r, route().item, { ic, href, say: sayHtml, folds: foldsOf(d), ago, requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft(), answer: (given) => answerParams(d.id, 'specs-', given, { kind: 'answer', tab: 'specs', says: answerSays }) });
/** What the page lends to the tab Releases. */
export const drawReleases = (d) => releasesHtml(d, d.releases, { ago });
let docQuery = '';
let docQueryFor = '';
export const drawDocs = (d, r) => {
  // Each tab starts with an empty search.
  if (docQueryFor !== `${r.project}/${r.view}`) [docQuery, docQueryFor] = ['', `${r.project}/${r.view}`];
  return docsHtml(d, r, d.docs.find((t) => t.id === r.view), route().item, docQuery, { ic, href, ago, folds: foldsOf(d), requests: d.requests, privateRepo: d.privateRepo === true, req: requestDraft() });
};

$('view').addEventListener('input', (e) => {
  if (e.target.id !== 'doc-q') return;
  docQuery = e.target.value;
  const caret = e.target.selectionStart;
  render();
  $('doc-q')?.focus();
  $('doc-q')?.setSelectionRange(caret, caret);
});

// "Collapse all" and "Expand all" above the groups: the toggle events save each group, as for the lanes of Board.
$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-docs-fold]')?.dataset.docsFold;
  if (fold) for (const g of $('view').querySelectorAll('.docs-group')) g.open = fold === 'expand';
});
