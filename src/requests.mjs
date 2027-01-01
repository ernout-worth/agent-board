// Requests to change or withdraw an ADR, a design rule or a decision in the specs, on disk: data/<project>/requests/<n>.json
// A click on the board becomes one of these files. In a private repository it also becomes an issue there (src/request-issue.mjs);
// in any other it stays on this computer. The lead hears it with `watch`, the team makes a pull request, and the board reads
// from GitHub whether it was merged.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseMap } from '../public/map.js';
import { parseSecurity } from '../public/security.js';
import { fullName, parseBaselines } from '../public/baselines.js';
import { counts, dueOf, localDay } from '../public/baselines-again.js';
import { byBaseline, plain } from './request-issue.mjs';
import { readJsonDir, saveJson, saveNext } from './store.mjs';
import { privateOnly } from './private-only.mjs';
import { ASKS, isWithdrawn, linkedAdr, MAX_REQUEST, RUNNING, TAB_KINDS } from '../public/request.js';

const dirOf = (root, id) => join(root, 'data', id, 'requests');

/** All requests of a project, by number. */
export async function readRequests(root, id, unread = []) {
  const line = (name, why) => `The request ${name} to change a document ${why}, so it is not shown.`;
  const found = await readJsonDir(dirOf(root, id), { check: (r) => (r?.n ? null : 'has no number'), line, unread });
  return found.map((f) => f.value).sort((a, b) => a.n - b.n);
}

/** Saves the request under the next free number. A file is never replaced, and a reader never sees half a file. */
export async function writeRequest(root, id, request) {
  const dir = dirOf(root, id);
  await mkdir(dir, { recursive: true });
  const n = await saveNext(dir, request.n, (at) => ({ ...request, n: at }));
  return { ...request, n };
}

/** Changes some fields of one request. Gives false when there is no such request. */
export async function markRequest(root, id, n, patch) {
  const request = (await readRequests(root, id)).find((r) => r.n === Number(n));
  if (!request) return false;
  const file = join(dirOf(root, id), `${request.n}.json`);
  await saveJson(file, { ...request, ...patch });
  return true;
}

/**
 * Where a request stands: new, taken, pr (open), merged, closed or dropped. The lead only says "new", "taken", a pull request
 * number or "none"; whether it was merged is what GitHub says (`prs` are the pull requests the board reads).
 */
export function requestState(request, prs = []) {
  const state = storedState(request, prs);
  // An answer that went along with a ticket is not asked again when that pull request is closed without a merge: it waits for the next one.
  return state === 'closed' && request.kind === 'answer' && request.ticket ? 'taken' : state;
}

function storedState(request, prs) {
  if (request.status === 'dropped') return 'dropped';
  if (request.status !== 'pr') return request.status === 'taken' ? 'taken' : 'new';
  const pr = prs.find((p) => p.number === request.pr);
  if (pr) return { OPEN: 'pr', MERGED: 'merged', CLOSED: 'closed' }[pr.state] ?? 'pr';
  // Not in the list yet: it was opened after the board last read GitHub. The lead can drop a wrong number with `request-pr <project> <n> none`.
  return 'pr';
}

/**
 * The card of the ticket an answer goes along with, while that ticket can still carry it, or null. A closed ticket carries nothing:
 * the answer waits again. Without any ticket on the board (GitHub was not read) the link stays, with the number only.
 */
export function carrierOf(request, cards = []) {
  if (request.kind !== 'answer' || !request.ticket) return null;
  const card = cards.find((c) => c.number === request.ticket);
  if (card) return card.column === 'done' ? null : card;
  return cards.some((c) => c.number != null) ? null : { number: request.ticket };
}

/** What the page gets: the requests that matter for it, each with its state and its pull request. */
export function requestsOnPage(requests, prs = [], repo = null, cards = []) {
  // An item of a baseline goes with its latest request. A later one that was merged or dropped is not on the page, and an
  // older one must not speak in its place.
  // The same for a request for whole baselines: only the latest of those speaks.
  const codesLeft = (r) => {
    const later = requests.filter((x) => x.kind === 'check' && x.n > r.n);
    if (later.some((x) => holds(x, { name: r.baseline, edition: r.edition }) && x.lists)) return [];
    const asked = new Set(later.filter((x) => !x.lists && x.baseline === r.baseline && x.edition === r.edition).flatMap((x) => x.codes));
    return r.codes.filter((code) => !asked.has(code));
  };
  return requests.flatMap((r) => {
    const state = requestState(r, prs);
    if (state === 'merged' || state === 'dropped') return [];
    // Of the answers that were sent only the latest request speaks: an older one that was closed is history.
    if (r.kind === 'baseline-answers' && requests.some((x) => x.kind === r.kind && x.n > r.n)) return [];
    const codes = r.kind === 'check' && !r.lists ? codesLeft(r) : null;
    if (codes && !codes.length) return [];
    // One that still runs keeps its word: it can be about other baselines than the later one.
    if (r.lists && state === 'closed' && requests.some((x) => x.lists && x.n > r.n)) return [];
    const pr = prs.find((p) => p.number === r.pr);
    const card = state === 'taken' ? carrierOf(r, cards) : null;
    // A pull request that did not carry the answer to a merge is not shown with it.
    const linked = state !== 'taken' && r.pr;
    return [{ ...(card && { ticket: { number: card.number, id: card.id ?? null, key: card.key ?? null, name: card.name ?? null } }), n: r.n, kind: r.kind, tab: r.tab, path: r.path, version: r.version, decision: r.decision ?? null, line: r.line ?? null, linked: r.linked ?? null, question: r.question ?? null, ...(r.kind === 'ticket' && { risk: r.risk, measure: r.measure }), choice: r.choice ?? null, ...(codes && { baseline: r.baseline, edition: r.edition, codes }), ...(r.lists && { lists: r.lists }), ...(r.kind === 'baseline-answers' && { count: r.lines.length }), advised: r.advised ?? false, own: r.own ?? '', title: r.title, text: r.text, at: r.at, state, issue: r.issue ? { number: r.issue, url: repo ? `https://github.com/${repo}/issues/${r.issue}` : null } : null, pr: linked ? { number: r.pr, url: pr?.url ?? null } : null }];
  });
}

const MAP_FILE = 'docs/map.md';

/** A click on a decision in the specs, checked against the map as GitHub has it now. Gives what the request needs, or throws. */
function decisionClick({ docs, map, body, kind }) {
  if (!TAB_KINDS.specs.includes(kind)) throw new Error(kind === 'delete' ? 'A decision is never deleted. Choose Change, or Withdraw.' : 'That is not something you can ask for here.');
  if (!map?.text) throw new Error('This project has no docs/map.md in its repository, so there is no decision to change.');
  const id = String(body.decision ?? '').toLowerCase();
  const read = parseMap(map.text);
  const found = read.decisions.find((x) => x.id === id);
  if (!found) {
    if (read.proposed.some((x) => x.id === id)) throw new Error('This is a proposal, not a decision yet. There is nothing to change or withdraw until it is accepted.');
    if (read.withdrawn.some((x) => x.id === id)) throw new Error('This decision is withdrawn already.');
    throw new Error('This decision is not there any more. Read the page again.');
  }
  if (found.raw !== String(body.line ?? '').trim()) throw new Error('The decision changed since you opened it. Read it again.');
  // Does it link to an ADR that is there? Then the request is about both.
  const adr = linkedAdr(found.url);
  const linked = adr && docs.find((t) => t.id === 'adr')?.docs.some((x) => x.path === adr) ? adr : null;
  return { id, file: found.file ?? MAP_FILE, linked, title: (found.q || found.a).slice(0, 200), line: found.raw, version: map.version ?? null };
}

/** A click on an open question of the map: it is still there as written, the choice is one of its options (or the words are the user's own), and nobody is answering it already. */
function answerFrom({ map, requests, running, body, now }) {
  if (body.tab !== 'specs') throw new Error('Only an open question on the Specs tab can be answered here.');
  if (!map?.text) throw new Error('This project has no docs/map.md in its repository, so there is no question to answer.');
  const asked = parseMap(map.text).questions.find((x) => x.item === body.question);
  if (!asked) throw new Error('This question is not under Open questions any more, or it changed. Read the page again.');
  if (requests.some((r) => r.kind === 'answer' && r.question === asked.item && running(r))) throw new Error('This question already has an answer. Wait until its pull request is merged or closed.');
  const picked = typeof body.choice === 'string' ? asked.options.find((o) => o.text === body.choice) : null;
  const own = typeof body.own === 'string' ? body.own.trim() : '';
  if (body.choice != null && !picked) throw new Error('That is not one of the options. Read the page again.');
  if (picked && own) throw new Error('Choose an option or write your own answer, not both.');
  if (!picked && !own) throw new Error(ASKS.answer.empty);
  if (own.length > MAX_REQUEST) throw new Error(`Your answer is longer than ${MAX_REQUEST} characters. Make it shorter.`);
  const title = asked.text.slice(0, 200);
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: 'answer', tab: 'specs', path: asked.file ?? MAP_FILE, ...(map.folder && { folder: true }), version: map.version ?? null, question: asked.item, title, choice: picked?.text ?? null, advised: Boolean(picked?.advised), own, text: picked?.text ?? own, at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

const SECURITY_FILE = 'docs/security.md';

/** A click on "Make ticket": the measure is in the threat model as the page showed it, has no ticket, and nobody asked for one already. */
function ticketFrom({ docs, requests, running, body, now }) {
  const doc = docs.find((t) => t.id === 'security')?.docs[0];
  if (!doc?.text) throw new Error('docs/security.md is not there any more, or could not be read. Read the page again.');
  if (doc.version !== body.version) throw new Error('The threat model changed since you opened it. Read it again.');
  const risk = parseSecurity(doc.text).risks.find((r) => r.number !== null && r.number === body.risk);
  const measure = risk?.measures.find((m) => m.text === body.measure);
  if (!measure) throw new Error('This measure is not in the threat model any more. Read the page again.');
  if (measure.odd) throw new Error('The board could not read the state of this measure. Fix its line in docs/security.md first.');
  if (measure.state !== null) throw new Error('This measure has a ticket or is built already. Read the page again.');
  if (requests.some((r) => r.kind === 'ticket' && r.risk === risk.number && r.measure === measure.text && running(r))) throw new Error('A ticket for this measure is asked already.');
  const title = `Risk ${risk.number}: ${plain(measure.text)}`.slice(0, 200);
  const text = `Write a ticket for this measure against risk ${risk.number} (“${plain(risk.title)}”): ${plain(measure.text)}`;
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: 'ticket', tab: 'security', path: SECURITY_FILE, version: doc.version, risk: risk.number, measure: measure.text, title, text, at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

const BASELINES_FILE = 'docs/security-baselines.md';

/** Does this request to check hold this baseline, whole or some of its items? */
const holds = (request, list) => request.lists?.some((l) => l.name === list.name && l.edition === list.edition) ?? (request.baseline === list.name && request.edition === list.edition);

/** The baselines of the file, when it is as the page showed it. `no` makes the refusal. */
function listsShown(baselines, version, no) {
  if (!baselines?.text) throw no('the comparison is not there any more, or could not be read. Read the page again.');
  if (baselines.version !== version) throw no('the comparison changed since you opened it. Read it again.');
  return parseBaselines(baselines.text).lists;
}

/** The one baseline of that name and edition that counts. */
function oneList(lists, name, edition, no) {
  const named = lists.filter((l) => l.name === name && l.edition === edition);
  if (!named.length) throw no('this baseline is not in the comparison any more. Read the page again.');
  const counting = named.filter(counts);
  if (counting.length !== 1) throw no(counting.length ? 'this baseline is in the comparison twice. Fix docs/security-baselines.md first.' : 'this baseline does not count, so none of it is checked again.');
  return counting[0];
}

const nothingAsked = (why) => new Error(`Nothing was asked: ${why}`);

/**
 * A click on "Ask to compare again": whole baselines, each named by its name and edition. Refused as a check of items, and
 * for a baseline that a running request holds.
 */
function wholeFrom({ baselines, requests, running, body, now }) {
  const no = nothingAsked;
  const all = listsShown(baselines, body.version, no);
  const named = body.baselines;
  if (!Array.isArray(named) || !named.length || new Set(named.map((x) => JSON.stringify([x?.name, x?.edition ?? null]))).size !== named.length) throw no('the click named no baseline. Read the page again.');
  const lists = named.map((x) => {
    const list = oneList(all, x?.name, x?.edition ?? null, no);
    if (requests.some((r) => r.kind === 'check' && holds(r, list) && running(r))) throw no(`${plain(fullName(list))} is in a request already. Wait until its pull request is merged or closed.`);
    return { name: list.name, edition: list.edition, title: plain(fullName(list)) };
  });
  const title = lists.map((l) => l.title).join('; ').slice(0, 200);
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: 'check', tab: 'security', path: BASELINES_FILE, version: body.version, lists, title, text: `Compare again: ${lists.map((l) => l.title).join('; ')}`, at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

/**
 * A click on "Ask to check again": the file is as the page showed it, the baseline counts, and every code is an item of it
 * that is past its date and that nobody is at. One that isn't, and nothing is asked.
 */
function checkFrom({ baselines, requests, running, body, now }) {
  const no = nothingAsked;
  const { version, baseline, edition = null, codes } = body;
  const list = oneList(listsShown(baselines, version, no), baseline, edition, no);
  if (!Array.isArray(codes) || !codes.length || new Set(codes).size !== codes.length) throw no('the click named no item. Read the page again.');
  const today = localDay(now);
  // A request for the whole baseline holds every item of it.
  const asked = new Set(requests.filter((r) => r.kind === 'check' && holds(r, list) && running(r)).flatMap((r) => r.codes ?? list.items.map((x) => x.code)));
  const items = codes.map((code) => {
    const found = list.items.filter((x) => x.code === code);
    if (!found.length) throw no(`${code} is not in this baseline any more. Read the page again.`);
    if (found.length > 1) throw no(`${code} is in this baseline twice. Fix docs/security-baselines.md first.`);
    if (!dueOf(found[0], today)?.past) throw no(`${code} is not past its date. Read the page again.`);
    if (asked.has(code)) throw no(`${code} is asked already. Wait until that pull request is merged or closed.`);
    return { code, name: plain(found[0].name) };
  });
  const title = `${plain(fullName(list))}: ${codes.join(', ')}`.slice(0, 200);
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: 'check', tab: 'security', path: BASELINES_FILE, version, baseline: list.name, edition: list.edition, codes, items, title, text: `Check again: ${items.map((x) => `${x.code} ${x.name}`).join('; ')}`, at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

/** A click on "Ask for a short version": the document is as the page showed it, has none, and nobody is at it already. */
function shortFrom({ docs, requests, running, body, now }) {
  const { tab, path, version } = body;
  if (tab !== 'adr' && tab !== 'design') throw new Error('A short version is for an ADR or a design rule.');
  const doc = docs.find((t) => t.id === tab)?.docs.find((x) => x.path === path);
  if (!doc) throw new Error('This document is not there any more. Read the page again.');
  if (doc.version !== version) throw new Error('The document changed since you opened it. Read it again.');
  if (doc.short?.state !== 'none') throw new Error('This document has a short version already, or could not be read. Read the page again.');
  if (requests.some((r) => r.tab === tab && r.path === path && running(r))) throw new Error('This document already has a request. Wait until its pull request is merged or closed.');
  if (tab === 'adr' && requests.some((r) => r.tab === 'specs' && r.linked === path && running(r))) throw new Error('A decision in the specs links to this ADR and already has a request. Wait until its pull request is merged or closed.');
  return { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind: 'short', tab, path, version, title: doc.title, text: 'Write a short version at the top of the file.', at: now.toISOString(), issue: null, pr: null, status: 'new' };
}

/**
 * Checks a click on fresh data and makes the request to save, or throws with the reason in plain words.
 * `docs` are the tabs of the project as GitHub has them now; `map` is its docs/map.md; `requests` the ones on disk; `prs` the pull requests.
 * A click on a decision in the specs is `{ kind, tab: 'specs', decision, line, text }`; on a document `{ kind, tab, path, version, text }`;
 * an answer to an open question in the specs `{ kind: 'answer', tab: 'specs', question, choice, own }`; a ticket for a measure
 * `{ kind: 'ticket', tab: 'security', risk, measure, version }`; items of a baseline to check again
 * `{ kind: 'check', tab: 'security', baseline, edition, codes, version }`, with `baselines` the file as GitHub has it now;
 * whole baselines to compare again `{ kind: 'check', tab: 'security', baselines: [{ name, edition }], version }`.
 */
export function requestFrom({ docs = [], map = null, baselines = null, requests = [], prs = [], body = {}, now = new Date() }) {
  const { kind, tab, path, version } = body;
  const running = (r) => RUNNING.includes(requestState(r, prs));
  if (kind === 'answer') return answerFrom({ map, requests, running, body, now });
  if (kind === 'ticket') return ticketFrom({ docs, requests, running, body, now });
  if (kind === 'check') return (body.baselines === undefined ? checkFrom : wholeFrom)({ baselines, requests, running, body, now });
  if (kind === 'short') return shortFrom({ docs, requests, running, body, now });
  if (!TAB_KINDS[tab]) throw new Error('Open a document on the ADR or Design system tab, or a decision on the Specs tab, first.');
  if (kind === 'withdraw' && tab === 'design') throw new Error('A design rule can be changed or deleted, not withdrawn.');
  if (kind === 'delete' && tab === 'adr') throw new Error('An ADR is never deleted. Choose Change, or Withdraw.');
  if (!TAB_KINDS[tab].includes(kind) && tab !== 'specs') throw new Error('That is not something you can ask for here.');
  let target;
  if (tab === 'specs') target = decisionClick({ docs, map, body, kind });
  else {
    const doc = docs.find((t) => t.id === tab)?.docs.find((x) => x.path === path);
    if (!doc) throw new Error('This document is not there any more. Read the page again.');
    if (doc.version !== version) throw new Error('The document changed since you opened it. Read it again.');
    if (kind === 'withdraw' && isWithdrawn(doc.status)) throw new Error('This ADR is withdrawn already.');
    if (kind === 'delete' && isWithdrawn(doc.status)) throw new Error('This design rule is marked as withdrawn, replaced or deprecated. You can only ask to change it.');
    target = { title: doc.title };
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new Error(ASKS[kind].empty);
  if (text.length > MAX_REQUEST) throw new Error(`Your text is longer than ${MAX_REQUEST} characters. Make it shorter.`);
  // A decision and the ADR it links to hold each other: one request at a time for both.
  if (tab === 'specs') {
    if (requests.some((r) => r.tab === 'specs' && r.decision === target.id && running(r))) throw new Error('This decision already has a request. Wait until its pull request is merged or closed.');
    if (target.linked && requests.some((r) => r.tab === 'adr' && r.path === target.linked && running(r))) throw new Error('The ADR this decision links to already has a request. Wait until its pull request is merged or closed.');
  } else {
    if (requests.some((r) => r.tab === tab && r.path === path && running(r))) throw new Error('This document already has a request. Wait until its pull request is merged or closed.');
    if (tab === 'adr' && requests.some((r) => r.tab === 'specs' && r.linked === path && running(r))) throw new Error('A decision in the specs links to this ADR and already has a request. Wait until its pull request is merged or closed.');
  }
  const base = { n: Math.max(0, ...requests.map((r) => r.n)) + 1, kind, tab };
  const rest = { text, at: now.toISOString(), issue: null, pr: null, status: 'new' };
  if (tab === 'specs') return { ...base, path: target.file, version: target.version, decision: target.id, line: target.line, linked: target.linked, title: target.title, ...rest };
  return { ...base, path, version, title: target.title, ...rest };
}

const TAB_NAMES = { adr: 'ADR', design: 'Design system', specs: 'Specs' };
const WHAT = { change: 'change it', withdraw: 'withdraw it', delete: 'delete it' };

/** What the lead does with a request from the board. */
export function requestInstructions({ project, request, boardDir }) {
  const link = (path) => (project.repo ? ` (https://github.com/${project.repo}/blob/HEAD/${path.split('/').map(encodeURIComponent).join('/')})` : '');
  const decision = request.tab === 'specs';
  if (request.kind === 'answer') {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user answered an open question in the specs on the agent board: "${request.title}" (the line in the map: \`${request.question}\`).`,
        `File: \`${request.path}\`${link(request.path)}.`,
        request.choice ? `They chose "${request.choice}"${request.advised ? ' (the option the team advised)' : ' (not the option the team advised)'}.` : `They wrote their own answer, in their words: ${request.own}`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `It gets no pull request of its own: it goes along with the next ticket that changes the map and is still to be started (\`node team.mjs answer-ticket ${project.id} ${request.n} <ticket>\`, after \`request-taken\`). Start the architect only without such a ticket, or when the user asks for it.`,
        `Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. The click is the go for that one line in the map, the question moved to the decisions, and for nothing else.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  if (request.kind === 'ticket') {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user asked on the agent board for a ticket for a measure in the threat model: ${request.text}`,
        `File: \`${request.path}\`${link(request.path)}.`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. Write the ticket and show it to the user before you place it. This is not the go to place it, and not a go to merge.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  if (request.kind === 'baseline-answers') {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user sent answers to questions about a baseline from the agent board, about: ${byBaseline(request).map(([name, codes]) => `${plain(name)} (${codes.map(plain).join(', ')})`).join('; ')}.`,
        `File: \`${request.path}\`${link(request.path)}.`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `Start the security specialist for it: \`node team.mjs start security ${project.id} request ${request.n}\`. Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. The click is the go for one pull request with these answers and what they make of their items, and for nothing else.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  if (request.kind === 'check' && request.lists) {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user asked on the agent board to compare with these baselines again: ${request.lists.map((l) => plain(l.title)).join('; ')}.`,
        `File: \`${request.path}\`${link(request.path)}.`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `Start the security specialist for it: \`node team.mjs start security ${project.id} request ${request.n}\`. The click is their yes to this job, also when it runs on a stronger model: start it without asking again. Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. This is the go for one pull request that does exactly this, and for nothing else.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  if (request.kind === 'check') {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user asked on the agent board to check items of a baseline again. Baseline: ${plain(request.baseline)}${request.edition ? `, ${plain(request.edition)}` : ''}. Items: ${request.codes.join(', ')}.`,
        `File: \`${request.path}\`${link(request.path)}.`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `Start the security specialist for it: \`node team.mjs start security ${project.id} request ${request.n}\`. Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. This is the go for one pull request that does exactly this, and for nothing else.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  if (request.kind === 'short') {
    return {
      kind: 'request',
      project: project.id,
      n: request.n,
      message: [
        `The user asked on the agent board for a short version of a document: "${request.title}".`,
        `Tab: ${TAB_NAMES[request.tab]}. File: \`${request.path}\`${link(request.path)}.`,
        ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
        `Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. This is the go for one pull request that does exactly this, and for nothing else.`,
      ].join('\n'),
      after: `node team.mjs request-taken ${project.id} ${request.n}`,
    };
  }
  return {
    kind: 'request',
    project: project.id,
    n: request.n,
    message: [
      `The user asked on the agent board to ${request.kind} ${decision ? `a decision in the specs: "${request.title}" (decision ${request.decision}, the line in the map: \`${request.line}\`)` : `a document: "${request.title}"`}.`,
      `Tab: ${TAB_NAMES[request.tab]}. File: \`${request.path}\`${link(request.path)}.`,
      ...(request.linked ? [`The decision links to an ADR: \`${request.linked}\`${link(request.linked)}. The request is about both: the ADR changes in the same pull request.`] : []),
      `They want to ${WHAT[request.kind]}. ${request.kind === 'change' ? 'What should be different' : 'Their reason'}, in their words: ${request.text}`,
      ...(request.issue ? [`It is also issue #${request.issue} in the project's private repository: the pull request says \`Closes #${request.issue}\`.`] : []),
      `Follow "A request from the board" in \`${boardDir}/team/roles/lead.md\`. This is the go for one pull request that does exactly this, and for nothing else.`,
    ].join('\n'),
    after: `node team.mjs request-taken ${project.id} ${request.n}`,
  };
}

/** The patch for `request-taken`, or an error in plain words. */
export function takenPatch(request, now = new Date()) {
  if (!request) throw new Error('There is no such request.');
  if (request.status !== 'new') throw new Error(`Request ${request.n} is not new: it is ${request.status}.`);
  return { status: 'taken', takenAt: now.toISOString() };
}

/**
 * The patch for `answer-ticket`: a taken answer goes along with one ticket that is not started yet. `card` is that ticket on the board,
 * or `none` to take the answer off its ticket. `prs` and `cards` are what the board reads now.
 */
export function ticketPatch(request, card, cards = [], map = null) {
  if (!request) throw new Error('There is no such request.');
  if (request.kind !== 'answer') throw new Error(`Request ${request.n} is not an answer to an open question, so it goes along with no ticket.`);
  const state = requestState(request, prsOf(cards));
  // A merged pull request that left the question open carried nothing: the answer can go along again.
  if (state !== 'taken' && !(state === 'merged' && isForgotten(request, cards, map))) throw new Error(`Only an answer that is taken can go along with a ticket. Request ${request.n} is ${state}.`);
  const off = { status: 'taken', ticket: null, pr: null };
  if (card === 'none') {
    if (!request.ticket) throw new Error(`Request ${request.n} goes along with no ticket.`);
    return off;
  }
  const held = carrierOf(request, cards);
  // A ticket whose merged pull request left the question open carried nothing, also while it is still open.
  if (held && !isForgotten(request, cards, map)) throw new Error(`Request ${request.n} goes along with ${held.key ?? `#${held.number}`} already. An answer goes along with one ticket. To move it, first: node team.mjs answer-ticket <project> ${request.n} none`);
  if (card?.number == null) throw new Error('That is not a ticket.');
  if (card.column !== 'ready') throw new Error(`${card.key ?? `#${card.number}`} is started or done already. An answer goes along with a ticket that is still to be started.`);
  return { ...off, ticket: card.number };
}

/** The answers that go along with one of these tickets (their numbers), or with this pull request. */
export const answersAlong = (requests, numbers, pr = null) => requests
  .filter((r) => r.kind === 'answer' && r.status !== 'dropped' && (numbers.includes(r.ticket) || (pr != null && r.pr === pr)));

/** The patch for `request-pr`: a pull request number, or `none` when the user does not want it any more. */
export function prPatch(request, arg, now = new Date()) {
  if (!request) throw new Error('There is no such request.');
  if (request.status === 'new') throw new Error(`Request ${request.n} was not taken yet. Run request-taken first.`);
  if (request.status === 'dropped') throw new Error(`Request ${request.n} was dropped already.`);
  if (arg === 'none') return { status: 'dropped', droppedAt: now.toISOString() };
  if (!/^\d+$/.test(arg ?? '') || Number(arg) < 1) throw new Error('Use: node team.mjs request-pr <project> <request number> <PR number | none>');
  return { status: 'pr', pr: Number(arg) };
}

/** Every pull request the cards of the board name. */
export const prsOf = (cards) => cards.flatMap((c) => [c.pr, ...(c.otherPrs ?? [])]).filter(Boolean);

/** Is the pull request that carried this answer merged, while its question is still open in the map? Then nobody wrote it down. */
function isForgotten(r, cards, map) {
  if (r.kind !== 'answer' || !map?.text) return false;
  const merged = requestState(r, prsOf(cards)) === 'merged' || carrierOf(r, cards)?.pr?.state === 'MERGED';
  return merged && parseMap(map.text).questions.some((q) => q.item === r.question);
}

/** Where a waiting request stands, in the words of `status`, or null when there is nothing for the lead to do. */
function waitingFor(r, cards, map) {
  // A pull request that carried an answer is on the card of its ticket.
  const state = requestState(r, prsOf(cards));
  if (state === 'new') return 'not picked up yet';
  const forgotten = isForgotten(r, cards, map);
  if (forgotten && state === 'merged') return `PR #${r.pr} is merged, but the question is still under Open questions: node team.mjs answer-ticket <project> ${r.n} <ticket>`;
  if (state !== 'taken') return null;
  if (r.kind !== 'answer') return 'taken, no pull request yet';
  const card = carrierOf(r, cards);
  if (card && forgotten) return `PR #${card.pr.number} of ${card.key ?? `#${card.number}`} is merged, but the question is still under Open questions: node team.mjs answer-ticket <project> ${r.n} <another ticket>`;
  if (card) return card.pr?.state === 'OPEN' ? `${card.key ?? `#${card.number}`} has PR #${card.pr.number} open: node team.mjs request-pr <project> ${r.n} ${card.pr.number}` : null;
  return r.ticket
    ? `its ticket #${r.ticket} is closed or gone, so it goes along with no ticket: look whether the map has it. If not: node team.mjs answer-ticket <project> ${r.n} <ticket>`
    : 'taken, goes along with no ticket yet';
}

/** One line per request that waits for the lead, for `open` and `status`. `cards` and `prs` are what the board reads. */
export const waitingRequests = (requests, cards = [], map = null) => requests.flatMap((r) => {
  // Answered again since: that answer is the one to look after.
  if (r.kind === 'answer' && requests.some((x) => x.kind === 'answer' && x.question === r.question && x.n > r.n && x.status !== 'dropped')) return [];
  const waits = waitingFor(r, cards, map);
  return waits ? [`#${r.n} ${ASKS[r.kind].button} "${r.title}" (${r.kind === 'answer' ? `open question in ${r.path}` : r.tab === 'specs' ? `decision ${r.decision} in ${r.path}` : r.path}): ${waits}`] : [];
});

/** Said to the user in plain words; the server answers it with a 409. */
export class Refused extends Error {}

const asking = new Set();

/**
 * A click on Change, Withdraw or Delete: saved as a request on this computer, after looking again at the documents on GitHub.
 * Whether it also becomes an issue is decided here, on that same fresh read: only when GitHub says `isPrivate` is exactly `true`.
 * Unknown, `false` or anything else stays on this computer. Nothing in `body` can choose it: only the fields checked by `requestFrom` are read.
 * `load` reads GitHub, `create` makes the issue (and gives its number), `save` writes the file.
 * `securityRole`: the security specialist works on this project. Without that, or with a repository that is not private,
 * there is no threat model and so no ticket for a measure.
 */
export async function askAbout({ project, body, load, list, save, create, securityRole = false }) {
  if (!project.repo) throw new Refused('This project has no repository on GitHub.');
  const entry = await load();
  if (entry.error) throw new Refused(entry.error);
  const { docs = [], prs = [], isPrivate, map = null, mapUnread = null, baselines = null } = entry.data ?? {};
  // Both kinds of click on the Specs tab are checked against the map: unread is not the same as not there.
  if (body.tab === 'specs' && mapUnread) throw new Refused(mapUnread);
  if (body.kind === 'ticket' && !(securityRole && isPrivate === true)) throw new Refused('A ticket for a measure is only asked for a project with a private repository and the security specialist on.');
  if (body.kind === 'check' && !securityRole) throw new Refused('Nothing was asked: the security specialist is not on for this project. Switch the role on in the project’s settings, then ask again.');
  if (body.kind === 'check' && isPrivate !== true) throw new Refused('Nothing was asked: items are only checked again from the board for a project with a private repository.');
  // A decision and the ADR it links to hold each other, so a click on either waits for the other one that is being saved.
  // One check at a time per project, whatever else the click says.
  const key = body.kind === 'check' ? `${project.id}/check` : `${project.id}/${body.tab === 'specs' ? 'adr' : body.tab}/${body.tab === 'adr' || body.tab === 'specs' ? '' : body.path}`;
  if (asking.has(key)) throw new Refused('Your other request is still being saved. Try again in a moment.');
  asking.add(key);
  try {
    let request;
    try {
      request = requestFrom({ docs, map, baselines, requests: await list(), prs, body });
    } catch (e) {
      throw new Refused(e.message);
    }
    let number = null;
    if (!privateOnly(isPrivate, 'request')) {
      // No file is written when the issue fails, so nothing is half done.
      try {
        number = (await create(request, isPrivate))?.number ?? null;
      } catch (e) {
        throw new Refused(e.message);
      }
      if (!number) throw new Refused('GitHub made the issue but did not say its number, so nothing was saved here. Look at the project’s issues on GitHub.');
      request = { ...request, issue: number };
    }
    try {
      await save(request);
    } catch {
      if (!number) throw new Refused('The request could not be saved on this computer.');
      const told = `The issue #${number} is on GitHub, but the lead was not told. Tell the lead.`;
      // A check is asked on its row, and only a refusal is said there: a message would be heard and not seen.
      if (request.kind === 'check') throw new Refused(`The request could not be saved on this computer. ${told}`);
      return { message: told };
    }
    return { message: number ? `Asked for. Issue #${number} is made in the project’s private repository. The lead hears it.` : 'Asked for. The lead hears it.' };
  } finally {
    asking.delete(key);
  }
}
