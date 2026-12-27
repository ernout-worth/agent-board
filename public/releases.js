// The tab Releases: what was merged under the path of each environment, and the document about releases.
// It says when something was merged, never that it runs: the board does not see that.
import { esc, markdown, safeUrl } from './markdown.js';

const a = (url, text, cls = '') => (safeUrl(url) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
const short = (sha) => String(sha ?? '').slice(0, 7);
const when = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
};

/** One row: a build, or a change. `ui.ago(time)` says how long ago. */
export function rowHtml(row, ui) {
  const prs = row.prs.map((p) => a(p.url, `#${p.number}`)).join(', ');
  const title = row.prs.length === 1 ? esc(row.prs[0].title) : row.prs.length ? row.prs.map((p) => esc(p.title)).join('<br>') : esc(row.title);
  const head = row.kind === 'build' ? `Build van ${a(row.builtUrl, `<code>${esc(short(row.built))}</code>`)} samengevoegd` : 'Wijziging samengevoegd';
  const steps = row.prs.length > 1 ? ` <span class="tag">in ${row.prs.length} stappen</span>` : '';
  return `<li class="release ${row.kind}"><p class="release-head"><strong>${head}</strong>${steps}</p>
    <p class="release-what">${title}</p>
    <p class="release-meta muted"><time datetime="${esc(row.at)}">${esc(ui.ago(row.at))}, ${esc(when(row.at))}</time> · ${prs ? `pull request ${prs}` : 'zonder pull request'} · commit ${a(row.commitUrl, `<code>${esc(short(row.commit))}</code>`)}</p></li>`;
}

function environmentHtml(e, branch, ui) {
  const what = e.what ? ` <span class="muted">${esc(e.what)}</span>` : '';
  const body = !e.path
    ? '<p class="muted">Het document noemt geen pad voor deze omgeving.</p>'
    : e.rows.length
      ? `<ol class="releases-rows">${e.rows.map((r) => rowHtml(r, ui)).join('')}</ol>${e.more ? `<p class="muted">Alleen de laatste 30 commits onder dit pad staan hier; oudere staan op GitHub.</p>` : ''}`
      : `<p class="muted">Er is nog niets samengevoegd onder <code>${esc(e.path)}</code> op <code>${esc(branch)}</code>.</p>`;
  return `<section class="release-env"><h2>${esc(e.name)}${what}</h2>${e.path ? `<p class="muted release-path">Pad: <code>${esc(e.path)}</code></p>` : ''}${body}</section>`;
}

/** `rel`: what the server gives under `releases`. `ui`: { ago }. */
export function releasesHtml(d, rel, ui) {
  if (!rel) return '<div class="docs releases"><p class="empty">Dit project heeft geen document over releases.</p></div>';
  const doc = rel.doc.text == null ? '<p class="muted">Dit document is te groot, of is geen tekst, om hier te tonen.</p>' : `<div class="md page">${markdown(rel.doc.text, d.repo, { levels: true, base: rel.doc.url })}</div>`;
  const none = rel.environments.length === 0;
  return `<div class="docs releases"><h1>Releases</h1>
    <p class="releases-say">Het bord ziet wanneer iets onder het pad van een omgeving is samengevoegd, niet of het daar al draait. Hoe het project uitrolt, staat in het document hieronder.</p>
    ${rel.error ? `<p class="notice" role="alert">${esc(rel.error)}</p>` : ''}
    ${none ? '<p>Dit project heeft geen omgeving: er wordt niets uitgerold.</p>' : rel.environments.map((e) => environmentHtml(e, rel.branch, ui)).join('')}
    <p class="docs-meta"><span class="muted">${esc(rel.doc.path)}</span> · ${a(rel.doc.url, 'Open on GitHub')}</p>
    ${doc}</div>`;
}
