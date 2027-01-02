// Small tickets built together, in one pull request (AB-199). Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { issue, pull, session } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

// Just enough of a page: the elements by their id and what listens on them.
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: true, textContent: '', innerHTML: '', value: '', scrollTop: 0, listeners: {},
      addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn),
      showModal: () => (at.open = true), close: () => (at.open = false), classList: { toggle() {} },
      contains: () => false, querySelector: () => null, querySelectorAll: () => [], focus() {}, click() {},
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
globalThis.history = { pushState() {}, replaceState() {} };
// These read the full cards; the board opens compact (AB-147).
globalThis.localStorage = { getItem: (k) => (k.startsWith('lanes:') ? '{"board/cards":true}' : null), setItem() {} };

const { buildBoard } = await import('../src/board.mjs');
const { autoMergeBlocks, fixInstructions, reviewedInstructions } = await import('../src/actions.mjs');
const { startInstructions, statusText } = await import('../src/team.mjs');
const { overviewOf } = await import('../src/overview.mjs');
const { waitingOf } = await import('../public/decision.js');
const { waitListHtml } = await import('../public/waiting.js');
const { homeHtml } = await import('../public/home.js');
const { boardHtml } = await import('../public/board.js');
const { boardViewHtml } = await import('../public/board-view.js');
const { countOf, overviewHtml } = await import('../public/overview.js');
const { hooks, state } = await import('../public/shared.js');
const { applyDraft, askMerge, ticketClick, ticketHtml } = await import('../public/ticket.js');

const settings = (await import('../team/settings.json', { with: { type: 'json' } })).default;
const project = { id: 'demo', name: 'Demo', repo: 'example/demo', dir: 'C:/demo' };
const sha = 'a'.repeat(40);

/* ---------- invented tickets ---------- */
const epic = issue(90, 'PL · A plan', { labels: ['epic'], body: '## All\n\n- [ ] #1\n- [ ] #2\n- [ ] #3\n- [ ] #4' });
// A plan with enough tickets for the largest bundle, and one more.
const bigEpic = issue(92, 'PN · A large plan', { labels: ['epic'], body: ['## All', '', ...[11, 12, 13, 14, 15, 16].map((n) => `- [ ] #${n}`)].join('\n') });
const otherEpic = issue(91, 'PM · Another plan', { labels: ['epic'], body: '## All\n\n- [ ] #5\n- [ ] #6' });
const ticket = (n, body = '', over = {}) => issue(n, `AB-${n} · Thing ${n}`, { body, ...over });
const tickets = (...over) => [epic, otherEpic, ...[1, 2, 3, 4, 5, 6].map((n) => over.find((t) => t.number === n) ?? ticket(n))];
const build = ({ issues = tickets(), prs = [], sessions = [], reports = {}, fixes = {} } = {}) => buildBoard({ repo: 'example/demo', issues, prs, sessions, reports, fixes });
const of = (board, n) => board.cards.find((c) => c.number === n);
const page = (board) => ({ id: 'demo', name: 'Demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] });

const bundlePr = (over = {}) => pull(50, 'AB-1, AB-2, AB-3 · Three things', { closes: [1, 2, 3], branch: 'ab-1-ab-2-ab-3', headSha: sha, ...over });
const report = (pr, findings = []) => ({ pr, headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'S', wouldMerge: true, findings });
const coder = (title = 'AB-1, AB-2, AB-3 · Thing 1', over = {}) => session('coder', title, over);

/* ---------- starting ---------- */
const start = (board, numbers, over = {}) => startInstructions({ role: 'coder', project, settings, boardDir: '/board', target: { card: of(board, numbers[0]), ...(numbers.length > 1 ? { cards: numbers.map((n) => of(board, n)) } : {}) }, ...over });

test('the instructions for two and for three tickets name each issue, all keys in the title and the Closes line for each', () => {
  const board = build();
  for (const numbers of [[1, 2], [1, 2, 3]]) {
    const r = start(board, numbers);
    const keys = numbers.map((n) => `AB-${n}`).join(', ');
    assert.equal(r.title, `${keys} · Thing 1`);
    for (const n of numbers) {
      assert.ok(r.prompt.includes(`Ticket: https://github.com/example/demo/issues/${n} (AB-${n} · Thing ${n})\n`), `ticket ${n}`);
      assert.ok(r.prompt.includes(`\`Closes #${n}\``), `closes ${n}`);
    }
    assert.ok(r.prompt.includes(`start with all keys: \`${keys}\`.`));
    assert.match(r.prompt, /each in at least one commit of its own\. Start the next only when the tests of the one before pass/);
    assert.match(r.prompt, /Does one ticket get stuck\? Stop and say so/);
    assert.match(r.prompt, /"Bundles" in `\/board\/team\/roles\/architect\.md`/);
    assert.match(r.prompt, new RegExp(`handoffs/${numbers.map((n) => `ab-${n}`).join('-')}\\.md`));
  }
});

test('the tickets of a bundle come in the order to build them: what another one depends on first', () => {
  const board = build({ issues: tickets(ticket(1, '**Depends on:** #3')) });
  const r = start(board, [1, 2, 3]);
  assert.deepEqual([...r.prompt.matchAll(/^Ticket: \S+\/issues\/(\d)/gm)].map((m) => m[1]), ['3', '1', '2']);
  assert.equal(r.title, 'AB-3, AB-1, AB-2 · Thing 3');
});

test('each thing that can not be one bundle is refused with its own sentence', () => {
  const issues = tickets(ticket(1, '**Sensitive:** yes, sign-in'), ticket(2, '**Depends on:** #4'), ticket(3, '**Depends on:** #2'));
  const board = build({ issues });
  const refused = (numbers, sentence) => assert.throws(() => start(board, numbers), { message: sentence });
  refused([2, 3], 'AB-2 still waits on AB-4, which is not in this bundle.');
  refused([4, 4], 'AB-4 is named twice.');
  // Waiting only on another ticket of the bundle is not refused.
  assert.doesNotThrow(() => start(board, [3, 2, 4]));
});

test('a large ticket is built alone: refused in a bundle, taken by itself', () => {
  const issues = tickets().map((i) => (i.number === 2 ? { ...i, body: `${i.body}\n**Large:** yes, 17 files` } : i));
  const board = build({ issues });
  assert.throws(() => start(board, [1, 2]), { message: 'AB-2 is large, so it is built alone.' });
  assert.match(start(board, [2]).title, /^AB-2\b/);
});

test('a sensitive ticket and an ordinary one are one bundle, which is sensitive as a whole', () => {
  const issues = tickets(ticket(1, '**Sensitive:** yes, sign-in'), ticket(2, '**Sensitive:** no'));
  const said = /This bundle is sensitive, because a ticket in it is: it is reviewed as one, as a sensitive ticket \(each commit apart, and then the whole\)\./;
  const before = build({ issues });
  assert.match(start(before, [1, 2]).prompt, said);
  assert.match(start(before, [1, 2], { role: 'reviewer', ready: true }).prompt, said);
  const open = build({ issues, prs: [mixedPr([1, 2])], reports: { 70: report(70) } });
  assert.match(start(open, [2], { role: 'reviewer' }).prompt, said);
  // One ticket alone, and a bundle without a sensitive one, are told nothing of the kind.
  assert.doesNotMatch(start(before, [1]).prompt, said);
  assert.doesNotMatch(start(before, [2, 3]).prompt, said);
  assert.doesNotMatch(start(build({ issues, prs: [pull(70, 'AB-1 · One', { closes: [1], headSha: sha })] }), [1], { role: 'reviewer' }).prompt, said);
  // The ordinary ticket of it carries the whole pull request: held where sensitive tickets wait, and only there.
  const held = (position) => autoMergeBlocks(of(open, 2), { cards: open.cards, position, rulesSeen: [], own: false }).some((b) => b.id === 'sensitive');
  assert.equal(of(open, 2).prSensitive, true);
  assert.equal(held('ordinary'), true);
  assert.equal(held('all'), false);
});

test('a ticket about the rules for merging is built alone', () => {
  // The words count in the line of the ticket, also after "no", and in the reason the board remembers.
  for (const body of ['**Sensitive:** yes, the rules for merging', '**Sensitive:** no, it leaves the **rules for merging** alone']) {
    const board = build({ issues: tickets(ticket(1, body)) });
    assert.throws(() => start(board, [2, 1]), { message: 'AB-1 is about the rules for merging, so it is built alone.' }, body);
    assert.match(start(board, [1]).title, /^AB-1\b/);
  }
  const board = build();
  Object.assign(of(board, 1), { sensitive: true, sensitiveWhy: 'rules for merging' });
  assert.throws(() => start(board, [1, 2]), { message: 'AB-1 is about the rules for merging, so it is built alone.' });
});

test('two tickets without a plan are one bundle, and a ticket without a key is no part of one', () => {
  const loose = [ticket(1), ticket(2), issue(7, 'No key here')];
  const board = build({ issues: loose });
  assert.equal(start(board, [1, 2]).title, 'AB-1, AB-2 · Thing 1');
  assert.throws(() => start(board, [1, 7]), { message: '#7 has no key in its title, so it can\'t be part of a bundle.' });
  assert.throws(() => startInstructions({ role: 'reviewer', project, settings, boardDir: '/board', target: { cards: [] } }), /Only the coder/);
});

test('starting one ticket gives the same instructions as before this ticket', () => {
  const board = build();
  assert.deepEqual(start(board, [1], { isPrivate: true }), {
    title: 'AB-1 · Thing 1',
    cwd: 'C:\\demo',
    use_worktree: true,
    background: 'Part of the agent team for Demo. One session does one thing and reports back to the lead, who talks to the user. The board at /board shows the work.',
    model: settings.roles.coder.model,
    effort: settings.roles.coder.effort,
    raise: false,
    prompt: [
      'You are the coder for Demo (`example/demo`). Read these first and follow them:',
      '- `/board/team/rules.md`',
      '- `/board/team/roles/coder.md`',
      '- `/board/team/pause.md`: before each step, run `node "/board/team.mjs" next demo "<what you do next>"`',
      '',
      'Work in the language on the line `Language:` of `docs/conventions.md`; without that line, in the language the repository already uses for that kind of text; a document keeps its language until a ticket translates it as a whole.',
      '',
      'Ticket: https://github.com/example/demo/issues/1',
      'There is no reviewer yet. The lead starts it once the pull request is open, so you send no start sign, unless the lead names the session later.',
      'The project may have `docs/conventions.md` ("Zo doen we het hier"). Read it before you begin and say in your report that you read it, and which agreements applied.',
      'The user said about commit, push and PR: "<the user\'s go>"',
      '',
      'Before you stop, write your handoff: `/board/data/demo/handoffs/ab-1.md`, format `/board/team/templates/handoff.md`',
    ].join('\n'),
  });
});

test('the handoff of a bundle is read for each of its tickets', () => {
  const board = build({ issues: tickets(ticket(4, '**Depends on:** #2')) });
  const handoffs = ['ab-1-ab-2-ab-3', 'ab-5-ab-6'].map((slug) => ({ slug, path: `/h/${slug}.md` }));
  const closed = build({ issues: tickets(ticket(2, '', { state: 'CLOSED' }), ticket(4, '**Depends on:** #2')) });
  assert.match(start(closed, [4], { handoffs }).prompt, /\/h\/ab-1-ab-2-ab-3\.md/);
  assert.doesNotMatch(start(closed, [4], { handoffs }).prompt, /ab-5-ab-6/);
  assert.doesNotMatch(start(board, [1], { handoffs: [handoffs[1]] }).prompt, /Handoffs/);
});

test('the reviewer and the security specialist are told every ticket the pull request closes', () => {
  const board = build({ prs: [bundlePr()], reports: { 50: report(50) } });
  const r = start(board, [2], { role: 'reviewer' });
  for (const n of [1, 2, 3]) assert.ok(r.prompt.includes(`/issues/${n} (AB-${n} · Thing ${n})`));
  assert.match(r.prompt, /bundle of AB-1, AB-2 and AB-3\. Go through "Done when" of every ticket, and name the ticket/);
  assert.match(r.prompt, /A large bundle is reviewed commit by commit/);
  const secured = startInstructions({ role: 'security', project: { ...project, roles: ['security'] }, settings, boardDir: '/board', securityDoc: true, target: { card: of(board, 1) } });
  assert.equal([...secured.prompt.matchAll(/^Ticket: /gm)].length, 3);
  const alone = start(build({ prs: [pull(50, 'AB-1 · One', { closes: [1], headSha: sha })] }), [1], { role: 'reviewer' });
  assert.doesNotMatch(alone.prompt, /bundle/);
  assert.equal([...alone.prompt.matchAll(/^Ticket: /gm)].length, 1);
});

test('`start coder` takes the tickets of a bundle from the command line', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bundle-start-'));
  try {
    const repo = fileURLToPath(new URL('..', import.meta.url));
    await cp(join(repo, 'team'), join(dir, 'team'), { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(join(repo, f), join(dir, f), { recursive: true });
    // The board of the copy is invented here, so nothing asks GitHub. An empty PATH keeps the real gh out of reach.
    await cp(join(dir, 'src', 'project.mjs'), join(dir, 'src', 'project-real.mjs'));
    await writeFile(join(dir, 'src', 'project.mjs'), `export * from './project-real.mjs';\nexport const readProject = async () => (${JSON.stringify({ ...build(), briefs: [], plans: [], problems: [] })});\n`);
    await mkdir(join(dir, 'empty'));
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, projects: [{ id: 'demo', name: 'Demo', code: 'D3MX' }] }));
    const run = (...tickets) => new Promise((resolve) => execFile(process.execPath, ['team.mjs', 'start', 'coder', 'demo', ...tickets], { cwd: dir, env: { PATH: join(dir, 'empty'), AGENT_BOARD_SESSIONS: process.env.AGENT_BOARD_SESSIONS }, timeout: 30_000 }, (e, out, err) => resolve({ e, out, err })));
    const two = await run('AB-1', 'AB-2');
    assert.equal(two.err, '');
    assert.equal(JSON.parse(two.out).title, 'AB-1, AB-2 · Thing 1');
    assert.equal(JSON.parse((await run('AB-1', 'AB-2', 'AB-3')).out).title, 'AB-1, AB-2, AB-3 · Thing 1');
    assert.equal(JSON.parse((await run('AB-1')).out).title, 'AB-1 · Thing 1');
    assert.match((await run('AB-1', 'AB-9')).err, /Nothing called "AB-9" in Demo\./);
    assert.equal(JSON.parse((await run('AB-4', 'AB-5')).out).title, 'AB-4, AB-5 · Thing 4');
  } finally {
    await removeTempDir(dir);
  }
});

/* ---------- one row ---------- */
const rows = (html) => [...html.matchAll(/<li class="verdict">/g)].length;

test('a pull request that closes three tickets is one row with three names on Home and on Overview, and counts as one', async () => {
  const d = page(build({ prs: [bundlePr()], reports: { 50: report(50) } }));
  assert.equal(waitingOf(d).length, 1);
  const o = await overviewOf([{ id: 'demo', name: 'Demo' }], async () => d);
  assert.equal(countOf(o.projects[0]), 1);
  const html = [waitListHtml(d, waitingOf(d)), homeHtml(d, { project: 'demo', view: 'home' }), overviewHtml(o)];
  for (const h of html) {
    assert.equal(rows(h), 1);
    assert.match(h, /<a href="#\/demo\/home\/1"><span class="key">AB-1<\/span> Thing 1, <span class="key">AB-2<\/span> Thing 2, <span class="key">AB-3<\/span> Thing 3<\/a>/);
  }
  assert.match(html[2], /1 waiting for you/);
});

test('two pull requests with a ticket each stay two rows', () => {
  const prs = [pull(51, 'AB-1 · One', { closes: [1], headSha: sha }), pull(52, 'AB-2 · Two', { closes: [2], headSha: sha })];
  const d = page(build({ prs, reports: { 51: report(51), 52: report(52) } }));
  assert.equal(waitingOf(d).length, 2);
  assert.equal(rows(waitListHtml(d, waitingOf(d))), 2);
});

test('under "With the team" a bundle is one row too', () => {
  const d = page(build({ prs: [bundlePr()] }));
  const html = homeHtml(d, { project: 'demo', view: 'home' });
  const busy = html.split('<h2>With the team')[1].split('</section>')[0];
  assert.equal([...busy.matchAll(/<li>/g)].length, 1);
  assert.match(busy, /AB-1<\/span> Thing 1, <span class="key">AB-2/);
});

test('the status names a bundle in one row, with every ticket', () => {
  const at = (over) => statusText({ name: 'Demo', ...build(over), now: Date.now() });
  const line = 'AB-1 · Thing 1, AB-2 · Thing 2, AB-3 · Thing 3';
  const review = at({ prs: [bundlePr({ mergeable: 'UNKNOWN' })], reports: { 50: report(50) } });
  assert.equal([...review.matchAll(/review report is in/g)].length, 1);
  assert.ok(review.includes(`- ${line}: review report is in`));
  assert.ok(review.includes(`- ${line}: with main.`));
  const pre = at({ prs: [bundlePr({ checks: [{ name: 'build', result: 'FAILURE' }] })] });
  assert.ok(pre.includes(`- ${line}: checks fail, `) || pre.includes(`- ${line}: checks fail. `));
  assert.equal([...pre.matchAll(/checks fail/g)].length, 2);
  assert.ok(pre.includes(`- ${line}: checks fail\n`));
  const fix = { pr: 50, headSha: sha, status: 'new', note: 'x', findings: [] };
  assert.ok(at({ prs: [bundlePr()], fixes: { 50: fix } }).includes(`## Fix asked for by the user, not sent yet\n- ${line}: https`));
  assert.ok(at({ prs: [bundlePr()], fixes: { 50: { ...fix, kind: 'reviewed' } } }).includes(`## The user finished their own review, not picked up yet\n- ${line}: https`));
});

/* ---------- on the board ---------- */
const together = (board) => [1, 2, 3].map((n) => of(board, n).together.map((t) => t.key).join(' '));
const columns = (board) => [...new Set([1, 2, 3].map((n) => of(board, n).column))];
const EACH = ['AB-2 AB-3', 'AB-1 AB-3', 'AB-1 AB-2'];

test('three tickets move as one: with one session, then one open pull request, then merged, and each names the other two', () => {
  const stages = [
    [build({ sessions: [coder()] }), 'building'],
    [build({ sessions: [coder()], prs: [bundlePr()] }), 'prereview'],
    [build({ prs: [bundlePr()], reports: { 50: report(50) } }), 'review'],
    [build({ issues: tickets(...[1, 2, 3].map((n) => ticket(n, '', { state: 'CLOSED' }))), prs: [bundlePr({ state: 'MERGED' })] }), 'done'],
  ];
  for (const [board, column] of stages) {
    assert.deepEqual(columns(board), [column]);
    assert.deepEqual(together(board), EACH, column);
  }
  const html = boardHtml({ ...page(stages[0][0]), id: 'demo' }, { project: 'demo', view: 'board' });
  // In one column they stand in one group (AB-202).
  assert.match(html, />Built together · 3 tickets</);
});

test('a ticket built alone names none', () => {
  const board = build({ sessions: [session('one', 'AB-1 · Thing 1'), session('two', 'AB-2 · Thing 2')], prs: [pull(52, 'AB-3 · Three', { closes: [3] })] });
  assert.deepEqual(together(board), ['', '', '']);
  assert.ok(board.cards.every((c) => c.together.length === 0));
  assert.doesNotMatch(boardHtml(page(board), { project: 'demo', view: 'board' }), /Together with/);
});

test('a ticket that is left out of the pull request, or started again on its own, is alone', () => {
  const stuck = build({ sessions: [coder()], prs: [bundlePr({ closes: [1, 2], title: 'AB-1, AB-2 · Two things' })] });
  assert.deepEqual(together(stuck), ['AB-2', 'AB-1', '']);
  const again = build({ sessions: [coder('AB-1, AB-2, AB-3 · Thing 1', { lastActivityAt: 1 }), session('solo', 'AB-3 · Thing 3', { lastActivityAt: 2 })] });
  assert.deepEqual(together(again), ['AB-2', 'AB-1', '']);
  // A session that speaks of many tickets is no bundle, and an archived one builds nothing.
  assert.deepEqual(together(build({ sessions: [coder('AB-1, AB-2, AB-3, AB-4, AB-5, AB-6 · Plan')] })), ['', '', '']);
  assert.deepEqual(together(build({ sessions: [coder('AB-1, AB-2, AB-3 · Thing 1', { isArchived: true })] })), ['', '', '']);
});

test('what a ticket of a bundle waits on inside it holds nothing up; outside it holds them all', () => {
  const issues = tickets(ticket(2, '**Depends on:** #1'), ticket(3, '**Depends on:** #4'));
  const board = build({ issues, prs: [bundlePr()], reports: { 50: report(50) } });
  for (const n of [1, 2, 3]) assert.deepEqual(of(board, n).waitsOn.map((d) => d.key), ['AB-4'], `AB-${n}`);
});

/* ---------- the panel ---------- */
const draw = (d, card) => ticketHtml(card, d, { project: 'demo', view: 'board', item: card.id });
const show = (d, n) => {
  state.data = d;
  location.hash = `#/demo/board/${n}`;
  return of(d, n);
};

test('the question before merging names every ticket of the pull request', () => {
  const d = page(build({ prs: [bundlePr()], reports: { 50: report(50) } }));
  const card = show(d, 2);
  askMerge(card);
  assert.match(draw(d, card), /Merge PR #50 into main\?<\/strong> It is one pull request for AB-1, AB-2 and AB-3: all of them go along\./);
  const alone = page(build({ prs: [pull(53, 'AB-4 · Four', { closes: [4], headSha: sha })], reports: { 53: report(53) } }));
  const one = show(alone, 4);
  askMerge(one);
  assert.match(draw(alone, one), /into main\?<\/strong> The commits/);
});

test('a pull request found by its title only leaves every ticket of the bundle open, and the question says so', () => {
  const d = page(build({ prs: [bundlePr({ closes: [] })], reports: { 50: report(50) } }));
  const card = show(d, 2);
  askMerge(card);
  assert.match(draw(d, card), /doesn't say Closes #1 or Closes #2 or Closes #3, so those tickets stay open after the merge\./);
});

test('a pull request that closes only some of the tickets in its title keeps them all, before and after the merge', () => {
  const before = build({ prs: [bundlePr({ closes: [1] })], reports: { 50: report(50) } });
  assert.deepEqual(columns(before), ['review']);
  assert.deepEqual(together(before), EACH);
  assert.deepEqual([1, 2, 3].map((n) => of(before, n).wontClose), [false, true, true]);
  assert.equal(waitingOf(page(before)).length, 1);
  const d = page(before);
  for (const n of [1, 2]) {
    const card = show(d, n);
    askMerge(card);
    assert.match(draw(d, card), /all of them go along\. PR #50 doesn't say Closes #2 or Closes #3, so those tickets stay open after the merge\./);
  }
  const issues = tickets(ticket(1, '', { state: 'CLOSED' }));
  const after = build({ issues, prs: [bundlePr({ closes: [1], state: 'MERGED' })] });
  assert.deepEqual([1, 2, 3].map((n) => of(after, n).column), ['done', 'building', 'building']);
  assert.deepEqual([1, 2, 3].map((n) => of(after, n).leftOpen), [false, true, true]);
  assert.deepEqual(together(after), EACH);
  assert.doesNotMatch(statusText({ name: 'Demo', ...after, now: Date.now() }).split('## Can start now')[1] ?? '', /AB-[123] /);
});

test('a title with one key, or with more than a bundle holds, adds nothing to what the pull request closes', () => {
  for (const title of ['AB-2 · Follow-up', 'AB-2, AB-3, AB-4, AB-5, AB-6, AB-7 · Sweep']) {
    const board = build({ prs: [pull(54, title, { closes: [1] })] });
    assert.deepEqual([1, 2, 3].map((n) => of(board, n).pr?.number ?? null), [54, null, null], title);
  }
});

test('the panel links to the other tickets, and what you tick on one card stands on the others', async () => {
  const finding = { severity: 'minor', title: 'A small thing', plain: 'P', why: 'W', comment: 'C', status: 'open' };
  const d = page(build({ prs: [bundlePr()], reports: { 50: report(50, [finding]) } }));
  assert.match(draw(d, show(d, 1)), /Together with <a href="#\/demo\/board\/2">AB-2 · Thing 2<\/a>, <a href="#\/demo\/board\/3">AB-3 · Thing 3<\/a>\. One pull request for all of them/);
  element('panel').listeners.input.forEach((fn) => fn({ target: { id: 'pick-0', checked: true, dataset: { pick: '0' }, closest: () => null } }));
  draw(d, show(d, 3));
  const box = { dataset: { pick: '0' }, checked: false };
  applyDraft({ querySelectorAll: (s) => (s === '[data-pick]' ? [box] : []) });
  assert.equal(box.checked, true);
});

test('each card of a bundle shows the same review, and an answer given once stands on all of them', () => {
  const question = { severity: 'question', title: 'Which colour?', plain: 'P', options: [{ text: 'Blue', then: 'T', asks: 'nothing' }, { text: 'Red', then: 'T', asks: 'fix' }], status: 'open' };
  const answer = { n: 1, pr: 50, headSha: sha, question: question.title, choice: 'Blue', then: 'T', asks: 'nothing', advised: false, own: '', at: '2026-01-01T00:00:00Z', status: 'new' };
  const d = page(buildBoard({ repo: 'example/demo', issues: tickets(), prs: [bundlePr()], sessions: [], reports: { 50: report(50, [question]) }, reviewAnswers: { 50: [answer] } }));
  for (const n of [1, 2, 3]) {
    const html = draw(d, show(d, n));
    assert.match(html, /<h3>Review report<\/h3>[\s\S]*?<p>S<\/p>/, `the review on AB-${n}`);
    assert.match(html, /<strong>Your answer<\/strong>: “Blue”/, `the answer on AB-${n}`);
  }
});

test('a fix asked from one card shows on the others, and names every ticket', () => {
  const fix = { pr: 50, headSha: sha, status: 'new', note: 'Change the colour', findings: [] };
  const board = build({ prs: [bundlePr()], reports: { 50: report(50) }, fixes: { 50: fix } });
  const d = page(board);
  for (const n of [1, 2, 3]) {
    assert.equal(of(board, n).column, 'building');
    assert.match(draw(d, show(d, n)), /You asked for a fix[\s\S]*Change the colour[\s\S]*<h3>Fix asked for<\/h3>/);
  }
  const card = of(board, 2);
  assert.equal(fixInstructions({ project, card, fix, boardDir: '/b' }).ticket, 'AB-1, AB-2 and AB-3');
  assert.equal(reviewedInstructions({ project, card, fix }).ticket, 'AB-1, AB-2 and AB-3');
});

test('after a merge the sentence names every ticket, and Home moves on from the row of the bundle', async () => {
  const d = page(build({ prs: [bundlePr()], reports: { 50: report(50) } }));
  // The ticket that is open is not the one the row on Home links to.
  const card = show(d, 2);
  const row = { querySelector: (s) => (s === ':scope > a[href="#/demo/home/1"]' ? {} : null) };
  const looked = [];
  element('view').querySelectorAll = (s) => (s === '.you .rows > li' ? [{ querySelector: (q) => (looked.push(q), row.querySelector(q)) }] : []);
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ message: 'Merged.' }) });
  hooks.load = async () => {};
  hooks.overview = async () => {};
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'merge' } } : null) } });
  assert.equal(element('said').textContent, 'AB-1, AB-2 and AB-3 were merged');
  assert.ok(looked.includes(':scope > a[href="#/demo/home/1"]'), 'looked for the row of the bundle');
});

/* ---------- the rule ---------- */
test('the rule stands in full in the architect role, and the lead, the coder and the reviewer point to it', async () => {
  const { readFile } = await import('node:fs/promises');
  const role = async (name) => readFile(new URL(`../team/roles/${name}.md`, import.meta.url), 'utf8');
  const architect = await role('architect');
  const section = architect.split('\n## Bundles\n')[1]?.split('\n## ')[0] ?? '';
  for (const part of [/within a plan, two to five tickets that follow each other or touch the same files/, /two to five small ones that touch the same files or the same part of the product/, /Tickets with nothing in common stay apart/, /the lead makes the bundle and says so to the user in one line, with the tickets and the reason/, /can always say they are built one by one/, /Then the ticket starts on its own/, /at most about twelve files of code in their `\*\*Touches:\*\*` lines/, /about sixteen files and about 450 lines of code changed/, /Tests and documents don't count/, /names the number of files of code and the estimated lines/, /after each ticket the coder counts the files and the lines of code so far/, /Will the bundle clearly go over about sixteen files or about 450 lines with the next one\? Then it stops there and says so/, /with no key in the title and no `Closes` line for the tickets that are left out/, /more than twelve files of code, or with a sensitive ticket in it, is reviewed as a sensitive ticket: each commit apart, and then the whole/, /a ticket whose `\*\*Sensitive:\*\*` line names the rules for merging, a ticket that is large by itself/, /they may be part of a bundle, and then the whole bundle is sensitive/, /an ordinary ticket joins a sensitive one only when they touch the same files/,  /A whole plan is never one bundle/, /its own text and "Done when"/, /`## Bundles`/, /or that none do/, /per plan/, /`Closes #<issue>`/, /at least one commit of its own/, /tests of the one before pass/, /names it/, /start coder <project>/]) assert.match(section, part);
  assert.match(await role('lead'), /When you place a loose ticket, and before every `start coder`, look whether an open ticket that can start fits with it/);
  assert.match(await role('lead'), /A sensitive ticket may be in a bundle, which is then sensitive as a whole: put sensitive with sensitive first\. One about the rules for merging is built alone\./);
  assert.match(await role('lead'), /never wait for a bundle\. Small points left from reviews that lie in the same part become one ticket/);
  for (const text of [architect, await role('lead'), await readFile(new URL('../README.md', import.meta.url), 'utf8')]) assert.doesNotMatch(text, /stays within one plan|tickets of one plan may|tickets of one plan can/i);
  assert.match(await role('coder'), /each ticket needs a `Closes` line of its own/);
  assert.match(await role('coder'), /Count after each ticket what is built, and stop where that rule says/);
  for (const name of ['lead', 'coder', 'reviewer']) {
    const text = await role(name);
    assert.match(text, /"Bundles" in `team\/roles\/architect\.md`/, name);
    assert.doesNotMatch(text, /twelve|sixteen|\b450\b|at most (three|five) tickets|two (or|to) (three|five) tickets/, `${name} points to the rule, and does not repeat it`);
  }
});

/* ---------- up to five (AB-203) ---------- */
const FIVE = [11, 12, 13, 14, 15];
const five = (...over) => [bigEpic, ...[...FIVE, 16].map((n) => over.find((t) => t.number === n) ?? ticket(n))];
const fivePr = (over = {}) => pull(60, 'AB-11, AB-12, AB-13, AB-14, AB-15 · Five things', { closes: FIVE, branch: 'ab-11-ab-12-ab-13-ab-14-ab-15', headSha: sha, ...over });

test('a coder is started for four and for five tickets, in their order, and six are refused', () => {
  // AB-12 waits for AB-14, so AB-14 is built first.
  const board = build({ issues: five(ticket(12, '**Depends on:** #14')) });
  for (const [numbers, order] of [[[14, 12, 13, 11], [11, 14, 12, 13]], [[15, 14, 13, 12, 11], [11, 14, 12, 13, 15]]]) {
    const r = start(board, numbers);
    assert.equal(r.title, `${order.map((n) => `AB-${n}`).join(', ')} · Thing 11`);
    assert.deepEqual([...r.prompt.matchAll(/^Ticket: \S+ \(AB-(\d+)/gm)].map((m) => Number(m[1])), order);
    assert.match(r.prompt, /count what is built against the limits of a bundle \("While building" in that rule\)/);
  }
  assert.throws(() => start(board, [...FIVE, 16]), { message: 'A bundle has at most 5 tickets, and these are 6. Start the others on their own.' });
});

test('keys that do not fit in the title of a session are refused, because the board could not read them back', () => {
  const long = [11, 12, 13, 14, 15].map((n) => issue(n, `LONGNAME-${n} · Thing`));
  const board = build({ issues: [bigEpic, ...long] });
  assert.throws(() => start(board, FIVE), /don’t fit in the title of a session/);
  assert.doesNotThrow(() => start(board, FIVE.slice(0, 4)));
});

test('five tickets move as one: with a session, with an open pull request and when it is merged', () => {
  const title = start(build({ issues: five() }), FIVE).title;
  const stages = [
    [build({ issues: five(), sessions: [coder(title)] }), 'building'],
    [build({ issues: five(), prs: [fivePr()], reports: { 60: report(60) } }), 'review'],
    [build({ issues: five(...FIVE.map((n) => ticket(n, '', { state: 'CLOSED' }))), prs: [fivePr({ state: 'MERGED' })] }), 'done'],
  ];
  for (const [board, column] of stages) {
    for (const n of FIVE) {
      assert.equal(of(board, n).column, column, `AB-${n} ${column}`);
      assert.deepEqual(of(board, n).together.map((t) => t.number), FIVE.filter((x) => x !== n), `AB-${n} ${column}`);
    }
    assert.deepEqual(of(board, 16).together, []);
  }
  assert.match(boardHtml(page(stages[0][0]), { project: 'demo', view: 'board' }), />Built together · 5 tickets</);
});

test('five keys in the title keep a ticket whose `Closes` line was forgotten', () => {
  const board = build({ issues: five(), prs: [fivePr({ closes: [11] })] });
  for (const n of FIVE) assert.equal(of(board, n).pr?.number, 60, `AB-${n}`);
});

test('a pull request with six keys in its title is no bundle, and goes by what it closes', () => {
  const board = build({ issues: five(), prs: [pull(61, 'AB-11, AB-12, AB-13, AB-14, AB-15, AB-16 · Sweep', { closes: [11], headSha: sha })] });
  assert.deepEqual([...FIVE, 16].map((n) => of(board, n).pr?.number ?? null), [61, null, null, null, null, null]);
  assert.deepEqual(of(board, 11).together, []);
});

/* ---------- tickets that are not of one plan (AB-363) ---------- */
// AB-1 to AB-4 are of plan 90, AB-5 and AB-6 of plan 91.
const mixedPr = (numbers) => pull(70, `${numbers.map((n) => `AB-${n}`).join(', ')} · Two things`, { closes: numbers, headSha: sha });

test('loose tickets and tickets of different plans stand together on the board, with one review and one merge', () => {
  const loose = [ticket(1), ticket(2), ticket(3)];
  for (const [issues, numbers, lane] of [[loose, [1, 2], 'none'], [tickets(), [4, 5], '90']]) {
    const prs = [mixedPr(numbers)];
    const d = page(build({ issues, prs, reports: { 70: report(70) } }));
    assert.equal(waitingOf(d).length, 1);
    const html = boardHtml(d, { project: 'demo', view: 'board' });
    assert.equal([...html.matchAll(/>Built together · 2 tickets</g)].length, 1, numbers.join());
    // Whole in one lane, and under the totals of each of its plans too.
    const lanes = (h) => h.split('<div class="lane">').slice(1).filter((part) => numbers.some((n) => part.includes(`#/demo/board/${n}"`)));
    assert.equal(lanes(html).length, 1, numbers.join());
    assert.ok(lanes(html)[0].includes(`data-fold-id="${lane}"`) || lanes(html)[0].includes(`data-filter-fold="${lane}"`), lanes(html)[0].slice(0, 90));
    for (const epic of new Set(numbers.map((n) => String(of(d, n).epic ?? 'none')))) {
      assert.match(boardViewHtml(d, { project: 'demo', view: 'board' }, { epic }), />Built together · 2 tickets</, epic);
    }
    const card = show(d, numbers[1]);
    askMerge(card);
    assert.match(draw(d, card), new RegExp(`one pull request for AB-${numbers[0]} and AB-${numbers[1]}: all of them go along`));
  }
});

test('a bundle stands in the lane of the plan with priority', () => {
  const d = page(build({ prs: [mixedPr([4, 5])] }));
  const html = boardHtml({ ...d, priority: { epic: 91 } }, { project: 'demo', view: 'board' });
  const lanes = html.split('<div class="lane">').slice(1).filter((part) => part.includes('#/demo/board/4"') || part.includes('#/demo/board/5"'));
  assert.equal(lanes.length, 1);
  assert.match(lanes[0], /^<details data-(fold-id|filter-fold)="91"/);
});

test('who builds or reviews tickets of several plans gets what each plan says must hold', () => {
  const brief = (epicNumber, slug) => ({ slug, epic: epicNumber, path: `/briefs/${slug}.md`, dir: `/briefs/${slug}`, files: [], body: `## Non-negotiables\n\nKeep ${slug} working.\n` });
  const briefs = [brief(90, 'first'), brief(91, 'second')];
  const handoffs = ['first', 'second'].map((slug) => ({ slug: `plan-${slug}`, path: `/h/plan-${slug}.md` }));
  const target = (board, numbers) => ({ card: of(board, numbers[0]), cards: numbers.map((n) => of(board, n)), parent: briefs.find((b) => b.epic === of(board, numbers[0]).epic) });
  const open = build({ prs: [mixedPr([4, 5])] });
  for (const numbers of [[4, 5], [5, 4]]) {
    const coding = startInstructions({ role: 'coder', project, settings, boardDir: '/board', briefs, handoffs, target: target(build(), numbers) }).prompt;
    for (const slug of ['first', 'second']) {
      for (const part of [`Keep ${slug} working.`, `/briefs/${slug}.md`, `/h/plan-${slug}.md`]) assert.ok(coding.includes(part), `${numbers}: ${part}`);
    }
  }
  const reviewing = startInstructions({ role: 'reviewer', project, settings, boardDir: '/board', briefs, cards: open.cards, target: { card: of(open, 4), parent: briefs[0] } }).prompt;
  for (const slug of ['first', 'second']) assert.ok(reviewing.includes(`Keep ${slug} working.`), slug);
});
