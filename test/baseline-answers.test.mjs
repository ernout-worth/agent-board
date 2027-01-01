// Epic: Documenten (AB-348): the user's answers to the questions about a baseline, kept on this computer only: how one is
// saved, where it stands and what the form shows. Every question and answer is one of an invented shop.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { answeredLineHtml, answerFormHtml, answersOf, answerStandHtml, asideHtml, keepOf, keyOf, markKept, strayAnswersHtml, tallyOf } from '../public/baseline-questions-tab.js';
import { parseBaselines, withAnswers } from '../public/baselines.js';
import { baselineQuestionsHtml } from '../public/baseline-questions.js';
import { baselinesOf } from '../public/baselines-view.js';
import { baselineUnsentOf } from '../public/decision.js';
import { MAX_REQUEST } from '../public/request.js';
import { answerClick, cleanAnswer, linesOut, linesToSend, readBaselineAnswers, sendClick } from '../src/baseline-answers.mjs';
import { looksSecret } from '../src/post-check.mjs';
import { Refused, requestsOnPage } from '../src/requests.mjs';
import { startInstructions } from '../src/team.mjs';
import { removeTempDir } from './temp-dir.mjs';

const ITEM = (code, said = 'not looked at') => `- ${code} [Name of ${code}](https://example.test/${code}): ${said}`;
const q = (text) => `  <!-- Question: ${text} Why: The code shows no step for it. -->`;
const a = (day, words = null) => `  <!-- Answered by the user, ${day}${words === null ? '. The answer is not in this file.' : `: “${words}”`} -->`;
// B1 is settled, so the list was compared and has a date.
const file = (items, compared = '2026-03-10') => ['# Security baselines', '', `Compared: ${compared}, by the security specialist.`, '', '## [Invented List](https://example.test/list), edition 2025', ...items, ITEM('B1', 'covered. Decision 1'), ''].join('\n');
const TWO = file([ITEM('A1'), q('Who may join?'), ITEM('A2'), q('Who may leave?')]);
const model = (text) => parseBaselines(text);
const record = (more = {}) => ({ n: 1, kind: 'answer', baseline: 'Invented List', edition: 'edition 2025', code: 'A1', question: 'Who may join?', words: 'The owner.', day: '2026-03-20', keep: 'file', ...more });
const EDITION = model(TWO).lists[0].edition;
const rec = (more) => record({ edition: EDITION, ...more });
const states = (text, records) => answersOf(model(text), records).entries.map((e) => [e.item.code, e.state]);

const roots = [];
after(() => Promise.all(roots.map(removeTempDir)));
const project = { id: 'shop', name: 'Shop' };
const NOW = new Date('2026-03-20T12:00:00');

/** A board in a temporary folder whose last reading of GitHub is `gh`. `click` is one click as the page sends it. */
async function board(text = TWO, over = {}) {
  const root = await mkdtemp(join(tmpdir(), 'agent-board-answers-'));
  roots.push(root);
  const gh = { text, version: 'b1', isPrivate: true, securityRole: true, ...over };
  const click = (body = {}) => {
    const m = model(gh.text);
    const code = body.code ?? 'A1';
    return answerClick({
      root, project, securityRole: gh.securityRole, now: body.now ?? NOW,
      load: async () => gh.error ? { error: gh.error } : { data: { isPrivate: gh.isPrivate, baselines: { text: gh.text, version: gh.version } } },
      body: { action: 'save', version: 'b1', baseline: 'Invented List', edition: EDITION, code, question: m.lists[0].items.find((x) => x.code === code)?.question?.text, words: 'The owner.', keep: 'file', ...body },
    });
  };
  const kept = () => readBaselineAnswers(root, 'shop');
  const names = () => readdir(join(root, 'data', 'shop', 'baseline-answers')).catch(() => []);
  return { root, gh, click, kept, names };
}

test('each button saves its own record, and "Put back" takes the "Not now" away', async () => {
  const b = await board();
  await b.click();
  await b.click({ action: 'unknown', code: 'A2' });
  assert.deepEqual(await b.kept(), [
    { kind: 'answer', baseline: 'Invented List', edition: EDITION, code: 'A1', question: 'Who may join?', day: '2026-03-20', words: 'The owner.', keep: 'file', n: 1 },
    { kind: 'unknown', baseline: 'Invented List', edition: EDITION, code: 'A2', question: 'Who may leave?', day: '2026-03-20', n: 2 },
  ]);
  await b.click({ action: 'aside', code: 'A2' });
  assert.deepEqual((await b.kept())[1], { kind: 'aside', baseline: 'Invented List', edition: EDITION, code: 'A2', question: 'Who may leave?', day: '2026-03-20', compared: '2026-03-10', n: 2 });
  assert.equal((await b.click({ action: 'back', code: 'A2' })).message, 'Put back.');
  assert.deepEqual((await b.kept()).map((r) => r.code), ['A1']);
  await assert.rejects(b.click({ action: 'back', code: 'A1' }), /was not put aside/);
  assert.equal((await b.kept()).length, 1);
});

test('changing an answer that was not sent replaces it; one that is in the file stays and the new one comes next to it', async () => {
  const b = await board();
  await b.click();
  await b.click({ words: 'Someone else.' });
  assert.deepEqual(await b.names(), ['1.json']);
  assert.equal((await b.kept())[0].words, 'Someone else.');
  // Merged, and asked again.
  b.gh.text = file([ITEM('A1'), a('2026-03-20', 'Someone else.'), q('Who may join?'), ITEM('A2'), q('Who may leave?')]);
  await b.click({ words: 'Still so.', now: new Date('2027-04-01T12:00:00') });
  assert.deepEqual((await b.names()).sort(), ['1.json', '2.json']);
  assert.deepEqual((await b.kept()).map((r) => r.words), ['Someone else.', 'Still so.']);
  // The latest says how the question stands, whatever order they are read in.
  const shown = answersOf(model(b.gh.text), (await b.kept()).reverse()).entries[0];
  assert.deepEqual([shown.state, shown.answer.words], ['answered', 'Still so.']);
});

test('an empty answer and a too long one are refused; an answer becomes one line without signs that can’t be seen', async () => {
  const b = await board();
  for (const words of ['', '  \n ', '\u200B\u2060']) await assert.rejects(b.click({ words }), { message: 'Write your answer first, or choose “I don’t know”.' });
  await assert.rejects(b.click({ words: 'x'.repeat(MAX_REQUEST + 1) }), /longer than/);
  assert.deepEqual(await b.names(), []);
  await b.click({ words: '  First line.\r\nSecond\tline,\u2028third\u200B li\u0007ne.  ' });
  assert.equal((await b.kept())[0].words, 'First line. Second line, third line.');
  assert.equal(cleanAnswer('x'.repeat(MAX_REQUEST), 'file').length, MAX_REQUEST);
});

test('comment signs are refused, also with a sign between them that can’t be seen', async () => {
  const b = await board();
  for (const words of ['a --> b', 'a <!-- b', 'a <!\u200B-- b', 'a --\u200B> b']) await assert.rejects(b.click({ words, keep: 'here' }), /would break the file/);
  assert.deepEqual(await b.names(), []);
});

test('a key or a password is refused for the file, without repeating it, and kept when it stays here', async () => {
  const key = `ghp_${'a1b2'.repeat(6)}`;
  for (const words of [key, `ghp_\u200B${'a1b2'.repeat(6)}`, `ghp_a1b2**${'a1b2'.repeat(5)}**`, `ghp_a1b2&#97;1b2${'a1b2'.repeat(4)}`, 'postgres://admin:hunter2@db.example.test/shop']) {
    const b = await board();
    await assert.rejects(b.click({ words }), (e) => e instanceof Refused && /key or a password/.test(e.message) && !e.message.includes('a1b2') && !e.message.includes('hunter2'));
    assert.deepEqual(await b.names(), []);
    await b.click({ words, keep: 'here' });
    assert.equal((await b.kept())[0].keep, 'here');
  }
  assert.equal(looksSecret('It is in the staff handbook, chapter 4.'), false);
});

test('only exactly "file" is for the project’s file, also in a record written by hand', async () => {
  assert.deepEqual(['file', 'here', undefined, 'File', 'file ', 1].map(keepOf), ['file', 'here', 'here', 'here', 'here', 'here']);
  const b = await board();
  for (const keep of [undefined, 'fil', 1]) {
    await b.click({ keep });
    assert.equal((await b.kept())[0].keep, 'here');
  }
  await writeFile(join(b.root, 'data', 'shop', 'baseline-answers', '1.json'), JSON.stringify({ ...record(), keep: 'FILE' }));
  assert.equal((await b.kept())[0].keep, 'here');
});

test('a file that can’t be read gets a line, and its question waits again', async () => {
  const b = await board();
  const dir = join(b.root, 'data', 'shop', 'baseline-answers');
  await mkdir(dir, { recursive: true });
  const bad = ['{', JSON.stringify({ ...record(), words: '' }), JSON.stringify({ ...record(), kind: 'else' }), JSON.stringify({ ...record(), kind: 'aside' })];
  await Promise.all(bad.map((text, i) => writeFile(join(dir, `${i + 1}.json`), text)));
  const unread = [];
  const records = await readBaselineAnswers(b.root, 'shop', unread);
  assert.deepEqual(records, []);
  assert.equal(unread.length, bad.length);
  assert.match(unread[0], /^data\/shop\/baseline-answers\/1\.json .*question waits again\.$/);
  assert.deepEqual(states(TWO, records), [['A1', 'waits'], ['A2', 'waits']]);
  // The next answer gets a file of its own and leaves the broken ones.
  await b.click();
  assert.equal(await readFile(join(dir, '1.json'), 'utf8'), '{');
});

test('what is wrong with a file is said without anything that is in it', async (t) => {
  const b = await board();
  const dir = join(b.root, 'data', 'shop', 'baseline-answers');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '1.json'), '{"words": "Zebrapassword" oops');
  await writeFile(join(dir, '2.json'), 'Quokkasecret is not JSON');
  const said = [];
  const unread = [];
  for (const key of ['log', 'warn', 'error']) t.mock.method(console, key, (...x) => said.push(x.join(' ')));
  await readBaselineAnswers(b.root, 'shop', unread);
  await b.click();
  assert.deepEqual(unread, [1, 2].map((n) => `data/shop/baseline-answers/${n}.json is not valid JSON, so that answer is not shown and its question waits again.`));
  assert.doesNotMatch(said.join('\n'), /Zebrapassword|Quokkasecret/);
});

test('"I don’t know" and "Not now" keep the words that were not sent, and "Put back" or "Change" puts them in the field', async () => {
  const b = await board();
  const field = async () => answerFormHtml(answersOf(model(b.gh.text), await b.kept()).entries[0], { id: 'bq-1', name: 'Shop' });
  const filled = async () => {
    const html = await field();
    assert.match(html, />The owner\.<\/textarea>/);
    assert.match(html, /value="here" checked/);
  };
  await b.click({ keep: 'here' });
  await b.click({ action: 'unknown', words: '' });
  await filled();
  assert.deepEqual(tallyOf(answersOf(model(b.gh.text), await b.kept())), { waiting: 2, unsent: 0, all: 2 });
  await b.click({ action: 'aside', words: '' });
  assert.deepEqual([(await b.kept())[0].kind, (await b.kept())[0].words], ['aside', 'The owner.']);
  await b.click({ action: 'back' });
  assert.equal((await b.kept())[0].kind, 'kept');
  await filled();
  assert.doesNotMatch(answerStandHtml(answersOf(model(b.gh.text), await b.kept()).entries[0]).side, /didn’t know/);
  // With the question changed or answered by somebody else, the words still show, apart.
  for (const text of [file([ITEM('A1'), q('Who may stay?')]), file([ITEM('A1'), q('Who may join?'), a('2026-03-25', 'A colleague.')])]) {
    const { stray } = answersOf(model(text), await b.kept());
    assert.match(strayAnswersHtml(stray), /You wrote: “The owner\.”/);
  }
  await b.click({ words: 'A new one.' });
  assert.deepEqual([(await b.kept()).length, (await b.kept())[0].kind], [1, 'answer']);
});

test('a click is refused without the specialist, for a public repository, an old version or another question, and saves nothing', async () => {
  const refused = async (over, body, said) => {
    const b = await board(TWO, over);
    await assert.rejects(b.click(body), (e) => e instanceof Refused && said.test(e.message));
    assert.deepEqual(await b.names(), []);
  };
  await refused({ securityRole: false }, {}, /specialist is not on/);
  await refused({ isPrivate: false }, {}, /private repository/);
  await refused({ isPrivate: undefined }, {}, /private repository/);
  await refused({ error: 'GitHub could not be read.' }, {}, /could not be read/);
  await refused({}, { version: 'b0' }, /changed since you opened it/);
  await refused({}, { question: 'Who may stay?' }, /not in the file as you saw it/);
  await refused({}, { code: 'A9' }, /not in the file as you saw it/);
  await refused({}, { baseline: 'Other' }, /not in the file as you saw it/);
  await refused({}, { action: 'toString' }, /not something you can do/);
  await refused({ text: file([ITEM('A1'), q('Who may join?'), a('2026-03-12', 'Me.')]) }, {}, /does not wait for you any more/);
});

test('a second click on the same question is refused while the first is being saved', async () => {
  const b = await board();
  const results = await Promise.allSettled([b.click(), b.click({ words: 'Twice.' })]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.match(results[1].reason.message, /another click/);
  assert.equal((await b.kept()).length, 1);
  await b.click({ words: 'Later.' });
});

test('where an answer is: not sent, in the file, and with one of another day in the file still not sent', () => {
  assert.deepEqual(states(TWO, [rec()]), [['A1', 'answered'], ['A2', 'waits']]);
  const merged = (day) => file([ITEM('A1'), q('Who may join?'), a(day, 'The owner.'), ITEM('A2'), q('Who may leave?')]);
  assert.deepEqual(states(merged('2026-03-20'), [rec()]), [['A2', 'waits']]);
  assert.deepEqual(states(merged('2026-03-20'), [rec({ keep: 'here' })]), [['A2', 'waits']]);
  // One of another day is not yours: still to send when you saved yours with it in front of you.
  assert.deepEqual(states(merged('2026-03-19'), [rec({ saw: '2026-03-19 The owner.' })]), [['A1', 'answered'], ['A2', 'waits']]);
});

test('a question answered in the file by somebody else since yours was saved stands apart, and is not sent over theirs', () => {
  const text = file([ITEM('A1'), q('Who may join?'), a('2026-03-25', 'A colleague.')]);
  assert.deepEqual(states(text, [rec()]), []);
  assert.deepEqual(answersOf(model(text), [rec()]).stray.map((r) => r.words), ['The owner.']);
  assert.deepEqual(linesToSend(model(text), [rec()]), []);
  // One saved with theirs in front of you is a change of theirs that you chose.
  assert.deepEqual(states(text, [rec({ saw: '2026-03-25 A colleague.', day: '2026-03-25' })]), [['A1', 'answered']]);
  assert.deepEqual(states(text, []), []);
});

test('"Not now" holds while the comparison is the same, and ends with a later one, not with an item checked on its own', () => {
  const aside = rec({ kind: 'aside', compared: '2026-03-10' });
  assert.deepEqual(states(TWO, [aside])[0], ['A1', 'aside']);
  assert.deepEqual(states(file([ITEM('A1'), q('Who may join?')], '2026-04-01'), [aside]), [['A1', 'waits']]);
  assert.deepEqual(states(file([ITEM('A1', 'partly. Checked: 2026-04-01.'), q('Who may join?')]), [aside]), [['A1', 'aside']]);
});

test('"Not now" in a list where nothing is settled holds until it is compared', () => {
  const bare = file([ITEM('A1'), q('Who may join?')]).replace(/^- B1 .*$/m, '');
  assert.equal(model(bare).lists[0].compared, null);
  const aside = rec({ kind: 'aside', compared: '' });
  assert.deepEqual(states(bare, [aside]), [['A1', 'aside']]);
  assert.deepEqual(states(file([ITEM('A1'), q('Who may join?')]), [aside]), [['A1', 'waits']]);
});

test('an answer whose question changed or went away stands apart and is put with no other question', () => {
  for (const items of [[ITEM('A1'), q('Who may stay?')], [ITEM('A1')], [ITEM('C1'), q('Who may join?')]]) {
    const state = answersOf(model(file(items)), [rec()]);
    assert.deepEqual(state.stray.map((r) => r.words), ['The owner.'], items.join());
    assert.ok(state.entries.every((e) => e.state === 'waits'));
  }
  // "I don't know" and "Not now" with nothing written are no answers: with their question gone they are just gone.
  assert.deepEqual(answersOf(model(file([ITEM('A1'), q('Who may stay?')])), [rec({ kind: 'unknown', words: undefined })]).stray, []);
  // One that reached the file is not apart, also when the question is another one by now.
  assert.deepEqual(answersOf(model(file([ITEM('A1'), a('2026-03-20', 'The owner.'), q('Who may stay?')])), [rec()]).stray, []);
});

test('an answer kept here stands under no other question, also when the file has one of the same day', () => {
  const own = rec({ keep: 'here', question: 'Old question?', words: 'For the old one.' });
  for (const [what, items] of [['answered below another question', [ITEM('A1'), q('Who may join?'), a('2026-03-20')]], ['above a reworded question', [ITEM('A1'), a('2026-03-20'), q('Who may join?')]]]) {
    const state = answersOf(model(file(items)), [own]);
    assert.equal(state.here.size, 0, what);
    assert.equal(state.entries[0]?.earlier?.words ?? '', '', what);
    assert.deepEqual(state.stray.map((r) => r.words), ['For the old one.'], what);
  }
  assert.match(answerFormHtml(answersOf(model(file([ITEM('A1'), a('2026-03-20'), q('Who may join?')])), [own]).entries[0], { id: 'bq-1', name: 'Shop' }), /The words of then are not here\.<\/p>[\s\S]*maxlength="2000"><\/textarea>/);
});

test('the file’s answer under another question is not yours, also with the same words', () => {
  const state = answersOf(model(file([ITEM('A1'), q('Who may stay?'), a('2026-03-20', 'The owner.')])), [rec()]);
  assert.deepEqual(state.stray.map((r) => r.words), ['The owner.']);
});

test('an answer kept here shows at the item of its own baseline and edition only', () => {
  const head = (name, edition) => `## [${name}](https://example.test/${edition}), edition ${edition}\n${ITEM('A1')}\n${q('Who may join?')}\n${a('2026-03-20')}\n`;
  for (const [what, second] of [['two baselines', ['Other List', '2025']], ['two editions', ['Invented List', '2027']]]) {
    const read = model(`# Security baselines\n\nCompared: 2026-03-10, by the security specialist.\n\n${head('Invented List', '2025')}\n${head(...second)}`);
    const [one, other] = read.lists.filter((l) => !l.closed);
    for (const list of [one, other]) {
      const { here } = answersOf(read, [record({ baseline: list.name, edition: list.edition, keep: 'here' })]);
      assert.deepEqual([...here.keys()], [list.items[0]], what);
    }
  }
});

test('an unsent answer is not lost when the file has another one of the same day', () => {
  // Other words in the file, under the same question and under another one.
  for (const question of ['Who may join?', 'Who may stay?']) {
    const state = answersOf(model(file([ITEM('A1'), q(question), a('2026-03-20', 'A colleague.')])), [rec()]);
    assert.equal((state.entries[0]?.answer?.words ?? state.stray[0]?.words), 'The owner.', question);
  }
});

test('asked again on the day it was answered, a saved answer counts and one saved before stays', async () => {
  for (const words of [null, 'The owner.']) {
    const b = await board();
    // Without words in the file it was one that stays here.
    const keep = words === null ? 'here' : 'file';
    await b.click({ keep });
    // Sent, merged and asked again, all on one day.
    b.gh.text = file([ITEM('A1'), a('2026-03-20', words), q('Who may join?')]);
    await b.click({ words: words ?? 'Once more.', keep });
    await b.click({ words: words ?? 'Once more.', keep });
    assert.equal((await b.names()).length, 2, String(words));
    const [entry] = answersOf(model(b.gh.text), await b.kept()).entries;
    // With the same words in the file there is nothing to tell them apart but the day it was saved after.
    assert.equal(entry.state, 'answered', String(words));
    // Merged again: now it is in the file.
    b.gh.text = file([ITEM('A1'), q('Who may join?'), a('2026-03-20', words ?? null)]);
    assert.deepEqual(answersOf(model(b.gh.text), await b.kept()).entries, [], String(words));
  }
});

test('the same question in two baselines, and in two editions, keeps its own answer', async () => {
  const head = (name, edition) => `## [${name}](https://example.test/${edition}), edition ${edition}\n${ITEM('A1')}\n${q('Who may join?')}\n${ITEM('B1', 'covered. Decision 1')}\n`;
  for (const [what, second] of [['two baselines', ['Other List', '2025']], ['two editions', ['Invented List', '2027']]]) {
    const text = `# Security baselines\n\nCompared: 2026-03-10, by the security specialist.\n\n${head('Invented List', '2025')}\n${head(...second)}`;
    const lists = model(text).lists.filter((l) => !l.closed);
    assert.equal(lists.length, 2, what);
    const own = record({ edition: lists[0].edition });
    assert.deepEqual(answersOf(model(text), [own]).entries.map((e) => e.state), ['answered', 'waits'], what);
    const b = await board(text);
    await b.click({ edition: lists[0].edition });
    await b.click({ baseline: lists[1].name, edition: lists[1].edition, words: 'The other one.' });
    assert.deepEqual((await b.kept()).map((r) => [r.baseline, r.edition, r.words]), [[lists[0].name, lists[0].edition, 'The owner.'], [lists[1].name, lists[1].edition, 'The other one.']], what);
    await assert.rejects(b.click({ edition: 'edition 1999' }), /not in the file as you saw it/);
  }
});

test('a question asked again waits, with the earlier answer from the file or from this computer', () => {
  const again = (answer) => file([ITEM('A1', 'not looked at. Check again: every 12 months, people change.'), answer, q('Who may join?')]);
  const from = (text, records) => answersOf(model(text), records).entries[0];
  assert.deepEqual(from(again(a('2026-03-20', 'From the file.')), [rec()]).earlier, { day: '2026-03-20', months: 12, words: 'From the file.' });
  const here = from(again(a('2026-03-20')), [rec({ keep: 'here', words: 'Kept here.' })]);
  assert.deepEqual([here.state, here.earlier.words], ['waits', 'Kept here.']);
  assert.equal(from(again(a('2026-03-20')), []).earlier.words, '');
});

test('an earlier answer from this computer is chosen to stay here again, one from the file is not', () => {
  const again = (answer) => file([ITEM('A1'), answer, q('Who may join?')]);
  const chosen = (text, records, more) => /value="(\w+)" checked/.exec(form(entryOf(records, text), more))[1];
  const own = [rec({ keep: 'here', words: 'Kept here.' })];
  assert.equal(chosen(again(a('2026-03-20')), own), 'here');
  assert.equal(chosen(again(a('2026-03-20')), own, { draft: { words: 'x', keep: 'file' } }), 'file');
  // The words of then are in the file, also when this computer has them too.
  assert.equal(chosen(again(a('2026-03-20', 'From the file.')), [rec({ keep: 'here', words: 'From the file.' })]), 'file');
  assert.equal(chosen(again(a('2026-03-20')), []), 'file');
});

test('the count: what waits and what was answered and not sent', () => {
  const tally = (records) => tallyOf(answersOf(model(TWO), records));
  assert.deepEqual(tally([]), { waiting: 2, unsent: 0, all: 2 });
  assert.deepEqual(tally([rec()]), { waiting: 1, unsent: 1, all: 2 });
  assert.deepEqual(tally([rec({ kind: 'unknown' })]), { waiting: 2, unsent: 0, all: 2 });
  assert.deepEqual(tally([rec({ kind: 'aside', compared: '2026-03-10' })]), { waiting: 1, unsent: 0, all: 1 });
  assert.deepEqual(tally([rec(), rec({ n: 2, code: 'A2', question: 'Who may leave?' })]), { waiting: 0, unsent: 2, all: 2 });
  assert.match(answeredLineHtml(answersOf(model(TWO), [rec()])), /id="baseline-answered" tabindex="-1">1 of 2 answered\. Nothing has left this computer yet\.[\s\S]*data-bq=\"done\"/);
  assert.equal(answeredLineHtml(answersOf(model(TWO), [])), '');
});

const entryOf = (records, text = TWO) => answersOf(model(text), records).entries[0];
const form = (entry, more = {}) => answerFormHtml(entry, { id: 'bq-1', name: 'Shop', ...more });

test('the form: your own answer with its hint, where it stays as a named group of two, and three buttons', () => {
  const html = form(entryOf([]));
  assert.match(html, /<label for="bq-1-words">Your own answer<\/label><textarea id="bq-1-words" rows="3" maxlength="2000"><\/textarea><p class="hint">One or two sentences are enough\. No passwords or keys, and no names of people\./);
  assert.match(html, /<fieldset class="bq-keep"><legend>Where does this answer stay\?<\/legend>/);
  assert.deepEqual([...html.matchAll(/type="radio" id="[^"]+" name="bq-1-keep" value="(\w+)"( checked)?/g)].map((m) => [m[1], Boolean(m[2])]), [['file', true], ['here', false]]);
  assert.deepEqual([...html.matchAll(/data-bq="(\w+)"[^>]*>([^<]+)<\/button>/g)].map((m) => m[2]), ['Save answer', 'I don’t know', 'Not now']);
  assert.match(html, /Standard for Shop is the file, because its repository is private\. You choose it again for every answer\./);
  assert.doesNotMatch(html, /role="alert"|bq-earlier| disabled/);
});

test('the form keeps what was typed, says why a click was refused, and holds its buttons while one is on its way', () => {
  const html = form(entryOf([]), { draft: { words: 'Typed.', keep: 'here' }, error: 'Nothing was saved.', busy: true });
  assert.match(html, />Typed\.<\/textarea>/);
  assert.match(html, /value="here" checked/);
  assert.match(html, /<p class="notice" role="alert">Nothing was saved\.<\/p>/);
  assert.equal(html.match(/ disabled>/g).length, 3);
  // "Change": the saved answer is in the field, with its own choice.
  const saved = form(entryOf([rec({ keep: 'here' })]));
  assert.match(saved, />The owner\.<\/textarea>/);
  assert.match(saved, /value="here" checked/);
  assert.match(form(entryOf([], file([ITEM('A1', 'not looked at. Check again: every 12 months, people change.'), a('2026-03-20', 'Of then.'), q('Who may join?')]))), /You answered this on 20 Mar 2026, for 12 months\. Your answer of then is filled in below\.[\s\S]*>Of then\.<\/textarea>/);
});

test('the states in the folded line, the ones put aside and those without a question', () => {
  const stand = (records) => answerStandHtml(entryOf(records));
  assert.equal(stand([]).said, '');
  assert.match(stand([]).side, /Waits for you/);
  assert.match(stand([rec({ kind: 'unknown' })]).side, /Waits for you.*<small>You didn’t know on 20 Mar 2026<\/small>/);
  assert.equal(stand([rec()]).said, 'You answered: “The owner.”');
  assert.match(stand([rec()]).side, /Not sent yet.*For the project’s file/);
  assert.match(stand([rec({ keep: 'here' })]).side, /Stays on this computer/);
  const aside = asideHtml(answersOf(model(TWO), [rec({ kind: 'aside', compared: '2026-03-10' })]).entries);
  assert.match(aside, /^<details class="bq-aside"[^>]*><summary>Put aside until the next comparison <span class="count">1<\/span><\/summary>[\s\S]*Who may join\?[\s\S]*data-bq="back" data-bq-n="1"[^>]*>Put back</);
  assert.equal(asideHtml(answersOf(model(TWO), []).entries), '');
  const stray = strayAnswersHtml([rec()]);
  assert.match(stray, /<summary>Answers without a question <span class="count">1<\/span>[\s\S]*not sent[\s\S]*Who may join\?[\s\S]*You answered on 20 Mar 2026: “The owner\.”/);
  assert.equal(strayAnswersHtml([]), '');
});

test('an answer and a question come out as plain text everywhere', () => {
  const evil = '<img src=x onerror=alert(1)> **b** [l](https://example.test/evil) "q"';
  const text = file([ITEM('A1'), q(evil)]);
  const records = [rec({ question: evil, words: evil })];
  const state = answersOf(model(text), records);
  const all = [form(state.entries[0]), answerStandHtml(state.entries[0]).said, form(state.entries[0], { draft: { words: evil, keep: 'file' }, error: evil, name: evil }),
    asideHtml(answersOf(model(text), [rec({ question: evil, kind: 'aside', compared: '2026-03-10' })]).entries), strayAnswersHtml(records)].join('');
  assert.doesNotMatch(all, /<img|href="https:\/\/example\.test\/evil|<\/textarea><img/);
  assert.match(all, /&lt;img src=x onerror=alert\(1\)&gt; \*\*b\*\* \[l\]\(https:\/\/example\.test\/evil\)/);
});

test('only the board’s server may use the answers, and no other code names their folder', async () => {
  const root = new URL('..', import.meta.url);
  const code = ['server.mjs', 'team.mjs', ...await Promise.all(['src', 'public'].map(async (d) => (await readdir(new URL(`${d}/`, root))).filter((n) => /\.m?js$/.test(n)).map((n) => `${d}/${n}`))).then((x) => x.flat())];
  const using = [];
  for (const name of code) {
    if (name === 'src/baseline-answers.mjs') continue;
    const text = await readFile(new URL(name, root), 'utf8');
    if (/from '[^']*baseline-answers\.mjs'|import\([^)]*baseline-answers\.mjs/.test(text)) using.push(name);
    // A path with the folder in it, or its name as one part of a path: the route and the names on the page are something else.
    if (!['src/store.mjs', 'src/setup-points.mjs'].includes(name)) assert.doesNotMatch(text, /baseline-answers\/|join\([^)]*['"`]baseline-answers['"`]|\/baseline-answers['"`]/, name);
  }
  assert.deepEqual(using.filter((n) => n !== 'server.mjs'), []);
});

test('what may leave holds the words of an answer for the file, and of any other only its day', () => {
  const m = model(file([ITEM('A1'), q('Who may join?'), ITEM('A2'), q('Who may stay?')]));
  const two = (one, other) => linesToSend(m, [rec({ n: 1, ...one }), rec({ n: 2, code: 'A2', question: 'Who may stay?', ...other })]);
  const [forFile, here] = two({ words: 'Quibblefish “one” #1.' }, { keep: 'here', words: 'Zanzibar.' });
  assert.deepEqual(Object.keys(forFile), ['baseline', 'edition', 'code', 'question', 'line', 'under']);
  assert.equal(forFile.under, null);
  assert.equal(forFile.line, '<!-- Answered by the user, 2026-03-20: “Quibblefish “one” #1.” -->');
  assert.equal(here.line, '<!-- Answered by the user, 2026-03-20. The answer is not in this file. -->');
  assert.doesNotMatch(JSON.stringify(here), /Zanzibar/);
  // Two that stay, with other words and lengths, give the same line.
  assert.equal(two({ keep: 'here', words: 'A' }, {})[0].line, two({ keep: 'here', words: 'Zanzibar '.repeat(50) }, {})[0].line);
  // Missing, misspelled, a number: all stay here. So do words a save would not take, written in the file by hand.
  for (const more of [{ keep: undefined }, { keep: 'File' }, { keep: 'files' }, { keep: 1 }, { words: 'Zanzibar --> x' }, { words: `Zanzibar ghp_${'a1b2'.repeat(6)}` }]) {
    assert.equal(two(more, {})[0].line, here.line, JSON.stringify(more));
  }
  // What the board reads back is what was sent.
  const back = model(file([ITEM('A1'), q('Who may join?'), forFile.line])).lists[0].items[0].answer;
  assert.deepEqual([back.day, back.words], ['2026-03-20', 'Quibblefish “one” #1.']);
});

const LONG = `Quotes “here”, "there", a #1, \`backticks\`, é and ${'long '.repeat(300)}end.`;
const send = async (b, over = {}) => {
  const asked = [];
  const saved = [];
  const m = model(b.gh.text);
  const done = sendClick({
    root: b.root, project, securityRole: b.gh.securityRole,
    load: async () => ({ data: { isPrivate: true, prs: over.prs ?? [], baselines: { text: b.gh.text, version: b.gh.version } } }),
    askPrivate: async () => { asked.push('private'); if (over.fails) throw new Error('no answer'); return 'isPrivate' in over ? over.isPrivate : true; },
    list: async () => over.requests ?? [],
    create: async () => { asked.push('issue'); return over.issue ?? { number: 7 }; },
    save: async (request) => saved.push(request),
    body: { version: 'b1', lines: linesToSend(m, await b.kept()), ...over.body },
  });
  const said = await done.then((r) => r.message, (e) => { assert.ok(e instanceof Refused, e.message); return e.message; });
  return { said, asked, saved };
};
const answeredBoth = async () => {
  const b = await board();
  await b.click({ words: LONG.slice(0, MAX_REQUEST) });
  await b.click({ code: 'A2', keep: 'here', words: 'Zanzibar.' });
  return b;
};

test('what is saved in the request is what was shown, sign for sign', async () => {
  const b = await answeredBoth();
  const shown = linesToSend(model(b.gh.text), await b.kept());
  const { saved, asked } = await send(b);
  assert.deepEqual(saved[0].lines, shown);
  assert.deepEqual(asked, ['private', 'issue']);
  assert.deepEqual([saved[0].kind, saved[0].issue, saved[0].status, saved[0].title], ['baseline-answers', 7, 'new', 'A1, A2']);
  assert.doesNotMatch(JSON.stringify(saved), /Zanzibar/);
});

test('another version, a changed line, an answer changed elsewhere or an earlier request refuse, and ask GitHub nothing', async () => {
  const b = await answeredBoth();
  const shown = linesToSend(model(b.gh.text), await b.kept());
  const cases = [
    { body: { version: 'b0' } },
    { body: { lines: [{ ...shown[0], line: `${shown[0].line} ` }, shown[1]] } },
    { body: { lines: shown.slice(0, 1) } },
    { requests: [{ n: 1, kind: 'baseline-answers', status: 'taken', lines: [] }] },
  ];
  for (const over of cases) {
    const { said, asked, saved } = await send(b, over);
    assert.match(said, /^Nothing was sent: /, JSON.stringify(over).slice(0, 80));
    assert.deepEqual([asked, saved], [[], []]);
  }
  // Changed in another window after it was shown.
  await b.click({ words: 'Other words.' });
  assert.match((await send(b, { body: { lines: shown } })).said, /changed since you saw them/);
});

test('only a clear yes sends; a clear "public" alone sets every answer to stay here', async () => {
  for (const over of [{ isPrivate: undefined }, { isPrivate: null }, { fails: true }]) {
    const b = await answeredBoth();
    const { said, asked, saved } = await send(b, over);
    assert.match(said, /did not say whether the repository is private/);
    assert.deepEqual([asked, saved], [['private'], []]);
    assert.deepEqual((await b.kept()).map((r) => r.keep), ['file', 'here']);
  }
  const b = await answeredBoth();
  const { said, asked, saved } = await send(b, { isPrivate: false });
  assert.match(said, /^Nothing was sent: the repository of Shop is public now/);
  assert.deepEqual([asked, saved], [['private'], []]);
  assert.deepEqual((await b.kept()).map((r) => r.keep), ['here', 'here']);
});

test('what was sent is on its way until the file holds it, and comes back when its pull request is closed', async () => {
  const b = await answeredBoth();
  const { saved: [request] } = await send(b);
  const records = await b.kept();
  const at = (r, prs, version = 'b1') => answersOf(model(b.gh.text), records, linesOut([r], prs, version)).entries.map((e) => e.state);
  const pr = (state) => [{ number: 9, state }];
  for (const r of [request, { ...request, status: 'taken' }, { ...request, status: 'pr', pr: 9 }]) assert.deepEqual(at(r, pr('OPEN')), ['sent', 'sent']);
  assert.deepEqual(at({ ...request, status: 'pr', pr: 9 }, pr('CLOSED')), ['answered', 'answered']);
  assert.deepEqual(at({ ...request, status: 'dropped' }, []), ['answered', 'answered']);
  // Merged, and the file was not read again yet.
  assert.deepEqual(at({ ...request, status: 'pr', pr: 9 }, pr('MERGED')), ['sent', 'sent']);
  assert.deepEqual(at({ ...request, status: 'pr', pr: 9 }, pr('MERGED'), 'b2'), ['answered', 'answered']);
  const merged = model(withAnswers(b.gh.text, request.lines).text);
  assert.deepEqual(answersOf(merged, records).entries, []);
});

test('"Put in the file" at an answer that stayed makes it one to send, and sends nothing', async () => {
  const b = await board();
  await b.click({ keep: 'here', words: 'Zanzibar.' });
  b.gh.text = withAnswers(b.gh.text, linesToSend(model(b.gh.text), await b.kept())).text;
  await b.click({ action: 'put' });
  assert.deepEqual(linesToSend(model(b.gh.text), await b.kept()).map((l) => l.line), ['<!-- Answered by the user, 2026-03-20: “Zanzibar.” -->']);
});

test('"Put in the file" is refused for an answer the file holds, and for words the file may not take', async () => {
  const held = await board();
  await held.click({});
  held.gh.text = withAnswers(held.gh.text, linesToSend(model(held.gh.text), await held.kept())).text;
  await assert.rejects(held.click({ action: 'put' }), /Read the page again/);
  assert.equal((await held.kept()).length, 1);
  const b = await board();
  await b.click({ keep: 'here', words: `Zanzibar ghp_${'a1b2'.repeat(6)}` });
  b.gh.text = withAnswers(b.gh.text, linesToSend(model(b.gh.text), await b.kept())).text;
  await assert.rejects(b.click({ action: 'put' }), /looks like a key or a password/);
  assert.deepEqual((await b.kept()).map((r) => r.keep), ['here']);
});

test('no sending without the specialist, twice at once, or without the number of the issue', async () => {
  const b = await answeredBoth();
  b.gh.securityRole = false;
  assert.match((await send(b)).said, /the security specialist is not on/);
  b.gh.securityRole = true;
  const both = await Promise.all([send(b), send(b)]);
  assert.deepEqual(both.map((x) => x.saved.length).sort(), [0, 1]);
  assert.ok(both.some((x) => /your other click is still being handled/.test(x.said)));
  const { said, saved } = await send(b, { issue: {} });
  assert.match(said, /did not say its number, so nothing was saved here/);
  assert.deepEqual(saved, []);
});

test('the page says how many answers are on their way, and the item knows which were sent from here', async () => {
  const b = await answeredBoth();
  const { saved: [request] } = await send(b);
  assert.equal(requestsOnPage([request], [])[0].count, 2);
  const held = model(withAnswers(b.gh.text, request.lines).text);
  const here = () => held.lists[0].items.find((x) => x.code === 'A2').bq;
  const answers = answersOf(held, []);
  markKept(answers, { model: held, version: 'b2' });
  assert.equal(here().sentFromHere, false);
  markKept(answers, { model: held, version: 'b2', sentBefore: request.lines.map(keyOf) });
  assert.equal(here().sentFromHere, true);
});

test('a request with answers starts the security specialist only, and only while it is open', async () => {
  const settings = JSON.parse(await readFile(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const go = (role, status) => () => startInstructions({ role, project: { id: 'shop', name: 'Shop', roles: ['security'] }, target: {}, settings, boardDir: '/board', request: { n: 1, kind: 'baseline-answers', status, path: 'docs/security-baselines.md', lines: [], title: 'A1' } });
  assert.throws(go('architect', 'new'), /goes to the security specialist/);
  assert.throws(go('security', 'done'), /nobody starts on it/);
});

test('under "Answer again" only an answer can be saved', async () => {
  const b = await board(file([ITEM('A1'), q('Who may join?'), a('2026-03-01')]));
  for (const action of ['unknown', 'aside']) await assert.rejects(b.click({ action }), /does not wait for you/);
  assert.deepEqual(await b.kept(), []);
  await b.click({ words: 'Again.' });
  assert.equal((await b.kept()).length, 1);
});

test('a refused click is said when no question is left to show it at', () => {
  const doc = { text: file([ITEM('A1'), q('Who may join?'), a('2026-03-01')]), version: 'b1' };
  const b = baselinesOf({ securityRole: true, privateRepo: true, baselines: doc, baselineAnswers: [], releases: null, requests: [] }, []);
  assert.equal(baselineQuestionsHtml(b, { bq: {} }, 'Shop'), '');
  assert.match(baselineQuestionsHtml(b, { bq: { error: 'Nothing was saved: invented reason.' } }, 'Shop'), /role="alert">Nothing was saved: invented reason\./);
});

test('while earlier answers are on their way, Home asks for no "I’m done"', () => {
  const d = (requests) => ({ securityRole: true, privateRepo: true, baselines: { text: TWO, version: 'b1' }, baselineAnswers: [rec({})], requests });
  assert.equal(baselineUnsentOf(d([])), 1);
  assert.equal(baselineUnsentOf(d([{ kind: 'baseline-answers', state: 'pr' }])), 0);
  assert.equal(baselineUnsentOf(d([{ kind: 'baseline-answers', state: 'closed' }])), 1);
});

test('an answer given again on the day of the one in the file counts as yours, and is not also set apart', async () => {
  const b = await board(file([ITEM('A1'), q('Who may join?'), a('2026-03-20')]));
  await b.click({ words: 'Again.' });
  const { entries, stray } = answersOf(model(b.gh.text), await b.kept());
  assert.deepEqual([entries.map((e) => e.state), stray], [['answered'], []]);
});

test('an issue that can’t be made and a request that can’t be saved are said, and each leaves nothing half done', async () => {
  const b = await answeredBoth();
  const go = (create, save) => sendClick({
    root: b.root, project, securityRole: true, askPrivate: async () => true, list: async () => [], create, save,
    load: async () => ({ data: { isPrivate: true, baselines: { text: b.gh.text, version: 'b1' } } }),
    body: { version: 'b1', lines: linesToSend(model(b.gh.text), records) },
  });
  const records = await b.kept();
  await assert.rejects(go(async () => { throw new Error('GitHub said no.'); }, () => assert.fail('nothing to save')), /^Error: Nothing was sent: GitHub said no\./);
  await assert.rejects(go(async () => ({ number: 7 }), async () => { throw new Error('disk'); }), /issue #7 was made on GitHub, but the request could not be saved/);
});

test('while earlier answers are on their way, the line under the questions has no "I’m done"', () => {
  const state = answersOf(model(TWO), [rec({})]);
  assert.match(answeredLineHtml(state), /id="bq-done"/);
  assert.match(answeredLineHtml(state, { running: true }), /still on their way/);
  assert.doesNotMatch(answeredLineHtml(state, { running: true }), /bq-done/);
});

test('the lines land under their own questions, and nothing else in the file changes', () => {
  const head = (name) => [`## [${name}](https://example.test/x), edition 2025`, ITEM('A1'), q('Who may join?'), ''];
  const text = ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', ...head('One'), ...head('Two'), ''].join('\r\n').replace(/(Two\][^]*?join\?[^\r]*)/, `$1\r\n  ${a('2026-01-01', 'Old.')}`);
  const line = (baseline, words) => ({ baseline, edition: '2025', code: 'A1', question: 'Who may join?', line: `<!-- Answered by the user, 2026-03-20: “${words}” -->` });
  const lines = [line('One', 'First.'), { ...line('Two', 'Second.'), under: '<!-- Answered by the user, 2026-01-01: “Old.” -->' }];
  const done = withAnswers(text, lines);
  assert.deepEqual([done.written, done.gone], [['A1', 'A1'], []]);
  assert.match(done.text, /One\][^]*?join\?[^\r]*\r\n  <!-- Answered by the user, 2026-03-20: “First\.” -->\r\n[^]*Two\][^]*?join\?[^\r]*\r\n  <!-- Answered[^\r]*“Second\.” -->/);
  assert.ok(!done.text.includes('Old.'));
  const without = (s) => s.split('\r\n').filter((l) => !l.includes('Answered by'));
  assert.deepEqual(without(done.text), without(text));
  assert.deepEqual(withAnswers(done.text, lines), { text: done.text, written: [], gone: [], other: [] });
  // Another answer than at the click, also one changed by hand: named, and nothing written. A question that changed gets nothing.
  for (const changed of [done.text.replace('First.', 'Frist.'), text.replace('Old.', 'A colleague, later.')]) {
    const left = withAnswers(changed, lines);
    assert.deepEqual([left.other, left.written.length], [['A1'], changed.includes('Frist') ? 0 : 1]);
    assert.ok(left.text.includes(changed.includes('Frist') ? 'Frist.' : 'A colleague, later.'));
  }
  // A line that went away is written again.
  assert.deepEqual(withAnswers(done.text.replace(/\r\n  <!-- Answered by the user, 2026-03-20: “First\.” -->/, ''), lines).written, ['A1']);
  const other = withAnswers(text.replaceAll('Who may join?', 'Who may stay?'), lines);
  assert.deepEqual([other.gone, other.written], [['A1', 'A1'], []]);
  assert.equal(other.text, text.replaceAll('Who may join?', 'Who may stay?'));
});

test('the request, the issue and the start text are made of what `linesToSend` gives, and of no record', async () => {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  for (const name of ['src/requests.mjs', 'src/request-issue.mjs', 'src/team.mjs']) assert.doesNotMatch(await read(name), /readBaselineAnswers|baseline-answers\.mjs|answersOf\(model/, name);
  const sending = /export async function sendClick[^]*?\n}\n/.exec(await read('src/baseline-answers.mjs'))[0];
  assert.deepEqual(sending.match(/(?:const )?\blines = [^\n]+/g), ['const lines = linesToSend(model, records, out);']);
  // The records are read for the lines, and written when the repository is public. Nothing of them goes into the request.
  const request = /let request = \{[^\n]+/.exec(sending)[0];
  assert.doesNotMatch(request, /records|record\b|\.words|body/);
});

test('the sign that also ends a comment is refused', () => {
  assert.throws(() => cleanAnswer('Zanzibar --!> x', 'here'), /Take “--!>” out/);
});

test('a move changes the place only, and takes no words of the window', async () => {
  const b = await board();
  await b.click({ words: 'Newer words.' });
  await b.click({ action: 'move', keep: 'here', words: 'Old words.' });
  assert.deepEqual((await b.kept()).map((r) => [r.words, r.keep]), [['Newer words.', 'here']]);
  await b.click({ action: 'move', keep: 'file', words: 'Old words.' });
  assert.deepEqual((await b.kept()).map((r) => [r.words, r.keep]), [['Newer words.', 'file']]);
  await assert.rejects(b.click({ action: 'move', code: 'A2' }), /can’t be moved/);
  await b.click({ keep: 'here', words: `ghp_${'a1b2'.repeat(6)}` });
  await assert.rejects(b.click({ action: 'move', keep: 'file' }), /looks like a key or a password/);
});

test('a public repository sets to stay here what was not sent, and leaves what was sent', async () => {
  const b = await answeredBoth();
  await b.click({ code: 'A2', keep: 'file', words: 'Sent before.' });
  // A2 is in the file now: it was sent.
  b.gh.text = withAnswers(b.gh.text, linesToSend(model(b.gh.text), await b.kept()).filter((l) => l.code === 'A2')).text;
  await assert.rejects(sendClick({
    root: b.root, project, securityRole: true, list: async () => [], create: () => assert.fail('no issue'), save: () => assert.fail('nothing to save'),
    load: async () => ({ data: { isPrivate: true, baselines: { text: b.gh.text, version: 'b1' } } }),
    askPrivate: async () => false,
    body: { version: 'b1', lines: linesToSend(model(b.gh.text), await b.kept()) },
  }), /is public now/);
  assert.deepEqual((await b.kept()).map((r) => [r.code, r.keep]).sort(), [['A1', 'here'], ['A2', 'file']]);
});

test('while answers are being sent none is changed or moved, and afterwards they are again', async () => {
  const b = await answeredBoth();
  const refused = [];
  await sendClick({
    root: b.root, project, securityRole: true, list: async () => [], create: async () => ({ number: 7 }), save: async () => {},
    load: async () => ({ data: { isPrivate: true, baselines: { text: b.gh.text, version: 'b1' } } }),
    askPrivate: async () => {
      for (const more of [{ words: 'Other.' }, { action: 'move', keep: 'here' }]) refused.push(await b.click(more).catch((e) => e.message));
      return true;
    },
    body: { version: 'b1', lines: linesToSend(model(b.gh.text), await b.kept()) },
  });
  assert.equal(refused.length, 2);
  for (const said of refused) assert.match(said, /^Nothing was saved: your answers are being sent/);
  await b.click({ words: 'Other.' });
});

test('each line carries the answer the file has under its question, so the command may replace that one', async () => {
  const b = await board(file([ITEM('A1'), q('Who may join?'), a('2026-01-01')]));
  await b.click({ words: 'Again.' });
  const lines = linesToSend(model(b.gh.text), await b.kept());
  assert.deepEqual(lines.map((l) => l.under), [a('2026-01-01').trim()]);
  assert.deepEqual(withAnswers(b.gh.text, lines).written, ['A1']);
});

test('a reading that failed refuses "Send" with its reason', async () => {
  const b = await answeredBoth();
  await assert.rejects(sendClick({ root: b.root, project, securityRole: true, load: async () => ({ error: 'GitHub gave no answer.' }), body: {} }), /^Error: Nothing was sent: GitHub gave no answer\./);
});

test('an answer somebody else gave with an earlier day, with words or without, is not replaced by yours', () => {
  for (const words of ['A colleague.', null]) {
    const text = file([ITEM('A1'), q('Who may join?'), a('2026-03-18', words)]);
    assert.deepEqual(linesToSend(model(text), [rec()]), [], String(words));
    assert.deepEqual(answersOf(model(text), [rec()]).stray.map((r) => r.words), ['The owner.']);
  }
});

test('with the same code and question in two editions the command writes under the right one', () => {
  const head = (edition, ...more) => [`## [One](https://example.test/x), edition ${edition}`, ...more, ITEM('A1'), q('Who may join?'), ''];
  const text = ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', ...head('2021'), ...head('2025', 'Replaces: edition 2021.', 'Not compared yet.'), ''].join('\n');
  const line = '<!-- Answered by the user, 2026-03-20: “Second.” -->';
  const { written, gone, text: after } = withAnswers(text, [{ baseline: 'One', edition: '2025', code: 'A1', question: 'Who may join?', line, under: null }]);
  assert.deepEqual([written, gone], [['A1'], []]);
  assert.ok(after.indexOf(line) > after.indexOf('edition 2025'), after);
});
