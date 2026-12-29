// Answering an open question on the Specs tab (docs/map.md). Everything here is invented.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { parseMap } from '../public/map.js';
import { questions } from '../public/brief.js';
import { answerSaysHtml } from '../public/request.js';
import { questionsHtml } from '../public/questions.js';
import { specsHtml } from '../public/specs.js';
import { requestArgs } from '../src/github.mjs';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { askAbout, readRequests, Refused, requestFrom, requestInstructions, requestsOnPage, waitingRequests } from '../src/requests.mjs';
import { startInstructions } from '../src/team.mjs';
import { demoProject } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

const here = new URL('..', import.meta.url).pathname;
const BASE = ['# Parts', '## Shop', '- place: middle', '# Decisions', '- 0001 Shop: Does it keep files? Yes.'];
const mapOf = (...open) => [...BASE, '# Open questions', ...open].join('\n');
const TEXT = mapOf(
  '- Shop: How long may a customer send something back? [gap]',
  '  - Advies: 30 days.',
  '  - 14 days, what the law asks.',
  '    - It is the minimum.',
  '- Shop: Who pays for the shipping back?',
  '  - Recommendation: The shop.',
  '  - The customer.',
  '- Shop: Which colour is the button?',
  '  - Blue.',
  '  - Green.',
  '- Shop: Is it free on Sundays? [0001]',
);
const MAP = { text: TEXT, url: 'https://example.test/map', version: 'm1' };
const NOW = new Date('2026-12-26T10:00:00.000Z');
const read = parseMap(TEXT);
const item = (i) => read.questions[i].item;
const click = (over = {}) => ({ kind: 'answer', tab: 'specs', question: item(0), choice: '14 days, what the law asks.', ...over });
const ask = (body = {}, over = {}) => requestFrom({ map: MAP, body: click(body), now: NOW, ...over });
const pull = (number, state) => ({ number, state, url: `https://example.test/pull/${number}` });

test('parseMap gives a question its options and the advice, with Advies: or Recommendation:, without advice, and for a [gap]', () => {
  assert.deepEqual(read.problems, []);
  const [gap, rec, plain, none] = read.questions;
  assert.deepEqual([gap.ref, gap.text, gap.item], ['gap', 'How long may a customer send something back?', 'Shop: How long may a customer send something back? [gap]']);
  assert.deepEqual(gap.options, [{ text: '30 days.', detail: '', advised: true }, { text: '14 days, what the law asks.', detail: 'It is the minimum.', advised: false }]);
  assert.deepEqual(rec.options.map((o) => [o.text, o.advised]), [['The shop.', true], ['The customer.', false]]);
  assert.deepEqual(plain.options.map((o) => [o.text, o.advised]), [['Blue.', false], ['Green.', false]]);
  assert.deepEqual([none.ref, none.options, none.parts], ['0001', [], ['shop']]);
  // The same block read by AB-13 gives the same options.
  assert.deepEqual(questions(TEXT.split('\n').slice(6, 10).join('\n'))[0].options, gap.options);
});

test('a map without options reads exactly as before, and an option before any question is a mistake', () => {
  const plain = parseMap(mapOf('- Shop: What now? [gap]', '- Shop: And then? [0001]'));
  assert.deepEqual(plain.problems, []);
  assert.deepEqual(plain.questions.map((q) => [q.parts, q.text, q.ref, q.options]), [[['shop'], 'What now?', 'gap', []], [['shop'], 'And then?', '0001', []]]);
  assert.match(parseMap(mapOf('  - Orphan.', '- Shop: Q? [gap]')).problems[0].text, /An open question looks like/);
  // A mistake in the question line is still reported with its line, also with options under it.
  const bad = parseMap(mapOf('- no part here', '  - one', '- Nowhere: Q? [gap]'));
  assert.deepEqual(bad.problems.map((p) => p.line), [7, 9]);
  assert.match(bad.problems[1].text, /no part called "Nowhere"/);
  assert.equal(parseMap(mapOf('- Shop: Q? [0099]', '  - A.')).problems.length, 1);
});

test('node team.mjs map finds nothing in a map with options, and finds a mistake under them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-map-'));
  try {
    for (const n of ['team.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(dir, n), { recursive: true });
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await writeFile(join(dir, 'map.md'), TEXT);
    // A gh that writes down every call and fails it: checking a map reads a file and never asks GitHub anything.
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(dir, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(dir, 'bin', 'gh'), 0o755);
    const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const check = () => spawnSync('node', ['team.mjs', 'map', 'demo', join(dir, 'map.md')], { cwd: dir, encoding: 'utf8', env });
    const run = check();
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /The map is right: 1 parts, 1 decisions, 4 open questions\./);
    await writeFile(join(dir, 'map.md'), mapOf('- Nowhere: Q? [gap]', '  - Option.'));
    assert.match(check().stderr, /Line 7: There is no part called "Nowhere"/);
    assert.equal(await readFile(join(dir, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    await removeTempDir(dir);
  }
});

test('a click on an option or a own answer becomes a request that keeps the question, the choice, whether it was advised, and the words', () => {
  assert.deepEqual(ask(), { n: 1, kind: 'answer', tab: 'specs', path: 'docs/map.md', version: 'm1', question: item(0), title: 'How long may a customer send something back?', choice: '14 days, what the law asks.', advised: false, own: '', text: '14 days, what the law asks.', at: NOW.toISOString(), issue: null, pr: null, status: 'new' });
  assert.equal(ask({ choice: '30 days.' }).advised, true);
  const own = ask({ choice: undefined, own: '  Sixty days.  ' });
  assert.deepEqual([own.choice, own.advised, own.own, own.text], [null, false, 'Sixty days.', 'Sixty days.']);
  // A question with no options takes an answer of your own, a [0001] question too.
  assert.equal(ask({ question: item(3), choice: undefined, own: 'Yes.' }).own, 'Yes.');
  assert.equal(ask({}, { requests: [{ n: 4, kind: 'answer', question: item(0), status: 'dropped' }] }).n, 5);
});

test('a click that is wrong is refused with a reason: gone, no option, nothing, too long, both, no map, a second answer', () => {
  const refused = (body, re, over) => assert.throws(() => ask(body, over), re);
  refused({ question: 'Shop: Something else? [gap]' }, /not under Open questions any more/);
  refused({ question: undefined }, /not under Open questions any more/);
  refused({ question: item(0).replace('?', '??') }, /not under Open questions any more/);
  refused({ choice: 'Never.' }, /not one of the options/);
  refused({ choice: 7 }, /not one of the options/);
  refused({ choice: undefined }, /Choose an option, or write your own answer first/);
  refused({ choice: undefined, own: '   ' }, /Choose an option, or write your own answer first/);
  refused({ choice: undefined, own: 'x'.repeat(2001) }, /longer than 2000/);
  refused({ own: 'Or this.' }, /not both/);
  refused({ tab: 'adr' }, /only an open question on the Specs tab|Only an open question on the Specs tab/);
  refused({}, /no docs\/map\.md in its repository/, { map: null });
  assert.equal(ask({ choice: undefined, own: 'x'.repeat(2000) }).own.length, 2000);
  // The question is read from the map as GitHub has it now: an answer to one that is already answered (gone) has nowhere to go.
  refused({}, /not under Open questions any more/, { map: { text: mapOf('- Shop: Other? [gap]'), version: 'm2' } });
  const twice = (r, prs = []) => () => ask({}, { requests: [r], prs });
  const running = { n: 1, kind: 'answer', tab: 'specs', question: item(0), status: 'new' };
  assert.throws(twice(running), /already has an answer/);
  assert.throws(twice({ ...running, status: 'taken' }), /already has an answer/);
  assert.throws(twice({ ...running, status: 'pr', pr: 5 }, [pull(5, 'OPEN')]), /already has an answer/);
  assert.equal(twice({ ...running, status: 'pr', pr: 5 }, [pull(5, 'CLOSED')])().n, 2);
  assert.equal(twice({ ...running, status: 'pr', pr: 5 }, [pull(5, 'MERGED')])().n, 2);
  // Another question is free.
  assert.equal(ask({ question: item(1), choice: 'The shop.' }, { requests: [running] }).n, 2);
});

function stand(isPrivate, over = {}) {
  const calls = [];
  const kept = [];
  return {
    calls,
    kept,
    ask: (body = click()) => askAbout({
      project: { id: 'demo', repo: 'example/demo' },
      body,
      load: async () => (calls.push('read'), { data: { docs: [], map: MAP, prs: [], isPrivate }, error: null }),
      list: async () => kept,
      save: async (r) => (calls.push('save'), kept.push(r)),
      create: async (r) => (calls.push(`issue:${r.kind}`), { number: 77 }),
      ...over,
    }),
  };
}

test('a private repository: an answer is also an issue, made after the checks; a public one: nothing goes to GitHub', async () => {
  const s = stand(true);
  assert.match((await s.ask()).message, /Issue #77 is made in the project’s private repository/);
  assert.deepEqual(s.calls, ['read', 'issue:answer', 'save']);
  assert.deepEqual(s.kept.map((r) => [r.n, r.issue, r.kind, r.choice]), [[1, 77, 'answer', '14 days, what the law asks.']]);
  await assert.rejects(s.ask(), (e) => e instanceof Refused && /already has an answer/.test(e.message));
  const bad = stand(true);
  await assert.rejects(bad.ask(click({ choice: 'Never.' })), Refused);
  assert.deepEqual(bad.calls, ['read']);
  for (const isPrivate of [false, undefined, null, 'true', 1]) {
    const p = stand(isPrivate, { create: async () => assert.fail('an issue was made') });
    assert.equal((await p.ask({ ...click(), isPrivate: true, issue: 9 })).message, 'Asked for. The lead hears it.');
    assert.deepEqual([p.calls, p.kept.map((r) => r.issue)], [['read', 'save'], [null]], String(isPrivate));
  }
});

test('the issue for an answer has a title and a body that read right, and holds only what the user chose or wrote, and a link to the map', () => {
  const chosen = ask({ choice: '30 days.' });
  assert.equal(requestTitle(chosen), 'Board request: Answer · How long may a customer send something back?');
  const body = requestBody({ repo: 'example/demo', request: chosen });
  assert.match(body, /answer an open question on the Specs tab/);
  assert.match(body, /Question: How long may a customer send something back\?/);
  assert.match(body, /They chose: 30 days\. \(the option the team advised\)/);
  assert.match(body, /\[`docs\/map\.md`\]\(https:\/\/github\.com\/example\/demo\/blob\/HEAD\/docs\/map\.md\)/);
  const own = requestBody({ repo: 'example/demo', request: ask({ choice: undefined, own: 'Sixty days.' }) });
  assert.match(own, /Their own answer:\n\nSixty days\./);
  assert.doesNotMatch(own, /They chose|undefined|null/);
  assert.doesNotMatch(requestBody({ repo: 'example/demo', request: ask({ choice: 'The customer.', question: item(1) }) }), /advised/);
  const args = requestArgs({ repo: 'example/demo', isPrivate: true, request: chosen });
  assert.equal(args.issue[args.issue.indexOf('--title') + 1], 'Board request: Answer · How long may a customer send something back?');
  assert.throws(() => requestArgs({ repo: 'example/demo', isPrivate: false, request: chosen }), /not private/);
  const all = JSON.stringify(args);
  for (const leak of [process.env.HOME, process.env.USER, here, 'config.json', 'data/']) assert.ok(!leak || !all.includes(leak), leak);
});

const ui = (over = {}) => ({
  ic: () => '', href: (r) => `#/${r.view}`, say: (t) => t, folds: {}, ago: () => '1 min ago', requests: [], privateRepo: false, req: null,
  answer: (given) => ({ to: 'x', scope: 'specs-', kind: 'answer', tab: 'specs', given, ago: () => '1 min ago', text: () => '', error: () => '', busy: false, saysHtml: answerSaysHtml }),
  ...over,
});
const page = (over, text = TEXT) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], map: { text, base: null } }, { project: 'x', view: 'specs' }, null, ui(over));
const sent = (over = {}) => ({ n: 1, kind: 'answer', tab: 'specs', question: item(0), choice: '30 days.', advised: true, own: '', at: 'a', state: 'new', issue: null, pr: null, ...over });

test('Still open draws every open question with its options as buttons, the advice in words, and a field; a [gap] too; a proposal gets nothing', () => {
  const html = page(undefined, `${TEXT}\n# Proposed\n- 0009 Shop: Maybe? Perhaps.`);
  const open = html.slice(html.indexOf('Still open'));
  // Three questions with options, one without; each has the field and Send.
  assert.equal((open.match(/data-answer-choice=/g) ?? []).length, 6);
  assert.equal((open.match(/data-answer-send/g) ?? []).length, 4);
  assert.equal((open.match(/Your own answer<\/label>/g) ?? []).length, 4);
  assert.match(open, /Not written down yet<\/strong>[\s\S]*How long may a customer send something back\?[\s\S]*data-answer-choice="30 days\."[\s\S]*The lead’s advice<\/span>/);
  assert.match(open, /data-answer-choice="30 days\."[^>]*>30 days\.<\/button> <span class="tag advice-tag">The lead’s advice/);
  assert.match(open, /class="advised pick"/);
  assert.match(open, /<small class="detail">It is the minimum\.<\/small>/);
  // What the click sends: the question as written, and that it is an answer on the Specs tab.
  assert.match(open, /data-q="Shop: How long may a customer send something back\? \[gap\]" data-to="x" data-key="[a-z0-9]+" data-scope="specs-" data-kind="answer" data-tab="specs"/);
  // The hint under the field, for a public and a private repository.
  assert.match(open, /<p class="hint">This stays on this computer\. The lead hears it\. The team puts your answer in its own words in the map\.<\/p>/);
  assert.match(page({ privateRepo: true }), /<p class="hint">Your choice or your own words become an issue in this project’s private repository on GitHub\. Write no names\.<\/p>/);
  // The part and the reference stay under the question.
  assert.match(open, /Shop · Decision 1/);
  // A proposal has no buttons.
  assert.match(open, /Proposed, not accepted yet[\s\S]*Maybe\?/);
  assert.doesNotMatch(open.slice(open.indexOf('Proposed, not accepted yet'), open.indexOf('Not written down yet')), /data-answer/);
  // The options are not questions of the page: the list items of the options have no border from the list of questions.
  assert.doesNotMatch(open, /<ul class="m-asks"><li><div class="qa"[^>]*><p class="q large/);
});

test('after the click the question says what you chose and where it stands; your own words are text, never markup', () => {
  const at = (r) => page({ requests: [r] });
  const said = at(sent());
  assert.match(said, /id="specs-said-[a-z0-9]+" tabindex="-1"><strong>You chose “30 days\.”<\/strong>, 1 min ago\. Your answer is noted\. It goes along with the next pull request that changes the specs\. A lead that watches the board hears it now/);
  // That question has no buttons or field now, the others do.
  assert.equal((said.match(/data-answer-choice=/g) ?? []).length, 4);
  assert.match(at(sent({ state: 'taken' })), /1 min ago\. Your answer is noted\. It goes along with the next pull request that changes the specs\./);
  assert.match(at(sent({ state: 'pr', pr: { number: 12, url: null } })), /PR #12 waits for you\. The question moves to the decisions once you merge it\./);
  assert.match(at(sent({ issue: { number: 41, url: null } })), /Issue #41 holds it on GitHub\./);
  const own = at(sent({ choice: null, advised: false, own: '<b>Sixty</b> days' }));
  assert.match(own, /<strong>You answered<\/strong>: “&lt;b&gt;Sixty&lt;\/b&gt; days”, 1 min ago\./);
  assert.doesNotMatch(own, /<b>Sixty/);
  assert.match(at(sent({ state: 'closed', pr: { number: 3, url: 'https://example.test/pull/3' } })), /PR #3<\/a> was closed without merging, so nothing changed\.[\s\S]*data-answer-choice="30 days\."/);
  // A request that is merged is not on the page any more, and the question is not in the map: it is a decision.
  const merged = mapOf('- Shop: Other? [gap]');
  assert.doesNotMatch(page({ requests: [] }, merged.replace('# Open questions', '- 0002 Shop: How long may a customer send something back? 30 days.\n# Open questions')), /specs-said|data-answer-choice/);
  assert.equal(answerSaysHtml({ state: 'weird' }), '');
});

test('without what the buttons need, the options are only shown', () => {
  const html = specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], map: { text: TEXT, base: null } }, { project: 'x', view: 'specs' }, null, { ic: () => '', href: () => '#', say: (t) => t, folds: {} });
  assert.match(html, /30 days\./);
  assert.doesNotMatch(/<section class="m-open.*?<\/section>/s.exec(html)[0], /<button|<textarea|data-answer/);
});

test('a question of a brief looks as it did: the same markup, large when alone, and no kind or tab in it', () => {
  const items = questions('- Where does it run?\n  - Advies: Here.\n  - There.');
  const brief = (large) => questionsHtml(items, { inline: (t) => t, ...(large === undefined ? {} : { large }), answer: { to: 'p/briefs/b', scope: '', given: () => null, ago: () => 'now', text: () => '', error: () => '', busy: false } });
  assert.equal(brief(), brief(true));
  // The whole markup, not only its start: a change anywhere in a brief's question shows here. (Line breaks between tags are not markup.)
  const whole = (html) => html.replace(/>\s*\n\s*</g, '><');
  assert.equal(whole(brief()), [
    '<div class="qa" data-q="Where does it run?" data-to="p/briefs/b" data-key="1l5iv0c" data-scope="">',
    '<p class="q large">Where does it run?</p>',
    '<ul class="options"><li class="advised pick"><button type="button" class="opt quiet" data-answer-choice="Here.">Here.</button> <span class="tag advice-tag">The lead’s advice</span></li>',
    '<li class="pick"><button type="button" class="opt quiet" data-answer-choice="There.">There.</button></li></ul>',
    '<div class="own"><label for="own-1l5iv0c">Your own answer</label><textarea id="own-1l5iv0c" rows="2" maxlength="2000"></textarea>',
    '<button type="button" data-answer-send>Send</button></div></div>',
  ].join(''));
  assert.equal(whole(brief(false)), whole(brief()).replace('<p class="q large">', '<p class="q">'));
  assert.doesNotMatch(brief(), /data-kind|data-tab/);
  assert.doesNotMatch(brief(false), /class="q large"/);
});

test('the list for the page carries the question, the choice and the words, and the lead hears them', () => {
  const [r] = requestsOnPage([{ ...ask({ choice: '30 days.' }), issue: 41 }], [], 'example/demo');
  assert.deepEqual([r.kind, r.question, r.choice, r.advised, r.own, r.issue.number, r.decision], ['answer', item(0), '30 days.', true, '', 41, null]);
  const project = { id: 'demo', repo: 'example/demo', name: 'Demo', dir: '/demo' };
  const said = requestInstructions({ project, request: ask({ choice: '30 days.' }), boardDir: '/b' });
  assert.equal(said.kind, 'request');
  assert.match(said.message, /answered an open question in the specs[\s\S]*How long may a customer send something back\?/);
  assert.match(said.message, /They chose "30 days\." \(the option the team advised\)/);
  assert.match(requestInstructions({ project, request: ask({ choice: '14 days, what the law asks.' }), boardDir: '/b' }).message, /not the option the team advised/);
  assert.match(requestInstructions({ project, request: ask({ choice: undefined, own: 'Sixty days.' }), boardDir: '/b' }).message, /their own answer, in their words: Sixty days\./);
  assert.match(requestInstructions({ project, request: { ...ask(), issue: 41 }, boardDir: '/b' }).message, /Closes #41/);
  assert.equal(said.after, 'node team.mjs request-taken demo 1');
  assert.deepEqual(waitingRequests([ask()]), ['#1 Answer "How long may a customer send something back?" (open question in docs/map.md): not picked up yet']);
});

test('the architect takes the answer and writes it in the team’s own words; the designer does not', () => {
  const project = { id: 'demo', repo: 'example/demo', name: 'Demo', dir: '/demo' };
  const settings = JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const go = (role, r) => { const o = startInstructions({ role, project, settings, boardDir: '/b', target: {}, request: r }); return o.then?.message ?? o.prompt; };
  assert.throws(() => go('designer', ask()), /Specs tab goes to the architect/);
  const prompt = go('architect', ask({ choice: undefined, own: 'Sixty days.' }));
  for (const re of [/answer an open question in the specs/, /out of `# Open questions`/, /under `# Decisions` with the first free number/, /The question comes first, then the answer/, /the team's own words, not as the user typed it[\s\S]*Name no person and nothing of another project/, /Their own answer, in the user's words: "Sixty days\."/, /node team\.mjs map/, /must be gone from `# Open questions`/, /Never merge/, /everyone can read the pull request/]) assert.match(prompt, re);
  assert.doesNotMatch(prompt, /Closes #/);
  assert.match(go('architect', ask()), /They chose the option "14 days, what the law asks\."/);
  assert.match(go('architect', ask({ choice: '30 days.' })), /the one the team advised/);
  assert.match(go('architect', { ...ask(), issue: 41 }), /Closes #41/);
});

test('in the demo a merged answer takes the question out of Open questions and puts it under the decisions', () => {
  const d = demoProject();
  const before = parseMap(d.github().map.text);
  assert.deepEqual(before.problems, []);
  assert.equal(before.questions.length, 5);
  assert.deepEqual(before.questions[0].options.map((o) => o.advised), [true, false]);
  assert.equal(before.questions[1].ref, 'gap');
  const old = new Date(Date.now() - 60_000).toISOString();
  d.request({ n: 1, kind: 'answer', tab: 'specs', path: 'docs/map.md', question: before.questions[0].item, title: 'x', choice: '30 days.', advised: true, own: '', text: '30 days.', at: old, status: 'new' });
  d.request({ n: 2, kind: 'answer', tab: 'specs', path: 'docs/map.md', question: before.questions[1].item, title: 'y', choice: null, advised: false, own: 'A flag\non the order.', text: 'A flag on the order.', at: old, status: 'new' });
  const map = parseMap(d.github().map.text);
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.questions.map((q) => q.item), before.questions.slice(2).map((q) => q.item));
  assert.deepEqual(map.decisions.map((x) => x.id), ['0001', '0004', '0005', '0006']);
  assert.deepEqual([map.decisions[2].q, map.decisions[2].a], ['How long may a customer send something back?', '30 days.']);
  assert.match(map.decisions[3].a, /A flag on the order\.$/);
  assert.notEqual(d.github().map.version, demoProject().github().map.version);
});

test('the line after an answer links the pull request and the issue in every state that has a number', () => {
  const pr = { number: 3, url: 'https://example.test/pull/3' };
  const issue = { number: 5, url: 'https://example.test/issues/5' };
  const link = (url, words) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${words}</a>`;
  const ticket = { key: 'X-1', name: 'Invented', id: '1', number: 1 };
  const says = (over) => answerSaysHtml(sent(over), () => '#/x/board/1');
  for (const over of [{ state: 'new' }, { state: 'taken' }, { state: 'taken', ticket }, { state: 'pr', pr }, { state: 'closed' }]) {
    assert.ok(says({ ...over, issue }).endsWith(` ${link(issue.url, 'Issue #5')} holds it on GitHub.`), JSON.stringify(over));
    assert.doesNotMatch(says(over), /issues\/5|Issue #/, over.state);
  }
  assert.ok(says({ state: 'pr', pr }).startsWith(`${link(pr.url, 'PR #3')} waits for you. `));
  // No number, or no address: the words without a link.
  for (const over of [{ pr: { url: pr.url } }, { pr: { number: 3 } }, { pr: null }]) assert.doesNotMatch(says({ state: 'pr', ...over }), /<a /);
  for (const over of [{ url: issue.url }, { number: 5 }]) assert.doesNotMatch(says({ state: 'new', issue: over }), /<a /);
  // An address is text inside the link, never markup.
  const odd = 'https://example.test/"><b>x';
  const html = says({ state: 'pr', pr: { number: 3, url: odd }, issue: { number: 5, url: odd } });
  assert.doesNotMatch(html, /<b>/);
  assert.equal(html.match(/&quot;&gt;&lt;b&gt;x/g).length, 2);
});
