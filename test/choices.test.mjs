// The choices the lead puts on the board: asking, finishing, what waits, how a row looks, and what the overview counts. Invented choices only.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import './no-github.mjs';
import { chatOf, choiceFrom, choiceLines, choicesOnPage, finishChoice, readChoiceFiles, readChoices, writeChoice } from '../src/choices.mjs';
import { waitingChoiceHtml, waitingOf } from '../public/decision.js';
import { barCount, countOf, overviewHtml, totalOf } from '../public/overview.js';
import { waitListHtml } from '../public/waiting.js';
import { waitingPart } from '../src/overview.mjs';
import { statusText } from '../src/team.mjs';

const GOOD = '- **Which tab first?** Both are small.\n  - Advies: Specs\n    - It is the busier one.\n  - Board';
const CHAT = 'local_abc-123';
const choice = (over = {}) => ({ n: 1, at: new Date(Date.now() - 600e3).toISOString(), status: 'open', ...choiceFrom(GOOD), chat: null, ...over });

test('a good question becomes a choice with its options, its advice and the chat from the environment', () => {
  const c = choiceFrom(GOOD, { chat: chatOf({ CLAUDE_CODE_HOST_SESSION_ID: CHAT }) });
  assert.equal(c.status, 'open');
  assert.equal(c.chat, CHAT);
  assert.match(c.q, /^\*\*Which tab first\?\*\* Both are small\.$/);
  assert.deepEqual(c.options.map((o) => [o.text, o.detail, o.advised]), [['Specs', 'It is the busier one.', true], ['Board', '', false]]);
  assert.ok(Date.parse(c.at));
});

test('a question that is not right is refused with a sentence', () => {
  const refused = [
    ['', /Give the question on stdin/],
    ['   \n', /Give the question on stdin/],
    ['Which tab first?', /not a question in the form of a brief/],
    ['- Which tab?\n  - Advies: Specs', /two or three options. This one has 1/],
    ['- Which tab?\n  - Advies: A\n  - B\n  - C\n  - D', /two or three options. This one has 4/],
    ['- Which tab?\n  - A\n  - B', /Say which option you advise/],
    [`${GOOD}\n- And the next one?\n  - Advies: yes\n  - no`, /one question at a time on the board. There are 2/],
    [`- ${'x'.repeat(2001)}?\n  - Advies: a\n  - b`, /longer than 2000/],
  ];
  for (const [text, says] of refused) assert.throws(() => choiceFrom(text), says, text.slice(0, 40));
  assert.doesNotThrow(() => choiceFrom('- Which tab?\n  - Advies: A\n  - B\n  - C'));
});

test('the chat is only taken when it looks like a session', () => {
  const of = (v) => chatOf(v === undefined ? {} : { CLAUDE_CODE_HOST_SESSION_ID: v });
  assert.equal(of(CHAT), CHAT);
  for (const bad of [undefined, '', 'abc', 'local_', 'local_a b', 'local_a/../b', 'local_a\nb', 'xlocal_abc']) assert.equal(of(bad), null, String(bad));
});

const run = promisify(execFile);
/** A copy of the board's code with its own data and invented settings, so nothing of the real board is touched. */
async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'board-choices-'));
  const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, n), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  return root;
}
const env = (over = {}) => ({ ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), CLAUDE_CODE_HOST_SESSION_ID: '', ...over });
/** `node team.mjs ...args` with `input` on stdin. Gives { code, out, err }. */
const team = (root, args, input, over) => new Promise((resolve) => {
  const child = spawn('node', ['team.mjs', ...args], { cwd: root, env: env(over) });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (err += c));
  child.on('close', (code) => resolve({ code, out, err }));
  child.stdin.end(input);
});

test('ask saves the choice in data/, refuses a wrong question without a file, and choice-done ends it', async () => {
  const root = await sandbox();
  try {
    const dir = join(root, 'data', 'demo', 'choices');
    const bad = await team(root, ['ask', 'demo'], '- Which tab?\n  - Advies: A');
    assert.equal(bad.code, 1);
    assert.match(bad.err, /two or three options/);
    assert.deepEqual(await readdir(dir).catch(() => []), [], 'a refused question leaves no file');

    const one = await team(root, ['ask', 'demo'], GOOD, { CLAUDE_CODE_HOST_SESSION_ID: CHAT });
    assert.equal(one.code, 0, one.err);
    assert.match(one.out, /Choice 1 is on the board for Demo.*node team\.mjs choice-done demo 1/);
    const saved = JSON.parse(await readFile(join(dir, '1.json'), 'utf8'));
    assert.deepEqual([saved.n, saved.status, saved.chat, saved.options.length, saved.options[0].advised], [1, 'open', CHAT, 2, true]);

    // Without the variable, or with something that is no session, the chat is empty.
    for (const [i, value] of [[2, ''], [3, 'not a session']]) {
      assert.equal((await team(root, ['ask', 'demo'], GOOD, { CLAUDE_CODE_HOST_SESSION_ID: value })).code, 0);
      assert.equal(JSON.parse(await readFile(join(dir, `${i}.json`), 'utf8')).chat, null);
    }

    // The lead is told, with `open` and with `status`, also when he does not watch.
    for (const command of ['open', 'status']) {
      const text = (await team(root, [command, 'demo'], '')).out;
      assert.match(text, /## Choices on the board, waiting for the user\n- 1: \*\*Which tab first\?\*\* Both are small\. \(asked just now\)/, command);
    }

    assert.match((await team(root, ['choice-done', 'demo', '1'], '')).out, /Noted/);
    assert.equal(JSON.parse(await readFile(join(dir, '1.json'), 'utf8')).status, 'done');
    assert.match((await team(root, ['choice-done', 'demo', '1'], '')).err, /done already/);
    assert.match((await team(root, ['choice-done', 'demo', '9'], '')).err, /no choice 9/);
    assert.doesNotMatch((await team(root, ['status', 'demo'], '')).out, /- 1: \*\*Which tab/);
    assert.match((await team(root, ['status', 'demo'], '')).out, /- 2: /);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('two asks at the same time give two files with their own number, and none is replaced', async () => {
  const root = await sandbox();
  try {
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) => team(root, ['ask', 'demo'], GOOD.replace('Which tab first', `Which tab ${i}`))));
    for (const r of results) assert.equal(r.code, 0, r.err);
    const saved = await readChoices(root, 'demo');
    assert.deepEqual(saved.map((c) => c.n), [1, 2, 3, 4]);
    assert.deepEqual(saved.map((c) => c.q.match(/Which tab (\d)/)[1]).sort(), ['0', '1', '2', '3']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('writeChoice never replaces a file, and finishChoice changes only the status', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-choices-'));
  try {
    const [a, b] = await Promise.all([writeChoice(root, 'demo', choiceFrom(GOOD)), writeChoice(root, 'demo', choiceFrom(GOOD))]);
    assert.notEqual(a.n, b.n);
    const before = (await readChoices(root, 'demo')).find((c) => c.n === a.n);
    await finishChoice(root, 'demo', a.n);
    const after = (await readChoices(root, 'demo')).find((c) => c.n === a.n);
    assert.deepEqual({ ...after, status: 'open', doneAt: undefined }, { ...before, doneAt: undefined });
    assert.equal(after.status, 'done');
    assert.ok(after.doneAt);
    assert.equal((await readChoices(root, 'demo')).find((c) => c.n === b.n).status, 'open');
    await assert.rejects(finishChoice(root, 'demo', a.n), /done already/);
    await assert.rejects(finishChoice(root, 'demo', 99), /no choice 99/);
    await mkdir(join(root, 'data', 'demo', 'choices'), { recursive: true });
    await writeFile(join(root, 'data', 'demo', 'choices', '7.json'), 'not json');
    assert.equal((await readChoices(root, 'demo')).length, 2, 'a broken file is skipped');
    // ... but not without a word: a line says which file it was, for the board to show.
    await writeFile(join(root, 'data', 'demo', 'choices', '8.json'), JSON.stringify({ n: 8, q: 'No options here' }));
    const read = await readChoiceFiles(root, 'demo');
    assert.equal(read.choices.length, 2);
    assert.deepEqual(read.unread.map((p) => p.replace(/: .*/, '')), ['Choice 7.json is not valid JSON', 'Choice 8.json has no number, question or options, so it is not shown']);
    assert.deepEqual((await readChoiceFiles(root, 'none')).unread, [], 'no folder is not a problem');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('src/choices.mjs writes no file itself: it goes through the store', async () => {
  const text = await readFile(new URL('../src/choices.mjs', import.meta.url), 'utf8');
  for (const word of ['writeFile', 'rename', 'link']) assert.doesNotMatch(text, new RegExp(word), word);
  assert.match(text, /from '\.\/store\.mjs'/);
});

// ---- what waits

const cards = [{ id: 'b', column: 'brief' }, { id: 'r', column: 'review' }];
const chat = (id) => ({ id, title: `Chat ${id}`, line: 'Which one?', link: `claude://x/${id}`, lastActivityAt: 1 });
const shown = (d) => waitingOf(d).map((x) => (x.choice ? `choice ${x.choice.n}` : x.chat ? `chat ${x.chat.id}` : x.card.id));

test('open choices come first, in the order they were asked, before what stood there', () => {
  const choices = choicesOnPage([choice({ n: 2 }), choice({ n: 1, status: 'done' }), choice({ n: 3 })]);
  assert.deepEqual(choices.map((c) => c.n), [2, 3], 'a done choice does not go to the page');
  assert.deepEqual(shown({ cards, chats: [chat('local_a')], choices }), ['choice 2', 'choice 3', 'chat local_a', 'r', 'b']);
  assert.deepEqual(shown({ cards, chats: [chat('local_a')], choices: [] }), shown({ cards, chats: [chat('local_a')] }));
  assert.deepEqual(shown({ cards, chats: [chat('local_a')] }), ['chat local_a', 'r', 'b'], 'a project without choices has the same list as before');
});

test('a waiting chat with an open choice has no row of its own; without one it has', () => {
  const choices = choicesOnPage([choice({ n: 1, chat: 'local_a' })]);
  assert.deepEqual(shown({ cards: [], chats: [chat('local_a'), chat('local_b')], choices }), ['choice 1', 'chat local_b']);
  // A choice that is done on the page's data (a page not yet refreshed) no longer hides the chat.
  assert.deepEqual(shown({ cards: [], chats: [chat('local_a')], choices: [{ ...choices[0], status: 'done' }] }), ['chat local_a']);
  assert.deepEqual(shown({ cards: [], chats: [chat('local_a')], choices: choicesOnPage([choice({ chat: null })]) }), ['choice 1', 'chat local_a']);
});

test('a choice gets the address of its chat on the page, and none without a chat', () => {
  const [a, b] = choicesOnPage([choice({ n: 1, chat: 'local_a' }), choice({ n: 2 })]);
  assert.equal(a.href, 'claude://claude.ai/epitaxy/local_a');
  assert.equal(b.href, null);
});

// ---- how a row looks

test('a row shows the question, the options and the advice as text, and "Open in Claude" only with a chat', () => {
  const [withChat, without] = choicesOnPage([choice({ n: 1, chat: 'local_a' }), choice({ n: 2 })]);
  const html = waitingChoiceHtml(withChat, '10 min ago');
  assert.match(html, /Which tab first\?/);
  assert.match(html, /Both are small/);
  assert.match(html, /Specs/);
  assert.match(html, /It is the busier one/);
  assert.match(html, /advice-tag/);
  assert.match(html, /10 min ago/);
  assert.match(html, /<a class="button quiet" href="claude:\/\/claude\.ai\/epitaxy\/local_a">Open in Claude/);
  assert.doesNotMatch(html, /<button|<textarea/, 'nothing to answer with here');
  assert.doesNotMatch(waitingChoiceHtml(without, 'now'), /Open in Claude/);
});

test('words of the choice are escaped, also in the address', () => {
  const text = '- **Pick <img src=x onerror=alert(1)>?** <script>1</script>\n  - Advies: <b>one</b>\n    - "quoted" & more\n  - two';
  const [c] = choicesOnPage([choice({ ...choiceFrom(text), chat: 'local_a' })]);
  const html = waitingChoiceHtml({ ...c, href: 'claude://x/"><script>2</script>' }, '<i>now</i>');
  assert.doesNotMatch(html, /<img|<script|<b>|<i>/);
  assert.match(html, /&lt;img src=x/);
  assert.match(html, /&lt;script&gt;1/);
  assert.match(html, /&lt;b&gt;one/);
  assert.match(html, /&quot;quoted&quot; &amp; more/);
  assert.match(html, /&lt;i&gt;now/);
});

// ---- the list on Home and on the overview

const d = (over = {}) => ({ id: 'demo', name: 'Demo', cards: [], briefs: [], chats: [], choices: [], problems: [], ...over });

test('Home never cuts a choice off: the maximum counts the other rows', () => {
  const choices = choicesOnPage([1, 2, 3, 4, 5, 6].map((n) => choice({ n })));
  const many = d({ choices, cards: [1, 2, 3].map((i) => ({ id: `brief-${i}`, column: 'brief', name: `Brief ${i}`, key: null })) });
  const html = waitListHtml(many, waitingOf(many), { max: 4 });
  assert.equal(html.match(/class="verdict choice"/g).length, 6);
  assert.equal(html.match(/Brief \d/g).length, 3);
  assert.doesNotMatch(html, /data-waiting-more/);
  const cut = waitListHtml(many, waitingOf(many), { max: 2 });
  assert.equal(cut.match(/class="verdict choice"/g).length, 6);
  assert.equal(cut.match(/Brief \d/g).length, 2);
  assert.match(cut, />Show 1 more</);
});

test('without buttons (the overview) a choice has a way to its project, and with them it has none', () => {
  const one = d({ choices: choicesOnPage([choice()]) });
  assert.doesNotMatch(waitListHtml(one, waitingOf(one)), /Go to the project/);
  assert.match(waitListHtml(one, waitingOf(one), { buttons: false }), /<a class="button quiet" href="#\/demo[^"]*">Go to the project/);
});

test('the overview keeps the choices and counts them; a chat with an open choice is not counted twice', () => {
  const full = d({ choices: choicesOnPage([choice({ n: 1, chat: 'local_a' }), choice({ n: 2 })]), chats: [chat('local_a'), chat('local_b')], cards });
  const part = waitingPart(full);
  assert.deepEqual(part.choices.map((c) => c.n), [1, 2]);
  assert.deepEqual(part.chats.map((c) => c.id), ['local_b']);
  assert.deepEqual(waitingOf(part), waitingOf(full));
  // 2 choices, 1 chat, the review and the brief: the chat of the first choice is not one more.
  assert.equal(countOf(part), 5);
  assert.equal(countOf(full), 5);
  const o = { projects: [part] };
  assert.equal(totalOf(o), 5);
  assert.match(barCount(o), />5</);
  assert.match(overviewHtml(o), /5 waiting for you/);
  assert.match(overviewHtml(o), /Which tab first\?/);
  assert.doesNotMatch(overviewHtml(o), /<button/);
  // Only a choice waits: nothing else is said to wait.
  const only = waitingPart(d({ choices: choicesOnPage([choice()]) }));
  assert.equal(totalOf({ projects: [only] }), 1);
  assert.doesNotMatch(overviewHtml({ projects: [only] }), /Nothing is waiting for you/);
  assert.equal(waitingPart(d()).choices.length, 0);
});

// ---- what the lead is told

test('the lead is told of the choices that wait and how long they have, a done one is left out', () => {
  const now = Date.now();
  const lines = choiceLines([choice({ n: 4, at: new Date(now - 90 * 60e3).toISOString() }), choice({ n: 5, status: 'done' }), choice({ n: 6, at: new Date(now - 5 * 86400e3).toISOString() })], now);
  assert.deepEqual(lines, ['4: **Which tab first?** Both are small. (asked 2 h ago)', '6: **Which tab first?** Both are small. (asked 5 days ago)']);
  const text = statusText({ name: 'Demo', cards: [], columns: [], choices: lines });
  assert.match(text, /## Choices on the board, waiting for the user\n- 4: /);
  assert.doesNotMatch(statusText({ name: 'Demo', cards: [], columns: [], choices: [] }), /Choices on the board/);
});

test('a choice file the board cannot read is one of the lines of the project, where readLocal puts what it could not read, and stops no click', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-choices-'));
  const was = process.env.AGENT_BOARD_SESSIONS;
  process.env.AGENT_BOARD_SESSIONS = join(root, 'no-sessions');
  try {
    const { readLocal } = await import('../src/project.mjs');
    const project = { id: 'demo', name: 'Demo', dir: join(root, 'nowhere') };
    await writeChoice(root, 'demo', choiceFrom(GOOD));
    assert.deepEqual((await readLocal(project, root)).notices, []);
    await writeFile(join(root, 'data', 'demo', 'choices', '5.json'), '{ broken');
    const local = await readLocal(project, root);
    assert.deepEqual(local.choices.map((c) => c.n), [1], 'the good one still shows');
    assert.deepEqual(local.problems, [], 'nothing that stops a click');
    assert.equal(local.notices.length, 1);
    assert.match(local.notices[0], /^Choice 5\.json is not valid JSON/);
    // The overview says it, next to the rows it could read.
    const part = waitingPart({ id: 'demo', name: 'Demo', cards: [], briefs: [], chats: [], choices: choicesOnPage(local.choices), problems: local.problems, notices: local.notices });
    assert.match(overviewHtml({ projects: [part] }), /Not everything could be read: Choice 5\.json/);
  } finally {
    if (was === undefined) delete process.env.AGENT_BOARD_SESSIONS; else process.env.AGENT_BOARD_SESSIONS = was;
    await rm(root, { recursive: true, force: true });
  }
});
