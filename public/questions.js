// The open questions of a brief as Home shows them: the question, its options and the lead's advice.
// With `answer`, a question that is not answered yet also has buttons and a field for the user's own words.

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const noLinks = (html) => html.replace(/<\/?a\b[^>]*>/g, '');

/** What the user answered, and who hears it. Words as in "My review is done". */
export function givenHtml(a, { ago, id = '' }) {
  const what = a.choice ? `<strong>You chose “${esc(a.choice)}”</strong>` : `<strong>You answered</strong>: “${esc(a.own)}”`;
  return `<p class="signal" id="${esc(id)}" tabindex="-1">${what}, ${esc(ago(a.at))}. The lead puts it in the brief. A lead that watches the board hears it now; otherwise at the next /team.</p>`;
}

/** An answer whose question is no longer on the screen, because the lead changed it. */
export const strayHtml = (answers, { ago }) =>
  answers.map((a) => `<div class="qa stray"><p class="q text">${esc(a.question)}</p>${givenHtml(a, { ago })}</div>`).join('');

/**
 * `items` come from questions() in brief.js. `inline` turns Markdown into inline HTML, `tag` gives the "New" mark of a question.
 * `answer` is where the answers go and what is known about them, and comes from outside, so any document can use this:
 * { to, scope (a prefix for ids, when the same questions are on the page twice), given(x) -> the waiting answer or null, ago, text(x) -> what is typed, error(x), busy }
 */
export function questionsHtml(items, { inline, tag = () => '', answer = null }) {
  return items
    .map((x, i) => {
      const size = items.length === 1 && x.q.length < 60 ? ' large' : x.q.length > 120 ? ' text' : '';
      const advice = x.advice ? `<p class="advice"><strong>The lead’s advice</strong> ${inline(x.advice)}</p>` : '';
      const given = answer?.given(x);
      const open = answer && !given;
      const mark = (o) => (o.advised ? ' <span class="tag advice-tag">The lead’s advice</span>' : '');
      const detail = (o) => (o.detail ? `<small class="detail">${inline(o.detail)}</small>` : '');
      const label = (o) => (open ? `<button type="button" class="opt quiet" data-answer-choice="${esc(o.text)}"${answer.busy ? ' disabled' : ''}>${noLinks(inline(o.text))}</button>` : inline(o.text));
      const options = x.options.length
        ? `<ul class="options">${x.options.map((o) => `<li${o.advised ? ' class="advised"' : ''}>${label(o)}${mark(o)}${detail(o)}</li>`).join('')}</ul>`
        : '';
      const own = open
        ? `<div class="own"><label for="${answer.scope}own-${i}">Your own answer</label><textarea id="${answer.scope}own-${i}" rows="2" maxlength="2000"${answer.busy ? ' disabled' : ''}>${esc(answer.text(x))}</textarea>
          <button type="button" data-answer-send${answer.busy ? ' disabled' : ''}>${answer.busy ? 'Sending…' : 'Send'}</button>${answer.error(x) ? `<p class="notice" role="alert">${esc(answer.error(x))}</p>` : ''}</div>`
        : '';
      const attrs = answer ? ` data-q="${esc(x.item)}" data-to="${esc(answer.to)}" data-i="${i}" data-scope="${esc(answer.scope)}"` : '';
      return `<div class="qa"${attrs}><p class="q${size}">${inline(x.q)}${tag(x)}</p>${given ? givenHtml(given, { ago: answer.ago, id: `${answer.scope}said-${i}` }) : options + own}${advice}</div>`;
    })
    .join('');
}
