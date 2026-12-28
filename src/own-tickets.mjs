// A minor finding with a ticket of its own (D95): data/<project>/own-tickets/<pr>-<commit>.json on this computer,
// { pr, headSha, ticket, titles, at }. The lead chooses it with `node team.mjs own-ticket`, the board checks the rules here.
// The file is not taken on its word: what counts is checked against the finding, the request and the attempt themselves.
// Nothing here writes to GitHub or asks the server anything. The command, `watch`, `status` and the server use these functions.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createJson } from './store.mjs';
import { mayHaveOwnTicket, ownTicketOf } from '../public/own-tickets.js';
import { conflictBase, openFindingsOf, securityPicksOf } from '../public/review.js';

const dirOf = (root, id) => join(root, 'data', id, 'own-tickets');
const NAME = /^(\d+)-([0-9a-f]+)(?:-\d+)?\.json$/i;
const isRecord = (r) => Boolean(r) && Number.isInteger(r.pr) && typeof r.headSha === 'string' && Number.isInteger(r.ticket) && r.ticket > 0 && Array.isArray(r.titles) && r.titles.every((t) => typeof t === 'string') && !Number.isNaN(Date.parse(r.at));

/**
 * The records of a project by pull request, oldest first, and a notice for each file that can't be read: what it says
 * then counts for nothing.
 */
export async function readOwnTickets(root, id) {
  const records = {};
  const notices = [];
  let names;
  try {
    names = await readdir(dirOf(root, id));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { records, notices };
  }
  for (const name of names.filter((n) => NAME.test(n))) {
    let value = null;
    try {
      value = JSON.parse(await readFile(join(dirOf(root, id), name), 'utf8'));
    } catch (e) {
      if (!(e instanceof SyntaxError) && !e.code) throw e;
    }
    if (isRecord(value)) (records[value.pr] ??= []).push(value);
    else notices.push(`The board can’t read data/${id}/own-tickets/${name}, so it can’t tell which findings of that pull request have a ticket of their own.`);
  }
  for (const list of Object.values(records)) list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { records, notices };
}

/** Saves a record. A file is never replaced: a second one on the same commit gets a number after its name. */
export async function saveOwnTicket(root, id, record) {
  await mkdir(dirOf(root, id), { recursive: true });
  const name = `${Number(record.pr)}-${record.headSha.replace(/[^0-9a-f]/gi, '')}`;
  for (let n = 1; ; n++) if (await createJson(join(dirOf(root, id), n === 1 ? `${name}.json` : `${name}-${n}.json`), record)) return;
}

/**
 * The findings of the reviewer that have their own ticket, by title: { title: number }. A record counts only for a finding
 * that is minor now and has a kind other than security, whatever the file says, and never one of the security report.
 */
export function ticketedOf(card, records = []) {
  const found = {};
  for (const f of card.report?.findings ?? []) {
    if (!mayHaveOwnTicket(f)) continue;
    const record = records.find((r) => r.titles.includes(f.title));
    if (record) found[f.title] = record.ticket;
  }
  return found;
}

/** Sets `card.ownTickets` and `card.ownRecords` on every card: what auto-fix, the counts and the pages go by. Before anything that counts. */
export function applyOwnTickets(cards, records = {}) {
  for (const card of cards) {
    const mine = card.pr ? records[card.pr.number] ?? [] : [];
    const found = mine.length ? ticketedOf(card, mine) : {};
    if (Object.keys(found).length) card.ownTickets = found;
    if (mine.length) card.ownRecords = mine.map(({ headSha, titles }) => ({ headSha, titles }));
  }
}

/** The open minor findings with the advice "now" of this pull request: what one ticket takes together. */
const dueOf = (card) => openFindingsOf(card.report, card.reviewAnswers).filter((f) => f.severity === 'minor' && f.advice?.do === 'now' && ownTicketOf(card, f) == null);

/** The tickets that are such a small ticket themselves. */
const smallTickets = (records) => new Set(Object.values(records).flat().map((r) => r.ticket));

export const REFUSED = {
  off: 'Auto-fix is off, so the user chooses what goes back.',
  report: 'There is no review report about the latest commit of this pull request.',
  none: 'This report has no open minor finding with the advice "now".',
  unread: 'The board can’t read everything of this project, so it gives no finding a ticket now.',
  security: 'One of these findings is about security, or has no kind, so it gets no ticket of its own.',
  securityWait: 'The security review of the newest commit is not in yet, so no finding gets a ticket before it.',
  securityReport: 'The security report has a minor finding with the advice "now", or can’t be read, so these findings go back to the coder.',
  back: 'An important finding or a conflict is open, so this pull request goes back anyway.',
  user: 'The user asked for something on this commit, so this stays with that request.',
  sent: 'The board’s request was sent to the coder already.',
  ticket: 'That is not an open ticket of this project.',
  itself: 'That is the ticket of this pull request itself.',
  chain: 'The ticket of this pull request is such a small ticket itself, so its minor findings get none.',
  closed: 'This pull request is closed.',
};

/**
 * Why this pull request can't give its minor findings a ticket, or null when it can. Without `ticket` only what holds for any ticket.
 * `card` is on a board that auto-fix has set (`applyOwnTickets` before it). `request` is the fix request on disk for the pull request.
 */
export function ownTicketRefusal({ card, on, request = null, records = {}, cards = [], ticket }) {
  const { pr } = card;
  if (!on) return REFUSED.off;
  if (pr.state === 'CLOSED') return REFUSED.closed;
  if (!card.report || !card.reportCurrent) return REFUSED.report;
  const due = dueOf(card);
  if (!due.length) return REFUSED.none;
  // A security report about the newest commit, or one the board can't tell about, goes back with its findings.
  if (card.securityUnreadable) return REFUSED.securityReport;
  // What security has not seen yet may be a weak spot, and a ticket is public.
  if (card.securityReview && !card.securityCurrent) return REFUSED.securityWait;
  if (securityPicksOf(card.securityReport, card.securityCurrent).some(({ f }) => f.severity === 'minor' && f.advice?.do === 'now')) return REFUSED.securityReport;
  if (!due.every(mayHaveOwnTicket)) return REFUSED.security;
  const important = [...openFindingsOf(card.report, card.reviewAnswers), ...securityPicksOf(card.securityReport, card.securityCurrent).map((p) => p.f)].some((f) => f.severity === 'important');
  if (important || conflictBase(pr)) return REFUSED.back;
  if (request && request.headSha === pr.headSha && request.status !== 'outdated') {
    if (request.by !== 'board') return REFUSED.user;
    // A request of the board ends with its pull request, sent or not.
    if (request.status !== 'new' && pr.state === 'OPEN') return REFUSED.sent;
  }
  const own = [card, ...(card.together ?? [])].map((c) => c.number).filter((n) => n != null);
  const small = smallTickets(records);
  if (own.some((n) => small.has(n))) return REFUSED.chain;
  if (ticket === undefined) return null;
  // A brief, or a pull request without a ticket, is a card without a number.
  if (!Number.isInteger(ticket)) return REFUSED.ticket;
  if (own.includes(ticket)) return REFUSED.itself;
  const target = cards.find((c) => c.number === ticket);
  if (!target || target.column === 'done') return REFUSED.ticket;
  return null;
}

/** The record the command saves, and `removes`: whether the request on disk goes, the board's for this commit that nobody got. */
export function ownTicketChoice(card, ticket, { request = null, now = new Date() } = {}) {
  return {
    record: { pr: card.pr.number, headSha: card.pr.headSha, ticket, titles: dueOf(card).map((f) => f.title), at: now.toISOString() },
    removes: Boolean(request && request.by === 'board' && request.status === 'new' && request.headSha === card.pr.headSha),
  };
}
