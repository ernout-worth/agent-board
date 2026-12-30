// Answering a choice of the lead on the board: the check, the file, what waits, the route, `watch` and `choice-done`. Invented choices only.
// The page files touch the document when they load, so it is faked first.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { choiceAnswerRequest, choiceInstructions } from '../src/actions.mjs';
import { answeredLines, choiceFrom, choiceLines, choicesOnPage, finishChoice, giveChoiceAnswer, readChoiceFiles, readChoices, writeChoice, writeChoiceAnswer } from '../src/choices.mjs';
import { answeredChoices, waitingOf } from '../public/decision.js';
import { startServer } from './free-port.mjs';
import { removeTempDir } from './temp-dir.mjs';

const typing = []; // what the page does when something is typed
const element = () => ({ addEventListener(type, listener) { if (type === 'input') typing.push(listener); }, focus() {}, textContent: '', querySelectorAll: () => [] });
globalThis.document = { getElementById: element, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.location = { hash: '' };
globalThis.window = globalThis;
const { homeHtml } = await import('../public/home.js');
const { overviewHtml, countOf } = await import('../public/overview.js');
const { answerClick, briefHtml } = await import('../public/brief-view.js');
const { focusRow } = await import('../public/merged.js');
const { hooks, state } = await import('../public/shared.js');
const { waitingPart } = await import('../src/overview.mjs');

const GOOD = '- **Which tab first?** Both are small.\n  - Advies: Specs\n    - It is the busier one.\n  - Board';
const ITEM = choiceFrom(GOOD).item;
const open = (over = {}) => ({ n: 1, ...choiceFrom(GOOD), ...over });
const give = (over = {}) => choiceAnswerRequest({ choice: open(), question: ITEM, picked: 'Specs', ...over });

async function inFolder(fn) {
  const root = await mkdtemp(join(tmpdir(), 'board-answers-'));
  try { await fn(root); } finally { await removeTempDir(root); }
}
const answersDir = (root, n = 1) => join(root, 'data', 'demo', 'choice-answers', String(n));
const click = (root, body, n = 1) => giveChoiceAnswer({ project: 'demo', n, body, list: () => readChoices(root, 'demo'), save: (a) => writeChoiceAnswer(root, 'demo', n, a) });

test('an answer that does not fit is refused with a sentence', () => {
  const refused = [
    [{ picked: 'Feedback' }, /not one of the options/],
    [{ choice: open({ status: 'done' }) }, /took this choice off the board/],
    [{ choice: undefined }, /not there any more/],
    [{ question: 'Which tab second?' }, /question changed/],
    [{ choice: open({ answer: { n: 1, question: ITEM, status: 'new' } }) }, /answered this choice already/],
    [{ picked: undefined, own: '   ' }, /Choose an option, or write your own answer first/],
    [{ picked: undefined, own: 'x'.repeat(2001) }, /longer than 2000/],
    [{ own: 'both' }, /not both/],
  ];
  for (const [over, says] of refused) assert.throws(() => give(over), says, JSON.stringify(over).slice(0, 60));
  assert.deepEqual({ ...give(), at: 'x' }, { n: 1, question: ITEM, choice: 'Specs', advised: true, own: '', at: 'x', status: 'new' });
  assert.equal(give({ picked: undefined, own: ' Later. ' }).own, 'Later.');
  assert.equal(give({ picked: 'Board' }).advised, false);
});

test('a good answer is a file next to the choice, which itself stays as it was', () => inFolder(async (root) => {
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  const before = await readFile(join(root, 'data', 'demo', 'choices', '1.json'), 'utf8');
  await click(root, { question: ITEM, choice: 'Board' });
  const saved = JSON.parse(await readFile(join(answersDir(root), '1.json'), 'utf8'));
  assert.deepEqual([saved.choice, saved.status, saved.question, saved.advised], ['Board', 'new', ITEM, false]);
  assert.equal(await readFile(join(root, 'data', 'demo', 'choices', '1.json'), 'utf8'), before);
  assert.equal((await readChoices(root, 'demo'))[0].answer.choice, 'Board');
  await assert.rejects(click(root, { question: ITEM, choice: 'Specs' }), /answered this choice already/);
  assert.deepEqual(await readdir(answersDir(root)), ['1.json']);
}));

test('two clicks at the same time give one answer and one refusal', () => inFolder(async (root) => {
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  const results = await Promise.allSettled([click(root, { question: ITEM, choice: 'Specs' }), click(root, { question: ITEM, own: 'Neither' })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.match(results.find((r) => r.status === 'rejected').reason.message, /still being saved/);
  assert.equal((await readdir(answersDir(root))).length, 1);
}));

test('an answer file is never replaced', () => inFolder(async (root) => {
  const [a, b] = await Promise.all([writeChoiceAnswer(root, 'demo', 1, give()), writeChoiceAnswer(root, 'demo', 1, give({ picked: 'Board' }))]);
  assert.deepEqual([a.n, b.n].sort(), [1, 2]);
  assert.equal((await readdir(answersDir(root))).length, 2);
}));

test('choice-done sets the choice and the answer that waited to done, and keeps their words', () => inFolder(async (root) => {
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  await click(root, { question: ITEM, own: 'Next week' });
  assert.equal((await finishChoice(root, 'demo', 1)).own, 'Next week');
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  assert.equal(await finishChoice(root, 'demo', 2), null, 'no answer, nothing to say');
  const answer = JSON.parse(await readFile(join(answersDir(root), '1.json'), 'utf8'));
  assert.deepEqual([answer.status, answer.own, Boolean(answer.doneAt)], ['done', 'Next week', true]);
  const [choice] = await readChoices(root, 'demo');
  assert.deepEqual([choice.status, 'answer' in choice], ['done', false]);
  const onDisk = JSON.parse(await readFile(join(root, 'data', 'demo', 'choices', '1.json'), 'utf8'));
  assert.equal('answer' in onDisk, false);
}));

test('an answer of another question is not taken for this choice, and one that cannot be read is said, without stopping the buttons', () => inFolder(async (root) => {
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  await writeChoiceAnswer(root, 'demo', 1, { ...give(), question: 'Something else?' });
  assert.equal((await readChoices(root, 'demo'))[0].answer, undefined);
  await writeFile(join(answersDir(root), '5.json'), '{ broken');
  const read = await readChoiceFiles(root, 'demo');
  assert.equal(read.unread.length, 1);
  assert.match(read.unread[0], /^Your answer 5\.json to choice 1 is not valid JSON: .*, so the lead does not get it$/);
  const was = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = join(root, 'no-sessions');
  try {
    const { readLocal } = await import('../src/project.mjs');
    const local = await readLocal({ id: 'demo', name: 'Demo', dir: join(root, 'nowhere') }, root);
    assert.deepEqual(local.problems, []);
    assert.deepEqual(local.notices, read.unread);
  } finally {
    if (was === undefined) delete process.env.AGENT_BOARD_SESSIONS; else process.env.AGENT_BOARD_SESSIONS = was;
  }
}));

const chat = (id) => ({ id, title: `Chat ${id}`, line: 'Which one?', link: `claude://x/${id}`, lastActivityAt: 1 });
const answer = { n: 1, question: ITEM, choice: 'Specs', own: '', at: new Date(Date.now() - 300e3).toISOString(), status: 'new' };
const project = (choices, over = {}) => ({ id: 'demo', name: 'Demo', cards: [], briefs: [], chats: [chat('local_a')], choices, epics: [], plans: [], reviewStats: { prs: [] }, readme: null, docs: [], releases: null, repo: null, steps: null, columns: [], ...over });

test('an answered choice no longer waits or counts, and its chat stays away until choice-done', () => {
  const answered = choicesOnPage([open({ chat: 'local_a', answer })]);
  assert.deepEqual(answered[0].answer, { choice: 'Specs', own: '', at: answer.at });
  const d = project(answered);
  assert.deepEqual(waitingOf(d), []);
  assert.equal(countOf(waitingPart(d)), 0);
  assert.match(overviewHtml({ projects: [waitingPart(d)] }), /Nothing is waiting for you/);
  assert.equal(answeredChoices(d).length, 1);
  // The lead is done with it: the choice is off the page, and a chat that still waits has its row again.
  assert.equal(waitingOf(project(choicesOnPage([open({ chat: 'local_a', status: 'done' })]))).length, 1);
});

test('the lead is told what was answered, and no longer that the choice waits for the user', () => {
  const choices = [open({ answer }), open({ n: 2, answer: { ...answer, choice: null, own: 'Not\nnow' } }), open({ n: 3 })];
  assert.deepEqual(choiceLines(choices).map((l) => l.slice(0, 2)), ['3:']);
  assert.deepEqual(answeredLines(choices), [`Choice 1: "${ITEM}" chose "Specs"`, `Choice 2: "${ITEM}" wrote "Not now"`]);
});

test('the message for the lead keeps own words in their own field', () => {
  const base = { project: { id: 'demo' }, choice: { n: 4 }, boardDir: '/b' };
  const own = choiceInstructions({ ...base, answer: { question: ITEM, choice: null, own: 'ZZ only on Friday', advised: false } });
  assert.deepEqual([own.kind, own.number, own.chose, own.own, own.after], ['choice', 4, null, 'ZZ only on Friday', 'node team.mjs choice-done demo 4']);
  assert.doesNotMatch(own.message, /ZZ/);
  assert.match(own.message.split('\n').at(-1), /not a go for anything else.*What a click allows.*\/b\/team\/roles\/lead\.md/);
  assert.match(choiceInstructions({ ...base, answer: { question: ITEM, choice: 'Specs', own: '', advised: true } }).message, /chose "Specs" \(the option the lead advised\)/);
  assert.doesNotMatch(choiceInstructions({ ...base, answer: { question: ITEM, choice: 'Board', own: '', advised: false } }).message, /advised/);
});

test('Home: an open choice has buttons and a field; an answered one is under "With the team", as "With the lead", with what was chosen', () => {
  const html = homeHtml(project(choicesOnPage([open({ n: 1 }), open({ n: 2, answer })]), { chats: [] }), { project: 'demo' });
  const [waiting, rest] = html.split('<h2>With the team');
  assert.match(rest, /<span class="tag turn">With the lead<\/span>/);
  assert.match(waiting, /data-to="demo\/choices\/1"/);
  assert.match(waiting, /data-answer-choice="Specs"/);
  assert.match(waiting, /id="choice-1-own-/);
  assert.doesNotMatch(waiting, /demo\/choices\/2/);
  assert.match(rest, /data-to="demo\/choices\/2"/);
  assert.match(rest, /You chose “Specs”<\/strong>, 5 min ago\. The lead gets it\./);
  assert.match(rest, /id="choice-2-said-/);
  assert.doesNotMatch(rest.split('</section>')[0], /data-answer-choice|<textarea/);
});

test('a click sends the answer to the route of the choice and reads the overview again', async () => {
  const sent = [];
  let overviews = 0;
  const was = { fetch: globalThis.fetch, overview: hooks.overview };
  globalThis.fetch = async (url, options) => { sent.push([url, JSON.parse(options.body)]); return { ok: true, json: async () => ({ message: 'ok' }) }; };
  hooks.overview = async () => { overviews += 1; };
  try {
    const qa = { dataset: { to: 'demo/choices/3', q: ITEM, scope: 'choice-3-', key: 'k' } };
    const reply = { dataset: { answerChoice: 'Board' }, closest: () => qa };
    answerClick({ target: { closest: (selector) => (selector.includes('data-answer') ? reply : null) } });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(sent, [['/api/projects/demo/choices/3/answer', { question: ITEM, choice: 'Board' }]]);
    assert.equal(overviews, 1);
  } finally {
    globalThis.fetch = was.fetch;
    hooks.overview = was.overview;
  }
});

test('a refused answer to a choice that left the page is said on Home, with what was typed, in that project only', async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, text: async () => 'The lead took this choice off the board. Reload the page.' });
  try {
    const qa = { dataset: { to: 'demo/choices/7', q: ITEM, scope: 'choice-7-', key: 'k' }, querySelector: () => ({ value: 'After <lunch>' }) };
    const field = { value: 'After <lunch>', dataset: {}, matches: (selector) => selector === 'textarea', closest: (selector) => (selector.startsWith('.qa') ? qa : null) };
    for (const listener of typing) listener({ target: field });
    const send = { dataset: { answerSend: '' }, closest: () => qa };
    answerClick({ target: { closest: (selector) => (selector.includes('data-answer') ? send : null) } });
    await new Promise((r) => setTimeout(r, 20));
    const home = (choices, id = 'demo') => homeHtml(project(choices, { id, chats: [] }), { project: id });
    const html = home([]);
    assert.match(html, /role="alert">Your answer to “Which tab first\? Both are small\.” was not saved\. The lead took this choice off the board\. Reload the page\. You wrote: “After &lt;lunch&gt;”/);
    assert.match(html, /Nothing is waiting for you/);
    assert.doesNotMatch(home([], 'other'), /was not saved/);
    // While the choice is still on the page, its own row says why.
    const there = home(choicesOnPage([open({ n: 7 })]));
    assert.doesNotMatch(there, /was not saved/);
    assert.match(there, /role="alert">The lead took this choice off the board/);
  } finally {
    globalThis.fetch = was;
  }
});

test('a refusal is only said on Home when the choice was gone right after it, never when the choice leaves later', async () => {
  const was = { fetch: globalThis.fetch, load: hooks.load, data: state.data };
  const home = (choices) => homeHtml(project(choices, { id: 'demo', chats: [] }), { project: 'demo' });
  let read = [];
  hooks.load = async () => { state.data = project(read, { id: 'demo', chats: [] }); };
  const refuse = async (fetch) => {
    globalThis.fetch = fetch;
    const qa = { dataset: { to: 'demo/choices/8', q: ITEM, scope: 'choice-8-', key: 'k' } };
    const reply = { dataset: { answerChoice: 'Board' }, closest: () => qa };
    answerClick({ target: { closest: (selector) => (selector.includes('data-answer') ? reply : null) } });
    await new Promise((r) => setTimeout(r, 20));
  };
  const says = (text) => async () => ({ ok: false, text: async () => text });
  try {
    // Refused while the choice is still there, or the reply of a saved answer was lost: its row says it, and later nothing does.
    for (const fetch of [says('Choose an option, or write your own answer first.'), says('You answered this choice already.'), async () => { throw new TypeError('lost'); }]) {
      read = choicesOnPage([open({ n: 8 })]);
      await refuse(fetch);
      assert.match(home(read), /role="alert">(Choose|You answered|The board’s server did not answer)/);
      assert.doesNotMatch(home([]), /was not saved/);
    }
    // Gone right after the refusal, or asking something else by then: Home says it.
    for (const now of [[], choicesOnPage([open({ n: 8, item: 'Something else?' })])]) {
      read = now;
      await refuse(says('The lead took this choice off the board.'));
      assert.match(home(now), /was not saved\. The lead took this choice off the board\./);
    }
  } finally {
    globalThis.fetch = was.fetch;
    hooks.load = was.load;
    state.data = was.data;
  }
});

// ---- where the keyboard goes after an answer or an approval (AB-192)

/**
 * Home as far as the keyboard and the scrolling see it: the rows of "Waiting for you" (`rows()` is read again at every redraw, as the page
 * is), its heading, the line that says what was answered, and the panel. `log` gets what was focused and scrolled to.
 */
async function onPage(rows, run, { hash = '#/demo/home', tops = {} } = {}) {
  const log = [];
  const was = { get: document.getElementById, all: document.querySelectorAll, hash: location.hash, projects: state.projects, data: state.data, load: hooks.load, fetch: globalThis.fetch, height: globalThis.innerHeight };
  const at = (name, over = {}) => ({
    focus: (options) => log.push(`focus ${name}${options?.preventScroll ? '' : ' and scroll'}`),
    getBoundingClientRect: () => ({ top: tops[name] ?? 100, height: 300 }),
    scrollIntoView: (options) => log.push(`scroll ${name} ${options.block}`),
    matches: () => false,
    ...over,
  });
  const row = ({ choice, ticket }) => {
    if (choice) return at(`row ${choice}`, { matches: (s) => s === '.choice', querySelector: (s) => (s === `.qa[data-to="demo/choices/${choice}"]` ? {} : null) });
    const link = at(`link ${ticket}`, { matches: () => true });
    return at(`row ${ticket}`, { querySelector: (s) => (s === `:scope > a[href="#/demo/home/${ticket}"]` || s === 'a[href]' ? link : null) });
  };
  const view = { addEventListener() {}, contains: () => false, querySelectorAll: (s) => (s === '.you .rows > li' ? rows().map(row) : []), querySelector: (s) => (s === '.you h2' ? at('heading') : null) };
  document.getElementById = (id) => (id === 'view' ? view : id.includes('said-') || id.includes('approve-') ? at(id) : { ...element(), hidden: true });
  Object.assign(globalThis, { innerHeight: 700 });
  location.hash = hash;
  state.projects = [{ id: 'demo', name: 'Demo' }];
  hooks.load = async () => {};
  try {
    await run(log, at);
  } finally {
    Object.assign(document, { getElementById: was.get, querySelectorAll: was.all, activeElement: undefined, body: undefined });
    location.hash = was.hash;
    Object.assign(state, { projects: was.projects, data: was.data });
    Object.assign(hooks, { load: was.load });
    Object.assign(globalThis, { fetch: was.fetch, innerHeight: was.height });
  }
}
const pause = () => new Promise((r) => setTimeout(r, 20));
/** A click on an option of the question of choice `n`. */
async function pick(n, scope = `choice-${n}-`, to = `demo/choices/${n}`) {
  const qa = { dataset: { to, q: ITEM, scope, key: 'k' } };
  const reply = { dataset: { answerChoice: 'Board' }, closest: () => qa };
  answerClick({ target: { closest: (s) => (s.includes('data-answer') ? reply : null) } });
  await pause();
}
/** "Yes, approve it" of the brief `returns`, on Home (no scope) or in a panel. */
async function approve(scope = '') {
  const box = { dataset: { to: 'demo/briefs/returns', scope } };
  const yes = { dataset: { approveYes: '' }, closest: () => box };
  answerClick({ target: { closest: (s) => (s.includes('approve') ? yes : null) } });
  await pause();
}
const accept = (after) => async () => { after(); return { ok: true, json: async () => ({ message: 'ok' }) }; };

test('after an answer on Home the keyboard is on the row that took its place, and the page stays', async () => {
  let rows = [{ choice: 1 }, { choice: 2 }, { choice: 3 }];
  await onPage(() => rows, async (log) => {
    globalThis.fetch = accept(() => { rows = rows.slice(1); });
    await pick(1);
    assert.deepEqual(log, ['focus row 2']);
    // The last one of the list: the first row, and the page moves to it only when its start is out of view.
    rows = [{ choice: 2 }, { choice: 3 }];
    log.length = 0;
    globalThis.fetch = accept(() => { rows = rows.slice(0, 1); });
    await pick(3);
    assert.deepEqual(log, ['focus row 2']);
  });
});

test('a next row that starts above or below the screen is brought into view, no further than needed', async () => {
  for (const top of [-20, 600]) {
    let rows = [{ choice: 1 }, { choice: 2 }];
    await onPage(() => rows, async (log) => {
      globalThis.fetch = accept(() => { rows = rows.slice(1); });
      await pick(1);
      assert.deepEqual(log, ['focus row 2', 'scroll row 2 nearest'], `top ${top}`);
    }, { tops: { 'row 2': top } });
  }
});

test('after the last thing that waited is answered, the keyboard is on the heading of "Waiting for you"', async () => {
  let rows = [{ choice: 1 }];
  await onPage(() => rows, async (log) => {
    globalThis.fetch = accept(() => { rows = []; });
    await pick(1);
    assert.deepEqual(log, ['focus heading']);
  });
});

test('a refused answer keeps the keyboard and the text with its question, and the page does not move', async () => {
  const rows = [{ choice: 1 }, { choice: 2 }];
  await onPage(() => rows, async (log, at) => {
    globalThis.fetch = async () => ({ ok: false, text: async () => 'Try again later.' });
    const option = (text) => ({ ...at(`option ${text}`), dataset: { answerChoice: text } });
    const qa = (n) => ({ dataset: { to: `demo/choices/${n}`, q: ITEM, scope: `choice-${n}-` }, querySelectorAll: () => [option('Specs'), option('Board')], querySelector: () => at(`field ${n}`) });
    document.querySelectorAll = () => [qa(2), qa(1)];
    document.body = {};
    document.activeElement = document.body;
    await pick(1);
    assert.deepEqual(log, ['focus option Board']);
    log.length = 0;
    const sent = { dataset: { to: 'demo/choices/1', q: ITEM, scope: 'choice-1-' }, querySelector: () => ({ value: 'Neither, for now' }) };
    const field = { value: 'Neither, for now', dataset: {}, matches: (s) => s === 'textarea', closest: (s) => (s.startsWith('.qa') ? sent : null) };
    for (const listener of typing) listener({ target: field });
    const send = { dataset: { answerSend: '' }, closest: () => sent };
    answerClick({ target: { closest: (s) => (s.includes('data-answer') ? send : null) } });
    await pause();
    assert.deepEqual(log, ['focus field 1']);
    // What was typed and why it was refused are drawn with the question again.
    assert.match(homeHtml(project(choicesOnPage([open()]), { id: 'demo', chats: [] }), { project: 'demo' }), /role="alert">Try again later\./);
    assert.match(homeHtml(project(choicesOnPage([open()]), { id: 'demo', chats: [] }), { project: 'demo' }), />Neither, for now<\/textarea>/);
  });
});

test('approving a brief on Home keeps you with the brief, on the line that says you approved it', async () => {
  let rows = [{ ticket: 'brief-returns' }, { ticket: 'demo-2' }];
  await onPage(() => rows, async (log) => {
    globalThis.fetch = accept(() => { rows = rows.slice(1); });
    await approve();
    // Not to the row that took the brief's place: the button was lower on Home, and the line is where it was.
    assert.deepEqual(log, ['focus approve-returns-said and scroll']);
    // And nothing is remembered for a window that is closed later.
    log.length = 0;
    focusRow('#/demo/home/brief-returns');
    assert.deepEqual(log, []);
  });
});

test('an answer that stays in its place keeps the keyboard: in a window on top of Home, and on a Home without that row', async () => {
  // A question in a brief's own window: the rows under the window have nothing to do with it.
  let rows = [{ choice: 1 }];
  await onPage(() => rows, async (log) => {
    globalThis.fetch = accept(() => {});
    await pick(1, 'panel-', 'demo/briefs/returns');
    assert.deepEqual(log, ['focus panel-said-k and scroll']);
    log.length = 0;
    // Approved in the window: the row behind it is gone, but the keyboard stays in the window.
    rows = [{ ticket: 'brief-returns' }];
    globalThis.fetch = accept(() => { rows = []; });
    await approve('panel-');
    assert.deepEqual(log, ['focus panel-approve-returns-said and scroll']);
  }, { hash: '#/demo/home/brief-returns' });
  // A new project's Home has no "Waiting for you": the line stays where the button was.
  await onPage(() => [], async (log) => {
    globalThis.fetch = accept(() => {});
    await approve();
    assert.deepEqual(log, ['focus approve-returns-said and scroll']);
  });
});

test('closing the window after approving in it goes to the row that took the brief’s place, not down to "With the lead"', async () => {
  let rows = [{ ticket: 'demo-2' }, { ticket: 'brief-returns' }, { ticket: 'demo-3' }];
  await onPage(() => rows, async (log) => {
    globalThis.fetch = accept(() => { rows = [rows[0], rows[2]]; });
    await approve('panel-');
    log.length = 0;
    location.hash = '#/demo/home';
    focusRow('#/demo/home/brief-returns');
    assert.deepEqual(log, ['focus link demo-3']);
  }, { hash: '#/demo/home/brief-returns' });
});

// ---- the server and the lead's tool, in a copy of the code with its own data, invented settings and a `gh` that only notes that it was called

const post = (port, path, body, headers = {}) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (c) => (text += c));
    res.on('end', () => resolve([res.statusCode, text]));
  });
  req.on('error', reject);
  req.end(JSON.stringify(body));
});

test('the route takes a click only from the board itself and calls no gh; `watch` wakes until `choice-done`', { timeout: 30_000 }, () => inFolder(async (root) => {
  const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  for (const name of ['server.mjs', 'team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, name), join(root, name), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'o/r', dir: join(root, 'nowhere') }] }));
  const bin = join(root, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh.log')}"\nexit 1\n`);
  await chmod(join(bin, 'gh'), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, AGENT_BOARD_SESSIONS: join(root, 'no-sessions'), CLAUDE_CODE_HOST_SESSION_ID: '' };
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  const run = (args) => new Promise((resolve) => execFile('node', ['team.mjs', ...args], { cwd: root, env, timeout: 15_000 }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
  const { server, port } = await startServer({ cwd: root, env });
  try {
    const path = '/api/projects/demo/choices/1/answer';
    const body = { question: ITEM, own: 'Only after lunch' };
    assert.equal((await post(port, path, body, { host: 'evil.example' }))[0], 403);
    assert.equal((await post(port, path, body, { origin: 'http://evil.example' }))[0], 403);
    assert.equal((await post(port, path, body, { 'content-type': 'text/plain' }))[0], 403);
    assert.deepEqual(await readdir(answersDir(root)).catch(() => []), []);
    assert.equal((await post(port, '/api/projects/other/choices/1/answer', body))[0], 404);
    assert.deepEqual(await post(port, '/api/projects/demo/choices/9/answer', body), [409, 'That choice is not there any more. Reload the page.']);
    assert.equal((await post(port, path, body))[0], 200);
    assert.equal((await post(port, path, body))[0], 409);
    assert.equal((await readdir(answersDir(root))).length, 1);
  } finally {
    server.kill();
  }
  await assert.rejects(readFile(join(root, 'gh.log'), 'utf8'), 'gh was not called');

  // `open` and `status` read GitHub for a project with a repository, so the lead's part goes on without one.
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  const woken = await run(['watch', 'demo']);
  assert.equal(woken.code, 0, woken.err);
  const [found, ...more] = JSON.parse(woken.out);
  assert.deepEqual([found.kind, found.number, found.own, found.chose, found.after, more.length], ['choice', 1, 'Only after lunch', null, 'node team.mjs choice-done demo 1', 0]);
  for (const command of ['open', 'status']) assert.match((await run([command, 'demo'])).out, /board[^\n]*not handled yet\n- Choice 1: "\*\*Which tab first\?\*\*[^\n]*wrote "Only after lunch"/, command);

  const done = await run(found.after.split(' ').slice(2));
  assert.equal(done.code, 0, done.err);
  assert.equal(done.out, 'Noted on the board.\nThis choice had an answer from the board: wrote "Only after lunch"\n');
  await writeChoice(root, 'demo', choiceFrom(GOOD));
  assert.equal((await run(['choice-done', 'demo', '2'])).out, 'Noted on the board.\n');
  for (const dir of [['choices'], ['choice-answers', '1']]) assert.equal(JSON.parse(await readFile(join(root, 'data', 'demo', ...dir, '1.json'), 'utf8')).status, 'done', dir[0]);
  // Nothing wakes it any more: a `watch` is still waiting after some rounds.
  const waiting = spawn('node', ['team.mjs', 'watch', 'demo'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  waiting.stdout.on('data', (c) => (said += c));
  const ended = new Promise((resolve) => waiting.on('exit', () => resolve('ended')));
  assert.equal(await Promise.race([ended, new Promise((r) => setTimeout(() => r('waiting'), 2500))]), 'waiting', said);
  waiting.kill();
}));

// ---- a click does only what you meant (AB-250)

test('the second click of a double click answers nothing, with less motion on or off; a click a moment later does', async () => {
  const was = globalThis.matchMedia;
  try {
    for (const less of [true, false]) {
      globalThis.matchMedia = () => ({ matches: less });
      let rows = [{ choice: 1 }, { choice: 2 }];
      await onPage(() => rows, async () => {
        const sent = [];
        globalThis.fetch = async (url) => { sent.push(url); rows = rows.slice(1); return { ok: true, json: async () => ({ message: 'ok' }) }; };
        // The number of the click, as the browser counts it: the mouse stays put, and choice 2 is under it after the first answer.
        const click = async (n, detail, tile) => {
          const qa = { dataset: { to: `demo/choices/${n}`, q: ITEM, scope: `choice-${n}-`, key: 'k' } };
          const reply = { dataset: { answerChoice: 'Board' }, closest: () => qa };
          const li = { querySelector: () => reply };
          answerClick({ detail, target: { closest: (s) => (tile ? (s === 'li.pick' ? li : null) : s.includes('data-answer') ? reply : null) } });
          await pause();
        };
        await click(1, 1);
        await click(2, 2);
        await click(2, 2, true);
        assert.deepEqual(sent, ['/api/projects/demo/choices/1/answer'], `less motion ${less}`);
        await click(2, 1);
        assert.deepEqual(sent.slice(1), ['/api/projects/demo/choices/2/answer'], `less motion ${less}`);
      });
    }
  } finally {
    globalThis.matchMedia = was;
  }
});

test('a refused answer is said on Home also when the page could not be read right after it, or you went to Overview and back', async () => {
  const was = { fetch: globalThis.fetch, load: hooks.load, data: state.data };
  const home = (d) => homeHtml(d, { project: 'demo', view: 'home' });
  const page = (choices) => project(choices, { id: 'demo', chats: [] });
  // Both leave the page as it was: the read failed, or "Overview" was open and the project was not read.
  try {
    for (const [n, leftOld] of [[11, 'the read failed'], [12, 'Overview was open']]) {
      state.data = page(choicesOnPage([open({ n })]));
      hooks.load = async () => {};
      globalThis.fetch = async () => ({ ok: false, text: async () => 'The lead took this choice off the board.' });
      await pick(n);
      // While the old page still has the choice, its row says why.
      assert.doesNotMatch(home(state.data), /was not saved/, leftOld);
      assert.match(home(page([])), /was not saved\. The lead took this choice off the board\./, leftOld);
    }
  } finally {
    globalThis.fetch = was.fetch;
    hooks.load = was.load;
    state.data = was.data;
  }
});

test('a lost reply with a page that could not be read is never said later as not saved: the answer may be there', async () => {
  const was = { fetch: globalThis.fetch, load: hooks.load, data: state.data };
  const page = (choices) => project(choices, { id: 'demo', chats: [] });
  try {
    state.data = page(choicesOnPage([open({ n: 13 })]));
    hooks.load = async () => {};
    globalThis.fetch = async () => { throw new TypeError('lost'); };
    await pick(13);
    assert.match(homeHtml(state.data, { project: 'demo', view: 'home' }), /role="alert">The board’s server did not answer/);
    assert.doesNotMatch(homeHtml(page([]), { project: 'demo', view: 'home' }), /was not saved/);
  } finally {
    globalThis.fetch = was.fetch;
    hooks.load = was.load;
    state.data = was.data;
  }
});

test('the page of a brief says after a lost reply that it may have gone through, under the question and at "Approve"', async () => {
  const was = { fetch: globalThis.fetch, load: hooks.load, data: state.data };
  const brief = { slug: 'returns', name: 'Returns', status: 'draft', files: [], updatedAt: '2026-12-20T10:00:00Z', body: '# Returns\n\n## Why\nBecause.\n\n## Still open\n- Which tab first? Both are small. Options: Board; Specs\n' };
  const page = () => briefHtml(brief, state.data);
  const said = /role="alert">The board’s server did not answer\. Reload the page to see whether it went through\./;
  state.data = project([], { id: 'demo', chats: [], briefs: [brief], requests: [] });
  hooks.load = async () => {};
  globalThis.fetch = async () => { throw new TypeError('lost'); };
  try {
    assert.doesNotMatch(page(), said);
    const item = /data-q="([^"]*)"/.exec(page())[1];
    const qa = { dataset: { to: 'demo/briefs/returns', q: item, scope: '', key: 'k' } };
    const reply = { dataset: { answerChoice: 'Board' }, closest: () => qa };
    answerClick({ target: { closest: (s) => (s.includes('data-answer') ? reply : null) } });
    await pause();
    assert.match(page(), said);
    const box = { dataset: { to: 'demo/briefs/returns', scope: '' } };
    const yes = { dataset: { approveYes: '' }, closest: () => box };
    brief.body = '# Returns\n\n## Why\nBecause.\n';
    answerClick({ target: { closest: (s) => (s.includes('approve') ? yes : null) } });
    await pause();
    assert.match(page(), said);
  } finally {
    globalThis.fetch = was.fetch;
    hooks.load = was.load;
    state.data = was.data;
  }
});
