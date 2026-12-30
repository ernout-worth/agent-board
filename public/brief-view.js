// A brief on screen: its tiles, the open questions with their answers, and the files that belong to it.
import { points, questions, readBrief, things } from './brief.js';
import { kindOf } from './diagrams.js';
import { nowHtml } from './brief-now.js';
import { approveHtml } from './approve.js';
import { questionsHtml, strayHtml } from './questions.js';
import { esc, markdown } from './markdown.js';
import { choicePlace, focusNextRow, rowLeft, rowPlace } from './merged.js';
import { $, ago, foldsOf, href, ic, inlineMd, keeps, load, loadOverview, refTo, render, route, sayHtml, state, textOfFile } from './shared.js';

export const fileItem = (b, f) => `file/${b.slug}/${f.name}`;
export const briefTag = (b) => `<span class="tag ${b.status === 'approved' ? 'state-done' : 'waits'}">${b.status === 'approved' ? 'Approved' : 'Draft'}</span>`;
/** A file that an open question names is not decided yet. */
const isOpenFile = (f, parts) => (parts.open ?? '').toLowerCase().includes(f.name.toLowerCase());
const fileList = (b, d, files) =>
  files.length ? `<ul class="plain lines">${files.map((f) => `<li><a href="${esc(href({ project: d.id, view: 'home', item: fileItem(b, f) }))}">${esc(f.name)}</a> <span class="muted">${esc(kindOf(f.name))}</span></li>`).join('')}</ul>` : '';

/* What came in while this page was open is marked for two minutes, so you see what a decision changed. */
const NEW_MS = 120_000;
const known = new Map(); // brief -> Map(text -> when it came in)
export function noteNew(d) {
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
let answerDraft = { texts: {}, busy: false, errors: {}, inRow: null };
/** The question that was answered last, and where: a review question that asks nothing stays on the screen as the line that says what you chose. */
export const justAnswered = { to: null, item: null };
// The same for "Approve the brief": which brief is being asked about, and what went wrong.
let approveDraft = { asking: null, busy: false, errors: {} };
keeps(() => Boolean(answerDraft.busy || approveDraft.asking || approveDraft.busy) || Object.values(answerDraft.texts).some((x) => x.trim()));

/** What `questionsHtml` needs to draw buttons for the questions at `to`: the typed text, the error and whether something is being sent. */
export const answerParams = (to, scope, given, extra = {}) => ({ to, scope, given, ago, text: (x) => answerDraft.texts[`${to}|${x.item}`] ?? '', error: (x) => answerDraft.errors[`${to}|${x.item}`] ?? '', busy: answerDraft.busy, ...extra });

/** `opened`: in an opened brief, where the line "Now" at the top says what waits for you; on the Home of a new project there is no such line. */
function openTile(d, b, parts, scope = '', opened = false) {
  const title = opened ? 'Questions about this brief' : 'Still open';
  const count = (n) => (opened ? ` <span class="count">${n}</span>` : '');
  const head = (n) => `<h2 id="${esc(scope)}open-${esc(b.slug)}" tabindex="-1">${ic('ask')}${title}${count(n)}</h2>`;
  const waiting = b.answers ?? [];
  const items = parts.open ? questions(parts.open) : [];
  const draftBrief = b.status === 'draft';
  const stray = waiting.filter((a) => !draftBrief || !items?.some((x) => x.item === a.question));
  const to = `${d.id}/briefs/${b.slug}`;
  const foot = approveHtml(b, { scope, to, ago, asking: approveDraft.asking === to, busy: approveDraft.busy, error: approveDraft.errors[to] ?? '' });
  const open = parts.open ? (items ?? [parts.open]).filter((x) => !waiting.some((a) => a.question === x.item)).length : 0;
  if (!parts.open && !stray.length) {
    const none = opened ? 'None open. This is only about the text of the brief. What waits for you about its plan stands at the top.' : b.status === 'approved' ? 'Nothing. The brief is approved.' : 'No open questions now. The lead writes them here while you talk.';
    return `<section class="t ask is-none">${head(0)}<p class="none">${none}</p>${foot}</section>`;
  }
  // The buttons are for a brief in draft only. The question is the point as written, so the server finds it again.
  // An answer whose question is gone from the page, or one for an approved brief, is shown apart.
  const answer = draftBrief ? answerParams(to, scope, (x) => waiting.find((a) => a.question === x.item) ?? null) : null;
  const body = !parts.open
    ? ''
    : !items
      ? `<div class="md">${markdown(parts.open, d.repo)}</div>`
      : questionsHtml(items, { inline: (t) => inlineMd(t, d), tag: (x) => newTag(ageOf(d, b, x.item)), answer });
  return `<section class="t tone ask">${head(open)}${body}${strayHtml(stray, { ago })}${fileList(b, d, b.files.filter((f) => isOpenFile(f, parts)))}${foot}</section>`;
}

/** The whole brief on fixed places. Wide: 12 columns. Narrow, as in a window next to a chat: one or two. */
export function tilesHtml(d, b, parts, scope = '', opened = false) {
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
    ${openTile(d, b, parts, scope, opened)}
    <section class="t must${parts.must ? ' tone' : ' is-none'}"><h2>${ic('lock')}Non-negotiable</h2>${partHtml(d, b, parts.must, opt('must', 'lock', 'None yet. Must something always be true, whatever else changes? Tell the lead.'))}</section>
    <section class="t fixed"><h2>${ic('pin')}Fixed choices</h2>${partHtml(d, b, parts.fixed, opt('fixed', 'check', 'None yet.'))}</section>
    ${parts.why && parts.words ? `<section class="t whole"><h2>In your own words</h2><div class="md">${markdown(parts.words, d.repo)}</div></section>` : ''}
    ${parts.other.map((s) => `<section class="t whole">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}<div class="md">${markdown(s.text, d.repo, { levels: true })}</div></section>`).join('')}
  </div></div>`;
}

/** What it is going to be like, told as a story. */
export function storyHtml(d, text, canAsk) {
  if (!text && !canAsk) return '';
  return `<section class="tale" aria-labelledby="tale"><h2 id="tale">The story</h2>${
    text ? `<div class="md">${markdown(text, d.repo)}</div>` : `<p class="muted">Not written yet. The lead can tell it from what you decided: who it is for, what happens, and what is better afterwards.</p>${sayHtml(`/team ${refTo(d)} write the story`)}`
  }</section>`;
}

let fileError = null;
export function filesHtml(b, d, parts) {
  const files = b.files.filter((f) => !isOpenFile(f, parts));
  const canAdd = b.status !== 'approved' && d.id !== 'demo';
  if (!files.length && !canAdd) return '';
  const error = fileError?.slug === b.slug ? `<p class="notice" role="alert">${esc(fileError.text)}</p>` : '';
  return `<section class="files"><h2>Diagrams and notes</h2>${fileList(b, d, files) || '<p class="muted">None, and that is fine. You can add Camunda (BPMN), DMN, Mermaid, UML, or a text file.</p>'}${canAdd ? `<p><button type="button" class="quiet" data-add-file="${esc(b.slug)}">Add a file</button></p>` : ''}${error}</section>`;
}
/** A whole brief, for a fold or the ticket window. */
export function briefHtml(b, d, scope = '') {
  const parts = readBrief(b.body);
  return `<div class="brief">${nowHtml(b, d, scope)}${tilesHtml(d, b, parts, scope, true)}${storyHtml(d, parts.story, false)}${filesHtml(b, d, parts)}</div>`;
}

/** A brief that has no card of its own any more, in the panel next to the board: everything it has on Home. */
export const briefPanelHtml = (b, d) => `<header class="panel-head">
      <p><span class="ref">Brief</span> ${briefTag(b)}</p>
      <button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(b.name)}</h2>
    </header>
    <section>${briefHtml(b, d, 'panel-')}</section>`;

export async function changeFile(slug, action, body) {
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


/** Is an answer for `to` (`project/prs/number`) on its way to the server? The fix buttons wait for it. */
export const answerSaving = (to) => answerDraft.busy && answerDraft.sending === to;

/** One answer to an open question of a brief. The server checks it again against the file. */
async function answerAct(qa, choice, own) {
  if (answerDraft.busy) return;
  const key = `${qa.dataset.to}|${qa.dataset.q}`;
  // Of what is answered here only a choice is a row that leaves: a question of a brief, a review or the map stays where it is.
  const place = qa.dataset.to.includes('/choices/') ? choicePlace(qa.dataset.to) : -1;
  answerDraft.busy = true;
  answerDraft.sending = qa.dataset.to;
  answerDraft.errors = {};
  answerDraft.inRow = null;
  render();
  let sent = false;
  let lost = false;
  try {
    // A question of the map is a request (AB-20), checked by the same route; a question of a brief or a review has its own.
    const [url, body] = qa.dataset.kind ? [`/api/projects/${qa.dataset.to}/requests`, { kind: qa.dataset.kind, tab: qa.dataset.tab, question: qa.dataset.q, choice, own }] : [`/api/projects/${qa.dataset.to}/answer`, { question: qa.dataset.q, choice, own, headSha: qa.dataset.head }];
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    delete answerDraft.texts[key];
    Object.assign(justAnswered, { to: qa.dataset.to, item: qa.dataset.q });
    sent = true;
  } catch (e) {
    lost = e instanceof TypeError;
    answerDraft.errors[key] = lost ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  answerDraft.busy = false;
  const before = state.data;
  await load();
  // Decided once, now: a failure whose choice is still on the page is said in its row, and Home never brings it up later.
  // After a refusal only a page read since decides: one that could not be read, or that you left for Overview, still has a choice that is closed.
  // A lost reply is no refusal, wherever you are by then: the answer may be saved, so Home never says it was not.
  if (lost || (!sent && state.data !== before && choiceOnPage(state.data, qa.dataset.to, qa.dataset.q))) answerDraft.inRow = key;
  render();
  // A choice that is answered no longer counts, so the number at "Overview" is read again.
  if (sent) loadOverview();
  if (!sent) return backTo(qa.dataset, choice);
  // A choice that left "Waiting for you" doesn't take you along. An answer that stays in its place gets the focus, so a keyboard user hears it.
  if (!movedOn(qa.dataset.to, place, () => choicePlace(qa.dataset.to))) $(`${qa.dataset.scope}said-${qa.dataset.key}`)?.focus();
}

/** When the row at `place` of "Waiting for you" on Home is gone, the keyboard goes on as after a merge. Says whether it did. */
function movedOn(to, place, placeNow) {
  if (place < 0) return false;
  const r = route();
  if (r.view !== 'home' || r.item || r.project !== to.split('/')[0] || placeNow() >= 0) return false;
  focusNextRow(place);
  return true;
}

/** A refused answer: the redraw took the keyboard off the control that sent it, so it goes back there, and the page does not move. */
function backTo({ to, q, scope }, choice) {
  if (document.activeElement && document.activeElement !== document.body) return;
  const qa = [...document.querySelectorAll('.qa[data-to]')].find((x) => x.dataset.to === to && x.dataset.q === q && x.dataset.scope === scope);
  const control = choice === undefined ? qa?.querySelector('textarea') : [...(qa?.querySelectorAll('[data-answer-choice]') ?? [])].find((x) => x.dataset.answerChoice === choice);
  control?.focus({ preventScroll: true });
}

/** Is the choice at `to` (`project/choices/n`), with this question, among what was read of project `d`? */
function choiceOnPage(d, to, item) {
  const [project, kind, n] = to.split('/');
  return kind === 'choices' && d?.id === project && (d.choices ?? []).some((c) => c.n === Number(n) && c.item === item);
}

/**
 * The answers to a choice of this project that were refused while the choice left the page: the row that would say why is gone, so Home says it,
 * with what was typed. It stays until the next answer is sent.
 */
export function refusedChoicesHtml(d) {
  return Object.entries(answerDraft.errors)
    .map(([key, error]) => {
      const [to, ...rest] = key.split('|');
      const item = rest.join('|');
      const [project, kind] = to.split('/');
      if (project !== d.id || kind !== 'choices' || key === answerDraft.inRow || choiceOnPage(d, to, item)) return '';
      const own = answerDraft.texts[key];
      return `<p class="notice" role="alert">Your answer to “${esc(item.replace(/\*\*|`/g, ''))}” was not saved. ${esc(error)}${own ? ` You wrote: “${esc(own)}”` : ''}</p>`;
    })
    .join('');
}

/** "Approve the brief": first the question, then a request. The server checks it again against the files. */
async function approveAct(box, step) {
  const to = box.dataset.to;
  const id = `${box.dataset.scope}approve-${to.split('/').pop()}`;
  if (approveDraft.busy) return;
  if (step !== 'yes') {
    approveDraft.asking = step === 'ask' ? to : null;
    approveDraft.errors = {};
    render();
    $(step === 'ask' ? `${id}-yes` : id)?.focus();
    return;
  }
  // Only a brief's own window has a scope. Its row on Home, under the window, leaves all the same.
  const url = href({ project: to.split('/')[0], view: 'home', item: `brief-${to.split('/').pop()}` });
  const place = box.dataset.scope ? rowPlace(url) : -1;
  approveDraft.busy = true;
  approveDraft.errors = {};
  render();
  let sent = false;
  try {
    const res = await fetch(`/api/projects/${to}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!res.ok) throw new Error(await res.text());
    $('said').textContent = (await res.json()).message;
    sent = true;
  } catch (e) {
    approveDraft.errors[to] = e instanceof TypeError ? 'The board’s server did not answer. Reload the page to see whether it went through.' : e.message;
  }
  approveDraft.busy = false;
  approveDraft.asking = null;
  await load();
  render();
  // What you approved stays where the button was, on Home too, so the keyboard goes to the line that says so, or back to the button.
  if (!sent) return $(id)?.focus();
  // A row that left under the window counts when the window closes.
  if (place >= 0 && rowPlace(url) < 0) rowLeft(url, place);
  $(`${id}-said`)?.focus();
}

// Answers are given on Home and in a brief's own window, so both listen.
export function answerClick(e) {
  // "To the questions" in the line "Now": the heading of its own brief gets the keyboard. A link would leave the page.
  const goto = e.target.closest('[data-brief-goto]');
  if (goto) {
    const at = $(goto.dataset.briefGoto);
    at?.focus({ preventScroll: true });
    at?.scrollIntoView();
    return true;
  }
  const approve = e.target.closest('[data-approve-ask], [data-approve-yes], [data-approve-no]');
  if (approve) {
    approveAct(approve.closest('.approve'), approve.dataset.approveAsk != null ? 'ask' : approve.dataset.approveYes != null ? 'yes' : 'no');
    return true;
  }
  let reply = e.target.closest('[data-answer-choice], [data-answer-send]');
  if (!reply) {
    // The whole tile of an answer picks it, but not a click on a link, and not the end of selecting text.
    const tile = e.target.closest('li.pick');
    if (!tile || e.target.closest('a') || globalThis.getSelection?.().toString()) return false;
    reply = tile.querySelector('[data-answer-choice]');
    if (!reply || reply.disabled) return true;
  }
  // The second click of a double click answers nothing: the next question may have taken the place under the mouse.
  if (e.detail > 1) return true;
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

// The file picker is outside the view, because the view can be drawn again while it is open.
let pickFor = null;
export const pickFile = (slug) => {
  pickFor = slug;
  $('pick-file').value = '';
  $('pick-file').click();
};
$('pick-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) await changeFile(pickFor, 'add', { name: file.name, text: await textOfFile(file) });
});

// The same buttons are on Home, so the page listens too.
$('view').addEventListener('click', (e) => {
  if (answerClick(e)) return;
  const add = e.target.closest('[data-add-file]');
  if (add) pickFile(add.dataset.addFile);
});
