// What the test files of auto-fix share: invented cards, and the board's server with its timer against the fake GitHub.
// Every project, report and finding here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { applyAutoFix, OF } from '../src/auto-fix.mjs';
import { buildBoard } from '../src/board.mjs';
import { board, later, sleep } from './board-on-fake.mjs';
import { checks, issue as ghIssue, pull as ghPull } from './fake-gh.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

// Just enough of a page: the modules of the page look for their elements when they load.
const elements = new Map();
export const element = (id) => {
  if (!elements.has(id)) {
    const at = { listeners: {}, value: '', textContent: '', innerHTML: '', open: false, scrollTop: 0, classList: { toggle() {} }, addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn), querySelectorAll: () => [], querySelector: () => null, contains: () => false, focus() {}, showModal: () => (at.open = true), close: () => (at.open = false) };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} };
globalThis.location = { hash: '#/demo/board' };
globalThis.localStorage = { getItem: () => null, setItem() {} };
export const { boardViewHtml } = await import('../public/board-view.js');
export const { waitingOf } = await import('../public/decision.js');
export const { ticketHtml } = await import('../public/ticket.js');
export const { renderPanel } = await import('../public/panel.js');
export const { homeHtml } = await import('../public/home.js');
export const { state } = await import('../public/shared.js');

export const HEAD = 'a'.repeat(40);
export const finding = (severity, title, advice, more = {}) => ({ severity, title, plain: 'P', comment: 'C', ...(advice && { advice: { do: advice, because: 'B' } }), status: 'open', ...more });
export const question = (title = 'Which way?') => finding('question', title, null, { options: [{ text: 'This', asks: 'nothing' }, { text: 'That', asks: 'fix' }] });
export const reportOf = (findings, headSha = HEAD) => ({ headSha, createdAt: '2026-01-01T00:00:00Z', summary: 'S', findings });

/** The card of one invented ticket with a pull request and its reports, as `buildBoard` makes it. */
export function cardOf({ findings = [finding('important', 'Broken')], security = null, over = {}, body = '', fixes = {}, reviewAnswers = {}, issues = [] } = {}) {
  const prs = [pull(5, 'A-1 · One', { closes: [1], headSha: HEAD, ...over })];
  const headSha = prs[0].headSha;
  return buildBoard({
    repo: 'example/demo', issues: [issue(1, 'A-1 · One', { body }), ...issues], prs, sessions: [], fixes, reviewAnswers,
    reports: { 5: reportOf(findings, headSha) }, security: security ? { 5: reportOf(security, headSha) } : {}, securityRole: Boolean(security),
  }).cards.find((c) => c.pr?.number === 5);
}
export const attempt = (n, headSha, more = {}) => ({ pr: 5, n, of: OF, headSha, requestedAt: '2026-01-01T00:00:00Z', minorOnly: false, request: { findings: [{ title: `Asked ${n}` }], answers: [] }, ...more });
/** The board with this one card. */
export const boardOf = (card) => boardViewHtml({ id: 'demo', name: 'Demo', columns: [{ id: 'building', title: 'Building', hint: '' }, { id: 'review', title: 'Your review', hint: '' }], cards: [card], epics: [], briefs: [], choices: [], chats: [] }, { project: 'demo', view: 'board' }, { folds: { 'board/cards': true } });
/** What auto-fix does with one card: `{ card, what }`. */
export function apply(card, more = {}) {
  const send = applyAutoFix([card], { on: true, ...more });
  return { card, what: send.get(5) };
}
export const titles = (request) => [...request.findings, ...(request.securityFindings ?? [])].map((f) => f.title);

export const boardFix = (more = {}) => ({ pr: 5, headSha: HEAD, status: 'new', by: 'board', attempt: 1, of: 2, requestedAt: '2026-01-01T00:00:00.000Z', findings: [finding('minor', '<b>Now</b>', 'now')], answers: [], ...more });

export const data = (card) => ({ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo', columns: [{ id: 'building', title: 'Building', hint: '' }, { id: 'prereview', title: 'Pre-review', hint: '' }, { id: 'review', title: 'Your review', hint: '' }], cards: [card], epics: [], briefs: [], plans: [], chats: [], choices: [], documents: [], requests: [], problems: [], notices: [], docs: [], releases: null, steps: null, specQuestions: 0 });
export const home = (card) => homeHtml(data(card), { project: 'demo', view: 'home' });

/* ---------- what is saved ---------- */
export const temp = async (t) => {
  const { mkdtemp } = await import('node:fs/promises');
  const dir = await mkdtemp(join((await import('node:os')).tmpdir(), 'auto-fix-'));
  t.after(() => removeTempDir(dir));
  return dir;
};

/* ---------- the server, with its timer, against the fake GitHub ---------- */
export const P = { issues: [ghIssue(1)], prs: [ghPull(5, { commits: checks('SUCCESS'), closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] };
export const SHA = '5'.repeat(40);
export const important = [finding('important', 'Invented important')];

/** The board with one pull request whose report is in, and a timer that looks every second. */
export async function running(t, { findings = important, files = {}, start = {}, ...more } = {}) {
  const b = await board(t, { start: { ...P, ...start }, refreshSeconds: 1, ...more });
  const data = join(b.dir, 'data', 'p');
  await mkdir(join(data, 'reviews'), { recursive: true });
  await writeFile(join(data, 'reviews', '5.json'), JSON.stringify({ pr: 5, headSha: SHA, createdAt: later(), summary: 'Invented.', findings }));
  for (const [path, value] of Object.entries(files)) {
    await mkdir(join(data, path, '..'), { recursive: true });
    await writeFile(join(data, path), typeof value === 'string' ? value : JSON.stringify(value));
  }
  const read = (path) => readFile(join(data, path), 'utf8').then(JSON.parse, (e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  return { ...b, data, read, fix: () => read('fixes/5.json'), made: async () => (await readdir(join(data, 'auto-merge')).catch(() => [])).filter((f) => f.startsWith('fix-')).sort() };
}
export const on = async (b, which = 'auto-fix') => assert.equal((await b.post(which, { on: true })).status, 200);
/** Waits until `look` gives something, at most ten seconds. */
export async function until(look, what) {
  for (let i = 0; i < 200; i++) {
    const value = await look();
    if (value) return value;
    await sleep(50);
  }
  return assert.fail(`never: ${what}`);
}
export const status = async (b) => (await promisify(execFile)(process.execPath, ['team.mjs', 'status', 'p'], { cwd: b.dir, env: b.env })).stdout;
/** Long enough for the timer to have looked twice. */
export const twoRounds = () => sleep(2500);
export const card = async (b) => (await b.get()).cards.find((c) => c.pr?.number === 5);

export const onePull = async (b) => (await b.fake.calls()).filter((c) => c.a.join(' ').includes('pullRequest(number:$n)')).length;

export const column = async (b) => {
  const data = await b.get();
  const shown = data.cards.find((c) => c.pr?.number === 5);
  return { data, shown, waits: waitingOf(data).some((row) => row.card?.id === shown.id) };
};
/** It stays with the user, says why, and is not said to go anywhere. */
export async function stays(b, why) {
  const at = await until(async () => {
    const seen = await column(b);
    return seen.shown.autoHeld === why && seen;
  }, why);
  assert.deepEqual([at.shown.column, at.shown.goesBack ?? false, at.waits], ['review', false, true]);
  assert.match(await status(b), new RegExp(why.slice(0, 30)));
  return at;
}
