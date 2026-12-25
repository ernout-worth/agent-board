// The open questions of a brief as Home shows them: the question, its options and the lead's advice.

/**
 * `items` come from questions() in brief.js. `inline` turns Markdown into inline HTML, `tag` gives the "New" mark of a question.
 * The options are plain text for now: choosing one still happens in the chat.
 */
export function questionsHtml(items, { inline, tag = () => '' }) {
  return items
    .map((x) => {
      const size = items.length === 1 && x.q.length < 60 ? ' large' : x.q.length > 120 ? ' text' : '';
      const advice = x.advice ? `<p class="advice"><strong>The lead’s advice</strong> ${inline(x.advice)}</p>` : '';
      const options = x.options.length
        ? `<ul class="options">${x.options.map((o) => `<li${o.advised ? ' class="advised"' : ''}>${inline(o.text)}${o.advised ? ' <span class="tag advice-tag">The lead’s advice</span>' : ''}</li>`).join('')}</ul>`
        : '';
      return `<div class="qa"><p class="q${size}">${inline(x.q)}${tag(x)}</p>${options}${advice}</div>`;
    })
    .join('');
}
