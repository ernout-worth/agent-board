// The card of one environment on Releases: the latest build that was merged, what is merged and in no build yet, and what you can click through.
// Text in, text out. It says when something was merged, and never itself that it runs: that stands there only as what the project reports. An address is only a link you click.
import { baselinesCellHtml } from './baselines-view.js';
import { esc, safeUrl } from './markdown.js';
import { markHtml } from './marks.js';
import { href } from './shared.js';
import { releaseBlockHtml, saysPutHtml } from './release-block.js';
import { goneText, releaseSwitchHtml, switchState } from './release-switch.js';
import { testedHtml } from './tested-view.js';

/** How many tickets that are in no build stand by name before the rest is one line. */
const FIRST = 3;

export const short = (sha) => String(sha ?? '').slice(0, 7);
export const when = (at) => {
  const t = Date.parse(at);
  return t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
};
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A link that opens elsewhere; an address that is no web address gives only the text. */
export const out = (url, text, cls = '') => (safeUrl(url) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
/** The id of the fold of one build, which the card's button opens. */
export const buildId = (env, row) => `releases/${env.name}/${short(row.commit)}`;
export const size = (groups) => (groups ?? []).reduce((n, g) => n + g.tickets.length, 0);
export const ticketLink = (d, t) => `<a href="${esc(href({ project: d.id, view: 'board', item: t.id }))}">${t.key ? `<span class="key">${esc(t.key)}</span> ` : ''}${esc(t.name)}</a>`;

/** The build whose steps count after a rollback: an earlier one made from the same commit that has steps to show, when the board sees one. */
export const wentBackTo = (env, row) =>
  env.rows.slice(env.rows.indexOf(row) + 1).find((r) => r.kind === 'build' && r.status !== 'behind' && r.counts?.lines && (r.built.startsWith(row.built) || row.built.startsWith(r.built)));

function openHtml(env, now) {
  if (!env.address) return '';
  if (!safeUrl(env.address) || /\s/.test(env.address)) return `<p class="muted">Address: <code>${esc(env.address)}</code>. It is not one web address that starts with https:// or http://, so it is no link.</p>`;
  const shown = env.address.replace(/^https:\/\//i, '').replace(/\/$/, '');
  return `<p class="env-address">${out(env.address, `Open <span class="addr">${esc(shown)}</span> <span aria-hidden="true">↗</span><span class="visually-hidden"> (opens in a new window)</span>`, 'env-open')} <span class="muted">${saysPutHtml(env.report, now) ?? 'Which build is there, the board does not know.'}</span></p>`;
}

const cell = (title, html, n = null) => `<div class="env-cell"><h3>${title}${n === null ? '' : ` <span class="count">${n}</span>`}</h3>${html}</div>`;

const gap = (from, to) => {
  const hours = Math.floor((Date.parse(to) - Date.parse(from)) / 3_600_000);
  if (!(hours >= 1)) return 'shortly';
  return hours < 24 ? count(hours, 'hour') : count(Math.floor(hours / 24), 'day');
};

const after = (env, row) => {
  const n = env.rows.slice(0, env.rows.indexOf(row)).filter((r) => r.kind === 'change').length;
  if (!n) return 'no change merged after it';
  return `<button type="button" class="link-like" data-rel-env="${esc(env.name)}">${count(n, 'change')} merged after it</button>`;
};

/** What was lost with a build that went back. */
function lostText(lost) {
  if (!lost) return '<p class="notice">GitHub could not say what is no longer in it.</p>';
  if (!lost.prs) return '<p>No pull request is lost with it.</p>';
  const tickets = size(lost.groups);
  const what = tickets ? count(tickets, 'ticket') : count(lost.prs, 'pull request');
  return `<p><strong>${lost.more ? 'At least ' : ''}${what} ${(tickets || lost.prs) === 1 ? 'is' : 'are'} no longer in it.</strong> What is merged and not in it stands under “Merged, in no build yet”.</p>`;
}

function latestCell(d, env, row, folds, ui) {
  // Nothing about a test on a project without the screen Tests.
  const tested = d.tests ? testedHtml(d, row.tested, { folds, at: env.name }) : '';
  const time = `<time datetime="${esc(row.at)}">${esc(ui.ago(row.at))}</time>`;
  if (row.status === 'behind') {
    const before = env.rows.slice(env.rows.indexOf(row) + 1).find((r) => r.kind === 'build');
    const was = before ? ` · the build of <code>${esc(short(before.built))}</code> was merged ${gap(before.at, row.at)} before` : '';
    return cell('Latest build', `<p class="big"><span class="tag stops">Rolled back</span> Back to <code>${esc(short(row.built))}</code></p>
      <p class="muted">Merged ${time} · ${esc(when(row.at))}${was}</p>${lostText(row.lost)}${env.rows.slice(0, env.rows.indexOf(row)).some((r) => r.kind === 'change') ? `<p>${after(env, row)}</p>` : ''}${tested}`);
  }
  const what = row.first
    ? `The board sees no earlier build to <code>${esc(env.name)}</code>, so which tickets are in it is not known`
    : row.failed
      ? 'GitHub could not compare this build with the one before it'
      : `${count(row.counts.tickets, 'ticket')} in it${row.more ? ', and more' : ''}`;
  const off = row.status === 'diverged' ? '<p class="muted">This build was not made from a commit on the default branch.</p>' : '';
  return cell('Latest build', `<p class="big">Merged ${time}</p><p class="muted">${esc(when(row.at))} · made from <code>${esc(short(row.built))}</code></p><p>${what} · ${after(env, row)}</p>${off}${tested}`);
}

/** A fold that says how much is left, with the rest inside: nothing is only a number. */
const restHtml = (folds, id, title, items) => `<details class="more rest" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${esc(title)}</summary><ul class="lines">${items}</ul></details>`;

function pendingCell(d, env, folds) {
  const p = env.pending;
  const title = 'Merged, in no build yet';
  if (!p) return cell(title, '<p>Not known.</p>');
  if (p.failed) return cell(title, '<p class="notice">GitHub could not compare the latest build with the default branch.</p>');
  if (!p.counts.prs && !p.counts.commits) return cell(title, `<p class="muted">Everything that was merged is in the latest build to <code>${esc(env.name)}</code>.</p>`, 0);
  const tickets = [...p.withLines, ...p.withoutLines].flatMap((g) => g.tickets).sort((a, b) => a.number - b.number);
  const line = (t) => `<li>${ticketLink(d, t)}</li>`;
  const shown = tickets.length > FIRST + 1 ? FIRST : tickets.length;
  const id = `releases/${env.name}/pending`;
  return cell(title, `${shown ? `<ul class="lines">${tickets.slice(0, shown).map(line).join('')}</ul>` : ''}
    ${tickets.length > shown ? restHtml(folds, `${id}/more`, `and ${count(tickets.length - shown, 'more ticket')}`, tickets.slice(shown).map(line).join('')) : ''}
    ${p.noTicket.length ? restHtml(folds, `${id}/prs`, `${tickets.length ? 'and ' : ''}${count(p.noTicket.length, 'pull request')} without a ticket`, p.noTicket.map((pr) => `<li>${out(pr.url, `#${pr.number}`)} ${esc(pr.title)}</li>`).join('')) : ''}
    ${p.counts.commits ? `<p class="muted">${count(p.counts.commits, 'commit')} without a pull request</p>` : ''}
    ${p.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : ''}`, tickets.length ? `${tickets.length}${p.more ? '+' : ''}` : null);
}

function clickCell(env, row) {
  const title = 'To click through';
  const button = (target) => `<p><button type="button" class="quiet" data-rel-env="${esc(env.name)}" data-rel-steps="${esc(buildId(env, target))}">Show the steps</button></p>`;
  if (row.status === 'behind') {
    const target = wentBackTo(env, row);
    if (!target) return cell(title, `<p>The board sees no build of <code>${esc(short(row.built))}</code> with steps to click through, so the steps for this build are not known.</p>`);
    return cell(title, `<p>The steps to click through are with the build of <code>${esc(short(target.built))}</code> of ${esc(when(target.at))}.</p>${button(target)}`);
  }
  if (row.first || row.failed) return cell(title, '<p>Not known: the board cannot say which tickets are in this build.</p>');
  const { lines, tickets } = row.counts;
  // A very large build is read only in part: then nothing here is said of the whole.
  const rest = row.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : '';
  const read = row.more ? ' that were read' : '';
  if (!tickets) return cell(title, `<p>${row.more ? 'No ticket was found in the commits that were read.' : 'The latest build has no tickets.'}</p>${rest}`, row.more ? null : 0);
  if (!lines) return cell(title, `<p>No ticket${row.more ? ' that was read' : ''} of the latest build has steps to click through.</p>${rest}`, row.more ? null : 0);
  return cell(title, `<p>${lines} of the ${count(tickets, 'ticket')}${read} in the latest build ${lines === 1 ? 'has' : 'have'} steps for you to follow in <code>${esc(env.name)}</code>.</p>${rest}${button(row)}`, row.more ? `${lines}+` : lines);
}

/** `unread`: the builds and merged changes could not be read, so nothing is said about what is under the path. */
function cardHtml(d, env, { branch, unread, folds, ui }) {
  const now = ui.now ?? Date.now();
  const what = [env.what && esc(env.what), env.path && `path <code>${esc(env.path)}</code>`].filter(Boolean).join(' · ');
  const newest = env.rows.find((r) => r.kind === 'build');
  let cells;
  if (!env.path) cells = cell('Latest build', '<p class="big muted">Not known</p><p>The document names no path for this environment, so the board cannot see what was merged for it. That does not mean nothing was.</p>');
  else if (unread) cells = cell('Latest build', `<p>${markHtml('later', 'Not read')} What was merged under <code>${esc(env.path)}</code> is not known.</p>`);
  else if (!env.rows.length) cells = cell('Latest build', `<p class="big">No build yet</p><p>Nothing has been merged under <code>${esc(env.path)}</code> on <code>${esc(branch)}</code> yet.</p>`);
  else if (!newest) cells = cell('Latest build', `<p class="big">${env.more ? 'No build seen' : 'No build yet'}</p><p><button type="button" class="link-like" data-rel-env="${esc(env.name)}">${count(env.rows.length, 'change')} merged</button> under <code>${esc(env.path)}</code>, none of them a build.${env.more ? ' Older commits were not read.' : ''}</p>`);
  else cells = `${latestCell(d, env, newest, folds, ui)}${baselinesCellHtml(d, env, ui)}${pendingCell(d, env, folds)}${clickCell(env, newest)}`;
  // How far a release is, where the project reports it, above what was merged.
  const fold = `releases/${env.name}/release`;
  const release = releaseBlockHtml(env.report, { now, ticketLink: (t) => ticketLink(d, t), fold: { id: fold, open: Boolean(folds[fold]) }, ask: env.ask });
  return `<section class="env"><header><h2><code>${esc(env.name)}</code></h2>${what ? `<span class="muted">${what}</span>` : ''}${openHtml(env, now)}</header>${releaseSwitchHtml(env, switchState(d.id), now)}${release}${cells}</section>`;
}

/** Switches of environments the document no longer names (AB-313). */
export const switchNotesHtml = (rel) =>
  (rel.switchNotes ?? []).map((name) => `<p class="notice" role="alert">${esc(goneText(name))} <button type="button" class="quiet" data-rs="ok" data-env="${esc(name)}">OK</button></p>`).join('');

/** The cards of all environments, next to each other when there is room. */
export const envCardsHtml = (d, rel, { folds = {}, ui }) =>
  `${switchNotesHtml(rel)}<div class="envs">${rel.environments.map((env) => cardHtml(d, env, { branch: rel.branch, unread: Boolean(rel.error), folds, ui })).join('')}</div>`;
