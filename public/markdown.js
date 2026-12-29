// A small Markdown reader for issue and PR text. Everything is escaped first, so text from
// GitHub can never add its own HTML to the page.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Only web links are followed; anything else (javascript:, file:) becomes plain text. */
export const safeUrl = (url) => (/^https?:\/\//i.test(url ?? '') ? url : null);

/** "docs/spec.md" in a README points at that file on GitHub. Links inside the page become plain text. */
const resolveUrl = (url, base) => {
  // An address nothing can read, such as only backslashes, gives no link: `new URL` would stop the whole page.
  if (safeUrl(url)) return URL.canParse(url) ? url : null;
  if (!base || /^(#|\/\/|[a-z][a-z0-9+.-]*:)/i.test(url)) return null;
  const path = url.replace(/^\//, '');
  return URL.canParse(path, base) ? safeUrl(new URL(path, base).href) : null;
};

function inline(text, repo, base) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = text.replace(/\u0000/g, '');
  s = s.replace(/`([^`]+)`/g, (_, code) => keep(`<code>${esc(code)}</code>`));
  // A badge: a picture that is also a link. Its text is enough.
  s = s.replace(/\[!\[([^\]]*)\]\([^)]*\)\]\(([^)\s]+)[^)]*\)/g, '[$1]($2)');
  s = s.replace(/!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (whole, label, url) => {
    const to = resolveUrl(url, base);
    return to ? keep(`<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${esc(label || url)}</a>`) : label;
  });
  s = s.replace(/https?:\/\/[^\s<>)\u0000]+/g, (url) => keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`));
  s = s.replace(/([\w.-]+\/[\w.-]+)?#(\d+)\b/g, (whole, other, n) =>
    !(other ?? repo) ? whole : keep(`<a href="https://github.com/${esc(other ?? repo)}/issues/${n}" target="_blank" rel="noopener noreferrer">${esc(whole)}</a>`),
  );
  s = esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=$|[\s).,;:])/g, '$1<em>$2</em>');
  // Links can hold kept code, so put things back until nothing is left.
  for (let i = 0; i < 3 && s.includes('\u0000'); i++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
  return s;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));

/** `base`: where relative links go. `levels`: keep the headings' own levels, for a page instead of a panel. */
export function markdown(source, repo, { base = null, levels = false } = {}) {
  const inl = (text) => inline(text, repo, base);
  const lines = String(source ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const out = [];
  let para = [];
  let list = null;
  const flush = () => {
    if (para.length) out.push(`<p>${inl(para.join(' '))}</p>`);
    para = [];
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li${i.task ? ' class="task"' : ''}>${i.html}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (line.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('|')) {
      flush();
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      i--;
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th scope="col">${inl(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${head.map((_, n) => `<td>${inl(row[n] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const h = levels ? Math.min(heading[1].length + 1, 5) : 4;
      out.push(`<h${h}>${inl(heading[2])}</h${h}>`);
      continue;
    }
    const item = /^\s*(?:([-*+])|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(line);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      const mark = item[2] == null ? '' : `<span class="tick">${item[2] === ' ' ? '☐' : '☑'}</span> `;
      list.items.push({ task: item[2] != null, html: mark + inl(item[3]) });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (list && /^\s+/.test(line)) list.items.at(-1).html += ` ${inl(line.trim())}`;
    else {
      if (list) flush();
      para.push(line.trim());
    }
  }
  flush();
  return out.join('\n');
}
