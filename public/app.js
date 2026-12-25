import { firstParagraph, points, questions, readBrief, storyOf, things } from './brief.js';
import { diagramHtml, kindOf } from './diagrams.js';
import { docsHtml } from './docs.js';
import { feedbackHtml } from './feedback.js';
import { questionsHtml, strayHtml } from './questions.js';
import { esc, markdown, safeUrl } from './markdown.js';
import { specsHtml } from './specs.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 15_000;
// While a brief is being worked out, Home follows every decision.
const FOLLOW_MS = 3000;
const VIEWS = [
  ['home', 'Home'],
  ['specs', 'Specs'],
  ['board', 'Board'],
  ['stories', 'Stories'],
  ['designs', 'Designs'],
];
/** The tabs of the project on screen: after Specs come the ones for its documents, if it has any. */
const viewsOf = (project) => {
  const docs = state.data && state.data.id === project ? (state.data.docs ?? []) : [];
  const feedback = state.data && state.data.id === project && state.data.feedback ? [['feedback', 'Feedback']] : [];
  return [...VIEWS.slice(0, 2), ...docs.map((t) => [t.id, t.name]), VIEWS[2], ...feedback, ...VIEWS.slice(3)];
};

const state = { projects: [], data: null, seen: '', failed: null };

/* ---------- address: #/project/view/item ---------- */
function route() {
  const [rawProject, view, item] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const project = state.projects.find((p) => p.id === rawProject)?.id ?? state.projects[0]?.id;
  return {
    project,
    view: viewsOf(project).some(([v]) => v === view) ? view : 'home',
    item: item || null,
  };
}
const href = (r) => `#/${[r.project, r.view, r.item].filter(Boolean).map(encodeURIComponent).join('/')}`;

/* ---------- small pieces ---------- */
const link = (url, text, cls = '') =>
  safeUrl(url) ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);

function ago(time) {
  const t = typeof time === 'number' ? time : Date.parse(time);
  if (!t) return 'unknown';
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
  const days = Math.round(min / 1440);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}
const modelName = (m) => {
  const x = /claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(m ?? '');
  return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ''}` : 'Unknown model';
};
const CHECKS = { pass: 'Checks pass', fail: 'Checks fail', running: 'Checks running', none: 'No checks' };
const checksTag = (s) => `<span class="tag checks-${s}">${CHECKS[s]}</span>`;
const conflictTag = (pr) => (pr.state === 'OPEN' && pr.mergeable === 'CONFLICTING' ? `<span class="tag checks-fail">Conflicts with ${esc(pr.baseRefName)}</span>` : '');
const openFindings = (card) => (card.report?.findings ?? []).filter((x) => x.status !== 'resolved');

const refOf = (card) => card.key ?? (card.number ? `#${card.number}` : card.pr ? `PR #${card.pr.number}` : 'Brief');

/* ---------- board ---------- */
function cardHtml(card, r) {
  const agent = card.sessions[0];
  const findings = openFindings(card).length;
  const bits = [];
  if (card.brief) bits.push(card.brief.status === 'approved' ? '<span class="tag state-done">Approved</span>' : '<span class="tag waits">Draft, waiting for you</span>');
  if (card.column === 'prereview' && card.reviewers[0] && !card.reviewers[0].isArchived) bits.push('<span class="tag">Reviewer started</span>');
  if (card.waitsOn.length) bits.push(`<span class="tag waits">Waits on ${esc(card.waitsOn.map((d) => d.key ?? d.ref).join(', '))}</span>`);
  if (card.fix && card.column === 'building') bits.push(`<span class="tag waits">${card.fix.status === 'sent' ? 'Fix sent to the agent' : 'Fix asked for'}</span>`);
  if (card.leftOpen) bits.push('<span class="tag waits">PR merged, issue still open</span>');
  if (card.dropped) bits.push('<span class="tag">Not planned</span>');
  const quiet = agent && card.column === 'building' ? Date.now() - agent.lastActivityAt : 0;
  if (quiet > 86_400_000) bits.push(`<span class="tag waits">Agent last active ${esc(ago(agent.lastActivityAt))}</span>`);
  if (card.pr && card.column !== 'done') bits.push(checksTag(card.pr.checksState), conflictTag(card.pr));
  if (card.reportCurrent && card.column === 'review') bits.push(`<span class="tag report">${findings ? `${findings} finding${findings > 1 ? 's' : ''}` : 'No findings'}</span>`);
  return `<li style="view-transition-name:card-${esc(card.id)}">
    <a class="card${card.waitsOn.length ? ' is-waiting' : ''}" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(refOf(card))}</span>
      <span class="name">${esc(card.name)}</span>
      ${bits.length ? `<span class="tags">${bits.join('')}</span>` : ''}
      <span class="foot"><span>${agent ? esc(modelName(agent.model)) : card.column === 'ready' || card.column === 'brief' ? '' : 'No own session'}</span><span>${esc(ago(card.movedAt))}</span></span>
    </a></li>`;
}

/* The chosen epic is remembered per project, in this browser. */
const chosenEpic = (d) => {
  const n = Number(localStorage.getItem(`epic:${d.id}`));
  return d.epics.find((e) => e.number === n) ?? null;
};
const storiesOf = (e) => new Set(e.groups.flatMap((g) => g.items).map((i) => i.number).filter((n) => n != null));

function filterHtml(d) {
  // An epic that only holds other epics has no cards to show.
  const useful = d.epics.filter((e) => e.state !== 'CLOSED' && d.cards.some((c) => c.number != null && storiesOf(e).has(c.number)));
  if (useful.length < 2) return '';
  const now = chosenEpic(d)?.number;
  return `<p class="filter"><label>Show <select id="epic"><option value="">all tickets</option>${useful
    .map((e) => `<option value="${e.number}"${e.number === now ? ' selected' : ''}>${esc(e.name)}</option>`)
    .join('')}</select></label></p>`;
}

/* What you open and close is remembered per project, in this browser: { "lane id": true | false }. */
const foldsOf = (d) => {
  try {
    return JSON.parse(localStorage.getItem(`lanes:${d.id}`)) ?? {};
  } catch {
    return {};
  }
};

/** One lane per epic. Lanes with work under way come first, finished ones last. */
function lanesOf(d) {
  const rank = (cards) => (cards.some((c) => !['ready', 'done'].includes(c.column)) ? 0 : cards.some((c) => c.column === 'ready') ? 1 : 2);
  return [...d.epics, null]
    .map((epic, i) => {
      const cards = d.cards.filter((c) => c.epic === (epic?.number ?? null));
      return { id: String(epic?.number ?? 'none'), epic, cards, rank: rank(cards), order: i };
    })
    .filter((l) => l.cards.length)
    .sort((a, b) => a.rank - b.rank || a.order - b.order);
}

const DONE_SHOWN = 3;
function cellHtml(c, cards, r, folds, laneId) {
  const list = (some) => `<ul class="cards">${some.map((x) => cardHtml(x, r)).join('')}</ul>`;
  let body = '';
  if (cards.length) {
    // Finished tickets would make a lane very tall, so only the latest ones show at first.
    const cut = c.id === 'done' && cards.length > DONE_SHOWN + 1 ? DONE_SHOWN : cards.length;
    const id = `${laneId}/more`;
    body = list(cards.slice(0, cut));
    if (cut < cards.length) body += `<details class="more" data-fold-id="${esc(id)}"${folds[id] ? ' open' : ''}><summary>${cards.length - cut} more</summary>${list(cards.slice(cut))}</details>`;
  }
  return `<section class="cell${cards.length ? '' : ' is-empty'}" aria-label="${esc(c.title)}" data-title="${esc(c.title)}">${body}</section>`;
}

function boardHtml(d, r) {
  const filter = filterHtml(d);
  const chosen = filter ? chosenEpic(d) : null;
  const only = chosen && storiesOf(chosen);
  const lanes = only ? [{ id: String(chosen.number), epic: chosen, cards: d.cards.filter((c) => only.has(c.number)), rank: 0 }] : lanesOf(d);
  const shown = lanes.flatMap((l) => l.cards);
  const count = (cards, c) => cards.filter((x) => x.column === c.id).length;
  const widths = d.columns.map((c) => `minmax(0,${count(shown, c) ? 1 : 0.6}fr)`).join(' ');
  const folds = foldsOf(d);
  const someWork = lanes.some((l) => l.rank < 2);
  const heads = d.columns
    .map((c) => `<div class="col-head head-${c.id}"><h2>${esc(c.title)} <span class="count">${count(shown, c)}</span></h2><p class="hint">${esc(c.hint)}</p></div>`)
    .join('');
  const rows = lanes.map((l) => {
    const title = l.epic ? `${l.epic.key ? `${l.epic.key} · ` : ''}${l.epic.name}` : 'Not in an epic';
    const open = only ? true : (folds[l.id] ?? (l.rank < 2 || !someWork));
    const totals = d.columns.filter((c) => count(l.cards, c)).map((c) => `<span class="${c.id === 'review' ? 'tag waits' : ''}">${count(l.cards, c)} ${esc(c.title.toLowerCase())}</span>`);
    return `<details class="lane"${only ? '' : ` data-fold-id="${esc(l.id)}"`}${open ? ' open' : ''}>
      <summary><h3>${esc(title)}</h3><span class="totals">${totals.join('')}</span></summary>
      <div class="row">${d.columns.map((c) => cellHtml(c, l.cards.filter((x) => x.column === c.id), r, folds, l.id)).join('')}</div></details>`;
  });
  const tools = lanes.length > 1 ? '<p class="fold"><button type="button" class="quiet" data-fold="collapse">Collapse all</button><button type="button" class="quiet" data-fold="expand">Expand all</button></p>' : '';
  return `<div class="tools">${filter}${tools}</div><div class="board" style="--cols:${widths}"><div class="heads">${heads}</div>${rows.join('')}</div>`;
}

/* ---------- briefs ---------- */
const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  cross: '<path d="m7 7 10 10M17 7 7 17"/>',
  ring: '<circle cx="12" cy="12" r="7.5"/>',
  flag: '<path d="M6 21V4M6 5h11l-2.5 3.5L17 12H6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',
  ask: '<path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5"/><path d="M12 17.6v.1"/>',
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
};
const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const inlineMd = (text, d) => markdown(text, d.repo).replace(/^<p>|<\/p>$/g, '');

const fileItem = (b, f) => `file/${b.slug}/${f.name}`;
const briefTag = (b) => `<span class="tag ${b.status === 'approved' ? 'state-done' : 'waits'}">${b.status === 'approved' ? 'Approved' : 'Draft'}</span>`;
/** A file that an open question names is not decided yet. */
const isOpenFile = (f, parts) => (parts.open ?? '').toLowerCase().includes(f.name.toLowerCase());
const fileList = (b, d, files) =>
  files.length ? `<ul class="plain lines">${files.map((f) => `<li><a href="${esc(href({ project: d.id, view: 'home', item: fileItem(b, f) }))}">${esc(f.name)}</a> <span class="muted">${esc(kindOf(f.name))}</span></li>`).join('')}</ul>` : '';

/* What came in while this page was open is marked for two minutes, so you see what a decision changed. */
const NEW_MS = 120_000;
const known = new Map(); // brief -> Map(text -> when it came in)
function noteNew(d) {
  for (const b of d.briefs) {
    const key = `${d.id}/${b.slug}`;
    const before = known.get(key);
    known.set(key, new Map(things(b.body).map((t) => [t, before ? (before.get(t) ?? Date.now()) : 0])));
  }
}
const ageOf = (d, b, text) => Date.now() - (known.get(`${d.id}/${b.slug}`)?.get(text) ?? 0);
const newClass = (age) => (age > NEW_MS ? '' : age < 2500 ? ' class="is-new lands"' : ' class="is-new"');
const newTag = (age) => (age > NEW_MS ? '' : ' <span class="tag new">New</span>');

const SHOWN = 6;
/** One part of a brief: a list with icons, or the text as it is when it is more than a list. */
function partHtml(d, b, text, { icon, empty, id }) {
  if (!text) return `<p class="none">${empty}</p>`;
  const items = points(text);
  if (!items) return `<div class="md">${markdown(text, d.repo, { levels: true })}</div>`;
  const li = (t) => {
    const age = ageOf(d, b, t);
    return `<li${newClass(age)}>${ic(icon)}<span>${inlineMd(t, d)}${newTag(age)}</span></li>`;
  };
  const list = (some) => `<ul class="pts">${some.map(li).join('')}</ul>`;
  if (items.length <= SHOWN + 1) return list(items);
  const fold = `home/${b.slug}-${id}`;
  return `${list(items.slice(0, SHOWN))}<details class="rest" data-fold-id="${esc(fold)}"${foldsOf(d)[fold] ? ' open' : ''}><summary>${items.length - SHOWN} more</summary>${list(items.slice(SHOWN))}</details>`;
}

// What is typed in the answer fields, and what is being sent, outside the page so a redraw keeps it.
let answerDraft = { texts: {}, busy: false, errors: {} };

function openTile(d, b, parts, scope = '') {
  const head = `<h2>${ic('ask')}Still open</h2>`;
  const waiting = b.answers ?? [];
  const items = parts.open ? questions(parts.open) : [];
  const draftBrief = b.status === 'draft';
  const stray = waiting.filter((a) => !draftBrief || !items?.some((x) => x.item === a.question));
  if (!parts.open && !stray.length) return `<section class="t ask is-none">${head}<p class="none">${b.status === 'approved' ? 'Nothing. The brief is approved.' : 'No open questions now. The lead writes them here while you talk.'}</p></section>`;
  // The buttons are for a brief in draft only. The question is the point as written, so the server finds it again.
  // An answer whose question is gone from the page, or one for an approved brief, is shown apart.
  const to = `${d.id}/briefs/${b.slug}`;
  const answer = draftBrief ? { to, scope, given: (x) => waiting.find((a) => a.question === x.item) ?? null, ago, text: (x) => answerDraft.texts[`${to}|${x.item}`] ?? '', error: (x) => answerDraft.errors[`${to}|${x.item}`] ?? '', busy: answerDraft.busy } : null;
  const body = !parts.open
    ? ''
    : !items
      ? `<div class="md">${markdown(parts.open, d.repo)}</div>`
      : questionsHtml(items, { inline: (t) => inlineMd(t, d), tag: (x) => newTag(ageOf(d, b, x.item)), answer });
  return `<section class="t tone ask">${head}${body}${strayHtml(stray, { ago })}${fileList(b, d, b.files.filter((f) => isOpenFile(f, parts)))}</section>`;
}

/** The whole brief on fixed places. Wide: 12 columns. Narrow, as in a window next to a chat: one or two. */
function tilesHtml(d, b, parts, scope = '') {
  const opt = (id, icon, empty) => ({ id, icon, empty });
  const why = parts.why ?? parts.words;
  const age = why ? ageOf(d, b, why) : Infinity;
  // Uploaded notes can be long. They stay readable and don't push everything else off the screen.
  const intro = !why
    ? '<p class="none">Not decided yet. What is it for, and for whom?</p>'
    : `<div class="md lead${why.length > 260 ? ' long' : ''}${why.length > 900 ? ' scrolls" tabindex="0" role="group" aria-label="Your own words' : ''}">${markdown(why, d.repo)}</div>`;
  return `<div class="fits"><div class="tiles">
    <section class="t tone why to"><h2>${parts.why || !parts.words ? 'Why' : 'In your own words'}${newTag(age)}</h2>${intro}${ic('arrow')}</section>
    <section class="t tone goal"><h2>${ic('flag')}Done when</h2>${partHtml(d, b, parts.goal, opt('goal', 'ring', 'Not decided yet. How will you see that it works?'))}</section>
    <div class="scope"><section class="t is"><h2>What it is</h2>${partHtml(d, b, parts.is, opt('is', 'check', 'Not decided yet.'))}</section>
    <section class="t isnot"><h2>What it is not</h2>${partHtml(d, b, parts.not, opt('not', 'cross', 'Not decided yet. It helps to keep the project small.'))}</section></div>
    ${openTile(d, b, parts, scope)}
    <section class="t must${parts.must ? ' tone' : ' is-none'}"><h2>${ic('lock')}Non-negotiable</h2>${partHtml(d, b, parts.must, opt('must', 'lock', 'None yet. Must something always be true, whatever else changes? Tell the lead.'))}</section>
    <section class="t fixed"><h2>${ic('pin')}Fixed choices</h2>${partHtml(d, b, parts.fixed, opt('fixed', 'check', 'None yet.'))}</section>
    ${parts.why && parts.words ? `<section class="t whole"><h2>In your own words</h2><div class="md">${markdown(parts.words, d.repo)}</div></section>` : ''}
    ${parts.other.map((s) => `<section class="t whole">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}<div class="md">${markdown(s.text, d.repo, { levels: true })}</div></section>`).join('')}
  </div></div>`;
}

/** What it is going to be like, told as a story. */
function storyHtml(d, text, canAsk) {
  if (!text && !canAsk) return '';
  return `<section class="tale" aria-labelledby="tale"><h2 id="tale">The story</h2>${
    text ? `<div class="md">${markdown(text, d.repo)}</div>` : `<p class="muted">Not written yet. The lead can tell it from what you decided: who it is for, what happens, and what is better afterwards.</p>${sayHtml(`/team ${refTo(d)} write the story`)}`
  }</section>`;
}

let fileError = null;
function filesHtml(b, d, parts) {
  const files = b.files.filter((f) => !isOpenFile(f, parts));
  const canAdd = b.status !== 'approved' && d.id !== 'demo';
  if (!files.length && !canAdd) return '';
  const error = fileError?.slug === b.slug ? `<p class="notice" role="alert">${esc(fileError.text)}</p>` : '';
  return `<section class="files"><h2>Diagrams and notes</h2>${fileList(b, d, files) || '<p class="muted">None, and that is fine. You can add Camunda (BPMN), DMN, Mermaid, UML, or a text file.</p>'}${canAdd ? `<p><button type="button" class="quiet" data-add-file="${esc(b.slug)}">Add a file</button></p>` : ''}${error}</section>`;
}
/** A whole brief, for a fold or the ticket window. */
function briefHtml(b, d, scope = '') {
  const parts = readBrief(b.body);
  return `<div class="brief">${tilesHtml(d, b, parts, scope)}${storyHtml(d, parts.story, false)}${filesHtml(b, d, parts)}</div>`;
}

async function changeFile(slug, action, body) {
  fileError = null;
  try {
    const res = await fetch(`/api/projects/${state.data.id}/files/${encodeURIComponent(slug)}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
  } catch (e) {
    fileError = { slug, text: e instanceof TypeError ? 'The board’s server did not answer.' : e.message };
  }
  await load();
}

/* ---------- home ---------- */
const sayHtml = (text) => `<div class="say"><pre><code>${esc(text)}</code></pre><button type="button" class="quiet" data-copy="${esc(text)}" aria-label="Copy the line: ${esc(text)}">Copy</button></div>`;

/** What you type after /team. */
const refTo = (d) => d.code ?? d.id;
/** One line for every project: the lead looks up where it stands. */
const pickupHtml = (d) => `<div class="pickup"><p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off.</p>${sayHtml(`/team ${refTo(d)}`)}</div>`;

/** Where a new project is, and the one thing to do now. */
function stageHtml(d, main, parts) {
  const at = d.steps.find((s) => s.current);
  let next = at.text;
  if (at.id === 'brief') {
    const open = parts.open ? (questions(parts.open)?.length ?? 1) : 0;
    if (open) next = `Answer the ${open === 1 ? 'question' : `${open} questions`} under “Still open”, here or in your chat with the lead. After that, read the brief once more and say you approve it.`;
    else if (parts.why && parts.is && parts.goal) next = 'Read the brief once more. Is it right? Tell the lead that you approve it.';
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
  const list = (cards, note, max) => `<ul class="rows">${cards.slice(0, max).map((c) => toCard(c, note(c))).join('')}</ul>${toBoard(cards.length - max)}`;
  const on = (...ids) => d.cards.filter((c) => ids.includes(c.column));
  const holds = (c) => c.unblocks.filter((u) => d.cards.some((x) => x.id === u.id && x.column !== 'done')).length;

  const waiting = [...on('review'), ...on('brief')];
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
    <section class="t tone you ${waiting.length ? 'ask' : 'goal'}"><h2>${waiting.length ? 'Waiting for you' : `${ic('check')}Nothing is waiting for you`}</h2>${waiting.length ? list(waiting, waitNote, 4) : ''}<p>Paste this in a new session in Claude desktop, in the agent-board folder. The lead picks up where you left off. Want something else? Type it behind the code.</p>${says}</section>
    ${partsHtml(d, r)}
    ${busy.length ? `<section class="t half"><h2>In progress</h2>${list(busy, busyNote, 3)}</section>` : ''}
    ${free.length ? `<section class="t half"><h2>Good to start next</h2>${list(free, (c) => (holds(c) ? `${holds(c)} other ticket${holds(c) > 1 ? 's wait' : ' waits'} for it` : ''), 3)}</section>` : ''}
  </div></div>`;
}

function homeHtml(d, r) {
  const main = d.briefs.find((b) => b.slug === d.id) ?? (d.steps ? d.briefs[0] : null);
  const parts = main && readBrief(main.body);
  const starting = Boolean(d.steps);
  const folds = foldsOf(d);
  const fold = (id, title, html, open = false) => `<details class="doc" data-fold-id="home/${esc(id)}"${(folds[`home/${id}`] ?? open) ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
  const briefs = d.briefs.filter((b) => !(starting && b === main));
  const draftsFirst = [...briefs].sort((a, b) => (a.status === 'approved') - (b.status === 'approved'));
  const docs = [
    ...draftsFirst.map((b) => fold(`brief-${b.slug}`, `Brief: ${esc(b.name)} ${briefTag(b)}`, briefHtml(b, d), b.status !== 'approved')),
    ...d.plans.map((p) => fold(`plan-${p.slug}`, `Plan: ${esc(d.briefs.find((b) => b.slug === p.slug)?.name ?? p.slug)} <span class="muted">${p.tickets} ticket${p.tickets === 1 ? '' : 's'}</span>`, `<div class="md page">${markdown(p.body, d.repo, { levels: true })}</div>`, starting)),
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

/* ---------- stories ---------- */
function storiesHtml(d, r) {
  const title = Object.fromEntries(d.columns.map((c) => [c.id, c.title]));
  const row = (card) => `<li><a class="story" href="${esc(href({ ...r, item: card.id }))}">
      <span class="ref">${esc(card.key ?? `#${card.number}`)}</span><span class="name">${esc(card.name)}</span>
      <span class="tag state-${card.column}">${esc(title[card.column])}</span></a></li>`;
  const outside = (i) => `<li><a class="story" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">
      <span class="ref">${esc(i.key ?? i.ref)}</span><span class="name">${esc(i.name ?? 'Could not be read')} <small>${esc(i.ref)}</small></span>
      <span class="tag ${i.state === 'CLOSED' ? 'state-done' : ''}">${i.state === 'CLOSED' ? 'Done' : i.state === 'OPEN' ? 'Open' : 'Unknown'}</span></a></li>`;
  const used = new Set();
  const epics = d.epics.map((e) => {
    const all = e.groups.flatMap((g) => g.items);
    const groups = e.groups.map((g) => {
      const rows = g.items.map((i) => {
        const card = i.number != null && d.cards.find((c) => c.number === i.number);
        if (card) used.add(card.id);
        return card ? row(card) : outside(i);
      });
      return `<h3>${esc(g.title)}</h3><ul class="stories">${rows.join('')}</ul>`;
    });
    const done = all.filter((i) => i.state === 'CLOSED').length;
    return `<section class="epic"><header><h2>${esc(e.key ? `${e.key} · ${e.name}` : e.name)}</h2>
      <p>${done} of ${all.length} stories done. ${link(e.url, e.state === 'CLOSED' ? 'Epic on GitHub (closed)' : 'Epic on GitHub')}</p></header>${groups.join('')}</section>`;
  });
  const loose = d.cards.filter((c) => c.number != null && !used.has(c.id));
  if (loose.length) epics.push(`<section class="epic"><header><h2>${d.epics.length ? 'Not in an epic' : 'All stories'}</h2></header><ul class="stories">${loose.map(row).join('')}</ul></section>`);
  return epics.join('') || '<p class="empty">No issues in this repository yet. Create one on GitHub and it shows up here.</p>';
}

/* ---------- designs ---------- */
function designsHtml(d, r) {
  if (!d.designs.length) return '<p class="empty">No designs found. Set this project’s <code>designs</code> folder in <code>config.json</code>.</p>';
  return `<ul class="designs">${d.designs
    .map(
      (x) => `<li><a href="${esc(href({ ...r, item: x.file }))}"><span class="thumb" style="aspect-ratio:${Number(x.w)}/${Math.min(Number(x.h), Number(x.w) * 0.72)}">
        <iframe loading="lazy" tabindex="-1" aria-hidden="true" title="" src="/designs/${esc(d.id)}/${esc(encodeURIComponent(x.file))}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></span>
        <span class="name">${esc(x.title)}</span></a></li>`,
    )
    .join('')}</ul>`;
}
const fit = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const frame = target.querySelector('iframe');
    if (!frame) continue;
    if (target.matches('.screen')) frame.style.zoom = Math.min(1, contentRect.width / Number(frame.dataset.w));
    else frame.style.transform = `scale(${contentRect.width / Number(frame.dataset.w)})`;
  }
});

/* ---------- ticket panel ---------- */
const SEVERITY = { important: 'Important', minor: 'Minor', question: 'Question' };

function findingHtml(x, i, card) {
  const where = x.file ? `${x.file}${x.line ? `:${x.line}` : ''}` : null;
  const blob = where && card.report.headSha ? `https://github.com/${state.data.repo}/blob/${card.report.headSha}/${x.file.split('/').map(encodeURIComponent).join('/')}${x.line ? `#L${Number(x.line)}` : ''}` : null;
  return `<details class="finding sev-${esc(x.severity)}" data-key="f${i}">
    <summary><span class="tag sev">${esc(SEVERITY[x.severity] ?? x.severity)}</span> <span>${esc(x.title)}</span>${x.status === 'resolved' ? ' <span class="tag">Resolved</span>' : ''}</summary>
    <p>${esc(x.plain)}</p>
    ${x.why ? `<h4>Why it matters</h4><p>${esc(x.why)}</p>` : ''}
    ${x.code ? `<h4>The code</h4><pre><code>${esc(x.code)}</code></pre>` : ''}
    ${blob ? `<p class="where">${link(blob, where)}</p>` : ''}
    ${x.comment ? `<h4>Comment for the PR</h4><div class="comment"><p>${esc(x.comment)}</p><button type="button" class="quiet" data-copy="${esc(x.comment)}">Copy</button></div>` : ''}
  </details>`;
}

function reportHtml(card) {
  const rep = card.report;
  if (!rep) return card.pr ? '<p class="muted">No review report yet.</p>' : '';
  const stale = !card.reportCurrent ? `<p class="notice">The PR has new commits since this report. It was written about ${esc(rep.headSha?.slice(0, 7))}.</p>` : '';
  return `${stale}<p>${esc(rep.summary)}</p>
    <p class="muted">${esc(modelName(rep.model))}, ${esc(ago(rep.createdAt))}${rep.note ? `. ${esc(rep.note)}` : ''}</p>
    ${(rep.findings ?? []).map((x, i) => findingHtml(x, i, card)).join('') || '<p>No findings.</p>'}
    ${rep.checked?.length ? `<details class="checked" data-key="checked"><summary>What was checked</summary><ul>${rep.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>` : ''}`;
}

/* What you ticked and typed for the open ticket. Gone when the PR gets a new commit. */
let draft = { id: null };
function draftFor(card) {
  const id = `${state.data.id}/${card.id}/${card.pr.headSha}`;
  if (draft.id !== id) {
    const picked = new Set((card.report.findings ?? []).flatMap((f, i) => (f.severity === 'important' && f.status !== 'resolved' ? [i] : [])));
    draft = { id, picked, note: '', confirm: false, busy: false, error: null };
  }
  return draft;
}

/** The two buttons, for a ticket in "Your review". */
function decisionHtml(card) {
  const x = draftFor(card);
  const { pr } = card;
  const open = (card.report.findings ?? []).map((f, i) => ({ f, i })).filter(({ f }) => f.status !== 'resolved');
  const off = x.busy ? ' disabled' : '';
  const error = x.error ? `<p class="notice" role="alert">${esc(x.error)}</p>` : '';
  if (x.confirm) {
    const left = open.length ? ` ${open.length === 1 ? 'One finding is' : `${open.length} findings are`} still open.` : '';
    const waits = card.waitsOn.length ? ` The ticket still waits on ${esc(card.waitsOn.map((d) => d.key ?? d.ref).join(', '))}.` : '';
    return `<div class="confirm" role="group" aria-labelledby="confirm-text"><p id="confirm-text"><strong>Merge PR #${pr.number} into ${esc(pr.baseRefName)}?</strong>${left}${waits} The commits become one commit. You can't undo this here.</p>
      <p class="actions"><button type="button" id="merge-now" data-act="merge"${off}>${x.busy ? 'Merging…' : 'Merge now'}</button><button type="button" class="quiet" data-cancel${off}>Cancel</button></p></div>${error}`;
  }
  const picks = open.map(({ f, i }) => `<li><label><input type="checkbox" id="pick-${i}" data-pick="${i}"${off}> <span class="tag sev sev-${esc(f.severity)}">${esc(SEVERITY[f.severity] ?? f.severity)}</span> <span>${esc(f.title)}</span></label></li>`).join('');
  const blocks = card.mergeBlocks ?? [];
  return `${picks ? `<ul class="plain picks">${picks}</ul>` : '<p>Nothing is open.</p>'}
    <label class="note" for="fix-note">Something else that should change (optional)</label>
    <textarea id="fix-note" rows="2" maxlength="4000"${off}></textarea>
    <p class="actions"><button type="button" id="fix" class="quiet" data-act="fix"${off}>${x.busy ? 'Asking…' : 'Fix selected'}</button><button type="button" id="approve" data-confirm${blocks.length ? ' disabled' : off}>Approve and merge</button></p>
    ${blocks.length ? `<p class="muted">Can't merge from here: ${esc(blocks.join(' '))}</p>` : ''}${error}`;
}

/** For a PR you looked at yourself on GitHub. The lead hears it and reads your comments there. */
function reviewedHtml(card) {
  const { pr, fix } = card;
  if (pr?.state !== 'OPEN' || pr.isDraft || (fix && fix.kind !== 'reviewed')) return '';
  const error = draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '';
  if (fix) {
    return `<p class="signal"><strong>You said your review is done</strong>, ${esc(ago(fix.requestedAt))}. ${fix.status === 'sent' ? 'The lead has picked it up.' : 'The lead hears it when it watches the board, or the next time you use /team.'}</p>
      <p class="actions"><button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${error}`;
  }
  return `<p>${link(`${pr.url}/files`, `Review PR #${pr.number} on GitHub`)} and write your comments there. Click the button when you are done, and the lead takes it from there.</p>
    <p class="actions"><button type="button" id="reviewed" class="quiet" data-act="reviewed"${draft.busy ? ' disabled' : ''}>${draft.busy ? 'Sending…' : 'My review is done'}</button></p>${error}`;
}

/** After "Fix selected", until the agent pushes a new commit. */
function fixHtml(card) {
  const { fix } = card;
  const agent = card.sessions.find((s) => !s.isArchived);
  const error = draft.fixError === card.id ? `<p class="notice" role="alert">${esc(draft.error)}</p>` : '';
  const where = fix.status === 'sent' ? `Sent to the agent ${esc(ago(fix.sentAt))}.` : `Asked ${esc(ago(fix.requestedAt))}. A lead that watches the board sends it to the agent.${agent ? ' No lead open? Copy the message and paste it in the agent’s session.' : ' No session is open for this ticket, so the lead has to start one.'}`;
  return `<p>${where}</p>
    ${fix.findings.length ? `<ul>${fix.findings.map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>` : ''}${fix.note ? `<p>${esc(fix.note)}</p>` : ''}
    <p class="actions"><button type="button" class="quiet" data-copy="${esc(card.fixMessage)}" data-label="Copy message">Copy message</button><button type="button" class="quiet" data-act="withdraw">Withdraw</button></p>${error}`;
}

/** The "Depends on" line has its own section with names and states, so it is left out of the text. */
const storyText = (card) => (card.dependsOn.length ? card.body.replace(/^\W*depends on\b.*$/im, '') : card.body);

function ticketHtml(card, d, r) {
  const column = d.columns.find((c) => c.id === card.column).title;
  const dep = (x) => {
    const target = x.number != null && d.cards.find((c) => c.number === x.number);
    const text = x.name ? (x.key ? `${x.key} · ${x.name}` : x.name) : x.ref;
    return `<li><span class="tag ${x.state === 'CLOSED' ? 'state-done' : 'waits'}">${x.state === 'CLOSED' ? 'Done' : x.state === 'OPEN' ? 'Open' : 'Unknown'}</span> ${target ? `<a href="${esc(href({ ...r, item: target.id }))}">${esc(text)}</a>` : link(x.url, text)}</li>`;
  };
  const agents = (list) => list
    .map(
      (s) => `<li class="agent"><div><strong>${esc(s.title)}</strong>
        <span class="muted">${esc(modelName(s.model))}${s.effort ? `, ${esc(s.effort)} effort` : ''}. Last active ${esc(ago(s.lastActivityAt))}${s.isArchived ? ', archived' : ''}</span></div>
        <a class="button" href="${esc(s.link)}">Open in Claude</a></li>`,
    )
    .join('');
  const sessions = agents(card.sessions);
  const pr = card.pr;
  const section = (title, html) => (html ? `<section><h3>${title}</h3>${html}</section>` : '');
  return `<header class="panel-head">
      <p><span class="ref">${esc(refOf(card))}</span> <span class="tag state-${card.column}">${esc(column)}</span></p>
      <button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(card.name)}</h2>
      <p>${card.number ? link(card.url, `Issue #${card.number} on GitHub`) : `<span class="muted">${card.brief ? esc(card.brief.path) : 'This PR closes no issue.'}</span>`}</p>
    </header>
    ${section('Agent', card.brief ? '' : sessions ? `<ul class="plain">${sessions}</ul>` : `<p class="muted">${card.column === 'ready' || card.column === 'brief' ? 'Nobody has started on this yet.' : 'No session matches this ticket. The work was probably done inside another session.'}</p>`)}
    ${section('Pull request', pr && `<p>${link(pr.url, `#${pr.number} ${pr.title}`)}</p>
      <p class="tags"><span class="tag">${pr.isDraft ? 'Draft' : pr.state === 'MERGED' ? `Merged ${esc(ago(pr.mergedAt))}` : pr.state === 'OPEN' ? 'Open' : 'Closed'}</span>${checksTag(pr.checksState)}${conflictTag(pr)}<span class="tag">${pr.changedFiles} files, +${pr.additions} −${pr.deletions}</span></p>
      ${pr.checks.filter((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.result)).map((c) => `<p>${link(c.url, c.name)}: ${esc(String(c.result).toLowerCase().replaceAll('_', ' '))}</p>`).join('')}
      ${card.otherPrs.map((p) => `<p class="muted">Also ${link(p.url, `#${p.number} ${p.title}`)} (${esc(p.state.toLowerCase())})</p>`).join('')}`)}
    ${section('Review report', reportHtml(card) + (card.reviewers.length ? `<ul class="plain">${agents(card.reviewers)}</ul>` : ''))}
    ${section('Your decision', card.column === 'review' && decisionHtml(card))}
    ${section('Your own review', reviewedHtml(card))}
    ${section('Fix asked for', card.fix && card.fix.kind !== 'reviewed' && fixHtml(card))}
    ${section('Depends on', card.dependsOn.length && `<ul class="plain">${card.dependsOn.map(dep).join('')}</ul>`)}
    ${section('Unblocks', card.unblocks.length && `<ul class="plain">${card.unblocks.map((u) => `<li><a href="${esc(href({ ...r, item: u.id }))}">${esc(u.key ? `${u.key} · ${u.name}` : u.name)}</a></li>`).join('')}</ul>`)}
    ${card.brief ? section('Brief', briefHtml(d.briefs.find((b) => `brief-${b.slug}` === card.id), d, 'panel-')) : section(card.number ? 'Story' : 'Description', `<div class="md">${markdown(storyText(card), d.repo) || '<p class="muted">No description.</p>'}</div>`)}`;
}

/* Files are read when you open them, and again when they change. */
const drawn = new Map();
function fileHtml(b, f, d) {
  const key = `${d.id}/${b.slug}/${f.name}/${f.updatedAt}`;
  const hit = drawn.get(key);
  if (!hit) {
    drawn.set(key, {});
    fetch(`/api/projects/${d.id}/files/${encodeURIComponent(b.slug)}/${encodeURIComponent(f.name)}`)
      .then(async (res) => (res.ok ? diagramHtml(f.name, (await res.json()).text) : Promise.reject(new Error(await res.text()))))
      .catch((e) => {
        setTimeout(() => drawn.delete(key), 5000);
        return { html: `<p class="notice" role="alert">${esc(e instanceof TypeError ? 'The board’s server did not answer.' : e.message)}</p>` };
      })
      .then((result) => {
        drawn.set(key, result);
        render();
      });
  }
  const zoom = hit?.zoom ? '<button type="button" class="quiet" data-zoom="0.67" aria-label="Smaller">−</button><button type="button" class="quiet" data-zoom="1.5" aria-label="Larger">+</button><button type="button" class="quiet" data-zoom="fit">Whole drawing</button>' : '';
  const remove = b.status === 'approved' ? '' : `<button type="button" class="quiet" data-remove-file="${esc(f.name)}" data-slug="${esc(b.slug)}">Remove from brief</button>`;
  return `<header class="panel-head"><p class="muted">${esc(kindOf(f.name))}</p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(f.name)}</h2>${zoom || remove ? `<p class="actions">${zoom}${remove}</p>` : ''}</header>${hit?.html ?? '<p class="muted">Reading the file…</p>'}`;
}
/** "fit" for the whole drawing, or a factor. `at` is the point that stays in view, in the box. */
function zoomTo(step, at) {
  const box = $('panel').querySelector('.drawing');
  if (!box) return;
  const all = [...box.querySelectorAll('svg')].map((x) => x.viewBox.baseVal);
  const room = innerHeight - box.getBoundingClientRect().top - 40;
  const fitting = Math.min(1, (box.clientWidth - 4) / Math.max(...all.map((v) => v.width)), Math.max(room, 200) / all.reduce((sum, v) => sum + v.height, 0));
  const now = Number(box.style.getPropertyValue('--zoom')) || fitting;
  const next = step === 'fit' ? fitting : Math.min(3, Math.max(0.05, now * step));
  const [x, y] = at ?? [box.clientWidth / 2, box.clientHeight / 2];
  const [left, top] = [(box.scrollLeft + x) / now, (box.scrollTop + y) / now];
  box.style.setProperty('--zoom', next);
  box.scrollTo(left * next - box.clientWidth / 2, top * next - box.clientHeight / 2);
}

function designHtml(x, d) {
  const src = `/designs/${esc(d.id)}/${esc(encodeURIComponent(x.file))}`;
  return `<header class="panel-head"><p><span class="ref">${esc(x.file)}</span></p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(x.title)}</h2><p><a href="${src}" target="_blank" rel="noopener">Open full size</a></p></header>
    <div class="screen"><iframe title="${esc(x.title)}" src="${src}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></div>`;
}

let panelHtml = '';
let panelItem = null;
function renderPanel(d, r) {
  const panel = $('panel');
  const card = r.item && !['designs', 'specs'].includes(r.view) && d.cards.find((c) => c.id === r.item);
  const design = r.item && r.view === 'designs' && d.designs.find((x) => x.file === r.item);
  const owner = r.item && r.view === 'home' && d.briefs.find((b) => b.files.some((f) => fileItem(b, f) === r.item));
  const file = owner && owner.files.find((f) => fileItem(owner, f) === r.item);
  const html = file ? fileHtml(owner, file, d) : card ? ticketHtml(card, d, r) : design ? designHtml(design, d) : '';
  if (!html) {
    panelItem = null;
    panelHtml = '';
    if (panel.open) panel.close();
    return;
  }
  if (html !== panelHtml) {
    // The same ticket keeps its scroll position and opened findings when its data changes.
    const same = panelItem === r.item;
    const open = same ? [...panel.querySelectorAll('details[open]')].map((x) => x.dataset.key) : [];
    const top = same ? panel.scrollTop : 0;
    const focus = same && panel.contains(document.activeElement) ? document.activeElement : null;
    const caret = focus?.selectionStart;
    panel.innerHTML = html;
    for (const x of panel.querySelectorAll('[data-pick]')) x.checked = draft.picked.has(Number(x.dataset.pick));
    if ($('fix-note')) $('fix-note').value = draft.note;
    panel.classList.toggle('wide', Boolean(design || file));
    for (const x of panel.querySelectorAll('details')) x.open = open.includes(x.dataset.key);
    panel.scrollTop = top;
    const screen = panel.querySelector('.screen');
    if (screen) fit.observe(screen);
    panelHtml = html;
    panelItem = r.item;
    const again = focus?.id && $(focus.id);
    if (again) {
      again.focus({ preventScroll: true });
      if (caret != null && again.setSelectionRange) again.setSelectionRange(caret, caret);
    }
  }
  if (!panel.open) panel.showModal();
  if (file && !panel.querySelector('.drawing')?.style.getPropertyValue('--zoom')) zoomTo('fit');
}

/* ---------- projects window ---------- */
const setup = { data: null, chosen: null, connect: null, fresh: null, busy: false, error: null, removing: null };

const folderName = (dir) => dir.split('/').at(-1);
function setupHtml() {
  const { data, chosen, connect, fresh, busy, error, removing } = setup;
  const off = busy ? ' disabled' : '';
  const head = `<header class="panel-head"><h2 id="setup-title" tabindex="-1">${fresh ? 'Start a new project' : connect ? `Connect a repository to ${esc(connect.name)}` : chosen ? 'Add a project' : 'Projects'}</h2><button type="button" class="quiet" data-close${off}>Close</button></header>`;
  const alert = error ? `<p class="notice" role="alert">${esc(error)}</p>` : '';
  if (fresh) {
    return `${head}<form id="new-form"><section>
      <p>Everything here is optional. Click <strong>Start project</strong> and you get a line with a code for Claude desktop. The lead then starts at the beginning, or with what you fill in here.</p>
      <div class="field"><label for="new-name">Name (optional)</label><input id="new-name" type="text" maxlength="40" autocomplete="off" value="${esc(fresh.name ?? '')}"${off}></div>
      <div class="field"><label for="new-what">What should it be, and for whom? (optional)</label><textarea id="new-what" rows="6" maxlength="8000" aria-describedby="new-what-hint"${off}>${esc(fresh.what ?? '')}</textarea><p class="muted" id="new-what-hint">In your own words. A few sentences are enough.</p></div>
      <div class="field"><label for="new-file">Already wrote something? (optional)</label><input id="new-file" type="file" accept=".md,.markdown,.txt" aria-describedby="new-file-hint"${off}><p class="muted" id="new-file-hint">${fresh.file ? `<strong>${esc(fresh.file.name)}</strong> is chosen. ` : ''}A plan, an idea or a rough sketch in words, as .txt or .md. It becomes the start of your brief, and the file itself stays with the project.</p></div>
      <div class="field"><label for="new-must">What is non-negotiable? (optional)</label><textarea id="new-must" rows="3" maxlength="4000" aria-describedby="new-must-hint"${off}>${esc(fresh.must ?? '')}</textarea><p class="muted" id="new-must-hint">One thing per line. What must always be true, whatever else changes.</p></div>
      <div class="field"><label for="new-not">What is it not? (optional)</label><textarea id="new-not" rows="3" maxlength="4000" aria-describedby="new-not-hint"${off}>${esc(fresh.not ?? '')}</textarea><p class="muted" id="new-not-hint">One thing per line. This keeps the project small.</p></div>
      ${alert}<p class="actions"><button type="submit" id="new-now"${off}>${busy ? 'Starting…' : 'Start project'}</button><button type="button" class="quiet" data-back${off}>Back</button></p></section></form>`;
  }
  if (!data) return `${head}<section>${alert || '<p class="muted">Looking for repositories on this computer…</p>'}</section>`;
  if (chosen) {
    const c = chosen;
    const field = (id, label, hint, input) => `<div class="field"><label for="${id}">${label}</label>${input}${hint ? `<p class="muted" id="${id}-hint">${hint}</p>` : ''}</div>`;
    const text = (id, value, extra = '') => `<input id="${id}" type="text" value="${esc(value ?? '')}" autocomplete="off" spellcheck="false"${extra}${off}>`;
    return `${head}<form id="add-form"><section>
      ${c.repo ? `<p><strong>${esc(c.repo)}</strong><br><span class="muted">${esc(c.dir)}</span></p>` : field('add-dir', 'Folder', 'The full path of a folder with a clone of a GitHub repository.', text('add-dir', c.dir, ' required aria-describedby="add-dir-hint" placeholder="C:/Users/you/my-project"'))}
      ${connect ? '' : field('add-name', 'Name on the board', c.repo ? '' : 'Leave empty to use the name of the repository.', text('add-name', c.name, ` maxlength="40"${c.repo ? ' required' : ''}`))}
      ${field('add-designs', 'Folder with designs (optional)', c.repo ? 'Inside the project, with HTML files. Leave empty if there are none.' : 'Inside the project, with HTML files. If you leave it empty, the board looks for one.', text('add-designs', c.designs, ' aria-describedby="add-designs-hint"'))}
      ${data.accounts.length ? field('add-account', 'GitHub account', 'Reads the project, and merges when you approve a PR.', `<select id="add-account" aria-describedby="add-account-hint"${off}>${c.repo ? '' : '<option value="">Choose for me</option>'}${data.accounts.map((a) => `<option${a === c.account ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>`) : ''}
      ${alert}<p class="actions"><button type="submit" id="add-now"${off}>${busy ? 'Reading GitHub…' : connect ? 'Connect' : 'Add project'}</button><button type="button" class="quiet" data-back${off}>Back</button></p></section></form>`;
  }
  const count = {};
  for (const c of data.clones) count[c.repo] = (count[c.repo] ?? 0) + 1;
  return `${head}${alert}
    ${connect ? '' : `<section><h3>New</h3><p><button type="button" data-new${off}>Start a new project</button></p></section>
    <section><h3>On the board</h3><ul class="plain list">${data.projects
      .map((p) => `<li><div><strong>${esc(p.name)}</strong><span class="muted">${esc(p.repo ?? 'No repository yet')}${p.code ? ` · <code>/team ${esc(p.code)}</code>` : ''}</span></div>${
        removing === p.id
          ? `<p class="actions"><button type="button" id="remove-now" data-remove="${esc(p.id)}"${off}>Remove ${esc(p.name)}</button><button type="button" class="quiet" data-keep${off}>Keep</button></p>`
          : `<button type="button" class="quiet" id="ask-${esc(p.id)}" data-ask="${esc(p.id)}" aria-label="Remove ${esc(p.name)}"${off}>Remove</button>`
      }</li>`)
      .join('')}</ul>${removing ? '<p class="muted">Only the board changes. The folder, GitHub, and the project’s briefs and reports stay.</p>' : ''}</section>`}
    <section><h3>Found on this computer</h3>${
      data.clones.length
        ? `<ul class="plain list">${data.clones.map((c, i) => `<li><div><strong>${esc(folderName(c.dir))}</strong><span class="muted">${esc(c.repo)}${count[c.repo] > 1 ? `, in ${esc(c.dir)}` : ''}</span></div><button type="button" data-choose="${i}" aria-label="Add ${esc(c.repo)}${count[c.repo] > 1 ? ` in ${esc(c.dir)}` : ''}"${off}>Add</button></li>`).join('')}</ul>`
        : '<p class="muted">No other GitHub repositories found next to your projects.</p>'
    }
    <p><button type="button" class="quiet" data-choose="other"${off}>Another folder…</button></p></section>`;
}

function renderSetup(focus) {
  $('setup').innerHTML = setupHtml();
  $(focus ?? 'setup-title')?.focus();
}

async function openSetup({ connect = null } = {}) {
  Object.assign(setup, { data: null, chosen: null, connect, fresh: null, busy: false, error: null, removing: null });
  if (!$('setup').open) $('setup').showModal();
  renderSetup();
  try {
    const res = await fetch('/api/setup');
    if (!res.ok) throw new Error(await res.text());
    setup.data = await res.json();
  } catch (e) {
    setup.error = e instanceof TypeError ? 'The board’s server is not running.' : e.message;
  }
  renderSetup();
}

async function changeProjects(action, body) {
  Object.assign(setup, { busy: true, error: null });
  renderSetup();
  try {
    const res = await fetch(`/api/setup/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    const done = await res.json();
    $('said').textContent = done.message;
    state.projects = await fetch('/api/projects').then((r) => r.json());
    if (action !== 'remove') {
      $('setup').close();
      const to = href({ project: done.id, view: 'home' });
      if (location.hash === to) await load();
      else location.hash = to;
    } else {
      navigate();
      await openSetup();
    }
  } catch (e) {
    Object.assign(setup, { busy: false, error: e instanceof TypeError ? 'The board’s server did not answer.' : e.message });
    renderSetup(setup.fresh ? 'new-now' : setup.chosen ? 'add-now' : undefined);
  }
}

$('manage').addEventListener('click', () => openSetup());
$('setup').addEventListener('cancel', (e) => setup.busy && e.preventDefault());
$('setup').addEventListener('click', (e) => {
  if (setup.busy) return;
  if (e.target === $('setup') || e.target.closest('[data-close]')) return $('setup').close();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.remove) return changeProjects('remove', { id: b.dataset.remove });
  setup.error = null;
  if ('new' in b.dataset) {
    setup.fresh = {};
    renderSetup('new-name');
  } else if (b.dataset.choose) {
    setup.chosen = b.dataset.choose === 'other' ? { dir: '' } : { ...setup.data.clones[Number(b.dataset.choose)] };
    renderSetup(!setup.chosen.repo ? 'add-dir' : setup.connect ? 'add-designs' : 'add-name');
  } else if ('back' in b.dataset) {
    setup.chosen = null;
    setup.fresh = null;
    renderSetup();
  } else if (b.dataset.ask) {
    setup.removing = b.dataset.ask;
    renderSetup('remove-now');
  } else if ('keep' in b.dataset) {
    const id = setup.removing;
    setup.removing = null;
    renderSetup(`ask-${id}`);
  }
});
$('setup').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (setup.fresh) {
    const chosen = $('new-file').files[0];
    // Drawing the form again empties the file field, so a file that was read is kept here.
    const file = chosen ? { name: chosen.name, text: await textOfFile(chosen) } : setup.fresh.file;
    setup.fresh = { name: $('new-name').value, what: $('new-what').value, must: $('new-must').value, not: $('new-not').value, file };
    return changeProjects('new', setup.fresh);
  }
  const c = setup.chosen;
  const body = { connect: setup.connect?.id, dir: $('add-dir')?.value ?? c.dir, name: $('add-name')?.value, designs: $('add-designs').value, account: $('add-account')?.value ?? '' };
  Object.assign(c, body);
  // Nothing filled in for a typed folder means: let the board look.
  if (!c.repo && !body.designs.trim()) delete body.designs;
  changeProjects('add', body);
});

/* ---------- page ---------- */
function renderSync() {
  const d = state.data;
  $('sync').textContent = state.failed ? 'Not connected to the board' : d?.readAt ? `GitHub read ${ago(d.readAt)}` : '';
  const problems = state.failed ? [state.failed] : (d?.problems ?? []);
  $('problems').innerHTML = problems.map((p) => `<p class="notice" role="alert">${esc(p)}</p>`).join('');
}

let viewHtml = '';
/** What the page lends to the Specs tab. */
const drawSpecs = (d, r) => specsHtml(d, r, route().item, { ic, href, say: sayHtml, folds: foldsOf(d) });
let docQuery = '';
let docQueryFor = '';
const drawDocs = (d, r) => {
  // Each tab starts with an empty search.
  if (docQueryFor !== `${r.project}/${r.view}`) [docQuery, docQueryFor] = ['', `${r.project}/${r.view}`];
  return docsHtml(d, r, d.docs.find((t) => t.id === r.view), route().item, docQuery, { ic, href });
};
// The report that is being rejected, with the reason typed so far.
let fbDraft = { rejecting: null, reason: '', error: null, busy: false };
const drawFeedback = (d, r) => feedbackHtml(d, r, d.feedback, route().item, Object.fromEntries(d.columns.map((c) => [c.id, c.title])), { ic, href, fb: fbDraft });
const drawView = (d, r) => ({ home: homeHtml, specs: drawSpecs, feedback: drawFeedback, board: boardHtml, stories: storiesHtml, designs: designsHtml })[r.view]?.(d, r) ?? drawDocs(d, r);

function render() {
  const r = route();
  $('projects').innerHTML = state.projects.map((p) => `<a href="${esc(href({ project: p.id, view: r.view }))}"${p.id === r.project ? ' aria-current="page"' : ''}>${esc(p.name)}</a>`).join('');
  $('tabs').innerHTML = viewsOf(r.project).map(([id, name]) => `<a href="${esc(href({ project: r.project, view: id }))}"${id === r.view ? ' aria-current="page"' : ''}>${name}</a>`).join('');
  renderSync();
  const d = state.data;
  if (!d || d.id !== r.project) return;
  document.title = `${d.name} · Agent board`;
  const base = { project: r.project, view: r.view };
  const html = drawView(d, base);
  if (html !== viewHtml) {
    viewHtml = html;
    // A redraw while the reason is being typed keeps the cursor where it was.
    const typing = /^(fb-reason|(panel-)?own-\w+)$/.test(document.activeElement?.id ?? '') ? document.activeElement : null;
    const caret = typing && [typing.selectionStart, typing.selectionEnd];
    const typingId = typing?.id;
    $('view').innerHTML = html;
    if (typing) {
      $(typingId)?.focus();
      $(typingId)?.setSelectionRange(...caret);
    }
    for (const x of $('view').querySelectorAll('details')) x.defaultOpen = x.open;
    fit.disconnect();
    for (const t of $('view').querySelectorAll('.thumb')) fit.observe(t);
  }
  renderPanel(d, r);
}

async function load({ refresh = false } = {}) {
  const { project } = route();
  if (!project) {
    $('view').innerHTML = '<p class="empty">No projects yet. Use + to add one.</p>';
    return;
  }
  try {
    const res = await fetch(`/api/projects/${project}${refresh ? '?refresh' : ''}`);
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    if (route().project !== project) return;
    const changed = text !== state.seen;
    const sameProject = state.data?.id === project;
    state.failed = null;
    state.seen = text;
    state.data = JSON.parse(text);
    noteNew(state.data);
    if (state.data.projects) state.projects = state.data.projects;
    // Cards glide to their new column when only the data changed.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || $('panel').open || document.hidden;
    if (changed && sameProject && document.startViewTransition && !still) document.startViewTransition(render);
    else render();
  } catch (e) {
    state.failed = e instanceof TypeError ? 'The board’s server is not running. Start it again with start-board.cmd; this page picks it up by itself.' : e.message;
    renderSync();
  }
}

/** Merge, fix, reviewed or withdraw. The server checks everything again before it does anything. */
async function act(card, action) {
  if (draft.busy) return;
  draft.busy = true;
  draft.error = null;
  draft.fixError = null;
  render();
  try {
    const res = await fetch(`/api/projects/${state.data.id}/prs/${card.pr.number}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ headSha: card.pr.headSha, findings: action === 'fix' ? [...draft.picked] : undefined, note: action === 'fix' ? draft.note : undefined }),
    });
    if (!res.ok) throw new Error(await res.text());
    const done = (await res.json()).message;
    $('said').textContent = done;
    draft = { id: null };
  } catch (e) {
    Object.assign(draft, { busy: false, confirm: false, fixError: ['withdraw', 'reviewed'].includes(action) ? card.id : null });
    draft.error = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  await load();
}

/** One answer to an open question of a brief. The server checks it again against the file. */
async function answerAct(qa, choice, own) {
  if (answerDraft.busy) return;
  const key = `${qa.dataset.to}|${qa.dataset.q}`;
  answerDraft.busy = true;
  answerDraft.errors = {};
  render();
  let sent = false;
  try {
    const res = await fetch(`/api/projects/${qa.dataset.to}/answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: qa.dataset.q, choice, own }) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    delete answerDraft.texts[key];
    sent = true;
  } catch (e) {
    answerDraft.errors[key] = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  answerDraft.busy = false;
  await load();
  render();
  // The line that says what you chose gets the focus, so a keyboard user hears it.
  if (sent) $(`${qa.dataset.scope}said-${qa.dataset.key}`)?.focus();
}

/** Accept, reject, make a ticket of, or reorder a report. The server checks everything again on fresh GitHub data. */
async function feedbackAct(path, body, focus) {
  if (fbDraft.busy) return;
  fbDraft.busy = true;
  fbDraft.error = null;
  fbDraft.notice = null;
  render();
  try {
    const res = await fetch(`/api/projects/${state.data.id}/feedback/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    fbDraft = { rejecting: null, reason: '', error: null, notice: null, busy: false };
  } catch (e) {
    fbDraft.busy = false;
    const msg = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
    if (fbDraft.rejecting != null) fbDraft.error = msg;
    else fbDraft.notice = msg;
  }
  await load();
  render();
  if (focus) $('view').querySelector(focus)?.focus();
}
const acceptedNumbers = () => [...$('view').querySelectorAll('[data-fb-list] > .fb-item')].map((li) => Number(li.dataset.n));
const moved = (list, n, to) => {
  const out = list.filter((x) => x !== n);
  out.splice(to, 0, n);
  return out;
};

const closePanel = () => {
  const r = route();
  if (r.item) history.pushState(null, '', href({ project: r.project, view: r.view }));
  render();
};

$('panel').addEventListener('cancel', (e) => {
  e.preventDefault();
  closePanel();
});
$('panel').addEventListener('click', async (e) => {
  if (e.target === $('panel') || e.target.closest('[data-close]')) return closePanel();
  if (answerClick(e)) return;
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    await navigator.clipboard.writeText(copy.dataset.copy);
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = copy.dataset.label ?? 'Copy'), 1500);
    return;
  }
  const zoom = e.target.closest('[data-zoom]')?.dataset.zoom;
  if (zoom) return zoomTo(zoom === 'fit' ? zoom : Number(zoom));
  const drawing = e.target.closest('.drawing');
  if (drawing) {
    const corner = drawing.getBoundingClientRect();
    return zoomTo(2, [e.clientX - corner.left, e.clientY - corner.top]);
  }
  const gone = e.target.closest('[data-remove-file]');
  if (gone) return changeFile(gone.dataset.slug, 'remove', { name: gone.dataset.removeFile });
  const add = e.target.closest('[data-add-file]');
  if (add) return pickFile(add.dataset.addFile);
  const card = state.data?.cards.find((c) => c.id === route().item);
  if (!card) return;
  const action = e.target.closest('[data-act]')?.dataset.act;
  if (action) return act(card, action);
  const ask = e.target.closest('[data-confirm]');
  if (ask || e.target.closest('[data-cancel]')) {
    draft.confirm = Boolean(ask);
    draft.error = null;
    render();
    $(ask ? 'merge-now' : 'approve')?.focus();
  }
});
// Answers are given on Home and in a brief's own window, so both listen.
function answerClick(e) {
  const reply = e.target.closest('[data-answer-choice], [data-answer-send]');
  if (!reply) return false;
  const qa = reply.closest('.qa');
  if (reply.dataset.answerSend != null) answerAct(qa, undefined, qa.querySelector('textarea').value);
  else answerAct(qa, reply.dataset.answerChoice, undefined);
  return true;
}
function answerInput(e) {
  const qa = e.target.closest('.qa[data-q]');
  if (qa && e.target.matches('textarea')) answerDraft.texts[`${qa.dataset.to}|${qa.dataset.q}`] = e.target.value;
}
$('view').addEventListener('input', answerInput);
$('panel').addEventListener('input', answerInput);
$('panel').addEventListener('input', (e) => {
  if (e.target.id === 'fix-note') draft.note = e.target.value;
  const pick = e.target.dataset.pick;
  if (pick != null) draft.picked[e.target.checked ? 'add' : 'delete'](Number(pick));
});
/** Older Windows programs don't save text as UTF-8. */
async function textOfFile(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
// The file picker is outside the view, because the view can be drawn again while it is open.
let pickFor = null;
const pickFile = (slug) => {
  pickFor = slug;
  $('pick-file').value = '';
  $('pick-file').click();
};
$('pick-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) await changeFile(pickFor, 'add', { name: file.name, text: await textOfFile(file) });
});
$('view').addEventListener('click', async (e) => {
  if (answerClick(e)) return;
  const fb = e.target.closest('[data-fb]');
  if (fb) {
    const n = Number(fb.dataset.n);
    const act = fb.dataset.fb;
    if (act === 'accept' || act === 'ticket') return feedbackAct(`${n}/${act}`, {});
    if (act === 'reject' || act === 'cancel') {
      fbDraft = { rejecting: act === 'reject' ? n : null, reason: '', error: null, notice: null, busy: false };
      render();
      return $('view').querySelector('#fb-reason')?.focus();
    }
    if (act === 'up' || act === 'down') {
      const list = acceptedNumbers();
      const at = list.indexOf(n);
      const to = act === 'up' ? at - 1 : at + 1;
      const other = act === 'up' ? 'down' : 'up';
      return feedbackAct('order', { order: moved(list, n, to) }, `[data-fb="${to === 0 || to === list.length - 1 ? other : act}"][data-n="${n}"]`);
    }
  }
  const add = e.target.closest('[data-add-file]');
  if (add) return pickFile(add.dataset.addFile);
  if (e.target.closest('[data-connect]')) return openSetup({ connect: { id: state.data.id, name: state.data.name } });
  const copy = e.target.closest('[data-copy]');
  if (!copy) return;
  await navigator.clipboard.writeText(copy.dataset.copy);
  copy.textContent = 'Copied';
  setTimeout(() => (copy.textContent = 'Copy'), 1500);
});
// "toggle" doesn't bubble, so it is caught on the way down.
$('view').addEventListener(
  'toggle',
  (e) => {
    const id = e.target.dataset?.foldId;
    const folds = id && foldsOf(state.data);
    // Browsers also report a lane that is drawn open; only a real change is worth saving.
    if (!id || (folds[id] ?? e.target.defaultOpen) === e.target.open) return;
    folds[id] = e.target.open;
    localStorage.setItem(`lanes:${state.data.id}`, JSON.stringify(folds));
    // The page already shows this, so the next refresh has nothing to redraw.
    const r = route();
    viewHtml = drawView(state.data, { project: r.project, view: r.view });
  },
  true,
);
$('view').addEventListener('click', (e) => {
  const fold = e.target.closest('[data-fold]')?.dataset.fold;
  if (fold) for (const lane of $('view').querySelectorAll('.lane')) lane.open = fold === 'expand';
});
$('view').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-fb-form]');
  if (!form) return;
  e.preventDefault();
  fbDraft.reason = form.elements.reason.value;
  feedbackAct(`${form.dataset.fbForm}/reject`, { reason: fbDraft.reason });
});
// Dragging inside Accepted. The buttons do the same for the keyboard.
let dragging = null;
$('view').addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  dragging = Number(li.dataset.n);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragging));
  li.classList.add('dragging');
});
$('view').addEventListener('dragover', (e) => {
  const li = dragging != null && e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  e.preventDefault();
  for (const x of $('view').querySelectorAll('.over')) x.classList.remove('over');
  li.classList.add('over');
});
$('view').addEventListener('dragend', () => {
  dragging = null;
  for (const x of $('view').querySelectorAll('.over, .dragging')) x.classList.remove('over', 'dragging');
});
$('view').addEventListener('drop', (e) => {
  const li = dragging != null && e.target.closest?.('[data-fb-list] > .fb-item');
  if (!li) return;
  e.preventDefault();
  const list = acceptedNumbers();
  const [n, to] = [dragging, list.indexOf(Number(li.dataset.n))];
  dragging = null;
  if (n !== Number(li.dataset.n)) feedbackAct('order', { order: moved(list, n, to) }, `.fb-item[data-n="${n}"] .card`);
});
$('view').addEventListener('input', (e) => {
  if (e.target.id === 'fb-reason') fbDraft.reason = e.target.value;
  if (e.target.id !== 'doc-q') return;
  docQuery = e.target.value;
  const caret = e.target.selectionStart;
  render();
  $('doc-q')?.focus();
  $('doc-q')?.setSelectionRange(caret, caret);
});
$('view').addEventListener('change', (e) => {
  if (e.target.id !== 'epic') return;
  localStorage.setItem(`epic:${state.data.id}`, e.target.value);
  render();
  $('epic')?.focus();
});
$('refresh').addEventListener('click', async (e) => {
  e.target.disabled = true;
  $('sync').textContent = 'Reading GitHub…';
  await load({ refresh: true });
  e.target.disabled = false;
});
let openPart = route().view === 'specs' ? route().item : null;
const navigate = () => {
  render();
  // The page is drawn again, so the keyboard goes to what was opened, or back to where it was.
  const part = route().view === 'specs' ? route().item : null;
  if (part !== openPart) $(part ? 'detail-title' : `part-${openPart}`)?.focus();
  openPart = part;
  if (state.data?.id !== route().project) {
    viewHtml = '';
    $('view').innerHTML = '<p class="empty">Reading GitHub…</p>';
    load();
  }
};
addEventListener('hashchange', navigate);
addEventListener('popstate', navigate);

state.projects = await fetch('/api/projects').then((r) => r.json());
// The demo has invented projects, so there is nothing to add.
$('manage').hidden = state.projects[0]?.id === 'demo';
render();
await load();
let loadedAt = Date.now();
setInterval(() => {
  const following = route().view === 'home' && state.data?.briefs.some((b) => b.status !== 'approved');
  if (document.hidden || Date.now() - loadedAt < (following ? FOLLOW_MS : POLL_MS) - 100) return;
  loadedAt = Date.now();
  load();
}, FOLLOW_MS);
document.addEventListener('visibilitychange', () => !document.hidden && load());
