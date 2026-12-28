// What a pull request is about, in the reviewer's words: the part of the solution and two or three sentences.
// Text in, text out: the panel draws it, and nothing here looks at the page.
import { esc } from './markdown.js';

const line = (s) => (typeof s === 'string' ? s.trim() : '');

/** `part` is '' and `about` is empty for a report without them. Nothing is taken from the ticket. */
export const aboutOf = (report) => ({ part: line(report?.part), about: (Array.isArray(report?.about) ? report.about : []).map(line).filter(Boolean) });

/** "What it is about", at the top of the panel of a ticket in "Your review". */
export function aboutHtml(report) {
  const { part, about } = aboutOf(report);
  const text = about.length
    ? `${part ? `<p class="part-line"><span class="muted">Part of</span> <span class="tag part">${esc(part)}</span></p>` : ''}
      <p class="about-text">${about.map(esc).join(' ')}</p>`
    : '<p class="about-none">No summary yet: this review is from before reviewers wrote one. What the ticket asks is under <button type="button" class="link-like" data-open-fold="details">Details</button>, in the ticket’s own words.</p>';
  return `<section aria-labelledby="about-h"><h3 id="about-h">What it is about</h3>${text}</section>`;
}
