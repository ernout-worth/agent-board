// "Questions for you" on Security: what the specialist can't read from the code and the documents, and the user may know
// (AB-347), with the form to answer in the user's own words (AB-348, public/baseline-questions-tab.js). A question, its reason
// and an answer are somebody's words: plain text, no markdown, no links. Text in, text out.
import { editionOf, many, out } from './baseline-row.js';
import { answeredLineHtml, answerFormHtml, answerStandHtml, asideHtml, sendPreviewHtml, sentLineHtml, strayAnswersHtml, tallyOf } from './baseline-questions-tab.js';
import { inUse } from './baselines.js';
import { esc } from './markdown.js';
import { RUNNING } from './request.js';

export const QUESTIONS_ID = 'baseline-questions';

/**
 * `b` is what `baselinesOf` gives. Empty when there is no question and no answer to show. The first one that waits stands
 * open, unless the user closed it. `ui.bq` is what the page holds of the forms: { drafts, errors, editing, busy }, the first
 * three by the key of the question. `project` is the name of the project.
 */
export function baselineQuestionsHtml(b, ui, project) {
  const { entries, stray } = b.answers;
  // A closed pull request is only news while something is left to send.
  const sent = b.sent?.state === 'closed' && !tallyOf(b.answers).unsent ? null : (b.sent ?? null);
  const bq = ui.bq ?? {};
  // "Answer again": an answered item whose words are gone gets its form back.
  const again = inUse(b.model).flatMap((list) => list.items.filter((item) => item.bq && bq.again?.has(item.bq.key)).map((item) => ({ list, item, key: item.bq.key, state: 'waits', again: true })))
    .filter((e) => !entries.some((x) => x.key === e.key));
  // A click that was refused is said here, so the part stands then too.
  if (!entries.length && !again.length && !stray.length && !sentLineHtml(sent) && !bq.error) return '';
  const running = RUNNING.includes(sent?.state);
  if (bq.preview && b.send?.length && !running && !bq.publicNow) {
    return sendPreviewHtml({ lines: b.send, entries, open: b.questions.length }, { name: project, version: b.doc.version, error: bq.error, busy: bq.busy });
  }
  const shown = [...entries.filter((e) => e.state !== 'aside' && e.state !== 'sent'), ...again];
  const first = shown.find((e) => e.state === 'waits');
  const rows = shown.map((e) => {
    const { list, item, key } = e;
    const id = `security:question-${item.list}-${item.code}`;
    const name = `${esc(item.code)} ${esc(item.name)}`;
    const within = [list.name, editionOf(list)].filter(Boolean).join(', ');
    const { said, side } = answerStandHtml(e);
    // An answered question stays folded away with "Change"; the form of one that waits is there at once.
    const form = e.state === 'answered' && !bq.editing?.has(key)
      ? `<p class="bq-acts"><button type="button" class="quiet" id="bq-${item.list}-${esc(item.code)}-change" data-bq="change">Change</button></p>`
      : answerFormHtml(e, { id: `bq-${item.list}-${item.code}`, name: project, draft: bq.drafts?.get(key), error: bq.errors?.get(key), busy: bq.busy });
    return `<li><details class="bq-row" data-fold-id="${esc(id)}"${ui.folds?.[id] ?? e === first ? ' open' : ''}${e.state === 'waits' ? ' data-bq-waits' : ''}><summary><span class="bq-chev" aria-hidden="true"></span><span class="bq-t"><strong>${esc(item.question.text)}</strong>${said ? `<span class="bq-said">${said}</span>` : ''}<span class="bq-of">${name} · ${esc(list.name)}</span></span><span class="bq-state">${side}</span></summary><div class="bq-in" data-bq-q="${esc(key)}">
      <p class="bq-of">About ${out(item.url, name)} in ${esc(within)}</p>
      <div class="bq-why"><strong>Why the specialist can’t see it</strong><p>${esc(item.question.why)}</p></div>${form}</div></details></li>`;
  }).join('');
  const waiting = b.questions.length + again.length;
  return `<section class="bq m-open tone" id="${QUESTIONS_ID}" tabindex="-1" data-bq-version="${esc(b.doc.version)}"><h3>Questions for you${waiting ? ` <span class="count">${waiting}</span>` : ''}</h3>
    ${sentLineHtml(sent)}${bq.error ? `<p class="notice" role="alert">${esc(bq.error)}</p>` : ''}<p>The code and the documents don’t say this, and you may know. Your answer is kept with the item. It is no proof, so it never makes an item “Covered”.</p>
    ${rows ? `<ul class="bq-list">${rows}</ul>` : ''}${asideHtml(entries, { open: ui.folds?.['security:questions-aside'], busy: bq.busy })}${strayAnswersHtml(stray, { open: ui.folds?.['security:answers-apart'] })}${answeredLineHtml(b.answers, { running, busy: bq.busy, publicNow: bq.publicNow })}</section>`;
}

/** The words of the box in the row of counts: [head, text before the link]. Null without a question that waits. */
export const questionsFact = (b) => (b?.questions.length ? [`${many(b.questions.length, 'question')} for you`, 'about the baselines, '] : null);
