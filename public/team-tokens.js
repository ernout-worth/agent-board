// "Where the tokens go" on Team (AB-129): a bar per step of the process, the tickets that took the most, and what stands under no
// step. Text in, text out; the numbers come from `tokenNumbers` in src/team-numbers.mjs. A bar and a total hold new tokens only:
// those from memory stand apart and are never added up. What the board does not know it says (docs/design/not-known.md).
import { esc } from './markdown.js';
import { plural } from './report-view.js';

const NAMES = { brief: 'Brief', design: 'Design', plan: 'Plan', build: 'Building', review: 'Review', repair: 'Repair', lookback: 'Look-back' };
const SMALL = 50_000;

/** "2.4 M", "under 0.1 M" or "none"; from ten million on without a decimal for what comes from memory. */
export function amount(n, whole = false) {
  if (!n) return 'none';
  if (n < SMALL) return 'under 0.1 M';
  const millions = n / 1e6;
  return `${whole && millions >= 9.95 ? Math.round(millions).toLocaleString('en-US') : millions.toFixed(1)} M`;
}

/**
 * How sure an amount is, in front of it. What is in doubt can be too much as well as too little, so that is "about" and never "at least".
 * With `settled` false the block says once, at the top, that nothing is certain.
 */
const before = (cell, settled = true) => (cell.unsure && settled ? 'about ' : cell.atLeast ? 'at least ' : '');
/** Zero has words of its own: with something missing or in doubt it is not sure that there was none. */
const fresh = (cell, settled) => (!cell.measured ? 'not measured' : cell.fresh ? `${before(cell, settled)}${amount(cell.fresh)}` : before(cell, settled) ? 'none counted' : 'none');
const memory = (cell, settled) => (cell.memory ? `${before(cell, settled)}${amount(cell.memory, true)}` : 'none');
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** What is missing from a number, or '' when nothing is. `split` is only about repair. */
function missingText(cell, step) {
  const parts = [
    cell.gone && `${plural(cell.gone, 'session')} ${cell.gone === 1 ? 'is' : 'are'} gone, or not counted yet`,
    cell.part && `of ${plural(cell.part, 'session')} a part is missing`,
    step === 'repair' && cell.split && 'a report may be lost, so some repair can stand under Building',
  ].filter(Boolean);
  return parts.length ? `${capital(parts.join('; '))}.` : '';
}

const isEmpty = (row) => ['last', 'before'].every((name) => !row[name].sessions && !row[name].atLeast);
const width = (n, most) => (most ? (100 * n) / most : 0).toFixed(1);

function stepHtml(row, most, settled) {
  const name = `<span class="tk-name">${NAMES[row.step]}</span>`;
  if (row.inLead) return `<li>${name}<span class="tk-wide muted">Not measured: it is part of the lead</span></li>`;
  const { last } = row;
  const why = missingText(last, row.step);
  const bar = (cell, prev) => (cell.measured && cell.fresh ? `<i${prev ? ' class="is-before"' : ''} style="width:${width(cell.fresh, most)}%"></i>` : '');
  return `<li>${name}<span class="tk-bar" aria-hidden="true">${bar(last)}${bar(row.before, true)}</span>
    <span class="tk-value"><strong>${capital(fresh(last, settled.last))}</strong> <span class="muted">before: ${fresh(row.before, settled.before)}</span></span>
    <span class="tk-memory muted">${last.memory ? `+ ${memory(last, settled.last)}<span class="tk-word"> from memory</span>` : ''}</span>${why ? `<span class="tk-why muted">${why}</span>` : ''}</li>`;
}

const UNSEEN = 'the board did not see what a session worked on then';

function stepsHtml(t, settled) {
  const rows = t.steps.filter((row) => row.inLead || !isEmpty(row));
  const none = t.steps.filter((row) => !row.inLead && isEmpty(row)).map((row) => NAMES[row.step]);
  const most = Math.max(...t.steps.flatMap((row) => [row.last.fresh, row.before.fresh]));
  const top = t.most && !t.counting && settled.last ? `: ${NAMES[t.most.step].toLowerCase()} takes the most${t.most.sure ? '' : ', as far as the board can tell'}` : '';
  const about = t.steps.some((row) => (settled.last && row.last.unsure) || (settled.before && row.before.unsure));
  return `<div class="tk-box"><h4>Per step${top}</h4>
    <p class="tk-key muted" aria-hidden="true"><span><i></i>Last 14 days</span><span><i class="is-before"></i>The 14 days before</span></p>
    <ul class="tk-steps"><li class="tk-head muted" aria-hidden="true"><span>Step</span><span></span><span>New tokens</span><span>Also from memory</span></li>${rows.map((row) => stepHtml(row, most, settled)).join('')}</ul>
    ${none.length ? `<p class="muted">No tokens counted in these 28 days for: ${none.join(', ')}.</p>` : ''}
    ${about ? `<p class="muted">“About”: for a part of it ${UNSEEN}, so that part can belong to another step.</p>` : ''}
    <p class="muted">M is a million. The bars show new tokens only. “From memory” is text the model had read before: much cheaper, so don’t add the two up.</p></div>`;
}

function standsOutHtml(t, d, link) {
  const { standsOut } = t.tickets;
  if (!standsOut || t.counting) return '';
  const { id, rounds, roundsAtLeast, mostRepair, repair } = standsOut;
  const back = rounds ? ` It came back from the review ${roundsAtLeast ? 'at least ' : ''}${rounds === 1 ? 'once' : `${rounds} times`}.` : '';
  return `<p><strong>${link(d, 'tokens-out', id, true)} stands out.</strong> It took at least three times as much as the middle one of the finished tickets.${back}${mostRepair ? ` More than half of its tokens, ${amount(repair)}, went to repair.` : ''}</p>`;
}

function ticketsHtml(t, d, link) {
  const head = '<h4>The tickets that took the most new tokens</h4>';
  if (t.total.last.unsettled) return `${head}<p>Not known yet: for more than half of these tokens ${UNSEEN}. The list comes when the board knows more.</p>`;
  const { list, several, atLeast } = t.tickets;
  const rows = list.map((r) => `<li>${link(d, 'tokens', r.id)} <span class="tk-end">${fresh({ ...r, measured: true })}</span></li>`).join('');
  const none = atLeast ? 'Not measured: the sessions are gone, or not counted yet.' : 'No session of one ticket used tokens in these 14 days.';
  return `${head}${rows ? `<ul class="tk-list">${rows}</ul>` : `<p>${none}</p>`}
    ${rows && atLeast ? '<p class="muted">Of some tickets a session is missing, so another one can have taken more.</p>' : ''}
    ${several.sessions || several.atLeast ? `<p class="muted">Sessions with more than one ticket: ${fresh(several)}. That is not divided.</p>` : ''}
    ${standsOutHtml(t, d, link)}`;
}

/** The lead and the sessions without a step: each its own amount, outside the total. */
function apartHtml(t, settled) {
  const row = (cells, name) => (isEmpty(cells) ? '' : `<li><span>${name}</span> <span class="tk-end">${capital(fresh(cells.last, settled.last))}</span>
    <span class="tk-why muted">Before: ${fresh(cells.before, settled.before)}. From memory: ${memory(cells.last, settled.last)}. ${missingText(cells.last)}</span></li>`);
  const n = t.other.last.sessions;
  const rows = row(t.lead, '<strong>The lead</strong>, who works on everything at once') + row(t.other, `<strong>${n ? plural(n, 'session') : 'Sessions'}</strong> without a ticket or a step the board knows`);
  return rows ? `<h4>Not under a step</h4><p class="muted">Not in the total above.</p><ul class="tk-list">${rows}</ul>` : '';
}

/** Above the numbers: what makes all of them less certain. */
function noticesHtml(t) {
  const { last, before: earlier } = t.total;
  const unsettled = last.unsettled && earlier.unsettled ? 'in both periods' : last.unsettled ? 'in the last 14 days' : earlier.unsettled ? 'in the 14 days before' : '';
  return [
    t.counting && 'The board is still counting for the first time, so these numbers are too low.',
    unsettled && `For more than half of the tokens ${unsettled} ${UNSEEN}. How they are divided over the steps is not certain yet.`,
    t.missing && `The board has no numbers of ${plural(t.missing, 'session')}, so ${t.missing === 1 ? 'it is' : 'they are'} not in here.`,
    t.unread && 'The board could not read every session just now, so tokens can stand in the wrong place here.',
    t.roundsUnread && 'The board can’t read the kept review rounds, so repair can stand under Building.',
  ].filter(Boolean).map((text) => `<p class="notice">${text}</p>`).join('');
}

const UNKNOWN = {
  sessions: 'Not known. The board found no sessions of Claude on this computer, so it can’t say what the tokens were for.',
  numbers: 'Not known. The board can’t read the tokens it counted.',
};

/** The block. `t` is what `tokenNumbers` gave; `link(d, fold, id, short)` makes the link to a ticket. */
export function tokensHtml(d, t, link) {
  if (!t) return '';
  const head = '<h3 id="team-tokens">Where the tokens go</h3>';
  if (t.unknown) return `${head}<p>${esc(UNKNOWN[t.unknown])}</p>`;
  const { last, before: earlier } = t.total;
  const nothing = [...t.steps, t.lead, t.other].every(isEmpty);
  if (nothing) return `${head}${noticesHtml(t)}${t.counting ? '' : '<p>No tokens were counted in these 28 days.</p>'}`;
  const settled = { last: !last.unsettled, before: !earlier.unsettled };
  const total = `<p>${last.measured ? `<strong>${last.fresh ? capital(fresh(last, settled.last)).replace(/ M$/, ' million') : 'No'}</strong> new tokens ${last.fresh || !last.atLeast ? '' : 'counted '}in the steps.` : 'Not measured in the steps.'} <span class="muted">Before: ${fresh(earlier, settled.before).replace(/ M$/, ' million')}.</span></p>`;
  return `${head}${total}${noticesHtml(t)}<div class="tk-two">${stepsHtml(t, settled)}<div class="tk-box">${ticketsHtml(t, d, link)}${apartHtml(t, settled)}</div></div>`;
}

/** What the words of this block mean, for "How this is counted". */
export const TOKENS_COUNTED = `<h3>Where the tokens go</h3>
  <p>Counted from the sessions of Claude on this computer: only amounts and times, never what was said. A token counts on the day it was used, whatever happened to the ticket later.</p>
  <p>New tokens are what the model read for the first time and what it wrote. “From memory” is text it had read before and reads again, which is much cheaper. When a session goes on after a long pause, it reads its text again, and that counts as new.</p>
  <p>The step comes from the role and the work in the name of a session. A coder is building until the first report about the pull request, and repairing after it. The reviewer types the time of a report, so it can be off. The security specialist always counts as review. A session with more than one ticket counts in its step and is not divided over the tickets.</p>
  <p>The lead can work for more than one project, but counts in one: where most of its sessions run. A brief is written in the chat with the lead, so it is part of the lead.</p>
  <p>“At least” means a session was gone before the board counted it, or was not counted yet. “About” means the board did not see what a session worked on then: it was off, or the work began before the board looked. Those tokens count where they most likely belong.</p>
  <p>A ticket stands out when it took at least three times as much as the middle one of at least five finished tickets. Only tickets that were built by themselves and within these 14 days are compared: of the others the board sees only a part here. That more than half of its tokens went to repair is only said of a ticket whose work is all in these 14 days.</p>`;
