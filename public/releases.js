// The tab Releases: what was merged under the path of each environment, which tickets went with it, and the document about releases.
// It says when something was merged, never that it runs: the board does not see that.
import { esc, markdown, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { foldsOf, href } from './shared.js';

const a = (url, text, cls = '') => (safeUrl(url) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
const short = (sha) => String(sha ?? '').slice(0, 7);
const when = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One ticket: its key and name, linked to the ticket on Board, then the sentence when its change also went with its merge, then its lines to click through. */
export function ticketHtml(d, t, path) {
  const link = `<a href="${esc(href({ project: d.id, view: 'board', item: t.id }))}">${t.key ? `<span class="key">${esc(t.key)}</span> ` : ''}${esc(t.name)}</a>`;
  const also = t.also ? `<p class="muted">Its change under <code>${esc(path)}</code> already went with its merge.</p>` : '';
  const lines = t.lines ? `<div class="md rel-lines">${markdown(t.lines, d.repo)}</div>` : '';
  return `<li class="rel-ticket"><p class="rel-ticket-name">${link}</p>${also}${lines}</li>`;
}

/** Tickets under the name of their epic (the ticket's own epic, or "No epic" when that is the only group there is, without a heading). */
const groupsHtml = (d, groups, path) =>
  groups
    .map((g) => `<section class="rel-epic">${g.epic || groups.length > 1 ? `<h4>${g.epic ? `${g.epic.key ? `<span class="key">${esc(g.epic.key)}</span> ` : ''}${esc(g.epic.name)}` : 'No epic'}</h4>` : ''}<ul class="rel-tickets">${g.tickets.map((t) => ticketHtml(d, t, path)).join('')}</ul></section>`)
    .join('');

const size = (groups) => groups.reduce((n, g) => n + g.tickets.length, 0);

/** A list that is folded: it opens and closes with Enter and Space, and is remembered like the lanes of the board. */
const foldHtml = (folds, id, title, html) => `<details class="more rel-fold" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${esc(title)}</summary>${html}</details>`;

/** The counts in one line: pull requests, tickets, and how many tickets have lines to click through. */
export const countsText = (r) => `${count(r.counts.prs, 'pull request')} · ${count(r.counts.tickets, 'ticket')} · ${r.counts.lines} with lines to click through${r.more ? ' · and more' : ''}`;

/**
 * What went with a build, or what is merged and in no build: the counts, the tickets with lines to click through under their epic, and folded the rest.
 * `r` is what the server gives: { counts: { prs, tickets, lines, commits }, withLines, withoutLines, noTicket, more }.
 */
export function reportHtml(d, r, { path, id, folds, counts = true }) {
  const without = size(r.withoutLines);
  return `${counts ? `<p class="rel-counts">${esc(countsText(r))}</p>` : ''}
    ${r.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : ''}
    ${groupsHtml(d, r.withLines, path)}
    ${without ? foldHtml(folds, `${id}/without`, `${count(without, 'ticket')} without lines to click through`, groupsHtml(d, r.withoutLines, path)) : ''}
    ${r.noTicket.length ? foldHtml(folds, `${id}/prs`, `${count(r.noTicket.length, 'pull request')} without a ticket`, `<ul class="rel-tickets">${r.noTicket.map((p) => `<li>${a(p.url, `#${p.number}`)} ${esc(p.title)}</li>`).join('')}</ul>`) : ''}
    ${r.counts.commits ? `<p class="muted">${count(r.counts.commits, 'commit')} without a pull request</p>` : ''}`;
}

const metaHtml = (row, ui) => {
  const prs = row.prs.map((p) => a(p.url, `#${p.number}`)).join(', ');
  return `<p class="release-meta muted"><time datetime="${esc(row.at)}">${esc(ui.ago(row.at))}, ${esc(when(row.at))}</time> · ${prs ? `pull request ${prs}` : 'no pull request'} · commit ${a(row.commitUrl, `<code>${esc(short(row.commit))}</code>`)}</p>`;
};

/** What a rolled back build no longer has. */
function lostHtml(d, lost, env) {
  if (!lost) return '<p class="notice" role="alert">GitHub could not say what is no longer in it.</p>';
  if (!lost.prs) return '<p class="muted">No pull request is lost with it.</p>';
  const more = lost.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : '';
  return `<p>No longer in it:</p>${groupsHtml(d, lost.groups, env.path)}${lost.noTicket.length ? `<p class="muted">${count(lost.noTicket.length, 'pull request')} without a ticket</p>` : ''}${more}`;
}

/** What a build says about its tickets: the sentence for the first build, the rollback, a commit off the default branch, or what went with it. */
function buildBody(d, row, env, folds) {
  const id = `releases/${env.name}/${short(row.commit)}`;
  if (row.first) return `<p class="muted">The board sees no earlier build to <code>${esc(env.name)}</code>.</p>`;
  if (row.failed) return '<p class="notice" role="alert">GitHub could not compare this build with the one before it.</p>';
  const back = row.status === 'behind'
    ? `<p class="rel-back"><strong>Rolled back to <code>${esc(short(row.built))}</code></strong></p>${lostHtml(d, row.lost, env)}`
    : '';
  const off = row.status === 'diverged' ? '<p class="muted">This build was not made from a commit on the default branch.</p>' : '';
  return `${back}${off}${row.status === 'behind' ? '' : reportHtml(d, row, { path: env.path, id, folds, counts: false })}`;
}

/** One row: a build (a fold, open for the newest of its environment), or a change (one short row). `ui.ago(time)` says how long ago. */
export function rowHtml(d, row, env, ui, { folds = {}, open = false } = {}) {
  const prs = row.prs;
  if (row.kind === 'build') {
    const id = `releases/${env.name}/${short(row.commit)}`;
    const steps = prs.length > 1 ? ` <span class="tag">in ${prs.length} steps</span>` : '';
    const counts = row.status === 'behind' ? ' <span class="muted">· rolled back</span>' : row.first || row.failed ? '' : ` <span class="muted">· ${esc(countsText(row))}</span>`;
    const title = prs.length ? prs.map((p) => esc(p.title)).join('<br>') : esc(row.title);
    return `<li class="release build"><details data-fold-id="${esc(id)}"${(folds[id] ?? open) ? ' open' : ''}><summary><strong>Build of <code>${esc(short(row.built))}</code> merged</strong>${steps}${counts}</summary>
      <p class="release-what">${title}</p>${metaHtml(row, ui)}
      <p class="muted">Made from ${a(row.builtUrl, `<code>${esc(short(row.built))}</code>`)}</p>
      ${buildBody(d, row, env, folds)}</details></li>`;
  }
  const tickets = (row.tickets ?? []).map((t) => ticketHtml(d, t, env.path)).join('');
  const what = tickets ? `<ul class="rel-tickets">${tickets}</ul>` : `<p class="release-what">${row.noTicket?.length ? row.noTicket.map((p) => esc(p.title)).join('<br>') : esc(row.title)}</p>`;
  return `<li class="release change"><p class="release-head"><strong>Change merged</strong></p>${what}${metaHtml(row, ui)}</li>`;
}

/** What is merged and in no build yet, under the environment's name. Nothing without a build. */
function pendingHtml(d, e, folds) {
  const p = e.pending;
  if (!p) return '';
  const id = `releases/${e.name}/pending`;
  const body = p.failed
    ? '<p class="notice" role="alert">GitHub could not compare the latest build with the default branch.</p>'
    : !p.counts.prs && !p.counts.commits
      ? `<p class="muted">Everything that was merged is in the latest build to <code>${esc(e.name)}</code>.</p>`
      : reportHtml(d, p, { path: e.path, id, folds });
  return `<section class="rel-pending"><h3>Merged, in no build</h3>${body}</section>`;
}

/** `unread`: the builds and merged changes could not be read, so nothing is said about what is under the path. */
function environmentHtml(d, e, branch, ui, folds, unread) {
  const what = e.what ? ` <span class="muted">${esc(e.what)}</span>` : '';
  const newest = e.rows.find((r) => r.kind === 'build');
  const body = !e.path
    ? '<p class="muted">The document names no path for this environment.</p>'
    : unread
      ? `<p>${markHtml('later', 'Not read')} What was merged under <code>${esc(e.path)}</code> is not known.</p>`
      : e.rows.length
      ? `${pendingHtml(d, e, folds)}<ol class="releases-rows">${e.rows.map((r) => rowHtml(d, r, e, ui, { folds, open: r === newest })).join('')}</ol>${e.more ? `<p class="muted">Only the last 30 commits under this path are shown; older ones are on GitHub.</p>` : ''}`
      : `<p class="muted">Nothing has been merged under <code>${esc(e.path)}</code> on <code>${esc(branch)}</code> yet.</p>`;
  return `<section class="release-env"><h2>${esc(e.name)}${what}</h2>${e.path ? `<p class="muted release-path">Path: <code>${esc(e.path)}</code></p>` : ''}${body}</section>`;
}

/** `rel`: what the server gives under `releases`. `ui`: { ago }. */
export function releasesHtml(d, rel, ui) {
  if (!rel) return '<div class="docs releases"><p class="empty">This project has no document about releases.</p></div>';
  // The project could not be read at all: whether it has a document about releases is not known either.
  if (!rel.doc) return `<div class="docs releases"><h1>Releases</h1><p class="notice" role="alert">The releases could not be read. ${esc(rel.error)}</p></div>`;
  const folds = foldsOf(d);
  const doc = rel.doc.text == null ? '<p class="muted">This document is too large, or is not text, to show here.</p>' : `<div class="md page">${markdown(rel.doc.text, d.repo, { levels: true, base: rel.doc.url })}</div>`;
  // Without the text of the document, its environments are not known.
  const none = rel.environments.length === 0 && !rel.error && rel.doc.text != null;
  return `<div class="docs releases"><h1>Releases</h1>
    <p class="releases-say">The board sees when something was merged under the path of an environment, not whether it runs there. How the project rolls out is in the document below.</p>
    ${rel.error ? `<p class="notice" role="alert">The builds and the merged changes could not be read. ${esc(rel.error)}</p>` : ''}
    ${none ? '<p>This project has no environment: nothing is rolled out.</p>' : rel.environments.map((e) => environmentHtml(d, e, rel.branch, ui, folds, Boolean(rel.error))).join('')}
    <p class="docs-meta"><span class="muted">${esc(rel.doc.path)}</span> · ${a(rel.doc.url, 'Open on GitHub')}</p>
    ${doc}</div>`;
}

/**
 * The one line in the head of Home: the latest build to an environment and what went after it, with a link to the tab.
 * The environment with the newest build counts; with no build anywhere, the newest change. Rolled back says so. Says so when the releases could not be read. Nothing when there is no document, no environment or nothing under a path.
 * It says when something was merged, never that it runs. `ui.ago(time)` says how long ago.
 */
export function latestHtml(d, rel, ui) {
  if (!rel) return '';
  const toTab = (text) => `<p class="home-release"><a href="${esc(href({ project: d.id, view: 'releases' }))}">${text}</a></p>`;
  if (rel.error) return toTab('Releases could not be read');
  const rows = (rel.environments ?? []).filter((e) => !e.error).flatMap((e) => e.rows.map((row, i) => ({ env: e, row, i })));
  const newest = (list) => list.reduce((best, x) => (!best || Date.parse(x.row.at) > Date.parse(best.row.at) ? x : best), null);
  const build = newest(rows.filter((x) => x.row.kind === 'build'));
  const last = build ?? newest(rows);
  if (!last) return '';
  const { env, row } = last;
  const time = esc(ui.ago(row.at));
  const after = build ? env.rows.slice(0, last.i).filter((r) => r.kind === 'change').length : 0;
  const name = `<code>${esc(env.name)}</code>`;
  const text = !build
    ? `Latest change on ${name}: merged ${time}`
    : row.status === 'behind'
      ? `Rolled back on ${name}, ${time}`
      : `Latest build on ${name}: merged ${time}${row.counts ? `, ${count(row.counts.tickets, 'ticket')}` : ''}${after ? `, then ${count(after, 'change')}` : ''}`;
  return toTab(text);
}
