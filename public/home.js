// The tab Home: what a project is, what waits for you, and how far each part is. A new project gets its brief here.
import { firstParagraph, questions, readBrief, storyOf } from './brief.js';
import { answerParams, briefHtml, briefTag, filesHtml, refusedChoicesHtml, storyHtml, tilesHtml } from './brief-view.js';
import { $, ago, foldsOf, hooks, href, ic, link, refTo, sayHtml, state } from './shared.js';
import { openSetup } from './setup.js';
import { bringIntoView } from './merged.js';
import { answeredChoices, autoFixText, briefWaitsFor, laterOf, leadsBrief, oneRowEach, securityWaitOf, unreadOf, waitingHeadHtml, waitingOf, withRoleText } from './decision.js';
import { cardRowHtml, choiceRowHtml, laterHtml, toBoardHtml, waitListHtml, waitRowHtml } from './waiting.js';
import { askBrief, askFix, askMerge } from './ticket.js';
import { esc, markdown } from './markdown.js';
import { latestHtml } from './releases.js';
import { planLookbackHtml, planSecurityHtml, plural, reviewsHtml } from './report-view.js';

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

/* One row of blocks per part of the project (an epic): what is finished, what is being made, what comes later. */
function partsHtml(d, r) {
  const stateOf = (i) => {
    const card = i.number != null && d.cards.find((c) => c.number === i.number);
    if (card ? card.column === 'done' : i.state === 'CLOSED') return 'done';
    return card && ['building', 'prereview', 'review'].includes(card.column) ? 'busy' : 'todo';
  };
  const epics = d.epics
    .map((e) => {
      const all = [...new Map(e.groups.flatMap((g) => g.items).map((i) => [i.ref ?? i.number, i])).values()];
      // An epic that mostly lists other epics is a map, not a part.
      const own = all.filter((i) => !d.epics.some((x) => x.number === i.number));
      const items = own.length * 2 > all.length ? own : [];
      return { e, items, states: items.map(stateOf) };
    })
    .filter((x) => x.items.length);
  const count = (states, s) => states.filter((x) => x === s).length;
  const order = { done: 0, busy: 1, todo: 2 };
  const row = ({ e, states }) => {
    const [done, busy] = [count(states, 'done'), count(states, 'busy')];
    const blocks = [...states].sort((a, b) => order[a] - order[b]).map((s) => `<i class="b-${s}"></i>`).join('');
    const text = done === states.length ? 'Finished' : `${done} of ${states.length} done${busy ? `, ${busy} being made` : ''}`;
    return `<li><a href="${esc(href({ project: r.project, view: 'stories' }))}"><strong>${esc(e.name)}</strong><span class="purpose">${esc(firstParagraph(e.body).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, ''))}</span><span class="blocks" aria-hidden="true">${blocks}</span><span class="muted">${text}</span></a></li>`;
  };
  const isDone = (x) => count(x.states, 'done') === x.states.length;
  const open = epics.filter((x) => !isDone(x)).sort((a, b) => count(b.states, 'busy') - count(a.states, 'busy'));
  const finished = epics.filter(isDone);
  const loose = d.cards.filter((c) => c.column !== 'brief');
  if (!epics.length) {
    if (!loose.length) return '';
    open.push({ e: { name: 'All tickets', body: '' }, states: loose.map((c) => (c.column === 'done' ? 'done' : c.column === 'ready' ? 'todo' : 'busy')) });
  }
  const fold = 'home/finished';
  return `<section class="t whole"><h2>How far each part is</h2>
    <p class="legend muted"><span><i class="b-done"></i> Done</span><span><i class="b-busy"></i> Being made</span><span><i class="b-todo"></i> Later</span></p>
    ${open.length ? `<ul class="parts">${open.map(row).join('')}</ul>` : '<p>Every part is finished.</p>'}
    ${finished.length ? `<details class="rest" data-fold-id="${fold}"${foldsOf(d)[fold] ? ' open' : ''}><summary>${finished.length} finished ${finished.length === 1 ? 'part' : 'parts'}</summary><ul class="parts">${finished.map(row).join('')}</ul></details>` : ''}</section>`;
}

/** What a choice needs to be answered on Home: the same buttons, field, draft and focus as a question of a brief. */
const choiceAnswer = (d) => (c) =>
  answerParams(`${d.id}/choices/${c.n}`, `choice-${c.n}-`, () => c.answer ?? null, { says: () => 'The lead gets it.' });

/** The projects whose whole list is open. It lives as long as the page, so a redraw, a merge and an answer leave it open. */
const openedLists = new Set();

/** What Home lists under "Waiting for you": the heading, a refused answer and the rows. The overview counts the same rows. */
const waitingListHtml = (d, waiting, unread) =>
  `${waitingHeadHtml(waiting.length, ic('check'), unread)}${refusedChoicesHtml(d)}${waiting.length ? waitListHtml(d, waiting, { max: 4, answer: choiceAnswer(d), opened: openedLists.has(d.id) }) : ''}${laterHtml(laterOf(d).map((c) => waitRowHtml(d, c)), waiting.length, { fold: 'home/later', open: foldsOf(d)['home/later'] })}`;

// The keyboard keeps its place in the lists of Home when the page is drawn again (docs/design/keyboard.md).
const CONTROLS = 'a[href], button';
/** "Waiting for you" changes its heading with what it lists, so it is known by its class. */
const sectionName = (section) => (section.classList.contains('you') ? 'you' : section.querySelector('h2')?.textContent);
/** A section can hold a second list under a closed line, which is known by the class of that line. */
const foldOf = (list) => list.closest('details')?.className ?? '';
/** What a row is about: its choice, the name of its part, or else where its first link goes. */
const rowName = (li) => li.querySelector('.qa[data-to]')?.dataset.to ?? li.querySelector(':scope > a > strong')?.textContent ?? li.querySelector('a[href]')?.getAttribute('href');
/** A control within its row: the buttons of a row go where its name goes, so their look tells them apart. */
const controlName = (el) => el.id || [el.tagName, el.getAttribute('href'), el.className, el.getAttribute('data-answer-choice')].join(' ');

function focusOn(el) {
  if (!el) return;
  if (!el.matches(CONTROLS)) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}
/** A choice gets the keyboard on its row and not on a control in it, so a second Enter answers nothing. */
const focusRow = (li) => focusOn((li.classList.contains('choice') ? null : li.querySelector('a[href]')) ?? li);

/**
 * Call it before Home is drawn again, and what it gives back after. A row that is gone leaves its place to the row that took it,
 * and without one the keyboard goes to the heading of the list. A field you type in is not its business (app.js keeps the caret).
 */
export function keepPlace(view) {
  const active = document.activeElement;
  const section = active && view.querySelector('.home')?.contains(active) ? active.closest('section.t') : null;
  const li = section && active.closest('.rows > li, .parts > li');
  const more = active?.id === 'waiting-more';
  if (!section || active.tagName === 'TEXTAREA' || !(li || more || active.matches('h2'))) return () => {};
  const name = sectionName(section);
  const fold = li ? foldOf(li.parentElement) : '';
  const at = li ? [...li.parentElement.children].indexOf(li) : -1;
  const row = li && rowName(li);
  const control = li && active !== li ? controlName(active) : null;
  return () => {
    const now = [...view.querySelectorAll('section.t')].find((s) => sectionName(s) === name);
    const headingEl = () => (now ?? view.querySelector('section.you'))?.querySelector('h2');
    // A heading the keyboard moves to can be far up in a long list, so it is brought into view. One it was on already stays put: a redraw never moves the page.
    const heading = () => {
      const to = headingEl();
      focusOn(to);
      if (to) bringIntoView(to);
    };
    if (more) return view.querySelector('#waiting-more') ? focusOn(view.querySelector('#waiting-more')) : heading();
    if (!li) return focusOn(headingEl());
    const list = now && [...now.querySelectorAll('ul.rows, ul.parts')].find((l) => foldOf(l) === fold);
    const rows = [...(list?.children ?? [])];
    const same = rows.find((r) => rowName(r) === row);
    if (!same) return rows[at] ? focusRow(rows[at]) : heading();
    if (control === null) return focusOn(same);
    const again = [...same.querySelectorAll(CONTROLS)].find((el) => controlName(el) === control);
    if (again && !again.disabled) return focusOn(again);
    // An answer that is being sent locks its buttons. brief-view.js says where the keyboard goes after that.
    if (!again?.closest('.qa')) focusRow(same);
  };
}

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

/** "With the lead": the choices you answered and he has not handled yet, then `more` rows. Empty without any. */
function withLeadHtml(d, answered, more = []) {
  const rows = [...answered.map((c) => choiceRowHtml(d, c, { answer: choiceAnswer(d) })), ...more];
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

/** A running project: what it is, what waits for you, and how far each part is. Where each ticket is, is on the Board. */
function runningHtml(d, r, intro) {
  const toCard = (c, note) => cardRowHtml(r.project, c, note);
  const list = (cards, note, max) => `<ul class="rows">${cards.slice(0, max).map((c) => toCard(c, note(c))).join('')}</ul>${toBoardHtml(r.project, cards.length - max)}`;
  const on = (...ids) => d.cards.filter((c) => ids.includes(c.column));
  const holds = (c) => c.holdsUp ?? 0;

  const waiting = waitingOf(d);
  const unread = unreadOf(d) != null;
  // A brief that waits for the team (approved, being drawn or planned, or its answers are being worked in), so it is not under "Waiting for you", but it stays on Home.
  const withLead = on('brief').filter((c) => leadsBrief(d, c));
  const answered = answeredChoices(d);
  // What asks for you already stands under "Waiting for you".
  const busy = oneRowEach(on('building', 'prereview').filter((c) => !c.noLead).sort((a, b) => (b.sessions[0]?.lastActivityAt ?? 0) - (a.sessions[0]?.lastActivityAt ?? 0)));
  const busyNote = (c) => (c.goesBack ? 'goes back to the coder' : c.autoFix ? autoFixText(c) : c.column === 'prereview' ? securityWaitOf(c)?.replace(/^./, (x) => x.toLowerCase()) ?? 'needs a pre-review' : c.sessions[0] ? `agent last active ${ago(c.sessions[0].lastActivityAt)}` : 'building');
  const free = on('ready').filter((c) => !c.waitsOn.length).sort((a, b) => holds(b) - holds(a));
  const says = sayHtml(`/team ${refTo(d)}`);
  return `<div class="fits"><div class="tiles">
    <section class="t tone why"><h2>What it is</h2>${intro ? `<div class="md lead${intro.length > 260 ? ' long' : ''}">${markdown(intro, d.repo, { base: d.readme?.url })}</div>` : '<p class="none">Nothing says yet what this project is. Ask the lead to write a README: every agent reads it first.</p>'}</section>
    <section class="t tone you ${waiting.length ? 'ask' : unread ? '' : 'goal'}">${waitingListHtml(d, waiting, unread)}<p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off. Want something else? Type it behind the code.</p>${says}</section>
    ${partsHtml(d, r)}
    ${withLeadHtml(d, answered, withLead.map((c) => toCard(c, `brief ${withRoleText(c) ?? briefWaitsFor(leadsBrief(d, c))}`)))}
    ${busy.length ? `<section class="t half"><h2>In progress</h2>${list(busy, busyNote, 3)}</section>` : ''}
    ${free.length ? `<section class="t half"><h2>Good to start next</h2>${list(free, (c) => (holds(c) ? `${holds(c)} other ticket${holds(c) > 1 ? 's wait' : ' waits'} for it` : ''), 3)}</section>` : ''}
  </div></div>`;
}

export function homeHtml(d, r) {
  const main = d.briefs.find((b) => b.slug === d.id) ?? (d.steps ? d.briefs[0] : null);
  const parts = main && readBrief(main.body);
  const starting = Boolean(d.steps);
  const folds = foldsOf(d);
  const fold = (id, title, html, open = false) => `<details class="doc" data-fold-id="home/${esc(id)}"${(folds[`home/${id}`] ?? open) ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
  const briefs = d.briefs.filter((b) => !(starting && b === main));
  const draftsFirst = [...briefs].sort((a, b) => (a.status === 'approved') - (b.status === 'approved'));
  const docs = [
    ...draftsFirst.map((b) => fold(`brief-${b.slug}`, `Brief: ${esc(b.name)} ${briefTag(b)}`, briefHtml(b, d), b.status !== 'approved')),
    ...d.plans.map((p) => fold(`plan-${p.slug}`, `Plan: ${esc(d.briefs.find((b) => b.slug === p.slug)?.name ?? p.slug)} <span class="muted">${p.tickets} ticket${p.tickets === 1 ? '' : 's'}</span>`, `<div class="md page">${markdown(p.body, d.repo, { levels: true })}</div>${planSecurityHtml(p, d)}${planLookbackHtml(p, d)}`, starting)),
    starting ? '' : fold('reviews', `Reviews <span class="muted">${d.reviewStats?.prs.length ? plural(d.reviewStats.prs.length, 'pull request') : 'none yet'}</span>`, reviewsHtml(d), Boolean(d.reviewStats?.prs.length)),
    d.readme ? fold('readme', 'The whole README', `<div class="md page">${markdown(d.readme.body.replace(/^\s*#\s+.+\r?\n/, ''), d.repo, { base: d.readme.url, levels: true })}</div><p class="muted">From ${link(d.readme.url, d.readme.path)} on GitHub.</p>`) : '',
  ].join('');
  const story = parts?.story || storyOf(d.readme?.body);
  const where = d.repo ? link(`https://github.com/${d.repo}`, d.repo) : 'No repository yet';
  const status = starting && main ? `. Brief ${briefTag(main)} updated ${esc(ago(main.updatedAt))}` : '';
  return `<div class="home"><header class="home-head"><div><h1>${esc(d.name)}</h1><p class="muted">${where}${status}</p>${latestHtml(d, d.releases, { ago })}${starting && d.id !== 'demo' ? pickupHtml(d) : ''}</div>${starting ? stageHtml(d, main, parts ?? {}) : ''}</header>
    ${starting ? `${startingWaitsHtml(d)}${main ? tilesHtml(d, main, parts) : ''}` : runningHtml(d, r, firstParagraph(d.readme?.body) || parts?.why)}
    ${storyHtml(d, story, d.id !== 'demo')}
    ${starting ? startFoot(d, main, parts) : ''}${docs}</div>`;
}

$('view').addEventListener('click', (e) => {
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
  const more = e.target.closest('[data-waiting-more]');
  if (more) toggleWaiting(Number(more.dataset.waitingMore));
  if (e.target.closest('[data-connect]')) openSetup({ connect: { id: state.data.id, name: state.data.name } });
});
