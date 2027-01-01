// The user's answers to the questions about a baseline (AB-348): where each one stands, worked out from the file and from what
// is kept on this computer, and the markup of the form and what stands around it. An answer is somebody's words: plain text.
// Nothing here is saved and nothing is sent: text in, text out.
import { day, out } from './baseline-row.js';
import { localDay, termDue } from './baselines-again.js';
import { answerLine, inUse, waitsFor } from './baselines.js';
import { esc } from './markdown.js';
import { markHtml } from './marks.js';
import { MAX_REQUEST } from './request.js';

/** The same question: its baseline, edition, code and words. An answer is never put with another one. */
export const keyOf = (r) => JSON.stringify([r.baseline, r.edition ?? null, r.code, r.question]);

/** Only exactly `file` is for the project's file. Anything else stays on this computer. */
export const keepOf = (keep) => (keep === 'file' ? 'file' : 'here');

/**
 * Is this the answer the file holds at the item? Worked out, as where an answer is, is never saved: the day of the file's
 * answer, and its words where the file has them. An answer below the question belongs to that question, and without words
 * only the question says whose it is. One that stands above the question and was there when the record was saved (`after`)
 * is an earlier one.
 */
export function heldByFile(record, item) {
  const answer = item?.answer;
  if (record.kind !== 'answer' || !answer || answer.day !== record.day) return false;
  const below = answer.line > item.question.line;
  if (!below && record.after === answer.day) return false;
  const asked = item.question.text === record.question;
  // A line without words is that of an answer that stays here: one for the file is still to be sent (AB-349).
  return answer.words === null ? asked && record.keep !== 'file' : answer.words === record.words && (asked || !below);
}

/** The file's answer as a record remembers it from when it was saved: another one since is somebody else's (AB-349). */
export const seenOf = (answer) => `${answer.day} ${answer.words ?? ''}`;

/** Is this answer on its way: one of the lines that were sent and not yet in the file (`out`) is made from it. */
const isOut = (record, out) => out.some((l) => keyOf(l) === keyOf(record) && l.line === answerLine(record.day, record.keep === 'file' ? record.words : null));

/** Put aside until its baseline has a later comparison. An item checked on its own changes nothing. */
export const stillAside = (record, list) => (list.compared ?? '') <= record.compared;

/**
 * What stands where, for the read file (`model`) and the records on this computer, each with its number `n`.
 * `entries`: every question that waits or has an answer that was not sent, in the order of the file, as { list, item, state }.
 *   'sent' (with `answer`), on its way to the file,
 *   'waits' (with `unknown`, the record of "I don't know", and `kept`, one with words written before), 'answered' (with
 *   `answer`) or 'aside' (with `aside`).
 *   `earlier`: a question asked again, with { day, months, words } of the answer before, and its `keep` when the words come
 *   from this computer.
 * `stray`: words that were not sent and whose question changed, went away or was answered by somebody else.
 * `here`: for an item whose answer the file does not hold, the words kept on this computer.
 */
export function answersOf(model, records = [], out = []) {
  const places = model ? inUse(model).flatMap((list) => list.items.map((item) => ({ list, item }))) : [];
  const placeOf = (r) => places.find((p) => p.list.name === r.baseline && (p.list.edition ?? null) === (r.edition ?? null) && p.item.code === r.code);
  // The latest record of a question says how it stands; one before it was sent, and stays as it is.
  const latest = new Map([...records].sort((x, y) => x.n - y.n).map((r) => [keyOf(r), r]));
  const entries = [];
  const used = new Set();
  for (const { list, item } of places) {
    if (!item.question) continue;
    const key = keyOf({ baseline: list.name, edition: list.edition, code: item.code, question: item.question.text });
    const record = latest.get(key);
    const waits = waitsFor(item);
    const live = record && !heldByFile(record, item) ? record : null;
    const entry = { list, item, key };
    if (waits && item.answer) {
      // The words come from the file, or from this computer when they were kept here.
      const own = records.findLast((r) => placeOf(r)?.item === item && heldByFile(r, item));
      entry.earlier = { day: item.answer.day, months: item.term?.months ?? null, words: item.answer.words ?? own?.words ?? '', ...(item.answer.words === null && own && { keep: own.keep }) };
    }
    // Answered in the file by somebody else since this one was saved: it is not put over theirs.
    const over = live?.kind === 'answer' && !waits && item.answer && live.saw !== seenOf(item.answer);
    if (live && (waits || (live.kind === 'answer' && !over))) used.add(key);
    if (live?.kind === 'answer' && !over) entries.push({ ...entry, state: isOut(live, out) ? 'sent' : 'answered', answer: live });
    else if (waits && live?.kind === 'aside' && stillAside(live, list)) entries.push({ ...entry, state: 'aside', aside: live });
    else if (waits) entries.push({ ...entry, state: 'waits', unknown: live?.kind === 'unknown' ? live : null, kept: live?.words ? live : null });
  }
  const stray = [...latest].filter(([key, r]) => r.words && !used.has(key) && !heldByFile(r, placeOf(r)?.item)).map(([, r]) => r);
  const here = new Map();
  for (const { item } of places) {
    if (item.answer?.words !== null) continue;
    const own = records.findLast((r) => placeOf(r)?.item === item && heldByFile(r, item));
    if (own) here.set(item, own.words);
  }
  return { entries, stray, here };
}

/** The numbers of a row and of the line under the questions: what waits for the user, what was answered and not sent. */
export function tallyOf({ entries }) {
  const waiting = entries.filter((e) => e.state === 'waits').length;
  const unsent = entries.filter((e) => e.state === 'answered').length;
  return { waiting, unsent, all: waiting + unsent };
}

const KEEPS = {
  file: ['In the project’s file', 'It goes along in one pull request, once you say you’re done. Everyone who can open the repository can read it.', 'For the project’s file'],
  here: ['Only on this computer', 'The file says that you answered, and not what. A colleague doesn’t see it, and it is gone when this computer is gone.', 'Stays on this computer'],
};

/**
 * The form of one question. `id` is its own, `name` the project's name. `draft` is { words, keep } as typed, and stays when the
 * page is drawn again; without it the field is empty, or holds the earlier answer. The file is chosen, unless the words were kept on this computer.
 * `error` is why a click was refused, `busy` that a click is on its way.
 */
export function answerFormHtml(entry, { id, name, draft = null, error = '', busy = false }) {
  const own = entry.answer ?? entry.kept;
  const words = draft?.words ?? own?.words ?? entry.earlier?.words ?? '';
  const keep = draft?.keep ?? own?.keep ?? entry.earlier?.keep ?? 'file';
  const e = entry.answer ? null : entry.earlier;
  const earlier = e ? `<p class="bq-earlier">You answered this on ${esc(day(e.day))}${e.months ? `, for ${e.months === 1 ? '1 month' : `${e.months} months`}` : ''}. ${e.words ? 'Your answer of then is filled in below. Save it again if it is still right.' : 'The words of then are not here.'}</p>` : '';
  const option = (value) => `<label class="bq-keep-opt${keep === value ? ' on' : ''}"><input type="radio" id="${esc(id)}-keep-${value}" name="${esc(id)}-keep" value="${value}"${keep === value ? ' checked' : ''}><span><strong>${KEEPS[value][0]}</strong>${value === 'file' ? ' <span class="tag">Standard here</span>' : ''}<small>${KEEPS[value][1]}</small></span></label>`;
  const button = (action, label, quiet) => `<button type="button" id="${esc(id)}-${action}" data-bq="${action}" data-bq-id="${esc(id)}"${quiet ? ' class="quiet"' : ''}${busy ? ' disabled' : ''}>${label}</button>`;
  return `${earlier}<div class="own"><label for="${esc(id)}-words">Your own answer</label><textarea id="${esc(id)}-words" rows="3" maxlength="${MAX_REQUEST}">${esc(words)}</textarea><p class="hint">One or two sentences are enough. No passwords or keys, and no names of people.</p></div>
    <fieldset class="bq-keep"><legend>Where does this answer stay?</legend><div class="bq-keep-opts">${option('file')}${option('here')}</div><p class="hint">Standard for ${esc(name)} is the file, because its repository is private. You choose it again for every answer.</p></fieldset>
    ${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
    <div class="bq-acts">${button('save', 'Save answer')}${entry.again ? '' : `${button('unknown', 'I don’t know', true)}${button('aside', 'Not now', true)}`}</div>
    ${entry.again ? '' : '<p class="hint">“I don’t know” leaves the question here, so you can ask a colleague. “Not now” puts it aside until the next comparison, and Home stops counting it.</p>'}`;
}

/** In the folded line of a question: what was answered, and at the side where it stands. */
export function answerStandHtml(entry) {
  if (entry.state === 'answered') {
    return {
      said: `You answered: “${esc(entry.answer.words)}”`,
      side: `${markHtml('later', 'Not sent yet')}<small>${KEEPS[keepOf(entry.answer.keep)][2]}</small>`,
    };
  }
  const unknown = entry.unknown ? `<small>You didn’t know on ${esc(day(entry.unknown.day))}</small>` : '';
  return { said: '', side: `${markHtml('you', 'Waits for you')}${unknown}` };
}

/**
 * For what stands at an item and in the counts of a row: `local` is where its question stands on this computer, and `here`
 * the words the file does not hold, with `askedAgain` the day its term ends.
 */
export function markKept({ entries, here }, { model = null, version = null, sentBefore = [] } = {}) {
  for (const e of entries) e.item.local = e.state;
  // An answer that is not in the file: what its item can still offer (AB-349).
  for (const list of model ? inUse(model) : []) {
    for (const item of list.items) {
      if (!item.question || !item.answer || item.answer.words !== null || waitsFor(item)) continue;
      const key = keyOf({ baseline: list.name, edition: list.edition, code: item.code, question: item.question.text });
      item.bq = { key, version, sentFromHere: sentBefore.includes(key) };
    }
  }
  for (const [item, words] of here) Object.assign(item, { here: words, askedAgain: item.term ? termDue(item.answer.day, item.term.months) : null });
}

/** The questions put aside, folded, each with "Put back". */
export function asideHtml(entries, { open = false, busy = false } = {}) {
  const aside = entries.filter((e) => e.state === 'aside');
  if (!aside.length) return '';
  return `<details class="bq-aside" data-fold-id="security:questions-aside"${open ? ' open' : ''}><summary>Put aside until the next comparison <span class="count">${aside.length}</span></summary><ul class="bq-list">${aside.map((e) => `<li data-bq-q="${esc(e.key)}"><strong>${esc(e.item.question.text)}</strong> <span class="bq-of">${esc(e.item.code)} ${esc(e.item.name)} · ${esc(e.list.name)}</span> <button type="button" class="quiet" id="bq-back-${e.aside.n}" data-bq="back" data-bq-n="${e.aside.n}" aria-label="Put back: ${esc(e.item.question.text)}"${busy ? ' disabled' : ''}>Put back</button></li>`).join('')}</ul></details>`;
}

/** Answers whose question changed or went away: they stand apart and are not sent. */
export function strayAnswersHtml(stray, { open = false } = {}) {
  if (!stray.length) return '';
  return `<details class="bq-aside" data-fold-id="security:answers-apart"${open ? ' open' : ''}><summary>Answers without a question <span class="count">${stray.length}</span></summary><p>Their question changed, went away, or was answered by somebody else, so they are not sent.</p><ul class="bq-list">${stray.map((r) => `<li><strong>${esc(r.question)}</strong> <span class="bq-of">${esc(r.code)} · ${esc(r.baseline)}</span><br>${r.kind === 'answer' ? `You answered on ${esc(day(r.day))}` : 'You wrote'}: “${esc(r.words)}” <span class="bq-of">${KEEPS[keepOf(r.keep)][2]}</span></li>`).join('')}</ul></details>`;
}

/**
 * "This is what goes out" (AB-349), in place of the questions. `lines` are the server's: the page shows them as they are,
 * only without the signs of a comment around them. `open` are the questions that stay unanswered.
 */
export function sendPreviewHtml({ lines, entries, open }, { name, version, error = '', busy = false }) {
  const shown = lines.map((l) => {
    const entry = entries.find((e) => e.key === keyOf(l));
    const said = l.line.replace(/^<!-- /, '').replace(/ -->$/, '');
    return entry && { entry, line: l.line, said, words: l.line !== answerLine(entry.answer.day) };
  }).filter(Boolean);
  const off = busy ? ' disabled' : '';
  const button = (action, key, label, id) => `<button type="button" class="quiet" id="${id}" data-bq="${action}"${off}>${label}</button>`;
  const item = ({ entry, said, words }, i) => {
    const { list, item: x, answer } = entry;
    return `<li data-bq-q="${esc(entry.key)}"><p class="bq-item"><strong>${esc(x.code)} ${esc(x.name)}</strong> <span class="bq-of">${esc(list.name)}</span></p>${words ? `<p class="bq-line">${esc(said)}</p>` : `<p class="bq-of">In the file:</p><p class="bq-line">${esc(said)}</p><p class="bq-of">Stays here:</p><p class="bq-here">“${esc(answer.words)}”</p>`}<p class="bq-mini">${button('edit', entry.key, 'Change', `bq-edit-${i}`)}${button(words ? 'keep' : 'file', entry.key, words ? 'Keep on this computer' : 'Put in the file', `bq-move-${i}`)}</p></li>`;
  };
  const group = (title, note, words) => {
    const of = shown.map((s, i) => (s.words === words ? item(s, i) : '')).filter(Boolean);
    return of.length ? `<h4>${title} <span class="count">${of.length}</span></h4><p class="bq-of">${note}</p><ul class="bq-list">${of.join('')}</ul>` : '';
  };
  const n = shown.length;
  const rest = open ? `${open === 1 ? '1 question is' : `${open} questions are`} not answered. ${open === 1 ? 'It keeps' : 'They keep'} waiting for you, and nothing about ${open === 1 ? 'it' : 'them'} is sent.` : '';
  return `<section class="bq m-open tone bq-send" id="baseline-questions" tabindex="-1" data-bq-version="${esc(version)}"><h3 id="baseline-send" tabindex="-1">This is what goes out</h3>
    ${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
    <p>Everything in a white box with a line in front goes into docs/security-baselines.md of ${esc(name)}, word for word. Nothing else of your answers goes to GitHub.</p>
    ${group('With your answer', 'Everyone who can open the repository can read these.', true)}${group('Without your answer', 'The answer itself stays on this computer.', false)}
    <p class="bq-of">In the file this stands as a comment: you see it in the pull request and on the board, and not on GitHub’s ordinary page of the file.</p>
    ${shown.some((s) => s.words) ? '<p class="bq-warn">Read them once more. What is on GitHub can’t really be taken back, also not by closing the pull request. Is there a weak spot in it that others should not read? Then keep that one on this computer.</p>' : ''}
    <p>The security specialist adds what each answer makes of its item: arranged elsewhere, does not apply, or a gap for the organisation. Your words stay as they are. You see it in one pull request, and it counts once you merge it. ${rest}</p>
    <div class="bq-acts"><button type="button" id="bq-send" data-bq="send"${off}>${n === 1 ? 'Send this one' : `Send these ${n}`}</button><button type="button" class="quiet" id="bq-not-yet" data-bq="not-yet"${off}>Not yet</button></div></section>`;
}

const SENT = {
  new: ['turn', 'Asked', (r, what) => `You sent ${what} on ${esc(day(localDay(r.at)))}. The lead starts the security specialist. Until the pull request is merged, every item stays as it was.`],
  taken: ['making', 'Being written', (r, what) => `The security specialist puts your ${what} in the file.`],
  pr: ['you', 'Waits for you', (r, what) => `Your ${what} ${r.count === 1 ? 'is' : 'are'} in ${pullLink(r)}. ${r.count === 1 ? 'It counts' : 'They count'} once you merge it. Look there at what each answer makes of its item.`],
  closed: ['later', 'Not sent yet', (r) => `${pullLink(r)} was closed without a merge, so your answers are “Not sent yet” again.`],
};

const pullLink = (r) => (r.pr?.url ? out(r.pr.url, `PR #${esc(r.pr.number)}`) : r.pr ? `PR #${esc(r.pr.number)}` : 'A pull request');

/** Where the answers that were sent are (`request`, the latest one the page got). */
export function sentLineHtml(request) {
  const said = request && SENT[request.state];
  if (!said) return '';
  const [mark, label, text] = said;
  return `<p class="bq-sent">${markHtml(mark, label)} ${text(request, request.count === 1 ? 'answer' : `${request.count} answers`)}</p>`;
}

/** The line under the questions, which gets the keyboard when no open question is left. Empty before the first answer. */
export function answeredLineHtml(state, { running = false, busy = false, publicNow = false } = {}) {
  const { waiting, unsent, all } = tallyOf(state);
  if (!unsent) return '';
  const foot = (said, more) => `<div class="bq-foot"><p class="hint" id="baseline-answered" tabindex="-1">${said}</p>${more}</div>`;
  if (running) return foot(`${unsent} of ${all} answered, and not sent yet. Your earlier answers are still on their way: these can be sent after that pull request.`, '');
  if (publicNow) return foot(`${unsent} of ${all} answered, and on this computer only. Nothing can be sent while the repository is public.`, '');
  return foot(`${unsent} of ${all} answered. Nothing has left this computer yet.`, `<p class="hint">${waiting ? `You don’t have to answer the other ${waiting === 1 ? 'one' : 'ones'} first: ${waiting === 1 ? 'it keeps' : 'they keep'} waiting here. ` : ''}After your click you first see exactly what goes into the file.</p><button type="button" id="bq-done" data-bq="done"${busy ? ' disabled' : ''}>I’m done</button>`);
}
