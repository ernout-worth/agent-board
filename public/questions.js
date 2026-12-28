// The open questions of a brief as Home shows them: the question, its options and the lead's advice.
// With `answer`, a question that is not answered yet also has buttons and a field for the user's own words.

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// An id from the question's own words, so it stays the same when another question is taken out above it.
export const keyOf = (text) => {
  let h = 5381;
  for (const c of String(text)) h = (h * 33 + c.codePointAt(0)) >>> 0;
  return h.toString(36);
};
const noLinks = (html) => html.replace(/<\/?a\b[^>]*>/g, '');

const BRIEF_SAYS = 'The lead puts it in the brief. A lead that watches the board hears it now; otherwise at the next /team.';

/** What the user answered, and who hears it. Words as in "My review is done". `says` is what happens now; a brief says it as above. */
export function givenHtml(a, { ago, id = '', says = BRIEF_SAYS, saysHtml = null }) {
  const what = a.choice ? `<strong>You chose “${esc(a.choice)}”</strong>` : `<strong>You answered</strong>: “${esc(a.own)}”`;
  return `<p class="signal" id="${esc(id)}" tabindex="-1">${what}, ${esc(ago(a.at))}. ${saysHtml ?? esc(says)}</p>`;
}

/** An answer whose question is no longer on the screen, because the lead changed it. */
export const strayHtml = (answers, { ago }) =>
  answers.map((a) => `<div class="qa stray"><p class="q text">${esc(a.question)}</p>${givenHtml(a, { ago })}</div>`).join('');

/**
 * `items` come from questions() in brief.js. `inline` turns Markdown into inline HTML, `tag` gives the mark after a question and `more` what stands under it.
 * `by` is who gave the advice. An item may have `about`, a line of explanation under the question, and an option may have `line`, a short line under its detail.
 * `answer` is where the answers go and what is known about them, and comes from outside, so any document can use this:
 * { to, scope (a prefix for ids, when the same questions are on the page twice), kind and tab (what the click sends, when it is not an answer to a brief), hint (a line under the field), given(x) -> the waiting answer or null, ago, text(x) -> what is typed, error(x), busy, off (no answer can be given while something else is on its way),
 *   says(answer) -> what happens now, when it is not the brief's words (saysHtml(answer): the same as markup, for a link), head -> the commit the page shows, which goes along with the answer }
 */
export function questionsHtml(items, { inline, tag = () => '', more = () => '', answer = null, by = 'lead', large = true }) {
  return items
    .map((x) => {
      const size = large && items.length === 1 && x.q.length < 60 ? ' large' : x.q.length > 120 ? ' text' : '';
      const advice = x.advice ? `<p class="advice"><strong>The ${esc(by)}’s advice</strong> ${inline(x.advice)}</p>` : '';
      const given = answer?.given(x);
      const locked = answer?.busy || answer?.off ? ' disabled' : '';
      const open = answer && !given;
      const mark = (o) => (o.advised ? ` <span class="tag advice-tag">The ${esc(by)}’s advice</span>` : '');
      const detail = (o) => (o.detail ? `<small class="detail">${inline(o.detail)}</small>` : '') + (o.line ? `<small class="detail line">${esc(o.line)}</small>` : '');
      const label = (o) => (open ? `<button type="button" class="opt quiet" data-answer-choice="${esc(o.text)}"${locked}>${noLinks(inline(o.text))}</button>` : inline(o.text));
      const options = x.options.length
        ? `<ul class="options">${x.options.map((o) => `<li${o.advised ? ` class="advised${open ? ' pick' : ''}"` : open ? ' class="pick"' : ''}>${label(o)}${mark(o)}${detail(o)}</li>`).join('')}</ul>`
        : '';
      const own = open
        ? `<div class="own"><label for="${answer.scope}own-${keyOf(x.item)}">Your own answer</label><textarea id="${answer.scope}own-${keyOf(x.item)}" rows="2" maxlength="2000"${locked}>${esc(answer.text(x))}</textarea>
          ${answer.hint ? `<p class="hint">${esc(answer.hint)}</p>` : ''}
          <button type="button" data-answer-send${locked}>${answer.busy ? 'Sending…' : 'Send'}</button>${answer.error(x) ? `<p class="notice" role="alert">${esc(answer.error(x))}</p>` : ''}</div>`
        : '';
      const attrs = answer ? ` data-q="${esc(x.item)}" data-to="${esc(answer.to)}" data-key="${keyOf(x.item)}" data-scope="${esc(answer.scope)}"${answer.kind ? ` data-kind="${esc(answer.kind)}" data-tab="${esc(answer.tab)}"` : ''}${answer.head ? ` data-head="${esc(answer.head)}"` : ''}` : '';
      return `<div class="qa"${attrs}><p class="q${size}">${inline(x.q)}${tag(x)}</p>${x.about ? `<p class="about">${inline(x.about)}</p>` : ''}${more(x)}${given ? givenHtml(given, { ago: answer.ago, id: `${answer.scope}said-${keyOf(x.item)}`, ...(answer.says ? { says: answer.says(given) } : {}), ...(answer.saysHtml ? { saysHtml: answer.saysHtml(given) } : {}) }) : options + own}${advice}</div>`;
    })
    .join('');
}
