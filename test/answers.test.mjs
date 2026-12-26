import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { answerInstructions, answerRequest } from '../src/actions.mjs';
import { readAnswers, writeAnswer } from '../src/answers.mjs';
import { parseBrief } from '../src/board.mjs';
import { readBriefs } from '../src/local.mjs';
import { givenHtml, keyOf, questionsHtml, strayHtml } from '../public/questions.js';
import { questions } from '../public/brief.js';

const TEXT = '# Returns\nStatus: draft\n\n## Open questions\n- How long?\n  - Advies: 30 days.\n    - Most shops do this.\n  - 14 days.\n- Who pays? Advies: the customer.\n';
const brief = (text = TEXT) => ({ slug: 'returns', path: 'data/demo/briefs/returns.md', ...parseBrief(text, 'returns') });
const ask = (over = {}) => answerRequest({ brief: brief(), question: 'How long?', choice: '14 days.', ...over });
const refused = (over, re) => assert.throws(() => ask(over), re);

test('an option or a typed answer becomes an answer to save', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  assert.deepEqual(ask({ choice: '30 days.', now }), { n: 1, question: 'How long?', choice: '30 days.', advised: true, own: '', at: now.toISOString(), status: 'new' });
  assert.deepEqual(ask({ choice: undefined, own: '  Nine days.  ', now }), { n: 1, question: 'How long?', choice: null, advised: false, own: 'Nine days.', at: now.toISOString(), status: 'new' });
  // A question without options takes an own answer only.
  assert.equal(ask({ question: 'Who pays? Advies: the customer.', choice: undefined, own: 'The shop.' }).own, 'The shop.');
  assert.equal(ask({ answers: [{ n: 4, status: 'done', question: 'How long?' }] }).n, 5);
});

test('every answer that makes no sense is refused, in plain words', () => {
  refused({ brief: brief(TEXT.replace('draft', 'approved')) }, /approved/);
  refused({ brief: undefined }, /not there any more/);
  refused({ question: 'Gone?' }, /not in the brief any more/);
  refused({ choice: 'Never.' }, /not one of the options/);
  refused({ choice: undefined, own: '   ' }, /write your own answer first/);
  refused({ choice: undefined, own: 'x'.repeat(2001) }, /longer than 2000/);
  refused({ choice: undefined }, /write your own answer first/);
  refused({ own: 'and this' }, /not both/);
  refused({ answers: [{ n: 1, status: 'new', question: 'How long?' }] }, /already has an answer/);
  // One that the lead put in the brief already doesn't block a new answer to the same text.
  assert.equal(ask({ answers: [{ n: 1, status: 'done', question: 'How long?' }] }).n, 2);
  assert.equal(ask({ choice: undefined, own: 'x'.repeat(2000) }).own.length, 2000);
});

test('an answer is saved in its own file and the brief stays as it was', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-answers-'));
  try {
    const dir = join(root, 'data', 'demo', 'briefs');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'returns.md'), TEXT);
    const [read] = await readBriefs(dir);
    const first = ask({ brief: read, choice: '30 days.' });
    await writeAnswer(root, 'demo', 'returns', first);
    await writeAnswer(root, 'demo', 'returns', answerRequest({ brief: read, question: 'Who pays? Advies: the customer.', own: 'The shop.', answers: [first] }));
    assert.equal(await readFile(join(dir, 'returns.md'), 'utf8'), TEXT);
    assert.deepEqual((await readdir(join(root, 'data', 'demo', 'answers', 'returns'))).sort(), ['1.json', '2.json']);
    assert.deepEqual((await readAnswers(root, 'demo')).returns.map((a) => [a.n, a.choice, a.own]), [[1, '30 days.', ''], [2, null, 'The shop.']]);
    // Two answers that were made at the same moment never replace each other.
    assert.equal((await writeAnswer(root, 'demo', 'returns', { ...first, n: 1 })).n, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('what the lead is told names the question, the choice and the way back', () => {
  const answer = ask({ choice: '30 days.' });
  const out = answerInstructions({ project: { id: 'demo' }, brief: brief(), answer, boardDir: 'C:/board' });
  assert.equal(out.after, 'node team.mjs brief-done demo returns 1');
  assert.match(out.message, /briefs\/returns\.md/);
  assert.match(out.message, /Question: How long\?/);
  assert.match(out.message, /chose "30 days\." \(the option the lead advised\)/);
  assert.match(out.message, /The brief is live/);
  assert.match(out.message, /not a go for anything else/);
  assert.match(answerInstructions({ project: { id: 'demo' }, brief: brief(), answer: ask({ choice: undefined, own: 'Nine days.' }), boardDir: 'C:/b' }).message, /their own answer: Nine days\./);
});

const inline = (t) => t;
const ago = () => 'just now';
const target = (given = () => null, over = {}) => ({ scope: '', to: 'demo/briefs/returns', given, ago, text: () => '', error: () => '', busy: false, ...over });

test('a question has buttons and a field, and shows what you chose after you sent it', () => {
  const items = questions('- How long?\n  - Advies: 30 days.\n    - Most shops do this.\n  - 14 days.\n- Who pays?');
  const html = questionsHtml(items, { inline, answer: target() });
  // The choice is the label, the detail is shown apart as small text.
  assert.match(html, /<button type="button" class="opt quiet" data-answer-choice="30 days\.">30 days\.<\/button> <span class="tag advice-tag">The lead’s advice<\/span><small class="detail">Most shops do this\.<\/small>/);
  assert.equal(html.match(/data-answer-choice=/g).length, 2);
  // Each answer is a tile that picks it, with one choice button inside; a link in the detail stays outside the button.
  const tiles = html.match(/<li class="[^"]*\bpick\b[^"]*">[^]*?<\/li>/g);
  assert.equal(tiles.length, 2);
  for (const t of tiles) assert.equal(t.match(/data-answer-choice=/g).length, 1);
  const linked = questionsHtml(questions('- How?\n  - Yes.\n    - See [docs](https://example.com).'), { inline: (t) => t.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2">$1</a>'), answer: target() });
  assert.match(linked, /<\/button><small class="detail">See <a href="https:\/\/example\.com">docs<\/a>/);
  assert.equal(html.match(/<textarea/g).length, 2);
  assert.equal(html.match(/data-answer-send/g).length, 2);
  assert.match(html, new RegExp(`<label for="own-${keyOf('Who pays?')}">Your own answer</label>`));
  // A question with options shows no buttons once answered, and the focus line is there.
  const said = questionsHtml(items, { inline, answer: target((x) => (x.item === 'How long?' ? { choice: '14 days.', own: '', at: 'x' } : null)) });
  assert.match(said, new RegExp(`id="said-${keyOf('How long?')}" tabindex="-1"><strong>You chose “14 days\\.”</strong>, just now\\. The lead puts it in the brief`));
  assert.equal(said.match(/data-answer-choice=/g), null);
  assert.doesNotMatch(said, /class="pick"|\bpick\b/);
  assert.equal(said.match(/<textarea/g).length, 1);
  // Without a target nothing changes: no buttons.
  assert.doesNotMatch(questionsHtml(items, { inline }), /<button|<textarea/);
});

test('what the user typed is shown as text, never as HTML', () => {
  const a = { question: '<b>Q</b>?', choice: null, own: '<img src=x onerror=alert(1)>', at: 'x' };
  for (const html of [givenHtml(a, { ago }), strayHtml([a], { ago }), questionsHtml(questions('- Q?'), { inline, answer: target(() => a) })]) assert.doesNotMatch(html, /<img|<b>/);
  assert.match(givenHtml(a, { ago }), /&lt;img src=x/);
  assert.match(questionsHtml(questions('- Q?'), { inline, answer: target(undefined, { text: () => '</textarea><script>1</script>' }) }), /&lt;\/textarea&gt;/);
});

const run = promisify(execFile);
/** A copy of the board's code with its own data, so nothing of the real board is touched. */
async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'board-watch-'));
  const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  for (const n of ['team.mjs', 'src', 'public']) await cp(join(here, n), join(root, n), { recursive: true });
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
  await mkdir(join(root, 'data', 'demo', 'briefs'), { recursive: true });
  await writeFile(join(root, 'data', 'demo', 'briefs', 'returns.md'), TEXT);
  return root;
}
const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions') };

test('watch prints a waiting answer with what to run after it, and brief-done ends it', async () => {
  const root = await sandbox();
  try {
    await writeAnswer(root, 'demo', 'returns', ask({ choice: '30 days.' }));
    const { stdout } = await run('node', ['team.mjs', 'watch', 'demo'], { cwd: root, env, timeout: 15_000 });
    const [one, ...more] = JSON.parse(stdout);
    assert.equal(more.length, 0);
    assert.deepEqual([one.project, one.brief, one.after], ['demo', 'returns', 'node team.mjs brief-done demo returns 1']);
    assert.match(one.message, /How long\?/);
    // The two places that tell the lead what waits, also without watch.
    for (const command of ['open', 'status']) assert.match((await run('node', ['team.mjs', command, 'demo'], { cwd: root, env })).stdout, /Returns: "How long\?" chose "30 days\." \(answer 1\)/);

    await assert.rejects(run('node', ['team.mjs', 'brief-done', 'demo', 'returns', '7'], { cwd: root, env }), /no answer 7/);
    assert.match((await run('node', ['team.mjs', 'brief-done', 'demo', 'returns', '1'], { cwd: root, env })).stdout, /Noted/);
    assert.equal((await readAnswers(root, 'demo')).returns[0].status, 'done');
    for (const command of ['open', 'status']) assert.doesNotMatch((await run('node', ['team.mjs', command, 'demo'], { cwd: root, env })).stdout, /answer 1/);

    // Nothing waits any more: watch keeps waiting and prints nothing.
    const quiet = spawn('node', ['team.mjs', 'watch', 'demo'], { cwd: root, env });
    let out = '';
    quiet.stdout.on('data', (c) => (out += c));
    await new Promise((r) => setTimeout(r, 3000));
    quiet.kill();
    assert.equal(out, '');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the board answers only from its own page, for a brief it knows, and changes nothing else', async () => {
  const port = 4600 + Math.floor(Math.random() * 300);
  const server = spawn('node', ['server.mjs', '--demo'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: String(port) } });
  try {
    let stderr = '';
    server.stderr.on('data', (c) => (stderr += c));
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (c) => /Agent board:/.test(c) && resolve());
      server.on('close', () => reject(new Error(`the server stopped: ${stderr.trim() || '(nothing on stderr)'}`)));
    });
    const url = `http://localhost:${port}/api/projects/demo/briefs/returns/answer`;
    const post = (body, headers = {}, to = url) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}`, ...headers }, body: JSON.stringify(body) });
    const question = '**How long may a customer send something back?** Counted from the day it arrives.';
    // Another site sends its own origin.
    assert.equal((await post({ question, choice: '14 days, as the law asks.' }, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await post({ question }, { 'content-type': 'text/plain' })).status, 403);
    assert.equal((await post({ question, choice: '14 days, as the law asks.' }, {}, url.replace('/demo/', '/other/'))).status, 404);
    assert.equal((await post({ question, choice: '14 days, as the law asks.' }, {}, url.replace('/returns/', '/nothing/'))).status, 409);
    assert.equal((await post({ question, choice: 'Never' })).status, 409);
    assert.equal((await post({ question, choice: '14 days, as the law asks.' })).status, 200);
    assert.equal((await post({ question, own: 'again' })).status, 409);
    const shown = (await (await fetch(`http://localhost:${port}/api/projects/demo`)).json()).briefs[0];
    assert.deepEqual(shown.answers.map((a) => [a.n, a.choice, a.status]), [[1, '14 days, as the law asks.', 'new']]);
    assert.match(shown.body, /How long may a customer/);
  } finally {
    server.kill();
  }
});

test('the ids of a question stay when a question above it is taken out', () => {
  const field = (text, which) => new RegExp(`id="own-(\\w+)"[^>]*>[^<]*</textarea>`).exec(questionsHtml(questions(text), { inline, answer: target() }).split(`data-q="${which}"`)[1])[1];
  const three = '- First?\n- Second?\n- Third?';
  assert.equal(field(three, 'Second?'), field('- Second?\n- Third?', 'Second?'));
  assert.notEqual(field(three, 'Second?'), field(three, 'Third?'));
});
