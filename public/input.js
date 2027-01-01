// The screen Input: ideas, feedback and bug reports in one list, one of them open, and the panel to add one.
import { TEST_KINDS } from './kinds.js';
import { esc, markdown } from './markdown.js';
import { slugOf } from './map.js';
import { markHtml, partTagHtml, starGlyph, starName, starsHtml } from './marks.js';
import { choiceFor, inChoice, mapWithModules, partFilterHtml, partsOf, partTagsHtml, WHOLE } from './parts.js';
import { screenHeadHtml } from './screen-head.js';

const MAX_REASON = 300;
export const MAX_ADD = 2000;
/** A group shows its first rows and counts the rest. */
export const SHOWN = 20;

/** The three kinds: the tag of a row, the button of the bar, and where something you added came from. */
export const KINDS = [
  { id: 'idea', tag: 'Idea', many: 'Ideas', yours: 'Your idea', none: 'No ideas' },
  { id: 'feedback', tag: 'Feedback', many: 'Feedback', yours: 'Your feedback', none: 'No feedback' },
  { id: 'bug', tag: 'Bug', many: 'Bugs', yours: 'Your bug report', none: 'No bugs' },
];
/** Which of the three kinds a row stands under. A point from a test keeps the tester's own word as its label. */
const POINT_KINDS = { improvement: 'idea', question: 'feedback', bug: 'bug' };
const filterOf = (x) => (x.point ? POINT_KINDS[x.type] : x.type);
const kindOf = (x) => KINDS.find((k) => k.id === filterOf(x));
/** What names a row: the number of its issue, or for a point from a test, which has none, its own id. */
const keyOf = (x) => String(x.id ?? x.number);
/** A point's kind is one of the tester's, which has its own words. */
const tagOf = (x) => (x.point ? TEST_KINDS[x.type] : kindOf(x).tag);
/** "From a test", with a link that opens the report on Tests. */
const fromTest = (x, r, ui) => `<a id="input-from-${x.id}" href="${esc(ui.href({ project: r.project, view: 'tests' }))}" data-want-spot="report-${x.point.report}" data-open-fold="tests/${x.point.report}">From a test</a>`;
const dropButton = (x, fb) => `<button type="button" class="quiet" id="input-drop-${x.id}" data-fb="drop" data-n="${x.id}"${fb.busy ? ' disabled' : ''}>Drop<span class="visually-hidden"> ${esc(x.name)}</span></button>`;
/** What you can do with a point from a test: a ticket of it where there is a repository, or drop it. Nothing once the lead has it. */
const pointButtons = (x, fb, repo) => {
  if (x.point.asked) return `<span class="muted" id="input-asked-${x.id}" tabindex="-1">The lead is writing the ticket</span>`;
  const ticket = repo ? `<button type="button" class="quiet" id="input-ticket-${x.id}" data-fb="point-ticket" data-n="${x.id}"${fb.busy ? ' disabled' : ''}>Make ticket<span class="visually-hidden"> of ${esc(x.name)}</span></button>` : '';
  return `${ticket}${dropButton(x, fb)}`;
};
const dropForm = (x, fb) => fb.rejecting !== x.id ? '' : `<form class="fb-reject" data-drop-form="${x.id}">
      <label for="fb-reason">Why do you drop it? <span class="muted">(you may leave this empty)</span></label>
      <input id="fb-reason" name="reason" maxlength="${MAX_REASON}" value="${esc(fb.reason ?? '')}" autocomplete="off">
      <p class="hint">This stays on this computer. Nothing goes to GitHub.</p>
      ${fb.error ? `<p class="notice" role="alert">${esc(fb.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit" id="input-send-${x.id}"${fb.busy ? ' disabled' : ''}>Drop it</button><button type="button" class="quiet" id="input-cancel-${x.id}" data-fb="keep" data-n="${x.id}">Cancel</button></div></form>`;

/** A report with the rejected label that GitHub has not closed yet: its rejection stopped halfway. */
export const unfinished = (x) => x.source === 'app' && x.column === 'rejected' && !x.closedAt;
/** What still waits for something: the numbers in the bar count these. */
const isOpen = (x) => unfinished(x) || !['done', 'rejected'].includes(x.column);

/** A report that waits for you: new, or with a rejection to finish. */
const waits = (x) => x.column === 'new' || unfinished(x);
/** A filter that hides something that waits for you says so, and says which (docs/design/filters.md). */
const NAMED = 3;
function hiddenHtml(hidden) {
  if (!hidden.length) return '';
  const names = hidden.slice(0, NAMED).map((x) => `“${esc(x.name)}”`).join(', ');
  const rest = hidden.length > NAMED ? ` and ${hidden.length - NAMED} more` : '';
  return `<p class="hides"><strong>This filter hides ${hidden.length === 1 ? '1 report that waits' : `${hidden.length} reports that wait`} for you:</strong> ${names}${rest}.
    <button type="button" class="quiet" id="input-show-hidden" data-in-all>Show all</button></p>`;
}

const GROUPS = [
  { id: 'halfway', title: 'Rejection not finished', hint: 'GitHub stopped halfway. Reject it again to finish.', has: unfinished },
  { id: 'unrated', title: 'New, no stars yet', has: (x) => isOpen(x) && !unfinished(x) && !x.stars },
  { id: 'rated', title: 'By your stars', has: (x) => isOpen(x) && !unfinished(x) && x.stars > 0 },
  { id: 'done', title: 'Done', folded: true, empty: 'Nothing is done yet.', has: (x) => x.column === 'done' },
  { id: 'rejected', title: 'Rejected', folded: true, empty: 'Nothing was rejected.', has: (x) => x.column === 'rejected' && !unfinished(x) },
];

/** The mark of the column a ticket is in. A column that is not here has not started. */
const TICKET_MARKS = { building: 'making', prereview: 'making', review: 'you', done: 'holds' };

/** The stars of a row: three buttons while it waits for something, and after that only what it got. A point from a test has no issue, so no stars. */
export function starsFor(x, busy) {
  if (x.point) return '';
  if (!isOpen(x) || unfinished(x)) return x.stars ? starsHtml(x.stars) : '';
  return `<span class="stars" role="group" aria-label="Stars for ${esc(x.name)}">${[1, 2, 3].map((k) => `<button type="button" class="star" id="input-star-${k}-${x.number}" data-star="${k}" data-n="${x.number}" aria-label="${starName(k)}" aria-pressed="${k === x.stars}"${busy ? ' disabled' : ''}>${starGlyph(k <= x.stars)}</button>`).join('')}</span>`;
}

/** What went wrong with a click on this row, with "Try again" when it was the stars. */
const failedHtml = (x, fb) => {
  const again = fb.retry === undefined ? '' : ` <button type="button" class="quiet" id="input-again-${x.number}" data-star-again="${fb.retry}" data-n="${x.number}"${fb.busy ? ' disabled' : ''}>Try again</button>`;
  return `<p class="notice" role="alert">${esc(fb.notice)}${again}</p>`;
};

const ticketButton = (x, fb) => `<button type="button" class="quiet" id="input-ticket-${x.number}" data-idea-ticket data-n="${x.number}"${fb.busy ? ' disabled' : ''}>Make ticket</button>`;

/**
 * `f`: { items }, or nothing for a project without Input. `ticketColumns`: board column titles by id.
 * `ui`: href(route), ic(name), ago(time), fb: { rejecting, reason, error, notice, at (the row the notice is about), busy }, kind ('' is all), part, more (ids of groups that show all), unfolded (ids of
 * folded groups that are open), notice.
 */
export function inputHtml(d, r, f, item, ticketColumns, ui) {
  if (!f) return `<div class="docs"><p class="empty">This project has no reports or ideas.</p></div>`;
  const about = mapWithModules(d.map?.text);
  const open = item && f.items.find((x) => keyOf(x) === item);
  if (open) return openHtml(d, r, open, ticketColumns, ui);
  const fb = ui.fb ?? {};
  const found = about ? new Map(f.items.map((x) => [x, partsOf(x.body, about.map)])) : null;
  const kind = KINDS.some((k) => k.id === ui.kind) ? ui.kind : '';
  const part = about ? choiceFor(ui.part, about.modules) : '';
  const shown = f.items.filter((x) => (!kind || filterOf(x) === kind) && (!found || inChoice(found.get(x), part, about.modules)));
  const drawn = (id, rows) => (ui.more?.has(id) || rows.length <= SHOWN ? rows : rows.slice(0, SHOWN));
  // The ids that start with "input-" give the keyboard its place back after a redraw (app.js).
  const btn = (act, x, label) => `<button type="button" class="quiet" id="input-${act}-${x.number}" data-fb="${act}" data-n="${x.number}"${fb.busy ? ' disabled' : ''}>${label}</button>`;
  const ticketOf = (x) => x.ticket ? `<a id="input-card-${x.number}" href="${esc(ui.href({ project: r.project, view: 'board', item: x.ticket.id }))}">${esc(x.ticket.key ?? `#${x.number}`)}</a>${markHtml(TICKET_MARKS[x.ticket.column] ?? 'later', ticketColumns[x.ticket.column] ?? x.ticket.column)}` : '';
  const actions = (x) => {
    if (x.point) return pointButtons(x, fb, d.repo);
    // A rejection that stopped halfway has its label but is still open: it can be rejected again, to finish it.
    if (unfinished(x)) return btn('reject', x, 'Reject it again');
    if (x.column === 'new') return `${btn('accept', x, 'Accept')}${btn('reject', x, 'Reject')}`;
    if (x.column === 'accepted') return x.source === 'app' ? `${btn('ticket', x, 'Make ticket')}${btn('reject', x, 'Reject')}` : ticketButton(x, fb);
    return ticketOf(x);
  };
  const form = (x) => x.point ? dropForm(x, fb) : fb.rejecting !== x.number ? '' : `<form class="fb-reject" data-fb-form="${x.number}">
      <label for="fb-reason">Why do you reject it?</label>
      <input id="fb-reason" name="reason" maxlength="${MAX_REASON}" value="${esc(fb.reason ?? '')}" autocomplete="off" required>
      <p class="hint">This goes on the issue on GitHub, so write no names.</p>
      ${fb.error ? `<p class="notice" role="alert">${esc(fb.error)}</p>` : ''}
      <div class="fb-actions"><button type="submit" id="input-send-${x.number}"${fb.busy ? ' disabled' : ''}>Reject it</button><button type="button" class="quiet" id="input-cancel-${x.number}" data-fb="cancel" data-n="${x.number}">Cancel</button></div></form>`;
  const from = (x) => {
    if (x.point) return [fromTest(x, r, ui), ...[x.epic ? `epic ${x.epic.name}` : null, ui.ago(x.createdAt)].filter(Boolean).map(esc)].join(' · ');
    const source = x.source === 'app' ? `From the app${x.page ? `, page ${x.page}` : ''}` : kindOf(x).yours;
    return [source, x.epic ? `epic ${x.epic.name}` : null, ui.ago(x.createdAt)].filter(Boolean).map(esc).join(' · ');
  };
  // What went wrong with a click stands on the row it was made on. Above the list only when that row is not drawn.
  let onRow = false;
  const failed = (x) => {
    if (!fb.notice || fb.at !== (x.id ?? x.number)) return '';
    onRow = true;
    return failedHtml(x, fb);
  };
  const row = (x) => {
    let links = 0;
    const tags = found ? partTagsHtml(found.get(x), { href: (name) => ui.href({ project: r.project, view: 'specs', item: slugOf(name) }) }).replace(/<a /g, () => `<a id="input-part-${x.number}-${links++}" `) : '';
    return `<li class="in-row${x.column === 'new' ? ' to-accept' : ''}" data-n="${keyOf(x)}">
      <span class="in-stars">${starsFor(x, fb.busy)}</span>
      <span class="in-kind"><span class="tag">${tagOf(x)}</span></span>
      <span class="in-what"><a class="in-name" id="input-row-${keyOf(x)}" href="${esc(ui.href({ project: r.project, view: 'feedback', item: keyOf(x) }))}">${esc(x.name)}</a><span class="muted">${from(x)}</span></span>
      <span class="in-end">${tags}${actions(x)}</span>${form(x)}${failed(x)}</li>`;
  };
  const group = (g) => {
    const rows = shown.filter(g.has);
    // A group that nothing falls in is only there when it is folded: its number says so.
    // Where nothing comes from GitHub, nothing is ever done or rejected.
    if (!rows.length && (!g.folded || f.local)) return '';
    const some = drawn(g.id, rows);
    const rest = some.length === rows.length ? '' : `<p><button type="button" class="quiet" id="input-more-${g.id}" data-in-more="${g.id}">Show ${rows.length - SHOWN} more</button></p>`;
    const list = rows.length ? `<ul class="in-list">${some.map(row).join('')}</ul>${rest}` : `<p class="muted">${g.empty}</p>`;
    const count = `<span class="count">${rows.length}</span>`;
    // Drawn open again after a redraw, also the one that "Show more" inside it asks for.
    if (g.folded) return `<details class="in-group in-${g.id}" data-in-fold="${g.id}"${ui.unfolded?.has(g.id) ? ' open' : ''}><summary id="input-fold-${g.id}"><h2>${g.title} ${count}</h2></summary>${list}</details>`;
    return `<section class="in-group in-${g.id}" aria-label="${g.title}"><h2>${g.title} ${count}</h2>${g.hint ? `<p class="hint">${g.hint}</p>` : ''}${list}</section>`;
  };

  const whole = f.items.filter(isOpen);
  const seg = (id, label, rows) => `<button type="button" id="input-kind-${id || 'all'}" data-in-kind="${id}" aria-pressed="${id === kind}">${label} <span class="count">${rows.length}</span></button>`;
  // Where nothing may go to GitHub there is nothing to add.
  const add = f.local ? '' : `<button type="button" id="input-add" data-in-add>Add</button>`;
  const filters = `<div class="bar-left"><div class="seg" role="group" aria-label="Show">${seg('', 'All', whole)}${KINDS.map((k) => seg(k.id, k.many, whole.filter((x) => filterOf(x) === k.id))).join('')}</div>
    ${found ? partFilterHtml([...found.values()], about.modules, part) : ''}</div>`;
  // With nothing at all there is one line, and no bar with four zeros.
  const bar = `<div class="bar">${f.items.length ? filters : '<div class="bar-left"></div>'}${add}</div>`;
  let list;
  if (!f.items.length && f.local) list = `<p class="none-line" id="input-none" tabindex="-1">No point from a test is waiting. A bug the tester is sure of comes here by itself, and other points when you send them from Tests.</p>`;
  else if (!f.items.length) list = `<p class="none-line">Nothing here yet. Write your first idea with “Add”. Reports from the app of ${esc(d.name)} come here by themselves.</p>`;
  else if (!shown.length) {
    const name = !part ? null : part.startsWith('m:') ? part.slice(2) : { whole: WHOLE, other: 'other parts', none: 'what has no part yet' }[part];
    list = `<p class="none-line">${KINDS.find((k) => k.id === kind)?.none ?? 'Nothing'}${name ? ` for ${esc(name)}` : ''}. <button type="button" class="quiet" id="input-show-all" data-in-all>Show all${whole.length ? ` ${whole.length}` : ''}</button></p>`;
  } else list = GROUPS.map(group).join('');
  // A refusal stands in the form it was sent with. When that row is gone by now, as a point can be, it stands above the list.
  const lost = fb.error && !f.items.some((x) => keyOf(x) === String(fb.rejecting)) ? fb.error : null;
  const above = fb.notice && !onRow ? fb.notice : lost;
  const said = `${ui.notice ? `<p class="notice" role="status">${esc(ui.notice)}</p>` : ''}${above ? `<p class="notice" role="alert">${esc(above)}</p>` : ''}`;
  return `<div class="input">${screenHeadHtml(f.local ? 'feedbackLocal' : 'feedback', d)}${bar}${hiddenHtml(f.items.filter((x) => waits(x) && !shown.includes(x)))}${said}${list}</div>`;
}

/** A point from a test, opened: what the tester wrote. The screenshot is on Tests. */
function pointHtml(d, r, x, ui) {
  const fb = ui.fb ?? {};
  const p = x.point;
  const part = (title, html) => (html ? `<h2>${title}</h2>${html}` : '');
  const text = (v) => (v ? `<p>${esc(v)}</p>` : '');
  return `<div class="docs">${fb.notice && fb.at === x.id ? failedHtml(x, fb) : ''}<a class="m-back" href="${esc(ui.href({ project: r.project, view: 'feedback' }))}">${ui.ic('back')}Back to Input</a>
    <h1>${esc(x.name)}</h1>
    <p class="docs-meta"><span class="tags"><span class="tag">${tagOf(x)}</span></span> ${fromTest(x, r, ui)}</p>
    <p class="docs-meta">Epic: ${x.epic ? `<a href="${esc(x.epic.url)}" target="_blank" rel="noopener noreferrer">${esc(x.epic.name)} (#${x.epic.number})</a>` : 'No epic'}</p>
    <div class="fb-actions">${pointButtons(x, fb, d.repo)}</div>${dropForm(x, fb)}
    <div class="md page">${text(p.plain)}${part('Steps', p.steps.length ? `<ol>${p.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '')}${part('Should have happened', text(p.expected))}${part('Happened', text(p.seen))}${part('Source', text(p.source))}${p.width ? `<p class="muted">${p.width} wide</p>` : ''}</div></div>`;
}

function openHtml(d, r, x, ticketColumns, ui) {
  if (x.point) return pointHtml(d, r, x, ui);
  const fb = ui.fb ?? {};
  const yours = x.source === 'user';
  const tags = [kindOf(x).tag, x.level, x.env].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  return `<div class="docs">${fb.notice && fb.at === x.number ? failedHtml(x, fb) : ''}<a class="m-back" href="${esc(ui.href({ project: r.project, view: 'feedback' }))}">${ui.ic('back')}Back to Input</a>
    <h1>${esc(x.name)}</h1>
    <p class="docs-meta"><span class="tags">${tags}</span> <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open issue #${x.number} on GitHub</a></p>
    ${starsFor(x, fb.busy) ? `<p class="docs-meta">${starsFor(x, fb.busy)}</p>` : ''}
    ${yours ? `<p class="docs-meta">Epic: ${x.epic ? `<a href="${esc(x.epic.url)}" target="_blank" rel="noopener noreferrer">${esc(x.epic.name)} (#${x.epic.number})</a>` : 'No epic'}</p>` : ''}
    ${x.ticket ? `<p class="docs-meta">Ticket: ${esc(ticketColumns[x.ticket.column] ?? x.ticket.column)}</p>` : ''}
    ${yours && x.column === 'accepted' ? `<div class="fb-actions">${ticketButton(x, fb)}</div>` : ''}
    <div class="md page">${markdown(x.body, d.repo)}</div></div>`;
}

/** The inside of the panel "Add". `draft`: { kind, text, part, stars, busy, error, unknown (no answer came) }; `modules`: the modules of the map, or none. */
export function addHtml(draft, modules = []) {
  const off = draft.busy ? ' disabled' : '';
  const radios = KINDS.map((k) => `<label><input type="radio" name="kind" id="add-kind-${k.id}" value="${k.id}"${k.id === draft.kind ? ' checked' : ''}${off}> ${k.tag}</label>`).join('');
  const part = modules.length ? `<div class="field"><label for="add-part">Part <span class="muted">(you may leave this open)</span></label>
      <select id="add-part" name="part"${off}><option value="">No part yet</option>${modules.map((m) => `<option${m === draft.part ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></div>` : '';
  return `<header class="panel-head"><h2 id="add-title">Add</h2><button type="button" class="quiet" data-add-close${off}>Close</button></header>
    <form id="add-form-input"><section>
      <fieldset class="in-radios"><legend>What is it?</legend>${radios}</fieldset>
      <div class="field"><label for="add-text">What do you want, or what went wrong?</label>
        <textarea id="add-text" name="text" rows="5" maxlength="${MAX_ADD}" aria-describedby="add-hint">${esc(draft.text)}</textarea></div>
      ${part}
      <fieldset class="in-radios"><legend>How much do you want it?</legend>
        <span class="stars">${[1, 2, 3].map((k) => `<button type="button" class="star" id="add-star-${k}" data-add-star="${k}" aria-label="${starName(k)}" aria-pressed="${k === draft.stars}"${off}>${starGlyph(k <= draft.stars)}</button>`).join('')}</span>
        <p class="muted">Without stars it stands on top, under “New, no stars yet”.</p></fieldset>
      <p class="muted" id="add-hint">This goes to GitHub, as an issue in this project's private repository. Write no names.</p>
      ${draft.error ? `<p class="notice" role="alert"><strong>${draft.unknown ? 'It is not known whether this was added.' : 'This was not added.'}</strong> ${esc(draft.error)} Your text is still here.</p>` : ''}
      <p class="actions"><button type="submit" id="add-send"${off}>${draft.busy ? 'Adding…' : 'Add to the list'}</button><button type="button" class="quiet" data-add-close${off}>Cancel</button></p>
    </section></form>`;
}
