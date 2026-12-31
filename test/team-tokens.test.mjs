// "Where the tokens go" on Team (AB-129): what the page says, what it gets, and what the server reads for it. Everything here is invented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { unreadOf } from '../public/decision.js';
import { numbersHtml } from '../public/team-numbers.js';
import { teamHtml } from '../public/team-tab.js';
import { TOKENS_COUNTED, tokensHtml } from '../public/team-tokens.js';
import { buildBoard } from '../src/board.mjs';
import { prsForTokens, teamNumbers, tokenNumbers } from '../src/team-numbers.mjs';
import { readCounted } from '../src/tokens.mjs';
import { board, report as reportFile } from './board-on-fake.mjs';
import { demoTeamData, demoTokens } from './demo-team.mjs';
import { issue as fakeIssue, pull as fakePull } from './fake-gh.mjs';
import { removeTempDir } from './temp-dir.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date(2026, 11, 28, 15, 30).getTime();
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:;])/g, '$1').trim();
const M = 1_000_000;

const cell = (fresh = 0, memory = 0, more = {}) => ({ fresh, memory, sessions: fresh + memory ? 1 : 0, gone: 0, part: 0, split: 0, unsure: 0, early: 0, off: 0, doubt: 0, atLeast: false, measured: true, ...more });
const both = (last = cell(), before = cell()) => ({ last, before });
const STEPS = ['brief', 'design', 'plan', 'build', 'review', 'repair', 'lookback'];
/** `steps` has only the steps that differ from nothing used. */
const tokens = ({ steps = {}, total = {}, tickets = {}, ...more } = {}) => ({
  counting: false,
  steps: STEPS.map((step) => ({ step, ...(step === 'brief' && { inLead: true }), ...both(), ...steps[step] })),
  total: { ...both({ ...cell(4 * M), unsettled: false }, { ...cell(3 * M), unsettled: false }), ...total },
  lead: both(), other: both(), most: null,
  tickets: { list: [], several: cell(), atLeast: false, standsOut: null, ...tickets },
  missing: 0, unread: false, roundsUnread: false, ...more,
});
const link = (d, fold, id, short) => `<a id="team-${fold}-${id}">${short ? `LS-${id}` : `LS-${id} Ticket ${id}`}</a>`;
const show = (t) => tokensHtml({ id: 'lemon' }, t, link);
const built = { build: both(cell(2.4 * M, 190 * M), cell(1.2 * M, 80 * M)), review: both(cell(0.6 * M, 4 * M), cell(0.03 * M)) };

test('per step a bar for the new tokens with the number in text, the period before next to it, and what came from memory apart', () => {
  const html = show(tokens({ steps: built, most: { step: 'build', sure: true } }));
  const text = words(html);
  assert.match(text, /^Where the tokens go 4\.0 million new tokens in the steps\. Before: 3\.0 million\. Per step: building takes the most Last 14 days/);
  assert.match(text, /Building 2\.4 M before: 1\.2 M \+ 190 M from memory Review 0\.6 M before: under 0\.1 M \+ 4\.0 M from memory/);
  // From memory is in no bar: the widest is the largest number of new tokens, and the others are a part of that.
  assert.deepEqual([...html.matchAll(/style="width:([\d.]+)%"/g)].map((m) => m[1]), ['100.0', '50.0', '25.0', '1.3']);
  assert.match(text, /No tokens counted in these 28 days for: Design, Plan, Repair, Look-back\./);
  assert.match(text, /Brief Not measured: it is part of the lead/);
  // Every bar stands in a row that has its number too.
  for (const row of html.match(/<li>.*?<\/li>/gs)) if (row.includes('<i')) assert.match(row, /<strong>[^<]*\d M<\/strong>/);
});

test('from memory is in no total: other amounts from memory change nothing but their own column', () => {
  const more = structuredClone(built);
  for (const row of Object.values(more)) for (const c of Object.values(row)) c.memory *= 7;
  const strip = (html) => html.replace(/\+ [\d.,]+ M/g, '+');
  assert.notEqual(show(tokens({ steps: built })), show(tokens({ steps: more })));
  assert.equal(strip(show(tokens({ steps: built }))), strip(show(tokens({ steps: more }))));
});

test('"at least", "Not measured" and "still counting" each have their sentence', () => {
  const text = words(show(tokens({
    counting: true,
    most: { step: 'review', sure: true },
    steps: {
      design: both(cell(0, 0, { gone: 1, atLeast: true, measured: false }), cell(M)),
      review: both(cell(3 * M, 9 * M, { gone: 4, atLeast: true }), cell(0, 0, { gone: 2, atLeast: true, measured: false })),
      build: both(cell(M, 0, { part: 2, atLeast: true })),
      repair: both(cell(M, 0, { split: 1, atLeast: true })),
    },
  })));
  assert.match(text, /Design Not measured before: 1\.0 M 1 session is gone, or not counted yet\./);
  assert.match(text, /Review At least 3\.0 M before: not measured \+ at least 9\.0 M from memory 4 sessions are gone, or not counted yet\./);
  assert.match(text, /Building At least 1\.0 M before: none Of 2 sessions a part is missing\./);
  assert.match(text, /Repair At least 1\.0 M before: none A report may be lost, so some repair can stand under Building\./);
  assert.match(text, /The board is still counting for the first time, so these numbers are too low\./);
  // While it still counts, no step is called the one that takes the most.
  assert.match(text, /Per step Last 14 days/);
});

test('what is in doubt is "about", with the reason, and never "at least"', () => {
  const doubt = { unsure: 2, early: 2, doubt: 0.2 * M };
  const text = words(show(tokens({ most: { step: 'build', sure: false }, steps: { build: both(cell(M, 2 * M, { ...doubt, gone: 1, atLeast: true }), cell(M, 0, doubt)) } })));
  assert.match(text, /Building About 1\.0 M before: about 1\.0 M \+ about 2\.0 M from memory 1 session is gone/);
  assert.match(text, /“About”: for a part of it the board did not see what a session worked on then/);
  assert.match(text, /Per step: building takes the most, as far as the board can tell/);
  assert.doesNotMatch(words(show(tokens({ steps: built }))), /“About”/);
});

test('with more than half in doubt it says so once, no row says "about", and the list of tickets stays away', () => {
  const doubt = { unsure: 2, early: 2, doubt: 0.9 * M };
  const steps = { build: both(cell(M, 0, doubt), cell(M, 0, doubt)) };
  const tickets = { list: [{ id: '1', ...cell(M, 0, doubt) }] };
  const unsettled = { ...cell(M, 0, doubt), unsettled: true };
  const sure = { ...cell(M, 0, doubt), unsettled: false };
  const text = words(show(tokens({ steps, tickets, most: { step: 'build', sure: false }, total: { last: unsettled, before: unsettled } })));
  assert.match(text, /For more than half of the tokens in both periods the board did not see what a session worked on then\. How they are divided over the steps is not certain yet\./);
  assert.doesNotMatch(text, /[Aa]bout|takes the most|LS-1/);
  assert.match(text, /The tickets that took the most new tokens Not known yet: for more than half of these tokens/);
  // Only the period before: then the last one is said as it is, and so are its tickets.
  const before = words(show(tokens({ steps, tickets, total: { last: sure, before: unsettled } })));
  assert.match(before, /For more than half of the tokens in the 14 days before the board/);
  assert.match(before, /Building About 1\.0 M before: 1\.0 M/);
  assert.match(before, /LS-1 Ticket 1 about 1\.0 M/);
  assert.match(words(show(tokens({ steps, total: { last: unsettled, before: sure } }))), /tokens in the last 14 days the board[^]*Building 1\.0 M before: about 1\.0 M/);
});

test('no new tokens is a sentence of its own, and with something missing it is not said to be none', () => {
  const none = (last) => words(show(tokens({ steps: { build: both(last, cell(M)) }, total: { last: { ...last, unsettled: false } } })));
  assert.match(none(cell()), /^Where the tokens go No new tokens in the steps\. Before: 3\.0 million\.[^]*Building None before: 1\.0 M/);
  assert.match(none(cell(0, 5 * M, { gone: 1, atLeast: true })), /^Where the tokens go No new tokens counted in the steps\.[^]*Building None counted before: 1\.0 M \+ at least 5\.0 M from memory/);
});

test('the tickets with their links, what is not divided, and the one that stands out with how often it came back', () => {
  const standsOut = { id: '1', fresh: 2.4 * M, repair: 1.3 * M, mostRepair: true, rounds: 3, roundsAtLeast: false };
  const tickets = { list: [{ id: '1', ...cell(2.4 * M) }, { id: '2', ...cell(M, 0, { atLeast: true }) }], several: cell(0.7 * M), atLeast: true, standsOut };
  const html = show(tokens({ steps: built, tickets }));
  const text = words(html);
  assert.match(text, /LS-1 Ticket 1 2\.4 M LS-2 Ticket 2 at least 1\.0 M Of some tickets a session is missing, so another one can have taken more\. Sessions with more than one ticket: 0\.7 M\. That is not divided\./);
  assert.match(text, /LS-1 stands out\. It took at least three times as much as the middle one of the finished tickets\. It came back from the review 3 times\. More than half of its tokens, 1\.3 M, went to repair\./);
  // Two links to one ticket have ids of their own, so the keyboard finds the right one again.
  assert.match(html, /id="team-tokens-1"[^]*id="team-tokens-out-1"/);
  const says = (more) => words(show(tokens({ steps: built, tickets: { ...tickets, standsOut: { ...standsOut, ...more } } })));
  assert.match(says({ rounds: 1, roundsAtLeast: true, mostRepair: false }), /It came back from the review at least once\. Not|It came back from the review at least once\.$/);
  assert.doesNotMatch(says({ rounds: 0, mostRepair: false }), /came back|More than half/);
  assert.doesNotMatch(words(show(tokens({ steps: built, tickets, counting: true }))), /stands out/);
  assert.match(words(show(tokens({ steps: built }))), /No session of one ticket used tokens in these 14 days\./);
  assert.match(words(show(tokens({ steps: built, tickets: { atLeast: true } }))), /Not measured: the sessions are gone, or not counted yet\./);
});

test('the lead and the sessions without a step stand apart, each with its own amount and outside the total', () => {
  const text = words(show(tokens({ steps: built, lead: both(cell(5.2 * M, 160 * M), cell(4.9 * M)), other: both(cell(0.6 * M, 9 * M, { sessions: 2 })) })));
  assert.match(text, /^Where the tokens go 4\.0 million new tokens/);
  assert.match(text, /Not under a step Not in the total above\. The lead, who works on everything at once 5\.2 M Before: 4\.9 M\. From memory: 160 M\. 2 sessions without a ticket or a step the board knows 0\.6 M Before: none\. From memory: 9\.0 M\.$/);
  assert.doesNotMatch(words(show(tokens({ steps: built }))), /Not under a step/);
});

test('what could not be read is said, and nothing used is not the same as not known', () => {
  assert.match(words(show({ unknown: 'sessions' })), /Not known\. The board found no sessions of Claude on this computer/);
  assert.match(words(show({ unknown: 'numbers' })), /Not known\. The board can’t read the tokens it counted\./);
  assert.match(words(show(tokens())), /^Where the tokens go No tokens were counted in these 28 days\.$/);
  const first = words(show(tokens({ counting: true })));
  assert.match(first, /still counting for the first time/);
  assert.doesNotMatch(first, /No tokens were counted/);
  const text = words(show(tokens({ steps: built, missing: 1, unread: true, roundsUnread: true })));
  assert.match(text, /no numbers of 1 session, so it is not in here\. The board could not read every session just now[^]*can’t read the kept review rounds, so repair can stand under Building\./);
  // Before the board read GitHub there is nothing to show.
  assert.equal(show(undefined), '');
});

test('every rule in team-tokens.css holds inside the block only: the file is loaded on every screen', async () => {
  const css = (await readFile(new URL('../public/team-tokens.css', import.meta.url), 'utf8')).replace(/\/\*[^]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((x) => !x.startsWith('@')).flatMap((x) => x.split(',').map((y) => y.trim()));
  assert.ok(selectors.length > 20);
  assert.deepEqual(selectors.filter((x) => !x.startsWith('.tm-days .tk-')), []);
});

test('"How this is counted" says what the words mean', () => {
  const text = words(TOKENS_COUNTED);
  for (const says of [/New tokens are what the model read for the first time/, /after a long pause, it reads its text again, and that counts as new/, /can work for more than one project, but counts in one/, /types the time of a report, so it can be off/]) assert.match(text, says);
  assert.ok(teamHtml({ id: 'lemon', name: 'Lemon', team: { found: true, agents: [], last: null } }).includes(TOKENS_COUNTED));
});

const demo = () => {
  const issue = (number, title, over) => ({ number, title, url: '', labels: [], ...over });
  const pull = (number, title, over) => ({ number, title, url: '', body: '', headSha: 'a'.repeat(40), checks: [], files: [], createdAt: over.mergedAt, ...over });
  const data = demoTeamData({ repo: 'o/r', issue, pull, now });
  const { cards } = buildBoard({ repo: 'o/r', issues: data.issues, prs: data.prs, sessions: [], reports: data.reports, security: data.security });
  return { cards, data };
};

test('the demo has an amount for each step but the brief, an outlier that went to repair, and one session that is gone', () => {
  const { cards, data } = demo();
  const got = tokenNumbers({ ...demoTokens(now), cards, byPr: data.byPr, code: 'L4NT', now });
  for (const row of got.steps.slice(1)) assert.ok(row.last.fresh > 0 && row.before.fresh > 0, row.step);
  assert.deepEqual(got.steps.map((r) => r.last.gone), [0, 0, 0, 0, 1, 0, 0]);
  assert.deepEqual([got.tickets.standsOut.id, got.tickets.standsOut.mostRepair, got.tickets.standsOut.rounds], ['1', true, 3]);
  assert.deepEqual([got.lead.last.fresh, got.lead.before.fresh, got.other.last.sessions, got.missing], [5.2 * M, 4.9 * M, 2, 0]);
  const html = numbersHtml({ id: 'lantern', repo: 'o/r', cards, numbers: { ...teamNumbers({ cards, ...data, now }), tokens: got } }, { now });
  assert.match(html, /<a id="team-tokens-1" href="#\/lantern\/team\/1">/);
  assert.match(words(html), /LS-1 stands out\./);
});

const pr = (number, more = {}) => ({ number, state: 'OPEN', mergedAt: null, ...more });
const card = (n, more = {}) => ({ id: `c${n}`, number: n, key: `LS-${n}`, column: 'building', dropped: false, pr: pr(100 + n), otherPrs: [], ...more });
const iso = (time) => new Date(time).toISOString();
const kept = (id, tens, more = {}) => ({ id, form: 2, work: [{ role: 'coder', job: 'ticket', about: { keys: ['LS-1'] }, since: iso(now - 5 * DAY) }], chat: false, tens: Object.fromEntries(tens.map(([at, n]) => [iso(at), [n, 0]])), writtenAt: now - DAY, ...more });
const known = (id, more = {}) => ({ id, title: 'LS-1 · Invented', createdAt: now - 5 * DAY, lastActivityAt: now - DAY, chat: false, startedSessions: false, ...more });
const counted = (sessions, more = {}) => ({ sessions, unreadable: [], counting: false, at: now - HOUR, ...more });

test('the review rounds of a ticket that is not finished are asked for too, and not those merged before both periods', () => {
  const merged = (n, days) => card(n, { column: 'done', pr: pr(100 + n, { state: 'MERGED', mergedAt: iso(now - days * DAY) }) });
  const cards = [card(1), merged(2, 3), merged(3, 20), merged(4, 40), card(5, { pr: null }), { ...card(6), otherPrs: [pr(206)] }];
  assert.deepEqual([...prsForTokens(cards, now)].sort(), [101, 102, 103, 106, 206]);
});

test('a session is the lead by what Team knows of it, and one that Claude does not have any more is no lead', () => {
  const sessions = [kept('lead', [[now - DAY, 7]], { work: [], chat: true }), kept('old', [[now - DAY, 5]], { work: [], chat: true })];
  const got = tokenNumbers({ counted: counted(sessions), sessions: [known('lead', { title: 'Team L4NT', chat: true })], cards: [card(1)], code: 'L4NT', now });
  assert.deepEqual([got.lead.last.fresh, got.other.last.fresh], [7, 5]);
});

test('a report that can’t be read, and rounds that can’t be read, make repair "at least"', () => {
  const x = { counted: counted([kept('a', [[now - 2 * DAY, 9]])]), sessions: [known('a')], cards: [card(1)], now };
  const repair = (more) => tokenNumbers({ ...x, ...more }).steps.find((r) => r.step === 'repair').last.atLeast;
  assert.equal(repair({}), false);
  assert.equal(repair({ unreadable: ['101'] }), true);
  assert.equal(repair({ unreadable: ['999'] }), false);
  assert.equal(repair({ roundsUnread: true }), true);
});

test('a session that is gone from Claude is missing up to when its file was written, and then falls out', () => {
  const got = (writtenAt) => tokenNumbers({ counted: counted([kept('a', [], { gone: true, writtenAt })]), sessions: [], cards: [card(1)], now }).total.last.gone;
  assert.deepEqual([got(now - DAY), got(now - 20 * DAY)], [1, 0]);
});

test('sessions without numbers are counted as missing: not one made after the last count, and not one from before both periods', () => {
  const sessions = [known('none'), known('new', { createdAt: now }), known('old', { createdAt: now - 60 * DAY, lastActivityAt: now - 50 * DAY }), known('a'), known('bad')];
  const got = (more) => tokenNumbers({ counted: counted([kept('a', [])], { unreadable: ['bad'], ...more }), sessions, cards: [card(1)], now }).missing;
  assert.equal(got(), 2);
  // Nothing was counted yet: then the first count says it.
  assert.equal(got({ at: null }), 1);
  // And that the first count still runs reaches the page.
  const says = (counting) => words(show(tokenNumbers({ counted: counted([kept('a', [[now - DAY, 9]])], { counting }), sessions, cards: [card(1)], now })));
  assert.match(says(true), /still counting for the first time/);
  assert.doesNotMatch(says(false), /still counting/);
  assert.deepEqual(tokenNumbers({ counted: undefined, cards: [] }), { unknown: 'numbers' });
  assert.deepEqual(tokenNumbers({ counted: counted([]), found: false, cards: [] }), { unknown: 'sessions' });
});

test('what was kept is read without the answers, a file that can’t be read is named, and a changed one is read again', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'board-counted-'));
  t.after(() => removeTempDir(root));
  assert.deepEqual(await readCounted(root, 'shop'), { sessions: [], unreadable: [], counting: true, at: null });
  const dir = join(root, 'data', 'shop', 'numbers');
  await mkdir(join(dir, 'sessions'), { recursive: true });
  const write = (id, value) => writeFile(join(dir, 'sessions', `${id}.json`), typeof value === 'string' ? value : JSON.stringify(value));
  const file = (n) => { const { id, writtenAt, ...rest } = kept('a', [[now, n]]); return { ...rest, transcripts: { cli: { read: 9, broken: 0, answers: { msg_1: [1, n, 0] } } } }; };
  await write('a', file(5));
  await write('text', '{"half');
  await write('tens', { ...file(5), tens: { [iso(now)]: [5, -1] } });
  await write('when', { ...file(5), tens: { soon: [5, 1] } });
  await writeFile(join(dir, 'counted.json'), JSON.stringify({ counting: false, at: iso(now) }));
  const got = await readCounted(root, 'shop');
  assert.deepEqual([got.unreadable.sort(), got.counting, got.at], [['tens', 'text', 'when'], false, now]);
  assert.deepEqual([got.sessions[0].id, got.sessions[0].tens, 'transcripts' in got.sessions[0], got.sessions[0].writtenAt > 0], ['a', { [iso(now)]: [5, 0] }, false, true]);
  // One that could not be read is tried again, also when it looks the same: the reading can have failed for a moment.
  const text = join(dir, 'sessions', 'text.json');
  const right = JSON.stringify(file(5));
  await writeFile(text, right.replace('{', '['));
  await utimes(text, new Date(now), new Date(now));
  assert.ok((await readCounted(root, 'shop')).unreadable.includes('text'));
  await writeFile(text, right);
  await utimes(text, new Date(now), new Date(now));
  assert.ok(!(await readCounted(root, 'shop')).unreadable.includes('text'));
  await rm(text);
  await write('a', file(6));
  await utimes(join(dir, 'sessions', 'a.json'), new Date(now), new Date(now));
  assert.deepEqual((await readCounted(root, 'shop')).sessions[0].tens, { [iso(now)]: [6, 0] });
  await rm(join(dir, 'sessions', 'a.json'));
  assert.deepEqual((await readCounted(root, 'shop')).sessions, []);
  // A folder that can't be opened is no empty one.
  await removeTempDir(join(dir, 'sessions'));
  await writeFile(join(dir, 'sessions'), 'a file where the folder belongs');
  await assert.rejects(readCounted(root, 'shop'), { code: 'ENOTDIR' });
});

test('the server gives the page the tokens, with the first report of a ticket in review from the kept rounds', async (t) => {
  const start = Math.floor(Date.now() / HOUR) * HOUR;
  const at = (days) => iso(start - days * DAY);
  let numbers;
  const b = await board(t, {
    start: { issues: [fakeIssue(1)], prs: [fakePull(5, { closingIssuesReferences: { nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } })] },
    prepare: async (dir) => {
      const cwd = join(dir, 'data', 'p');
      numbers = join(cwd, 'numbers');
      // The report that is there now is the second one. The first is only among the kept rounds.
      await reportFile(dir);
      const second = JSON.parse(await readFile(join(cwd, 'reviews', '5.json'), 'utf8'));
      await writeFile(join(cwd, 'reviews', '5.json'), JSON.stringify({ ...second, createdAt: at(1) }));
      await mkdir(join(cwd, 'reviews', 'rounds'));
      await writeFile(join(cwd, 'reviews', 'rounds', `5-${'4'.repeat(40)}.json`), JSON.stringify({ ...second, headSha: '4'.repeat(40), createdAt: at(3) }));
      await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'p', name: 'p', code: 'P1AB', repo: 'o/r', dir: cwd }] }));
      const session = (id, title) => writeFile(join(dir, 'sessions', `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, cliSessionId: `cli-${id}`, title, cwd, createdAt: start - 5 * DAY, lastActivityAt: start - DAY }));
      await session('coder', 'Invented');
      await session('lead', 'Team P1AB');
      await session('none', 'Invented');
      await mkdir(join(numbers, 'sessions'), { recursive: true });
      const keep = (id, work, tens) => writeFile(join(numbers, 'sessions', `local_${id}.json`), JSON.stringify({ form: 2, work, chat: true, tens, transcripts: {} }));
      await keep('coder', [{ role: 'coder', job: 'ticket', about: { ticket: 1 }, since: at(5) }], { [at(4)]: [100, 1], [at(2)]: [30, 1] });
      await keep('lead', [], { [at(2)]: [7, 1] });
      await writeFile(join(numbers, 'counted.json'), JSON.stringify({ counting: false, at: at(0) }));
    },
  });
  const read = async () => (await b.get('?refresh')).numbers.tokens;
  const got = await read();
  const used = Object.fromEntries(got.steps.map((r) => [r.step, r.last.fresh]));
  assert.deepEqual([used.build, used.repair, got.lead.last.fresh, got.missing], [100, 30, 7, 1]);
  await removeTempDir(join(numbers, 'sessions'));
  await writeFile(join(numbers, 'sessions'), 'a file where the folder belongs');
  const page = await b.get('?refresh');
  assert.deepEqual(page.numbers.tokens, { unknown: 'numbers' });
  const line = page.notices.filter((n) => /can’t read the tokens it counted/.test(n));
  assert.equal(line.length, 1);
  // Tokens hold no work for the user, so Home does not doubt whether something waits.
  assert.equal(unreadOf({ notices: line }), null);
});
