// The tab Releases: what was merged under the path of each environment, which tickets went with it, and the document about releases.
// It says when something was merged, and never itself that it runs: that stands there only as what the project reports.
import { esc, markdown } from './markdown.js';
import { markHtml } from './marks.js';
import { choiceFor, inChoice, mapWithModules, partFilterHtml, partTagsHtml } from './parts.js';
import { buildWordHtml, timeWords } from './release-block.js';
import { buildId, count, envCardsHtml, switchNotesHtml, out, short, size, ticketLink, wentBackTo, when } from './releases-view.js';
import { screenHeadHtml } from './screen-head.js';
import { foldsOf, href } from './shared.js';
import { buildSpot, COMPARES, testedHtml } from './tested-view.js';

/** From this many environments on, the buttons that pick one become a list. */
const AS_LIST = 5;

/** How many steps the lines to click through are: the items of its list. Zero for prose. */
export const stepsIn = (lines) => String(lines ?? '').split(/\r?\n/).filter((l) => /^ ?(?:[-*+]|\d+[.)])\s/.test(l)).length;

/** A list that is folded: it opens and closes with Enter and Space, and is remembered like the lanes of the board. */
const foldHtml = (folds, id, title, html) => `<details class="more rest" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${esc(title)}</summary>${html}</details>`;

/** One ticket: its key and name, linked to the ticket on Board, and the module it is about. With lines to click through it opens to them. */
export function ticketHtml(d, t, path, { id = 'releases', folds = {} } = {}) {
  const tags = partTagsHtml(t.parts, { all: true });
  const also = t.also ? `<p class="muted">Its change under <code>${esc(path)}</code> already went with its merge.</p>` : '';
  const head = `${ticketLink(d, t)}${tags ? ` ${tags}` : ''}`;
  if (!t.lines) return `<li class="rel-ticket"><p class="rel-ticket-name">${head}</p>${also}</li>`;
  const steps = stepsIn(t.lines);
  const fold = `${id}/ticket-${t.number}`;
  return `<li class="rel-ticket"><details data-fold-id="${esc(fold)}"${folds[fold] ? ' open' : ''}><summary>${head}${steps ? ` <span class="muted">${count(steps, 'step')}</span>` : ''}</summary>${also}<div class="md rel-lines">${markdown(t.lines, d.repo)}</div></details></li>`;
}

/** Tickets under the name of their epic (the ticket's own epic, or "No epic" when that is the only group there is, without a heading). */
const groupsHtml = (d, groups, path, opts) =>
  groups
    .map((g) => `<section class="rel-group">${g.epic || groups.length > 1 ? `<h4>${g.epic ? `${g.epic.key ? `<span class="key">${esc(g.epic.key)}</span> ` : ''}${esc(g.epic.name)}` : 'No epic'}</h4>` : ''}<ul class="steps-list">${g.tickets.map((t) => ticketHtml(d, t, path, opts)).join('')}</ul></section>`)
    .join('');

/** Only the tickets the filter Part keeps, without the groups that are left empty. */
const kept = (groups, keeps) => (groups ?? []).map((g) => ({ ...g, tickets: g.tickets.filter(keeps) })).filter((g) => g.tickets.length);

/** The counts of a build in one line. */
export const countsText = (r) => `${count(r.counts.tickets, 'ticket')} · ${r.counts.lines} with steps to click through · ${count(r.counts.prs, 'pull request')}${r.more ? ' · and more' : ''}`;

const prLinks = (row) => row.prs.map((p) => out(p.url, `#${p.number}`)).join(', ');

/** What a build opens to: the rollback, or its tickets per epic. `filter` is the module that is chosen, when one is. */
function buildBody(d, row, env, { folds, keeps, filter }) {
  const id = buildId(env, row);
  const opts = { id, folds };
  const none = `<p class="muted">No ticket in ${esc(filter)} here.</p>`;
  if (row.first) return `<p class="muted">The board sees no earlier build to <code>${esc(env.name)}</code>.</p>`;
  if (row.failed) return '<p class="notice" role="alert">GitHub could not compare this build with the one before it.</p>';
  if (row.status === 'behind') {
    const back = `<p><strong>Rolled back to <code>${esc(short(row.built))}</code></strong></p>`;
    if (!row.lost) return `${back}<p class="notice" role="alert">GitHub could not say what is no longer in it.</p>`;
    if (!row.lost.prs) return `${back}<p class="muted">No pull request is lost with it.</p>`;
    const groups = kept(row.lost.groups, keeps);
    const target = wentBackTo(env, row);
    return `${back}<p><strong>No longer in it:</strong></p>${filter && !groups.length ? none : groupsHtml(d, groups, env.path, opts)}
      ${!filter && row.lost.noTicket.length ? `<p class="muted">${count(row.lost.noTicket.length, 'pull request')} without a ticket</p>` : ''}
      ${row.lost.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : ''}
      ${target ? `<p class="muted">The steps to click through are with the build of <code>${esc(short(target.built))}</code> of ${esc(when(target.at))}.</p>` : ''}`;
  }
  const off = row.status === 'diverged' ? '<p class="muted">This build was not made from a commit on the default branch.</p>' : '';
  const withLines = kept(row.withLines, keeps);
  const without = kept(row.withoutLines, keeps);
  return `${off}${row.more ? '<p class="muted">The first 1000 commits were read; there are more.</p>' : ''}
    ${filter && !withLines.length && !without.length ? none : ''}
    ${withLines.length ? `<h3 class="yours">Your steps, in <code>${esc(env.name)}</code></h3>${groupsHtml(d, withLines, env.path, opts)}` : ''}
    ${size(without) ? foldHtml(folds, `${id}/without`, `${count(size(without), 'ticket')} without steps to click through`, groupsHtml(d, without, env.path, opts)) : ''}
    ${!filter && row.noTicket.length ? foldHtml(folds, `${id}/prs`, `${count(row.noTicket.length, 'pull request')} without a ticket`, `<ul class="steps-list">${row.noTicket.map((p) => `<li>${out(p.url, `#${p.number}`)} ${esc(p.title)}</li>`).join('')}</ul>`) : ''}
    ${!filter && row.counts.commits ? `<p class="muted">${count(row.counts.commits, 'commit')} without a pull request</p>` : ''}`;
}

const timeHtml = (row, ui) => `<time datetime="${esc(row.at)}" title="${esc(when(row.at))}">${esc(ui.ago(row.at))}</time>`;

/** One row: a build (a fold, open for the newest of its environment), or a change (one short row). `ui.ago(time)` says how long ago. Gives '' for a change the filter Part leaves out. */
export function rowHtml(d, row, env, ui, { folds = {}, open = false, keeps = () => true, filter = '' } = {}) {
  const prs = prLinks(row);
  if (row.kind === 'build') {
    const id = buildId(env, row);
    const steps = row.prs.length > 1 ? ` <span class="tag">in ${row.prs.length} steps</span>` : '';
    const lost = row.lost ? size(row.lost.groups) : 0;
    const says = row.status === 'behind'
      ? `<span class="tag stops">Rolled back</span>${lost ? ` ${count(lost, 'ticket')} no longer in it` : ''}`
      : row.first
        ? '<span class="muted">No earlier build to compare with</span>'
        : row.failed
          ? '<span class="muted">Not compared</span>'
          : esc(countsText(row));
    const inPart = filter && row.withLines && row.status !== 'behind' ? ` <span class="muted">· ${size(kept(row.withLines, keeps)) + size(kept(row.withoutLines, keeps))} in ${esc(filter)}</span>` : '';
    const title = row.prs.length ? row.prs.map((p) => esc(p.title)).join('<br>') : esc(row.title);
    return `<li class="build"><details data-fold-id="${esc(id)}"${(folds[id] ?? open) ? ' open' : ''}><summary id="${esc(buildSpot(env.name, row.commit))}"><span class="kind">Build of <code>${esc(short(row.built))}</code></span><span>${says}${inPart}${steps}${row.said ? ` ${buildWordHtml(row.said, ui.now ?? Date.now())}` : ''}</span><span class="when">${timeHtml(row, ui)}</span><span class="chev" aria-hidden="true"></span></summary>
      <div class="build-body"><p class="release-what">${title}</p>
      ${d.tests ? testedHtml(d, row.tested, { folds, at: `${env.name}/${short(row.commit)}` }) : ''}
      <p class="muted">Merged ${esc(when(row.at))} · made from ${out(row.builtUrl, `<code>${esc(short(row.built))}</code>`)} · ${prs ? `pull request ${prs}` : 'no pull request'} · commit ${out(row.commitUrl, `<code>${esc(short(row.commit))}</code>`)}</p>
      ${buildBody(d, row, env, { folds, keeps, filter })}</div></details></li>`;
  }
  const tickets = (row.tickets ?? []).filter(keeps);
  if (filter && !tickets.length) return '';
  const what = tickets.length
    ? `<ul class="steps-list">${tickets.map((t) => ticketHtml(d, t, env.path, { id: `releases/${env.name}/${short(row.commit)}`, folds })).join('')}</ul>`
    : `<span class="release-what">${row.noTicket?.length ? row.noTicket.map((p) => esc(p.title)).join('<br>') : esc(row.title)} <span class="muted">· no ticket</span></span>`;
  return `<li class="change"><span class="kind">Change</span><div>${what}</div><span class="when">${timeHtml(row, ui)} · ${prs || out(row.commitUrl, `<code>${esc(short(row.commit))}</code>`)}</span></li>`;
}

/** The buttons, or from five environments on the list, that pick whose rows are shown. */
function pickHtml(envs, chosen) {
  if (envs.length < 2) return '';
  if (envs.length >= AS_LIST) return `<p class="part-filter"><label for="rel-env">Environment</label><select id="rel-env">${envs.map((e) => `<option value="${esc(e.name)}"${e === chosen ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></p>`;
  return `<div class="seg" role="group" aria-label="Environment">${envs.map((e, i) => `<button type="button" id="rel-env-${i}" aria-pressed="${e === chosen}" data-rel-env="${esc(e.name)}">${esc(e.name)}</button>`).join('')}</div>`;
}

/** What was merged under the path of the chosen environment. */
function historyHtml(d, rel, ui, opts) {
  const envs = rel.environments.filter((e) => e.path);
  if (!envs.length) return '';
  const env = envs.find((e) => e.name === opts.env) ?? envs[0];
  const newest = env.rows.find((r) => r.kind === 'build');
  const rows = env.rows.map((r) => rowHtml(d, r, env, ui, { ...opts, open: r === newest })).join('');
  const body = rel.error
    ? `<p class="muted">What was merged under <code>${esc(env.path)}</code> is not known.</p>`
    : !env.rows.length
      ? `<p class="muted">Nothing has been merged under <code>${esc(env.path)}</code> on <code>${esc(rel.branch)}</code> yet.</p>`
      : rows
        ? `<ol class="hist-rows">${rows}</ol>`
        : `<p class="muted">Nothing in ${esc(opts.filter)} was merged here.</p>`;
  return `<section class="sect history"><header><h2 id="rel-history" tabindex="-1">What was merged, newest first</h2>${pickHtml(envs, env)}</header>${body}${env.more && !rel.error ? '<p class="muted">Only the last 30 commits under this path are shown; older ones are on GitHub.</p>' : ''}</section>`;
}

/** The document in its parts: what stands above the first `##`, and each `##` heading with what is under it. Comments and the title are left out. */
export function partsOfDoc(text) {
  const lines = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const top = [];
  const sections = [];
  let fence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = !fence && line.match(/^## +(.+?) *#*\s*$/);
    if (heading) sections.push({ title: heading[1], lines: [] });
    else if (sections.length) sections.at(-1).lines.push(line);
    else if (fence || !/^# /.test(line)) top.push(line);
  }
  const first = top.join('\n').trim().split(/\n\s*\n/)[0] ?? '';
  return { first, sections: sections.map((s) => ({ title: s.title, text: s.lines.join('\n').trim() })) };
}

/** The document about releases, short: its first paragraph, and each heading folded. */
function docShortHtml(d, doc, folds) {
  const whole = out(doc.url, 'Open the whole file');
  const head = `<header><h2 id="rel-doc" tabindex="-1">How ${esc(d.name)} rolls out</h2><span class="muted">The top of <strong>${esc(doc.path)}</strong>, the file the agents read${doc.url ? ` · ${whole}` : ''}</span></header>`;
  if (doc.text == null) return `<section class="doc-short">${head}<p class="muted">This document is too large, or is not text, to show here.</p></section>`;
  const { first, sections } = partsOfDoc(doc.text);
  const md = (text) => markdown(text, d.repo, { levels: true, base: doc.url });
  return `<section class="doc-short">${head}${first ? `<div class="md short">${md(first)}</div>` : ''}${sections.map((s) => foldHtml(folds, `releases/doc/${s.title}`, s.title, `<div class="md">${md(s.text)}</div>`)).join('')}</section>`;
}

/** `rel`: what the server gives under `releases`. `ui`: { ago, part, env }: what is chosen in the filter Part and which environment the rows are of. */
export function releasesHtml(d, rel, ui) {
  const page = (html) => `<div class="pg releases">${screenHeadHtml('releases', d)}${html}</div>`;
  if (!rel) return page('<p class="empty">This project has no document about releases.</p>');
  // The project could not be read at all: whether it has a document about releases is not known either.
  if (!rel.doc) return page(`<p class="notice" role="alert">The releases could not be read. ${esc(rel.error)}</p>`);
  const folds = foldsOf(d);
  const about = mapWithModules(d.map?.text);
  const on = about ? choiceFor(ui.part, about.modules) : '';
  const filter = on.startsWith('m:') ? on.slice(2) : ({ whole: 'Whole product', other: 'Other parts', none: 'No part yet' }[on] ?? '');
  const keeps = (t) => !on || inChoice(t.parts ?? null, on, about.modules);
  const tickets = rel.environments.flatMap((e) => e.rows.flatMap((r) => [...(r.tickets ?? []), ...[r.withLines, r.withoutLines, r.lost?.groups].flatMap((g) => (g ?? []).flatMap((x) => x.tickets))]));
  // Without the text of the document, its environments are not known.
  const none = rel.environments.length === 0 && !rel.error && rel.doc.text != null;
  const bar = none ? '' : `<div class="bar"><div class="bar-left">${about ? partFilterHtml(tickets.map((t) => t.parts ?? null), about.modules, on) : ''}</div>
    <p class="muted">Where you see whether a rollout worked is in <button type="button" class="link-like" data-rel-doc>the document below</button>.</p></div>`;
  // Under the cards: above them it would push what they say off a low screen.
  const compares = d.tests && rel.environments.some((e) => e.rows.some((r) => r.tested)) ? `<p class="muted">${COMPARES}</p>` : '';
  const body = none
    ? `${switchNotesHtml(rel)}<div class="empty-state"><strong>No environment.</strong><p>This project has no environment: nothing is rolled out. What is merged stands under Done on <a href="${esc(href({ project: d.id, view: 'board' }))}">Board</a>.</p></div>`
    : `${envCardsHtml(d, rel, { folds, ui })}${compares}${historyHtml(d, rel, ui, { folds, keeps, filter, env: ui.env })}`;
  return page(`${rel.error ? `<p class="notice" role="alert">The builds and the merged changes could not be read. ${esc(rel.error)}</p>` : ''}${bar}${body}${docShortHtml(d, rel.doc, folds)}`);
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

/**
 * The line on Home under the latest build (AB-316): a release to a test or sandbox environment failed or went quiet, so
 * nothing new arrives there until someone does something. The newest of them, and how many more. Nothing when all is
 * well, and once a new one is asked. Only a line: it counts for nothing that waits for the user.
 */
export function stuckReleaseHtml(d, rel, now = Date.now()) {
  const stuck = (rel?.environments ?? [])
    .filter((e) => ['test', 'sandbox'].includes(e.kind) && !['asked', 'not-begun'].includes(e.ask?.progress.stage))
    .flatMap((env) => {
      const release = env.report?.release;
      if (!release || !(release.quiet || release.state === 'failed')) return [];
      return [{ env, release, at: release.quiet ? release.lastWord : release.since }];
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (!stuck.length) return '';
  const [{ env, release, at }, ...others] = stuck;
  const to = `<a href="${esc(href({ project: d.id, view: 'releases' }))}">The release to <code>${esc(env.name)}</code></a>`;
  const mark = release.quiet ? markHtml('later', `No word since ${timeWords(at, now).replace(/^today at /, '')}`) : markHtml('open', 'Release failed');
  const said = release.quiet ? `${to}: whether it is there is not known.` : `${to} failed ${esc(timeWords(at, now))}, the project says.`;
  const still = env.auto?.on ? ' The daily moment stands still.' : '';
  const known = env.report.error ? ` GitHub could not be read now: this is what was known ${esc(timeWords(env.report.readAt, now))}.` : '';
  return `<p class="home-says">${mark}<span>${said}${still}${known}${others.length ? ` And ${others.length} more.` : ''}</span></p>`;
}
