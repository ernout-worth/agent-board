// The tab Home: what a project is, what waits for you, and how far each part is. A new project gets its brief here.
import { firstParagraph, questions, readBrief, storyOf } from './brief.js';
import { briefHtml, briefTag, filesHtml, storyHtml, tilesHtml } from './brief-view.js';
import { $, ago, foldsOf, href, ic, link, openFindings, refTo, sayHtml, state } from './shared.js';
import { openSetup } from './setup.js';
import { waitingBriefHtml, waitingChatHtml, waitingHeadHtml, waitingOf, waitingReviewHtml } from './decision.js';
import { askBrief, askFix, askMerge } from './ticket.js';
import { esc, markdown } from './markdown.js';
import { planSecurityHtml } from './report-view.js';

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
    if (i.state === 'CLOSED' || card?.column === 'done') return 'done';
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

/** A running project: what it is, what waits for you, and how far each part is. Where each ticket is, is on the Board. */
function runningHtml(d, r, intro) {
  const toCard = (c, note) => `<li><a href="${esc(href({ project: r.project, view: 'board', item: c.id }))}">${c.key ? `<span class="key">${esc(c.key)}</span> ` : ''}${esc(c.name)}</a>${note ? `<span class="muted">${esc(note)}</span>` : ''}</li>`;
  const toBoard = (n) => (n > 0 ? `<p class="muted">and ${n} more on the <a href="${esc(href({ project: r.project, view: 'board' }))}">board</a></p>` : '');
  const panelOf = (c) => href({ project: r.project, view: 'board', item: c.id });
  const row = (c, note) => (c.column === 'review' && c.report && c.pr ? waitingReviewHtml(c, panelOf(c)) : c.column === 'brief' && briefOf(c) ? waitingBriefHtml(c, briefOf(c), panelOf(c)) : toCard(c, note(c)));
  const list = (cards, note, max) => `<ul class="rows">${cards.slice(0, max).map((c) => row(c, note)).join('')}</ul>${toBoard(cards.length - max)}`;
  // What waits for the user: chats, tickets and briefs in one list. Chats are not on the board, so a cut-off chat has no link there.
  const waitList = (items, note, max) => {
    const shown = items.slice(0, max);
    const rest = items.slice(max);
    const more = rest.some((x) => x.chat) ? `<p class="muted">and ${rest.length} more</p>` : toBoard(rest.length);
    return `<ul class="rows">${shown.map((x) => (x.chat ? waitingChatHtml(x.chat, ago(x.chat.lastActivityAt)) : row(x.card, note))).join('')}</ul>${more}`;
  };
  const briefOf = (c) => d.briefs.find((b) => `brief-${b.slug}` === c.id);
  const on = (...ids) => d.cards.filter((c) => ids.includes(c.column));
  const holds = (c) => c.unblocks.filter((u) => d.cards.some((x) => x.id === u.id && x.column !== 'done')).length;

  const waiting = waitingOf(d);
  const waitNote = (c) => {
    if (c.column === 'brief') return c.brief?.status === 'approved' ? 'approved brief, no tickets yet' : 'brief, needs your approval';
    const n = openFindings(c).length;
    return `review is in, ${n ? `${n} finding${n > 1 ? 's' : ''}` : 'no findings'}`;
  };
  const busy = on('building', 'prereview').sort((a, b) => (b.sessions[0]?.lastActivityAt ?? 0) - (a.sessions[0]?.lastActivityAt ?? 0));
  const busyNote = (c) => (c.column === 'prereview' ? 'needs a pre-review' : c.sessions[0] ? `agent last active ${ago(c.sessions[0].lastActivityAt)}` : 'building');
  const free = on('ready').filter((c) => !c.waitsOn.length).sort((a, b) => holds(b) - holds(a));
  const says = sayHtml(`/team ${refTo(d)}`);
  return `<div class="fits"><div class="tiles">
    <section class="t tone why"><h2>What it is</h2>${intro ? `<div class="md lead${intro.length > 260 ? ' long' : ''}">${markdown(intro, d.repo, { base: d.readme?.url })}</div>` : '<p class="none">Nothing says yet what this project is. Ask the lead to write a README: every agent reads it first.</p>'}</section>
    <section class="t tone you ${waiting.length ? 'ask' : 'goal'}">${waitingHeadHtml(waiting.length, ic('check'))}${waiting.length ? waitList(waiting, waitNote, 4) : ''}<p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off. Want something else? Type it behind the code.</p>${says}</section>
    ${partsHtml(d, r)}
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
    ...d.plans.map((p) => fold(`plan-${p.slug}`, `Plan: ${esc(d.briefs.find((b) => b.slug === p.slug)?.name ?? p.slug)} <span class="muted">${p.tickets} ticket${p.tickets === 1 ? '' : 's'}</span>`, `<div class="md page">${markdown(p.body, d.repo, { levels: true })}</div>${planSecurityHtml(p, d)}`, starting)),
    d.readme ? fold('readme', 'The whole README', `<div class="md page">${markdown(d.readme.body.replace(/^\s*#\s+.+\r?\n/, ''), d.repo, { base: d.readme.url, levels: true })}</div><p class="muted">From ${link(d.readme.url, d.readme.path)} on GitHub.</p>`) : '',
  ].join('');
  const story = parts?.story || storyOf(d.readme?.body);
  const where = d.repo ? link(`https://github.com/${d.repo}`, d.repo) : 'No repository yet';
  const status = starting && main ? `. Brief ${briefTag(main)} updated ${esc(ago(main.updatedAt))}` : '';
  return `<div class="home"><header class="home-head"><div><h1>${esc(d.name)}</h1><p class="muted">${where}${status}</p>${starting && d.id !== 'demo' ? pickupHtml(d) : ''}</div>${starting ? stageHtml(d, main, parts ?? {}) : ''}</header>
    ${starting ? (main ? tilesHtml(d, main, parts) : '') : runningHtml(d, r, firstParagraph(d.readme?.body) || parts?.why)}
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
    location.hash = href({ project: state.data.id, view: 'board', item: target.id });
  }
  if (e.target.closest('[data-connect]')) openSetup({ connect: { id: state.data.id, name: state.data.name } });
});
