// "Questions for you" on Security: what the specialist can't read from the code and the documents, and the user may know
// (AB-347). A question and its reason are somebody's words: plain text, no markdown, no links. Answering is done in the chat
// for now. Text in, text out.
import { day, editionOf, many, out } from './baseline-row.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';

export const QUESTIONS_ID = 'baseline-questions';

/** `b` is what `baselinesOf` gives. Empty without a question. The first one stands open, unless the user closed it. */
export function baselineQuestionsHtml(b, ui) {
  if (!b.questions.length) return '';
  const rows = b.questions.map(({ list, item }, i) => {
    const id = `security:question-${item.list}-${item.code}`;
    const name = `${esc(item.code)} ${esc(item.name)}`;
    const within = [list.name, editionOf(list)].filter(Boolean).join(', ');
    return `<li><details class="bq-row" data-fold-id="${esc(id)}"${ui.folds?.[id] ?? i === 0 ? ' open' : ''}><summary><span class="bq-chev" aria-hidden="true"></span><span class="bq-t"><strong>${esc(item.question.text)}</strong><span class="bq-of">${name} · ${esc(list.name)}</span></span>${markHtml('you', 'Waits for you')}</summary><div class="bq-in">
      <p class="bq-of">About ${out(item.url, name)} in ${esc(within)}</p>
      <div class="bq-why"><strong>Why the specialist can’t see it</strong><p>${esc(item.question.why)}</p></div></div></details></li>`;
  }).join('');
  return `<section class="bq m-open tone" id="${QUESTIONS_ID}" tabindex="-1"><h3>Questions for you <span class="count">${b.questions.length}</span></h3>
    <p>The code and the documents don’t say this, and you may know. An answer is no proof, so it never makes an item “Covered”. Tell the lead your answer in the chat.</p>
    <ul class="bq-list">${rows}</ul></section>`;
}

/** The words of the box in the row of counts: [head, text before the link]. Null without a question. */
export const questionsFact = (b) => (b?.questions.length ? [`${many(b.questions.length, 'question')} for you`, 'about the baselines, '] : null);
