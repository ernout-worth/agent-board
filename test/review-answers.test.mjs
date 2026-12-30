import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fixInstructions, fixRequest, mergeBlocks, reviewAnswerInstructions, reviewAnswerRequest, waitingReviewAnswers } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { giveReviewAnswer, markReviewAnswer, readReviewAnswers, writeReviewAnswer } from '../src/review-answers.mjs';
import { startInstructions, statusText, waitingReviewLines } from '../src/team.mjs';
import { countsText, reviewQuestions } from '../public/decision.js';
import { questionsHtml } from '../public/questions.js';
import { afterText, decisionQuestions, openFindingsOf, placeOf } from '../public/review.js';
import { issue, pull, session } from './demo.mjs';
import { startServer } from './free-port.mjs';
import { runWatch, spawnWatch } from './ports.mjs';
import { removeTempDir } from './temp-dir.mjs';

const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
const SHA = 'a'.repeat(40);
const pr = (over) => pull(5, 'A-1 · One', { closes: [1], headSha: SHA, ...over });
const question = {
  severity: 'question', title: 'How long should a cancelled order stay?', plain: 'The ticket does not say.', why: 'One number.', comment: 'How long?', status: 'open',
  options: [
    { text: '30 days', then: 'Nothing changes here.', asks: 'nothing', advice: true },
    { text: '90 days', then: 'The coder changes the number.', asks: 'fix', advice: false },
    { text: 'A setting', then: 'A new ticket for a setting.', asks: 'later', advice: false },
  ],
};
const minor = { severity: 'minor', title: 'A name', plain: 'P', why: 'W', comment: 'C', status: 'open' };
const report = (over = {}) => ({ pr: 5, headSha: SHA, wouldMerge: true, summary: 'S', checked: [], findings: [question, minor], ...over });
const ask = (over) => reviewAnswerRequest({ pr: pr(), report: report(), headSha: SHA, question: question.title, choice: '30 days', ...over });
// An answer as it is on disk. Fields like `n`, `question` and `status` can be set; the rest follows from the choice.
const given = (over = {}) => ({ ...ask({ choice: over.choice ?? (over.own ? undefined : '30 days'), own: over.own }), ...over });

test('a click on an answer becomes an answer to save, with what the answer asks', () => {
  const a = ask();
  assert.deepEqual([a.n, a.pr, a.headSha, a.question, a.choice, a.then, a.asks, a.advised, a.own, a.status], [1, 5, SHA, question.title, '30 days', 'Nothing changes here.', 'nothing', true, '', 'new']);
  assert.deepEqual([ask({ choice: '90 days' }).asks, ask({ choice: 'A setting' }).asks, ask({ choice: '90 days' }).advised], ['fix', 'later', false]);
  const own = ask({ choice: undefined, own: '  Sixty days.  ' });
  assert.deepEqual([own.choice, own.own, own.asks, own.advised], [null, 'Sixty days.', 'fix', false]);
  assert.equal(ask({ answers: [{ n: 4, question: 'Another?' }] }).n, 5);
});

test('every wrong answer is refused, with a reason in plain words', () => {
  const refused = (over, re) => assert.throws(() => ask(over), (e) => re.test(e.message) && !/undefined|\[object/.test(e.message), JSON.stringify(over).slice(0, 60));
  refused({ pr: pr({ state: 'CLOSED' }) }, /no longer open/);
  refused({ pr: pr({ state: 'MERGED' }) }, /no longer open/);
  refused({ pr: pr({ headSha: 'b'.repeat(40) }), headSha: 'b'.repeat(40) }, /older commit/);
  refused({ headSha: 'b'.repeat(40) }, /new commits since you opened it/);
  refused({ report: null }, /older commit/);
  refused({ question: 'Not there?' }, /not open in the report/);
  refused({ report: report({ findings: [{ ...question, status: 'resolved' }] }) }, /not open in the report/);
  refused({ report: report({ findings: [{ ...question, options: undefined }] }) }, /not open in the report/);
  refused({ question: minor.title }, /not open in the report/);
  refused({ choice: 'Never' }, /not one of the answers/);
  refused({ choice: undefined, own: '' }, /Choose an answer/);
  refused({ choice: undefined, own: '   ' }, /Choose an answer/);
  refused({ choice: undefined, own: 'x'.repeat(2001) }, /longer than 2000/);
  refused({ choice: '30 days', own: 'and more' }, /not both/);
  refused({ answers: [{ n: 1, question: question.title, status: 'done' }] }, /already has an answer/);
  assert.equal(ask({ choice: undefined, own: 'x'.repeat(2000) }).own.length, 2000);
});

test('an answer is a file of its own, the report stays byte for byte, and merging does not look at it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-review-answers-'));
  try {
    const file = join(root, 'data', 'demo', 'reviews', '5.json');
    await mkdir(join(root, 'data', 'demo', 'reviews'), { recursive: true });
    await writeFile(file, JSON.stringify(report(), null, 2));
    const before = await readFile(file);
    const merges = mergeBlocks(pr(), report());
    const one = await writeReviewAnswer(root, 'demo', ask());
    const two = await writeReviewAnswer(root, 'demo', { ...ask({ choice: undefined, own: 'Own words.', question: 'Second?', report: report({ findings: [{ ...question, title: 'Second?' }] }) }), n: 1 });
    assert.deepEqual([one.n, two.n], [1, 2]);
    assert.equal((await readFile(join(root, 'data', 'demo', 'review-answers', '5', '1.json'), 'utf8')).includes('"30 days"'), true);
    assert.equal(JSON.parse(await readFile(join(root, 'data', 'demo', 'review-answers', '5', '2.json'), 'utf8')).own, 'Own words.');
    assert.deepEqual((await readReviewAnswers(root, 'demo'))[5].map((a) => [a.n, a.status]), [[1, 'new'], [2, 'new']]);
    assert.ok(before.equals(await readFile(file)));
    assert.deepEqual(mergeBlocks(pr(), report()), merges);
    await markReviewAnswer(root, 'demo', 5, 1, 'done');
    const [first] = (await readReviewAnswers(root, 'demo'))[5];
    assert.deepEqual([first.status, first.choice, first.question], ['done', '30 days', question.title]);
    await assert.rejects(markReviewAnswer(root, 'demo', 5, 9, 'done'), /no answer 9/);
  } finally {
    await removeTempDir(root);
  }
});

test('an answer only reads and writes through what it is given, and calls no gh, for a private and a public repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-review-gh-'));
  try {
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${join(root, 'bin')}:${path}`;
    try {
      for (const repo of ['private', 'public']) {
        const kept = [];
        const body = { headSha: SHA, question: question.title, choice: '90 days' };
        const run = (over = {}) => giveReviewAnswer({ project: repo, pr: pr(), report: report(), body, list: async () => kept, save: async (a) => kept.push(a), ...over });
        assert.equal((await run()).asks, 'fix');
        await assert.rejects(run(), /already has an answer/);
        assert.equal(kept.length, 1);
        // Two clicks at once: the second is told to wait.
        let release;
        const slow = run({ project: `${repo}-slow`, list: () => new Promise((r) => (release = r)) });
        await assert.rejects(giveReviewAnswer({ project: `${repo}-slow`, pr: pr(), report: report(), body, list: async () => [], save: async () => {} }), /still being saved/);
        release([]);
        await slow;
      }
    } finally {
      process.env.PATH = path;
    }
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
    // And nothing in the code of an answer can reach GitHub.
    for (const f of ['src/review-answers.mjs', 'public/review.js']) assert.doesNotMatch(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'), /github\.mjs|child_process|\bgh\b/, f);
  } finally {
    await removeTempDir(root);
  }
});

test('where a question stands: open, to the coder, or gone from the open points', () => {
  const r = report();
  const at = (a) => placeOf(question, a ? [a] : []);
  assert.equal(at(), 'open');
  assert.equal(at(given()), 'gone');
  assert.equal(at(given({ choice: 'A setting' })), 'gone');
  assert.equal(at(given({ choice: '90 days' })), 'fix');
  assert.equal(at(given({ choice: undefined, own: 'Mine' })), 'fix');
  assert.equal(placeOf({ ...question, status: 'resolved' }, [given()]), 'resolved');
  assert.equal(placeOf(minor, []), 'plain');
  // An old report: a question without answers to choose from keeps its tick box.
  assert.equal(placeOf({ severity: 'question', title: 'Old?', status: 'open' }, []), 'plain');
  // The answer belongs to the title, from whatever round and whatever commit.
  assert.equal(at({ ...given(), headSha: 'c'.repeat(40) }), 'gone');
  assert.deepEqual(decisionQuestions(r, []).map((q) => q.finding.title), [question.title]);
  assert.deepEqual(decisionQuestions(r, [given()]), []);
  assert.deepEqual(decisionQuestions(r, [given({ choice: '90 days' })]).map((q) => q.answer.asks), ['fix']);
  assert.equal(countsText(r), '1 minor, 1 question');
  assert.equal(countsText(r, [given()]), '1 minor');
  assert.equal(countsText(r, [given({ choice: '90 days' })]), '1 minor, 1 question');
  assert.equal(openFindingsOf(r, [given({ choice: 'A setting' })]).length, 1);
  assert.deepEqual(reviewQuestions(r, [given()]), []);
  assert.deepEqual(reviewQuestions(r, []).map((q) => q.options.map((o) => o.advised)), [[true, false, false]]);
});

test('Fix selected carries the answers that ask a change, also alone, and only while the question is open', () => {
  const fixAsk = (over) => fixRequest({ pr: pr(), report: report(), picked: [], note: '', answers: [], ...over });
  const change = given({ choice: '90 days' });
  assert.deepEqual(fixAsk({ answers: [change] }).answers, [{ question: question.title, plain: 'The ticket does not say.', answer: '90 days', then: 'The coder changes the number.', own: '' }]);
  assert.equal(fixAsk({ answers: [given({ choice: undefined, own: 'Sixty days.' })] }).answers[0].own, 'Sixty days.');
  // Nothing ticked, nothing written, nothing that asks a change: as before.
  assert.throws(() => fixAsk(), /Tick a finding/);
  assert.throws(() => fixAsk({ answers: [given()] }), /Tick a finding/);
  assert.throws(() => fixAsk({ answers: [given({ choice: 'A setting' })] }), /Tick a finding/);
  // Answers that ask nothing, or work for later, never go along.
  assert.deepEqual(fixAsk({ picked: [1], answers: [given(), given({ choice: 'A setting' })] }).answers, []);
  assert.deepEqual(fixAsk({ picked: [1], answers: [change] }).findings.map((f) => f.title), ['A name']);
  // A new report: it goes again when the question is open there, and not when it is resolved.
  assert.equal(fixAsk({ report: report({ headSha: SHA, findings: [question] }), answers: [change] }).answers.length, 1);
  assert.throws(() => fixAsk({ report: report({ findings: [{ ...question, status: 'resolved' }] }), answers: [change] }), /Tick a finding/);
  // The coder gets the question, what it is about, the answer and what it means.
  const fix = fixAsk({ picked: [1], answers: [change] });
  const card = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr()], sessions: [session('x', 'A-1: One')], reports: { 5: report() }, fixes: { 5: fix }, reviewAnswers: { 5: [change] } }).cards[0];
  assert.deepEqual(card.reviewAnswers.map((a) => a.n), [1]);
  const text = fixInstructions({ project: { id: 'demo' }, card, fix, boardDir: 'C:/board' }).message;
  assert.match(text, /1\. A name \(minor\)/);
  assert.match(text, new RegExp(`Question 1: ${question.title.replace('?', '\\?')}\\n.*What it is about: The ticket does not say\\.\\n.*"90 days"\\n.*What that means: The coder changes the number\\.\\n.*The user decided this\\. Build what the answer asks\\.`));
  assert.match(fixInstructions({ project: { id: 'demo' }, card, fix: fixAsk({ answers: [given({ choice: undefined, own: '<b>Sixty</b>' })] }), boardDir: 'C:/b' }).message, /their own words: <b>Sixty<\/b>/);
  // A request from before this existed has no answers, and reads as it did.
  assert.doesNotMatch(fixInstructions({ project: { id: 'demo' }, card, fix: { ...fix, answers: undefined }, boardDir: 'C:/b' }).message, /Question 1/);
});

const inline = (t) => t;
const ago = () => 'just now';
const target = (list = []) => ({ scope: 'panel-', to: 'demo/prs/5', head: SHA, given: (x) => list.find((a) => a.question === x.item) ?? null, ago, text: () => '', error: () => '', busy: false, says: afterText });

test('a question with answers has buttons and a field, with the advice marked, and no tick box', () => {
  const html = questionsHtml(reviewQuestions(report(), []), { inline, by: 'reviewer', answer: target() });
  assert.equal((html.match(/data-answer-choice=/g) ?? []).length, 3);
  assert.match(html, /data-answer-send/);
  assert.match(html, new RegExp(`data-head="${SHA}"`));
  assert.match(html, /data-to="demo\/prs\/5"/);
  assert.match(html, /<li class="advised pick">[^]*30 days[^]*The reviewer’s advice/);
  assert.doesNotMatch(html, /type="checkbox"/);
  assert.match(html, /Your own answer/);
  // The tile is the target: every answer is a tile with exactly one choice button, and no button holds a link.
  const tiles = html.match(/<li class="[^"]*\bpick\b[^"]*">[^]*?<\/li>/g);
  assert.equal(tiles.length, 3);
  for (const t of tiles) assert.equal(t.match(/data-answer-choice=/g).length, 1);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*<a /);
});

test('after the click the line says what you chose and what happens now', () => {
  const said = (a) => questionsHtml(reviewQuestions(report(), [a]), { inline, answer: target([a]) });
  assert.match(said(given({ choice: '90 days' })), /You chose “90 days”<\/strong>, just now\. It goes to the coder with Fix selected or Fix recommended\./);
  assert.doesNotMatch(said(given({ choice: '90 days' })), /data-answer-choice/);
  assert.match(afterText(given()), /^Nothing changes in this pull request\. You can merge\. A lead that watches the board hears it now; otherwise at the next \/team\.$/);
  assert.match(afterText(given({ choice: 'A setting' })), /^The lead makes a ticket for later\. You can merge\. A lead that watches/);
  assert.equal(afterText(given({ choice: undefined, own: 'Mine' })), 'It goes to the coder with Fix selected or Fix recommended.');
  assert.match(said(given({ choice: undefined, own: 'Mine' })), /You answered<\/strong>: “Mine”/);
  // The line gets the focus, so it has the id the page looks for.
  assert.match(said(given({ choice: '90 days' })), /<p class="signal" id="panel-said-\w+" tabindex="-1">/);
  // A brief says what it said before.
  assert.match(questionsHtml(reviewQuestions(report(), [given({ choice: '90 days' })]), { inline, answer: { ...target([given({ choice: '90 days' })]), says: undefined } }), /The lead puts it in the brief\./);
});

test('an own answer with HTML in it is text on the screen and in the message', () => {
  const own = given({ choice: undefined, own: '<img src=x onerror=alert(1)>' });
  const html = questionsHtml(reviewQuestions(report(), [own]), { inline, answer: target([own]) });
  assert.match(html, /&lt;img src=x/);
  assert.doesNotMatch(html, /<img/);
  assert.match(fixInstructions({ project: { id: 'demo' }, card: { sessions: [], pr: { url: 'u' } }, fix: fixRequest({ pr: pr(), report: report(), picked: [], note: '', answers: [own] }), boardDir: 'C:/b' }).message, /their own words: <img src=x onerror=alert\(1\)>/);
});

test('the lead hears an answer that asks nothing, or work for later, and no other', () => {
  const list = [given(), given({ choice: 'A setting', n: 2 }), given({ choice: '90 days', n: 3 }), given({ choice: undefined, own: 'Mine', n: 4 }), { ...given({ n: 5 }), status: 'done' }];
  assert.deepEqual(waitingReviewAnswers({ 5: list }).map((a) => a.n), [1, 2]);
  const none = reviewAnswerInstructions({ project: { id: 'demo' }, answer: list[0], url: 'https://github.com/example/demo/pull/5', boardDir: 'C:/board' });
  assert.deepEqual([none.kind, none.project, none.pr, none.url, none.after], ['review-answer', 'demo', 5, 'https://github.com/example/demo/pull/5', 'node team.mjs review-answer-done demo 5 1']);
  assert.match(none.message, /PR #5 \(https:\/\/github\.com\/example\/demo\/pull\/5\)/);
  assert.match(none.message, /Question: How long should a cancelled order stay\?/);
  assert.match(none.message, /chose "30 days" \(the answer the reviewer advised\)/);
  assert.match(none.message, /asks nothing of this pull request\. Nothing goes to the coder: tell the user in one line\./);
  assert.match(none.message, /not a go to merge, push or change the pull request/);
  const later = reviewAnswerInstructions({ project: { id: 'demo' }, answer: list[1], url: null, boardDir: 'C:/board' });
  assert.match(later.message, /That is work for later: A new ticket for a setting\. Make one ticket of it, as in "Watching the board" in `C:\/board\/team\/roles\/lead\.md`/);
  assert.doesNotMatch(later.message, /advised/);
  assert.match(statusText({ name: 'Demo', cards: [], columns: [], answers: waitingReviewLines(waitingReviewAnswers({ 5: list })) }), /not handled yet\n- PR #5: "How long should a cancelled order stay\?" chose "30 days", asks nothing \(review answer 1\)\n- PR #5: .* asks later \(review answer 2\)/);
});

test('the reviewer of a second round is told what the user decided, and a first round is told nothing', () => {
    const card = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · One')], prs: [pr()], sessions: [], reports: { 5: report() }, reviewAnswers: { 5: [given(), given({ choice: undefined, own: 'Sixty days.', question: 'Other?', n: 2 })] } }).cards[0];
  const start = (over) => {
    const out = startInstructions({ role: 'reviewer', project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: 'C:/demo' }, settings, boardDir: 'C:/board', target: { card }, lead: { model: 'claude-opus-5-5', effort: 'max' }, ...over });
    return out.prompt;
  };
  const second = start({ earlierReport: true, reviewAnswers: card.reviewAnswers });
  assert.match(second, /already answered these questions[^]*keep each `title` exactly as it was/);
  assert.match(second, /- "How long should a cancelled order stay\?": the user chose "30 days" \(your advice\)\. That asks nothing of the pull request\./);
  assert.match(second, /- "Other\?": the user wrote their own answer: "Sixty days\."\. That asks a change in the pull request\./);
  assert.match(second, /`resolved` when its answer asks nothing or is work for later/);
  // Not only new commits solve a point (AB-290, AB-296).
  assert.match(second, /or when the change it asks is made: in the new commits, or in the text of the pull request when that is what it asks/);
  assert.match(second, /an answer that asks a change there, is solved once the text is, also without a new commit/);
  assert.doesNotMatch(start({ earlierReport: false }), /already answered|decided/);
  assert.doesNotMatch(start({ earlierReport: true, reviewAnswers: [] }), /already answered/);
});

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('watch prints an answer that asks nothing or later once, review-answer-done ends it, and nothing goes to GitHub', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-review-watch-'));
  try {
    for (const n of ['team.mjs', 'src', 'public', 'team/settings.json']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const team = (...args) => run('node', ['team.mjs', ...args], { cwd: root, env, timeout: 15_000 });
    // One that asks a change first: it must not wake the lead.
    await writeReviewAnswer(root, 'demo', given({ choice: '90 days' }));
    const quiet = spawnWatch(['demo'], { cwd: root, env });
    let out = '';
    quiet.stdout.on('data', (c) => (out += c));
    await new Promise((r) => setTimeout(r, 2500));
    quiet.kill();
    assert.equal(out, '');
    await writeReviewAnswer(root, 'demo', { ...given(), question: 'Two?', n: 1 });
    await writeReviewAnswer(root, 'demo', { ...given({ choice: 'A setting' }), question: 'Three?', n: 1 });
    const { stdout } = await runWatch(['demo'], { cwd: root, env, timeout: 15_000 });
    const found = JSON.parse(stdout);
    assert.deepEqual(found.map((f) => [f.kind, f.project, f.pr, f.url, f.after]), [
      ['review-answer', 'demo', 5, 'https://github.com/example/demo/pull/5', 'node team.mjs review-answer-done demo 5 2'],
      ['review-answer', 'demo', 5, 'https://github.com/example/demo/pull/5', 'node team.mjs review-answer-done demo 5 3'],
    ]);
    assert.match(found[0].message, /Two\?/);
    // `open` and `status` read the project's own files; a project without a repository needs no GitHub for that.
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0' }] }));
    for (const command of ['open', 'status']) assert.match((await team(command, 'demo')).stdout, /PR #5: "Two\?" chose "30 days", asks nothing \(review answer 2\)/);
    await assert.rejects(team('review-answer-done', 'demo', '5', '1'), /no answer 1 waiting/);
    await assert.rejects(team('review-answer-done', 'demo', '5', '9'), /no answer 9 waiting/);
    assert.match((await team('review-answer-done', 'demo', '5', '2')).stdout, /Noted/);
    assert.match((await team('review-answer-done', 'demo', '5', '3')).stdout, /Noted/);
    assert.deepEqual((await readReviewAnswers(root, 'demo'))[5].map((a) => a.status), ['new', 'done', 'done']);
    await assert.rejects(team('review-answer-done', 'demo', '5', '2'), /no answer 2 waiting/);
    const again = await runWatch(['demo'], { cwd: root, env, timeout: 2500 }).then(() => 'printed', () => 'waiting');
    assert.equal(again, 'waiting');
    for (const command of ['open', 'status']) assert.doesNotMatch((await team(command, 'demo')).stdout, /review answer/);
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    await removeTempDir(root);
  }
});

test('the board takes an answer only from its own page, and Fix selected carries it (demo server)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-review-server-'));
  await mkdir(join(dir, 'bin'));
  await writeFile(join(dir, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(dir, 'gh-calls.txt')}"\nexit 1\n`);
  await chmod(join(dir, 'bin', 'gh'), 0o755);
  const { server, port } = await startServer({ args: ['server.mjs', '--demo'], cwd: here, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
  try {
    const base = `http://localhost:${port}`;
    const url = `${base}/api/projects/demo/prs/423/answer`;
    const sha = 'b'.repeat(40);
    const title = 'How long should a cancelled order stay in the overview?';
    const post = (body, headers = {}, to = url) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });
    assert.equal((await post({ headSha: sha, question: title, choice: '90 days' }, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await post({ headSha: sha, question: title, choice: '90 days' }, { 'content-type': 'text/plain' })).status, 403);
    // Another host name is turned away, whatever the address.
    const odd = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/projects/demo/prs/423/answer', method: 'POST', headers: { host: `evil.example:${port}`, origin: `http://evil.example:${port}`, 'content-type': 'application/json' } }, (res) => resolve(res.statusCode));
      req.on('error', reject);
      req.end('{}');
    });
    assert.equal(odd, 403);
    assert.equal((await post({ headSha: sha, question: title, choice: '90 days' }, {}, `${base}/api/projects/other/prs/423/answer`)).status, 404);
    assert.equal((await post({ headSha: 'c'.repeat(40), question: title, choice: '90 days' })).status, 409);
    assert.equal((await post({ headSha: sha, question: title, choice: 'Never' })).status, 409);
    assert.equal((await post({ headSha: sha, question: title, choice: '90 days', own: 'also' })).status, 409);
    // Without any answer, Fix selected with nothing ticked is refused as before.
    const board = async () => (await (await fetch(`${base}/api/projects/demo`)).json());
    const card = async () => (await board()).cards.find((c) => c.pr?.number === 423);
    // With the marks of the reports that are on the page, as the page sends them.
    const shown = (c) => ({ report: c.reportSeen, securityReport: c.securitySeen });
    const fix = async (to) => post({ headSha: sha, ...shown(await card()), findings: [], note: '' }, {}, `${base}/api/projects/demo/prs/${to}/fix`);
    assert.equal((await fix(423)).status, 409);
    assert.equal((await card()).reviewAnswers.length, 0);
    assert.equal((await post({ headSha: sha, question: title, choice: '90 days' })).status, 200);
    assert.equal((await post({ headSha: sha, question: title, own: 'again' })).status, 409);
    assert.deepEqual((await card()).reviewAnswers.map((a) => [a.n, a.choice, a.asks, a.status]), [[1, '90 days', 'fix', 'new']]);
    assert.equal((await card()).report.findings.length, 2);
    assert.equal((await fix(423)).status, 200);
    const after = await card();
    assert.deepEqual(after.fix.answers.map((a) => [a.question, a.answer]), [[title, '90 days']]);
    assert.match(after.fixMessage, /Question 1: How long should a cancelled order stay in the overview\?/);
    // The server passes the tick of the conflict on (AB-60): with only that, the request is made.
    const exportCard = async () => (await board()).cards.find((c) => c.key === 'DEMO-4');
    const { pr, ...marks } = await exportCard();
    const conflict = await post({ headSha: pr.headSha, ...shown(marks), findings: [], note: '', conflict: true }, {}, `${base}/api/projects/demo/prs/${pr.number}/fix`);
    assert.equal(conflict.status, 200);
    assert.deepEqual((await exportCard()).fix.conflict, { base: 'main' });
    assert.equal(await readFile(join(dir, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    server.kill();
    await removeTempDir(dir);
  }
});
