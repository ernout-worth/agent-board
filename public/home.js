// The tab Home: what waits for you, how far each epic is and who has the turn. A new project gets its brief here.
import { questions, readBrief, storyOf } from './brief.js';
import { answerParams, briefHtml, briefTag, filesHtml, refusedChoicesHtml, storyHtml, tilesHtml } from './brief-view.js';
import { $, ago, foldsOf, hooks, href, ic, link, priorityUi, refTo, route, sayHtml, state } from './shared.js';
import { nowRowHtml } from './brief-now.js';
import { openSetup } from './setup.js';
import { bringIntoView } from './place.js';
import { answeredChoices, laterOf, unreadOf, waitingHeadHtml, waitingOf } from './decision.js';
import { choiceRowHtml, laterHtml, waitListHtml, waitRowHtml } from './waiting.js';
import { askBrief, askFix, askMerge } from './ticket.js';
import { esc, markdown } from './markdown.js';
import { aboutLineHtml, blocksHtml } from './home-blocks.js';
import { flowHtml } from './flow.js';
import { prototypeLineHtml } from './prototype.js';
import { latestHtml, stuckReleaseHtml } from './releases.js';
import { setupHtml } from './setup-view.js';
import { planLookbackHtml, planSecurityHtml } from './report-view.js';

/** One line for every project: the lead looks up where it stands. */
const pickupHtml = (d) => `<div class="pickup"><p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off.</p>${sayHtml(`/team ${refTo(d)}`)}</div>`;

/** Where a new project is, and the one thing to do now. */
function stageHtml(d, main, parts) {
  const at = d.steps.find((s) => s.current);
  let next = at.text;
  if (at.id === 'brief') {
    const open = parts.open ? (questions(parts.open)?.length ?? 1) : 0;
    if (open) next = `Answer the ${open === 1 ? 'question' : `${open} questions`} under “Still open”, here or in your chat with the lead. After that, read the brief once more and approve it under “Still open”.`;
    else if (parts.why && parts.is && parts.goal) next = 'Read the brief once more and approve it under “Still open”.';
  }
  const dots = d.steps.map((s, i) => `<li class="${s.done ? 'past' : s.current ? 'cur' : ''}"${s.current ? ' aria-current="step"' : ''}><span class="dot">${s.done ? ic('check') : i + 1}</span><span>${esc(s.short)}${s.done ? '<span class="visually-hidden">, done</span>' : ''}</span></li>`);
  return `<div class="stage"><ol class="phase" aria-label="Where the project is">${dots.join('')}</ol><p><strong>Now: ${esc(at.now)}.</strong> ${esc(next)}</p></div>`;
}

function startFoot(d, main, parts) {
  const at = d.steps.find((s) => s.current);
  return `<div class="below">${main ? filesHtml(main, d, parts) : ''}${at.connect ? '<section><p>Is the project on GitHub already?</p><p><button type="button" class="quiet" data-connect>I already have a repository</button></p></section>' : ''}</div>`;
}

/** What a choice needs to be answered on Home: the same buttons, field, draft and focus as a question of a brief. */
const choiceAnswer = (d) => (c) =>
  answerParams(`${d.id}/choices/${c.n}`, `choice-${c.n}-`, () => c.answer ?? null, { says: () => 'The lead gets it.' });

/** The projects whose whole list is open. It lives as long as the page, so a redraw, a merge and an answer leave it open. */
const openedLists = new Set();

/** What Home lists under "Waiting for you": the heading, a refused answer and the rows. The overview counts the same rows. */
const waitingListHtml = (d, waiting, unread) =>
  `${waitingHeadHtml(waiting.length, ic('check'), unread)}${refusedChoicesHtml(d)}${waiting.length ? waitListHtml(d, waiting, { max: 4, answer: choiceAnswer(d), opened: openedLists.has(d.id) }) : ''}${laterHtml(laterOf(d).map((c) => waitRowHtml(d, c)), waiting.length, { fold: 'home/later', open: foldsOf(d)['home/later'] })}`;

/** "Show n more" and "Show fewer". The keyboard goes to the first row that was opened, and stays on the button when the list closes. */
function toggleWaiting(first) {
  const opening = !openedLists.delete(state.data.id);
  if (opening) openedLists.add(state.data.id);
  hooks.render();
  if (opening) return $('view').querySelector('.you .rows')?.children[first]?.querySelector('a, button')?.focus();
  const button = $('waiting-more');
  button?.focus();
  // The redraw has the focus on it already, so focus() alone no longer brings it into view.
  if (button) bringIntoView(button);
}

/** "With the lead" on a project that is still starting: the choices you answered and he has not handled yet. Empty without any. */
function withLeadHtml(d, answered) {
  const rows = answered.map((c) => choiceRowHtml(d, c, { answer: choiceAnswer(d) }));
  return rows.length ? `<section class="t half"><h2>With the lead</h2><ul class="rows">${rows.join('')}</ul></section>` : '';
}

/**
 * The same box for a project that is still starting, only when something waits, could be waiting or was just answered: otherwise the steps say what to do.
 * After an answer the box stays, so the keyboard has its heading to go to.
 */
function startingWaitsHtml(d) {
  const waiting = waitingOf(d);
  const unread = unreadOf(d) != null;
  const answered = answeredChoices(d);
  if (!waiting.length && !laterOf(d).length && !unread && !answered.length && !refusedChoicesHtml(d)) return '';
  const lead = withLeadHtml(d, answered);
  return `<div class="fits"><section class="t tone you ${waiting.length ? 'ask' : unread ? '' : 'goal'}">${waitingListHtml(d, waiting, unread)}</section></div>${lead ? `<div class="fits">${lead}</div>` : ''}`;
}

/** A project that is still starting has no block of epics yet: the line of its prototype stands by itself. */
function startingPrototypeHtml(d) {
  const line = prototypeLineHtml(d);
  return line && `<div class="fits"><section class="t">${line}</section></div>`;
}

/** A running project: what waits for you, how far each epic is, and who has the turn (home-blocks.js). Where each ticket is, is on the Board. */
function runningHtml(d, r) {
  const waiting = waitingOf(d);
  const unread = unreadOf(d) != null;
  const box = `<section class="t tone you ${waiting.length ? 'ask' : unread ? '' : 'goal'}">${waitingListHtml(d, waiting, unread)}<p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off. Want something else? Type it behind the code.</p>${sayHtml(`/team ${refTo(d)}`)}</section>`;
  // The epic with priority is finished: said until you have seen it (AB-209).
  return priorityEndedHtml(d, priorityUi) + blocksHtml(d, r, { waiting: box, answered: answeredChoices(d), answer: choiceAnswer(d), folds: foldsOf(d), priorityUi });
}

/** The epic with priority is finished: said until you have seen it (AB-209), with why "OK" did nothing. */
export function priorityEndedHtml(d, { failed = null } = {}) {
  if (!d.priorityEnded) return '';
  const n = Number(d.priorityEnded.epic);
  const why = failed?.at === `${d.id}/${n}` ? `<span class="notice" role="alert">${esc(failed.why)}</span>` : '';
  return `<p class="filter-line" role="status"><span>${esc(d.priorityEnded.text)}</span><button type="button" class="quiet" id="priority-seen" data-priority-seen="${n}">OK</button>${why}</p>`;
}

// Why a button of "Set up" did nothing, per project and point, until the next click on that row.
const failedSetup = new Map();
// The rows whose click is on its way, as `project/point`.
const busySetup = new Set();
const onItsWay = (project) => new Set([...busySetup].filter((k) => k.startsWith(`${project}/`)).map((k) => k.slice(project.length + 1)));

/** A button of a row in "Set up". The keyboard is put on the row first, so it stays there when the page is drawn again. */
async function clickSetup(button) {
  const { setupDo: does, point } = button.dataset;
  const project = state.data.id;
  const key = `${project}/${point}`;
  if (busySetup.has(key)) return;
  busySetup.add(key);
  // The click was in an open list. It is kept here too: the redraw can come before the page heard that you opened it.
  keepOpen(project, 'home/setup');
  if (button.closest('.setup-off')) keepOpen(project, 'home/setup-off');
  button.closest('li').focus({ preventScroll: true });
  // What went wrong the last time goes: it is not said again next to the new click.
  const { [point]: _old, ...kept } = failedSetup.get(project) ?? {};
  failedSetup.set(project, kept);
  // The row says it: no button is disabled, because that loses the keyboard.
  $('said').textContent = 'Your click is on its way.';
  hooks.render();
  let why;
  try {
    try {
      const res = await fetch(`/api/projects/${project}/setup/${point}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: does }) });
      if (res.ok) {
        $('said').textContent = (await res.json()).message;
        // The row moves under "Not needed": that fold opens, or you would lose it.
        if (does === 'no' || does === 'off') keepOpen(project, 'home/setup-off');
      } else why = await res.text();
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      why = 'The board’s server did not answer. Reload the page to see whether it went through.';
    }
    // Read only now: another row may have been refused while this one was on its way.
    const { [point]: _, ...others } = failedSetup.get(project) ?? {};
    failedSetup.set(project, why ? { ...others, [point]: why } : others);
    await hooks.load();
  } finally {
    busySetup.delete(key);
  }
  // Drawn here: a refusal changes nothing of the project, and a glide to the new page may not have drawn it yet.
  hooks.render();
  const r = route();
  if (r.project !== project || r.view !== 'home' || r.item) return;
  // The row may stand somewhere else now: it is brought into view, unless you went on to something else.
  const row = $(`setup-${point}`);
  if (row && [row, document.body].includes(document.activeElement)) bringIntoView(row);
}

function keepOpen(project, fold) {
  localStorage.setItem(`lanes:${project}`, JSON.stringify({ ...foldsOf({ id: project }), [fold]: true }));
}

export function homeHtml(d, r) {
  const main = d.briefs.find((b) => b.slug === d.id) ?? (d.steps ? d.briefs[0] : null);
  const parts = main && readBrief(main.body);
  const starting = Boolean(d.steps);
  const folds = foldsOf(d);
  // The line of a fold is a place a link can ask for, like "Open the plan" on Team.
  const fold = (id, title, html, open = false) => `<details class="doc" data-fold-id="home/${esc(id)}"${(folds[`home/${id}`] ?? open) ? ' open' : ''}><summary id="${esc(`home-${id}`)}">${title}</summary>${html}</details>`;
  const briefs = d.briefs.filter((b) => !(starting && b === main));
  const planBrief = (p) => d.briefs.find((b) => b.slug === p.slug);
  const draftsFirst = [...briefs].sort((a, b) => (a.status === 'approved') - (b.status === 'approved'));
  const docs = [
    ...draftsFirst.map((b) => fold(`brief-${b.slug}`, `Brief: ${esc(b.name)} ${briefTag(b)} ${nowRowHtml(b, d)}`, briefHtml(b, d), b.status !== 'approved')),
    ...d.plans.map((p) => fold(`plan-${p.slug}`, `Plan: ${esc(planBrief(p)?.name ?? p.slug)} <span class="muted">${p.tickets} ticket${p.tickets === 1 ? '' : 's'}</span>${planBrief(p) ? ` ${nowRowHtml(planBrief(p), d)}` : ''}`, `<div class="md page">${markdown(p.body, d.repo, { levels: true })}</div>${planSecurityHtml(p, d)}${planLookbackHtml(p, d)}`, starting)),
    d.readme ? fold('readme', 'The whole README', `<div class="md page">${markdown(d.readme.body.replace(/^\s*#\s+.+\r?\n/, ''), d.repo, { base: d.readme.url, levels: true })}</div><p class="muted">From ${link(d.readme.url, d.readme.path)} on GitHub.</p>`) : '',
  ].join('');
  const where = d.repo ? link(`https://github.com/${d.repo}`, d.repo) : 'No repository yet';
  const status = starting && main ? `. Brief ${briefTag(main)} updated ${esc(ago(main.updatedAt))}` : '';
  return `<div class="home"><header class="home-head"><div><h1>${esc(d.name)}</h1><p class="muted">${where}${status}</p>${latestHtml(d, d.releases, { ago })}${stuckReleaseHtml(d, d.releases)}${starting && d.id !== 'demo' ? pickupHtml(d) : ''}</div>${starting ? stageHtml(d, main, parts ?? {}) : ''}</header>
    ${starting ? `${startingWaitsHtml(d)}${main ? tilesHtml(d, main, parts) : ''}
    ${startingPrototypeHtml(d)}
    ${storyHtml(d, parts?.story || storyOf(d.readme?.body), d.id !== 'demo')}
    ${startFoot(d, main, parts)}` : runningHtml(d, r)}
    ${docs}${setupHtml(d, folds, failedSetup.get(d.id), onItsWay(d.id))}${flowHtml(d, folds['home/flow'])}${starting ? '' : aboutLineHtml(d)}</div>`;
}

$('view').addEventListener('click', (e) => {
  // The line about what goes worse: the row it goes to is open when you arrive.
  const worse = e.target.closest('[data-home-worse]');
  if (worse) keepOpen(state.data.id, worse.dataset.homeWorse);
  const open = e.target.closest('[data-want]');
  const card = open && state.data.cards.find((c) => c.id === open.dataset.item);
  if (card?.pr && card.report) askFix(card);
  const brief = e.target.closest('[data-want-brief]');
  const briefCard = brief && state.data.cards.find((c) => c.id === brief.dataset.item);
  if (briefCard) askBrief(briefCard);
  const merge = e.target.closest('[data-home-merge]');
  if (merge) {
    const target = state.data.cards.find((c) => c.id === merge.dataset.homeMerge);
    if (!target?.pr || !target.report) return;
    askMerge(target);
    location.hash = href({ project: state.data.id, view: 'home', item: target.id });
  }
  const arrange = e.target.closest('[data-setup-do]');
  if (arrange) clickSetup(arrange);
  const more = e.target.closest('[data-waiting-more]');
  if (more) toggleWaiting(Number(more.dataset.waitingMore));
  if (e.target.closest('[data-connect]')) openSetup({ connect: { id: state.data.id, name: state.data.name } });
});
