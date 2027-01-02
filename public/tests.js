// The screen Tests: what the tester saw, the older reports, and docs/testing.md. The board only reads; it starts no test.
import { esc, markdown } from './markdown.js';
import { TEST_KINDS } from './kinds.js';
import { markHtml } from './marks.js';
import { extraReviewHtml } from './extra-review.js';
import { partsOfDoc } from './releases.js';
import { screenHeadHtml } from './screen-head.js';
import { href, modelName } from './shared.js';
import { hasReleases } from './tabs.js';
import { COMPARES, inBuildHtml, inBuildLine } from './tested-view.js';

const moment = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const UNREADABLE = '<p class="notice">The report lists this in a form the board can’t read, so it does not know.</p>';
const fold = (folds, id) => `data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}`;

/** First the bugs the tester is sure of, then the other bugs, improvements and questions. */
const rank = (f) => {
  const at = Object.keys(TEST_KINDS).indexOf(f.kind);
  if (at < 0) return 9;
  return f.kind === 'bug' && f.sure ? -1 : at;
};

function kindHtml(f) {
  const name = Object.hasOwn(TEST_KINDS, f.kind) ? TEST_KINDS[f.kind] : 'Point';
  if (f.kind !== 'bug') return `<span class="tag kind">${esc(name)}</span>`;
  return markHtml('open', f.sure ? `${name}, sure` : `${name}, not sure`);
}

/** A point of the latest report that can still be ticked: not solved and nowhere yet. A sure bug is on Input by itself. */
export const pickable = (f) => Boolean(f.title?.trim()) && Object.hasOwn(TEST_KINDS, f.kind) && !f.resolved && !f.input && f.dropped === undefined && !f.ticket;

/** "Send to Input" under the points of the latest report, off with the reason next to it, and what the last click did. */
function sendHtml(found, pick) {
  const open = (found ?? []).filter(pickable);
  const said = `${pick.notice ? `<p class="notice" id="tests-sent" tabindex="-1">${esc(pick.notice)}</p>` : ''}${pick.error ? `<p class="notice" role="alert">${esc(pick.error)}</p>` : ''}`;
  if (!open.length) return said;
  const ticked = open.some((f) => pick.picked.has(f.title.trim()));
  const why = pick.busy ? 'Sending…' : ticked ? '' : 'Tick a point first.';
  return `<p class="actions send-points"><button type="button" id="tests-send"${why ? ' disabled aria-describedby="tests-send-why"' : ''}>Send to Input</button> <span class="muted" id="tests-send-why">${why}</span></p>${said}`;
}

function findingHtml(f, id, folds, project, pick) {
  const part = (title, html) => (html ? `<h4>${title}</h4>${html}` : '');
  const text = (x) => (x ? `<p>${esc(x)}</p>` : '');
  // In the line that is always in view; a `summary` holds no paragraph.
  const line = (x, more = '') => (x ? `<span class="line${more}">${esc(x)}</span>` : '');
  // A sure bug stands on Input until it is solved or you drop it.
  const gone = f.dropped !== undefined;
  const onInput = !gone && !f.ticket && f.title && (f.input || (f.kind === 'bug' && f.sure && !f.resolved));
  const name = f.title?.trim();
  const tick = pick && pickable(f) && `<input type="checkbox" id="pick-test-${id.replaceAll('/', '-')}" data-test-pick="${esc(name)}" aria-label="Send to Input: ${esc(name)}"${pick.picked.has(name) ? ' checked' : ''}${pick.busy ? ' disabled' : ''}>`;
  const link = f.input && `<p><a href="${esc(href({ project, view: 'feedback', item: f.input }))}">Open it on Input</a></p>`;
  return `<li${tick ? ` class="pickable">${tick}` : '>'}<details class="finding" ${fold(folds, id)}>
    <summary id="${esc(id.replaceAll('/', '-'))}">${kindHtml(f)}${onInput ? ' <span class="tag">On Input</span>' : ''}${gone ? ' <span class="tag">Dropped</span>' : ''}${f.ticket ? ` <span class="tag">Ticket #${f.ticket.number}</span>` : ''} <span>${esc(f.title ?? 'A point without a title')}</span>${f.resolved ? ' <span class="tag">Resolved</span>' : ''}${line(f.plain)}${line(f.why, ' muted')}${line(f.dropped && `Dropped: ${f.dropped}`, ' muted')}</summary>
    ${link || ''}${f.ticket?.url ? `<p><a href="${esc(f.ticket.url)}" target="_blank" rel="noopener noreferrer">Open ticket #${f.ticket.number} on GitHub</a></p>` : ''}
    ${part('Steps', f.steps.length ? `<ol>${f.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '')}
    ${part('Should have happened', text(f.expected))}${part('Happened', text(f.seen))}${part('Source', text(f.source))}
    ${f.width ? `<p class="muted">${f.width} wide</p>` : ''}
    ${part('Proof', `${f.error ? `<pre><code>${esc(f.error)}</code></pre>` : ''}${text(f.test)}${f.shot ? `<p><img class="shot" src="${esc(f.shot)}" alt="Screenshot: ${esc(f.title ?? 'of this point')}" loading="lazy"></p>` : ''}${f.shotUnshown ? '<p class="muted">There is a screenshot of a kind the board doesn’t show.</p>' : ''}`.trim())}
  </details></li>`;
}

/** What was tested: the plan of an epic, with a link to it on Home, or the words of who asked. */
function subjectHtml(d, r) {
  if (r.brief) {
    const brief = (d.briefs ?? []).find((b) => b.slug === r.brief);
    return `<span class="lbl">Epic</span> ${brief ? `<a href="${esc(href({ project: d.id, view: 'home', item: `brief-${brief.slug}` }))}">${esc(brief.name)}</a>` : esc(r.brief)}`;
  }
  return r.asked ? `<span class="lbl">Asked:</span> “${esc(r.asked)}”` : '';
}

/** The counts of the latest report in one row. A list that cannot be read is a question mark, not zero. */
function countsHtml(r) {
  const of = (test) => r.findings?.filter(test).length ?? '?';
  const sure = of((f) => f.kind === 'bug' && f.sure);
  const tile = (n, words, cls = '') => `<li${cls ? ` class="${cls}"` : ''}><b>${n}</b><span class="muted">${n === 1 ? words.replace(/s$/, '') : words}</span></li>`;
  const unknown = (n, cls = '') => (n === '?' ? 'unknown' : cls);
  const counts = [
    [r.checked?.length ?? '?', 'worked'],
    [sure, 'sure bugs', sure ? 'hot' : ''],
    [of((f) => f.kind === 'bug' && !f.sure), 'other bugs'],
    [of((f) => f.kind === 'improvement'), 'improvements'],
    [of((f) => f.kind === 'question'), 'questions'],
  ];
  return `<ul class="facts counts">${counts.map(([n, words, cls]) => tile(n, words, unknown(n, cls))).join('')}<li class="unknown"><b>Not tested</b><span class="muted">${r.note ? 'in words below' : 'not said'}</span></li></ul>`;
}

/** Your own steps stay with the build on Releases: Tests only links there. */
const yourSteps = (d, r) => {
  const envs = (r.builds ?? []).filter((b) => b.state === 'in');
  return envs.length && hasReleases(d) ? `<p class="muted">Your own steps are with the build on <a href="${esc(href({ project: d.id, view: 'releases' }))}">Releases</a>.</p>` : '';
};

/** One report: first what did not work, then what did, then what was not tested. `head`: the latest, with its counts and builds. */
function reportHtml(d, r, folds, head = null) {
  const commit = r.commit && (d.repo ? `<a href="${esc(`https://github.com/${d.repo}/commit/${r.commit}`)}" target="_blank" rel="noopener"><code>${esc(r.commit.slice(0, 7))}</code></a>` : `<code>${esc(r.commit.slice(0, 7))}</code>`);
  const facts = [esc(moment(r.at)), commit && `commit ${commit}`, esc((/claude-[a-z]+-\d/.test(r.model) ? modelName(r.model) : r.model) ?? ''), esc(r.browser ?? '')].filter(Boolean).join(' · ');
  const subject = subjectHtml(d, r);
  const found = r.findings && [...r.findings].sort((a, b) => rank(a) - rank(b));
  const runs = r.runs?.map((x) => `<li><code>${esc(x.command ?? 'a command')}</code> ${x.passed ?? '?'} passed, ${x.failed ? `<strong>${x.failed} failed</strong>` : `${x.failed ?? '?'} failed`}</li>`).join('');
  const ran = !r.runs ? UNREADABLE : runs ? `<ul class="plain runs">${runs}</ul>` : '<p class="muted">No command was run.</p>';
  const failed = !found ? UNREADABLE : found.length ? `<ul class="plain finds">${found.map((f, i) => findingHtml(f, `tests/${r.n}/${i}`, folds, d.id, head?.pick)).join('')}</ul>` : '<p class="muted">No points.</p>';
  const worked = !r.checked ? UNREADABLE : r.checked.length ? `<ul>${r.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '<p class="muted">Nothing is listed.</p>';
  const amount = (all) => (all ? ` <span class="count">${all.length}</span>` : '');
  return `<p class="muted">${facts}</p>${subject ? `<p>${subject}</p>` : ''}${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
    ${ran}${head ? `${inBuildHtml(d, r, head)}${countsHtml(r)}` : ''}
    <h3>What didn’t${amount(found)}</h3>
    ${failed}${head?.pick ? sendHtml(found, head.pick) : ''}
    <h3>What worked${amount(r.checked)}</h3>
    ${head ? yourSteps(d, r) : ''}${worked}
    <h3>Not tested</h3><p>${esc(r.note ?? 'The report does not say.')}</p>`;
}

function latestHtml(d, tests, ui) {
  const [latest] = tests.reports;
  const unread = tests.unread ? `<p class="notice">${latest ? 'A test report could not be read, so this may not be the latest one.' : 'The board could not read the test reports, so it does not know whether this was tested.'}</p>` : '';
  const body = latest ? `<p id="report-${latest.n}" tabindex="-1"><strong>Tested ${esc(ui.ago(latest.at))}</strong></p>${reportHtml(d, latest, ui.folds, ui)}` : tests.unread ? '' : `<p>Not tested yet.</p><p class="muted">The tester walks through the screens when every ticket of an epic is merged, or when you ask the lead.${hasReleases(d) ? ' On Releases a build then says “No test report”.' : ''}</p>`;
  return `<section class="sect latest"><header><h2>What the tester saw</h2></header><div class="report-body">${unread}${body}</div></section>`;
}

function olderHtml(d, reports, folds) {
  if (!reports.length) return '';
  const row = (r) => `<li><details ${fold(folds, `tests/${r.n}`)}><summary id="report-${r.n}"><span class="kind">${esc(day(r.at))}</span><span>${[subjectText(d, r), r.checked && `${many(r.checked.length, 'thing')} worked`, r.findings ? (r.findings.length ? many(r.findings.length, 'point') : 'no points') : 'points not readable', inBuildLine(r)].filter(Boolean).join(' · ')}</span><span></span><span class="chev" aria-hidden="true"></span></summary><div class="report-body">${reportHtml(d, r, folds)}</div></details></li>`;
  return `<section class="sect"><header><h2>Older reports <span class="count">${reports.length}</span></h2></header><ol class="hist-rows">${reports.map(row).join('')}</ol></section>`;
}

/** The subject in the line of an older report, without a link: the line itself opens the report. */
const subjectText = (d, r) => {
  if (r.brief) return `<span class="lbl">Epic</span> ${esc((d.briefs ?? []).find((b) => b.slug === r.brief)?.name ?? r.brief)}`;
  return r.asked ? `<span class="lbl">Asked:</span> “${esc(r.asked)}”` : '';
};

/** `None.` under `## Screens`: the tester only runs the tests. */
const noScreens = (sections) => sections.some((s) => s.title === 'Screens' && /^None\.(\s|$)/.test(s.text));

/** docs/testing.md, or one sentence about why there is nothing to show. */
function docHtml(d, tests, folds) {
  const say = (text, role = '') => `<p class="${role ? 'notice' : 'muted'}"${role ? ` role="${role}"` : ''}>${text}</p>`;
  if (!tests.repo) return say('This project has no repository yet.');
  if (tests.error) return say(`The board could not read docs/testing.md, so it does not know whether there is one. ${esc(tests.error)}`, 'alert');
  if (tests.there === false) return say('There is no docs/testing.md yet. It tells the tester how to start the project; the lead writes it with you.');
  if (!tests.doc) return say('The board has not read docs/testing.md yet.');
  const head = `<header><h2>How ${esc(d.name)} is tested</h2><span class="muted"><strong>${esc(tests.doc.path)}</strong>, the file the tester reads${tests.doc.url ? ` · <a href="${esc(tests.doc.url)}" target="_blank" rel="noopener">Open the whole file</a>` : ''}</span></header>`;
  if (tests.doc.text == null) return `<section class="doc-short">${head}<p class="muted">This document is too large, or is not text, to show here.</p></section>`;
  const { first, sections } = partsOfDoc(tests.doc.text);
  const md = (text) => markdown(text, d.repo, { levels: true, base: tests.doc.url });
  const parts = sections.map((s) => `<details class="more rest" ${fold(folds, `tests/doc/${s.title}`)}><summary>${esc(s.title)}</summary><div class="md">${md(s.text)}</div></details>`).join('');
  return `${noScreens(sections) ? say('This project has no screens: the tester only runs the tests.') : ''}<section class="doc-short">${head}${first ? `<div class="md short">${md(first)}</div>` : ''}${parts}</section>`;
}

/** For a project without the screen Releases: one line about why it isn't there (AB-357). */
function noReleasesHtml(d) {
  if (hasReleases(d)) return '';
  const doc = d.releases?.doc;
  const text = doc
    ? `This project rolls nothing out, so there is no screen Releases.${doc.url ? ` <a href="${esc(doc.url)}" target="_blank" rel="noopener">Open <code>${esc(doc.path)}</code></a>` : ''}`
    : 'The board doesn’t know how this project is released. Ask the lead for <code>docs/releases.md</code>: then you see here which build holds which tickets.';
  return `<p class="muted no-releases">${text}</p>`;
}

export function testsHtml(d, ui) {
  const tests = d.tests;
  return `<div class="pg tests">${screenHeadHtml('tests', d)}${extraReviewHtml(d, d.extraReview, ui)}${latestHtml(d, tests, ui)}${noReleasesHtml(d)}${olderHtml(d, tests.reports.slice(1), ui.folds)}${docHtml(d, tests, ui.folds)}</div>`;
}
