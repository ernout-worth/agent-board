import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import './no-github.mjs';
import { isWithdrawn, kindsOf, requestHtml, requestsOn, signalHtml } from '../public/request.js';
import { askAbout, markRequest, prPatch, Refused, readRequests, requestFrom, requestInstructions, requestState, requestsOnPage, takenPatch, waitingRequests, writeRequest } from '../src/requests.mjs';
import { runWatch } from './ports.mjs';
import { startInstructions, statusText } from '../src/team.mjs';
import { docsHtml } from '../public/docs.js';
import { removeTempDir } from './temp-dir.mjs';

const doc = (name, status, version = 'v1', dir = 'docs/adr/') => ({ name, path: `${dir}${name}`, version, title: name.replace('.md', ''), status, summary: null, text: `# ${name}`, url: `https://example.test/${name}` });
const DOCS = [
  { id: 'adr', name: 'ADR', docs: [doc('0001.md', 'Accepted'), doc('0002.md', 'Withdrawn'), doc('0003.md', 'Superseded by ADR-9'), doc('0004.md', null)] },
  { id: 'design', name: 'Design system', docs: [doc('buttons.md', null, 'v7', 'docs/design/'), doc('old.md', 'Deprecated', 'v8', 'docs/design/')] },
];
const NOW = new Date('2026-12-25T10:00:00.000Z');
const ask = (body, over = {}) => requestFrom({ docs: DOCS, body: { kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'Use the phone number too.', ...body }, now: NOW, ...over });
const saved = (over = {}) => ({ n: 1, kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', title: '0001', text: 'x', at: NOW.toISOString(), issue: null, pr: null, status: 'new', ...over });
const pull = (number, state) => ({ number, state, url: `https://example.test/pull/${number}` });

test('a click that is right becomes a request with the next free number', () => {
  assert.deepEqual(ask({}), { n: 1, kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', title: '0001', text: 'Use the phone number too.', at: NOW.toISOString(), issue: null, pr: null, status: 'new' });
  assert.equal(ask({ text: '  spaced  ' }).text, 'spaced');
  assert.equal(ask({}, { requests: [saved({ n: 4, path: 'docs/adr/0004.md', status: 'dropped' })] }).n, 5);
  assert.equal(ask({ kind: 'withdraw' }).kind, 'withdraw');
  const rule = ask({ kind: 'delete', tab: 'design', path: 'docs/design/buttons.md', version: 'v7', text: 'We use another system.' });
  assert.deepEqual([rule.kind, rule.tab, rule.title], ['delete', 'design', 'buttons']);
});

test('a click that is wrong is refused, with the reason in plain words', () => {
  const refused = (body, re, over) => assert.throws(() => ask(body, over), re);
  refused({ path: 'docs/adr/0099.md' }, /not there any more/);
  refused({ tab: 'design' }, /not there any more/);
  refused({ version: 'v0' }, /The document changed since you opened it\. Read it again\./);
  refused({ kind: 'withdraw', tab: 'design', path: 'docs/design/buttons.md', version: 'v7' }, /design rule can be changed or deleted, not withdrawn/);
  refused({ kind: 'delete' }, /An ADR is never deleted/);
  refused({ kind: 'burn' }, /not something you can ask for/);
  refused({ tab: 'security' }, /ADR or Design system tab, or a decision on the Specs tab/);
  refused({ kind: 'withdraw', path: 'docs/adr/0002.md' }, /already/);
  refused({ kind: 'withdraw', path: 'docs/adr/0003.md' }, /already/);
  refused({ kind: 'delete', tab: 'design', path: 'docs/design/old.md', version: 'v8' }, /only ask to change it/);
  assert.equal(ask({ tab: 'design', path: 'docs/design/old.md', version: 'v8' }).kind, 'change');
  refused({ text: '' }, /Say what should be different first/);
  refused({ text: '   ' }, /first/);
  refused({ kind: 'withdraw', text: '' }, /Give a reason first/);
  refused({ text: undefined }, /first/);
  refused({ text: 'x'.repeat(2001) }, /longer than 2000 characters/);
  assert.equal(ask({ text: 'x'.repeat(2000) }).text.length, 2000);
  // A withdrawn ADR can still be changed.
  assert.equal(ask({ path: 'docs/adr/0002.md' }).kind, 'change');
});

test('a document with a request that has not ended takes no second one, but a closed pull request does not hold it', () => {
  const twice = (r, prs = []) => () => ask({}, { requests: [r], prs });
  assert.throws(twice(saved()), /already has a request/);
  assert.throws(twice(saved({ status: 'taken' })), /already has a request/);
  assert.throws(twice(saved({ status: 'pr', pr: 5 }), [pull(5, 'OPEN')]), /already has a request/);
  // Not read yet counts as open.
  assert.throws(twice(saved({ status: 'pr', pr: 5 })), /already has a request/);
  assert.equal(twice(saved({ status: 'pr', pr: 5 }), [pull(5, 'CLOSED')])().n, 2);
  assert.equal(twice(saved({ status: 'pr', pr: 5 }), [pull(5, 'MERGED')])().n, 2);
  assert.equal(twice(saved({ status: 'dropped' }))().n, 2);
  // Another document is free.
  assert.equal(ask({ path: 'docs/adr/0004.md' }, { requests: [saved()] }).n, 2);
});

test('the state of a request follows the pull request GitHub shows', () => {
  const state = (over, prs) => requestState(saved(over), prs);
  assert.equal(state({}), 'new');
  assert.equal(state({ status: 'taken' }), 'taken');
  assert.equal(state({ status: 'pr', pr: 5 }, [pull(5, 'OPEN')]), 'pr');
  assert.equal(state({ status: 'pr', pr: 5 }, [pull(5, 'MERGED')]), 'merged');
  assert.equal(state({ status: 'pr', pr: 5 }, [pull(5, 'CLOSED')]), 'closed');
  assert.equal(state({ status: 'dropped' }), 'dropped');
  assert.equal(state({ status: 'pr', pr: 5 }, []), 'pr');
  // The page hears about what has not ended, and about a closed one; a merged or dropped one is not its business.
  const list = requestsOnPage([saved({ n: 1 }), saved({ n: 2, status: 'taken' }), saved({ n: 3, status: 'pr', pr: 5 }), saved({ n: 4, status: 'pr', pr: 6 }), saved({ n: 5, status: 'pr', pr: 7 }), saved({ n: 6, status: 'dropped' })], [pull(5, 'OPEN'), pull(6, 'MERGED'), pull(7, 'CLOSED')]);
  assert.deepEqual(list.map((r) => [r.n, r.state]), [[1, 'new'], [2, 'taken'], [3, 'pr'], [5, 'closed']]);
  assert.deepEqual(list[2].pr, { number: 5, url: 'https://example.test/pull/5' });
  assert.equal(list[0].pr, null);
});

test('an ADR that is withdrawn gets only Change; a design rule gets Change and Delete', () => {
  assert.deepEqual(kindsOf('adr', 'Accepted'), ['change', 'withdraw']);
  assert.deepEqual(kindsOf('adr', null), ['change', 'withdraw']);
  for (const s of ['Withdrawn', 'withdrawn', 'INGETROKKEN', 'Superseded by ADR-9', 'Vervangen', 'Deprecated']) assert.deepEqual(kindsOf('adr', s), ['change'], s);
  assert.equal(isWithdrawn('Accepted'), false);
  assert.deepEqual(kindsOf('design', null), ['change', 'delete']);
  assert.deepEqual(kindsOf('design', 'Deprecated'), ['change']);
  assert.deepEqual(kindsOf('security', null), []);
});

const ui = (over = {}) => ({ ago: () => '2 min ago', href: () => '#', ic: () => '', requests: [], ...over });
const tab = { id: 'adr', name: 'ADR', docs: DOCS[0].docs };
const open = (item, over) => docsHtml({ repo: 'example/demo' }, { project: 'demo' }, tab, item, '', ui(over));
const asked = (over = {}) => ({ n: 1, kind: 'withdraw', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'Not true any more.', at: NOW.toISOString(), state: 'new', pr: null, ...over });

test('the page shows the buttons, and under them what you asked and where it stands', () => {
  const plain = open('0001.md');
  assert.match(plain, /data-req="change"[^>]*>Change<[\s\S]+data-req="withdraw"[^>]*>Withdraw</);
  assert.doesNotMatch(plain, /disabled|req-said|<form/);
  assert.equal((open('0002.md').match(/data-req="/g) ?? []).length, 1);
  const line = (r) => open('0001.md', { requests: [r] });
  assert.match(line(asked()), /You asked to withdraw this<\/strong>, 2 min ago: “Not true any more\.”\. A lead that watches the board hears it now; otherwise at the next \/team\./);
  assert.match(line(asked({ state: 'taken' })), /The team is making a pull request for it\./);
  assert.match(line(asked({ state: 'pr', pr: { number: 12, url: 'https://example.test/pull/12' } })), /<a href="https:\/\/example\.test\/pull\/12"[^>]*>PR #12<\/a> waits for you\. The document changes once you merge it\./);
  // While a request runs, the buttons are off and the reason is in text.
  for (const state of ['new', 'taken', 'pr']) assert.match(line(asked({ state })), /data-req="change"[^>]*disabled[\s\S]+data-req="withdraw"[^>]*disabled[\s\S]+You can ask again once this request is done/);
  // A closed pull request: nothing changed, and the buttons are back.
  const closed = line(asked({ state: 'closed', pr: { number: 12, url: null } }));
  assert.match(closed, /PR #12 was closed without merging, so nothing changed\./);
  assert.doesNotMatch(closed, /disabled/);
  // Unless the document has changed since: then the notice is old news.
  assert.doesNotMatch(open('0001.md', { requests: [asked({ state: 'closed', version: 'v0', pr: { number: 12, url: null } })] }), /closed without merging/);
  assert.deepEqual(Object.keys(requestsOn([asked({ state: 'closed' })], tab.docs[0])).map((k) => !!requestsOn([asked({ state: 'closed' })], tab.docs[0])[k]), [false, true]);
});

test('your words are text, never markup', () => {
  const evil = '<img src=x onerror=alert(1)> & "quotes"';
  const html = signalHtml(asked({ text: evil }), () => 'now');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;quotes&quot;/);
  const form = open('0001.md', { req: { kind: 'change', path: 'docs/adr/0001.md', text: evil, error: '<b>bad</b>', busy: false } });
  assert.doesNotMatch(form, /<img|<b>/);
});

test('the form: the question per kind, one required field, Send and Cancel, and the words about this computer', () => {
  const form = (kind) => open('0001.md', { req: { kind, path: 'docs/adr/0001.md', text: 'half a sent', error: null, busy: false } });
  assert.match(form('change'), /<label for="req-text">What should be different\?<\/label>/);
  assert.match(form('withdraw'), /Why withdraw it\? The ADR stays readable, with the status withdrawn and your reason\./);
  const f = form('change');
  assert.match(f, /<textarea id="req-text" name="text" rows="4" maxlength="2000" required>half a sent<\/textarea>/);
  assert.match(f, /This stays on this computer\. The lead hears it\./);
  assert.ok(f.indexOf('data-req="withdraw"') < f.indexOf('req-text') && f.indexOf('req-text') < f.indexOf('type="submit"') && f.indexOf('type="submit"') < f.indexOf('data-req="cancel"'));
  assert.match(f, /data-version="v1"/);
  // Design rules: Delete, with its own question.
  const design = docsHtml({ repo: 'x' }, { project: 'demo' }, { id: 'design', name: 'Design system', docs: DOCS[1].docs }, 'buttons.md', '', ui({ req: { kind: 'delete', path: 'docs/design/buttons.md', text: '', error: null, busy: false } }));
  assert.match(design, />Delete<[\s\S]+Why delete it\? The whole document goes\. To take out one rule, choose Change\./);
  assert.doesNotMatch(design, />Withdraw</);
  // A draft for another document, or for a document that now has a request, does not show.
  assert.doesNotMatch(open('0004.md', { req: { kind: 'change', path: 'docs/adr/0001.md', text: '', error: null } }), /<form/);
  assert.doesNotMatch(open('0001.md', { requests: [asked()], req: { kind: 'change', path: 'docs/adr/0001.md', text: '', error: null } }), /<form/);
  // Tabs that are not ADR or Design system have no buttons.
  assert.doesNotMatch(requestHtml(doc('security.md'), 'security', ui()), /data-req/);
});

test('the list marks a document that has a request "Being changed", and nothing else changes', () => {
  const list = docsHtml({ repo: 'x' }, { project: 'demo' }, tab, null, '', ui({ requests: [asked(), asked({ n: 2, path: 'docs/adr/0004.md', state: 'closed' })] }));
  assert.equal((list.match(/Being changed/g) ?? []).length, 1);
  assert.match(list, /0001[\s\S]*Being changed[\s\S]*0002/);
  assert.match(list, /data-fold-id|docs-group/);
  assert.equal((docsHtml({ repo: 'x' }, { project: 'demo' }, tab, null, '', ui()).match(/Being changed/g) ?? []).length, 0);
});

test('requests are files, one per request, next free number, never replaced', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-requests-'));
  try {
    assert.deepEqual(await readRequests(root, 'demo'), []);
    const [a, b] = await Promise.all([writeRequest(root, 'demo', saved({ n: 1 })), writeRequest(root, 'demo', saved({ n: 1, text: 'second' }))]);
    assert.deepEqual([a.n, b.n].sort(), [1, 2]);
    assert.deepEqual(await readdir(join(root, 'data', 'demo', 'requests')), ['1.json', '2.json']);
    assert.equal((await readRequests(root, 'demo')).length, 2);
    assert.equal(await markRequest(root, 'demo', 2, { status: 'taken' }), true);
    assert.equal(await markRequest(root, 'demo', 9, { status: 'taken' }), false);
    assert.deepEqual((await readRequests(root, 'demo')).map((r) => r.status), ['new', 'taken']);
    assert.deepEqual((await readRequests(root, 'demo')).map((r) => r.text).sort(), ['second', 'x']);
  } finally {
    await removeTempDir(root);
  }
});

test('request-taken and request-pr change the one request and nothing else, and refuse the wrong status', () => {
  assert.equal(takenPatch(saved(), NOW).status, 'taken');
  assert.throws(() => takenPatch(saved({ status: 'taken' })), /not new/);
  assert.throws(() => takenPatch(undefined), /no such request/);
  assert.deepEqual(prPatch(saved({ status: 'taken' }), '12'), { status: 'pr', pr: 12 });
  assert.deepEqual(prPatch(saved({ status: 'pr', pr: 3 }), '12'), { status: 'pr', pr: 12 });
  assert.deepEqual(Object.keys(prPatch(saved({ status: 'taken' }), 'none', NOW)), ['status', 'droppedAt']);
  assert.equal(prPatch(saved({ status: 'taken' }), 'none', NOW).status, 'dropped');
  assert.throws(() => prPatch(saved(), '12'), /request-taken first/);
  assert.throws(() => prPatch(saved({ status: 'dropped' }), '12'), /dropped already/);
  assert.throws(() => prPatch(saved({ status: 'taken' }), 'abc'), /Use: node team\.mjs request-pr/);
  assert.throws(() => prPatch(saved({ status: 'taken' }), undefined), /Use:/);
  assert.throws(() => prPatch(undefined, '1'), /no such request/);
});

test('the instructions name the tab, the file, the user’s words, the lead’s part and the command that ends it', () => {
  const i = requestInstructions({ project: { id: 'demo', repo: 'example/demo' }, request: saved({ kind: 'withdraw', text: 'No longer true.', path: 'docs/adr/0 1.md' }), boardDir: '/board' });
  assert.deepEqual([i.kind, i.project, i.n, i.after], ['request', 'demo', 1, 'node team.mjs request-taken demo 1']);
  assert.match(i.message, /Tab: ADR\. File: `docs\/adr\/0 1\.md` \(https:\/\/github\.com\/example\/demo\/blob\/HEAD\/docs\/adr\/0%201\.md\)/);
  assert.match(i.message, /withdraw it\. Their reason, in their words: No longer true\./);
  assert.match(i.message, /"A request from the board" in `\/board\/team\/roles\/lead\.md`/);
  assert.match(requestInstructions({ project: { id: 'demo' }, request: saved({ tab: 'design', kind: 'change' }), boardDir: '/b' }).message, /Tab: Design system\.[\s\S]+What should be different, in their words/);
  assert.deepEqual(waitingRequests([saved(), saved({ n: 2, status: 'taken' }), saved({ n: 3, status: 'pr', pr: 1 })]).length, 2);
  assert.match(statusText({ name: 'Demo', cards: [], columns: [], requests: waitingRequests([saved()]) }), /Requests from the board to change a decision, not handled yet\n- #1 Change "0001"/);
});

const run = promisify(execFile);
const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('watch prints a new request once, request-taken ends it, request-pr sets the number, and nothing goes to GitHub', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-requests-watch-'));
  try {
    for (const n of ['team.mjs', 'src', 'public']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    // A project with a private repository, and a gh that writes down every call. It must never be called.
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const team = (...args) => run('node', ['team.mjs', ...args], { cwd: root, env, timeout: 15_000 });
    await writeRequest(root, 'demo', saved({ text: 'Use the phone number too.' }));
    const { stdout } = await runWatch(['demo'], { cwd: root, env, timeout: 15_000 });
    const [one, ...more] = JSON.parse(stdout);
    assert.equal(more.length, 0);
    assert.deepEqual([one.kind, one.project, one.n, one.after], ['request', 'demo', 1, 'node team.mjs request-taken demo 1']);
    assert.match(one.message, /docs\/adr\/0001\.md/);
    assert.match(one.message, /Use the phone number too\./);
    await assert.rejects(team('request-pr', 'demo', '1', '12'), /request-taken first/);
    assert.match((await team('request-taken', 'demo', '1')).stdout, /Noted/);
    await assert.rejects(team('request-taken', 'demo', '1'), /not new/);
    await assert.rejects(team('request-taken', 'demo', '7'), /no such request/);
    assert.match((await team('request-pr', 'demo', '1', '12')).stdout, /Noted/);
    const [after] = await readRequests(root, 'demo');
    assert.deepEqual([after.status, after.pr, after.text, after.kind], ['pr', 12, 'Use the phone number too.', 'change']);
    // The request is not printed again.
    const again = await runWatch(['demo'], { cwd: root, env, timeout: 2500 }).then(() => 'printed', () => 'waiting');
    assert.equal(again, 'waiting');
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    await removeTempDir(root);
  }
});

test('the click on a public repository only reads from GitHub: a stand-in gh on the path that records and fails every call sees none', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-requests-gh-'));
  const was = process.env.PATH;
  try {
    await writeFile(join(dir, 'gh'), `#!/bin/sh\necho "$@" >> "${join(dir, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(dir, 'gh'), 0o755);
    process.env.PATH = `${dir}:${was}`;
    const isPrivate = false;
    const calls = [];
    const kept = [];
    const project = { id: 'demo', repo: 'example/demo' };
    const ask1 = (body) => askAbout({
      project,
      body,
      load: async () => (calls.push('read'), { data: { docs: DOCS, prs: [], isPrivate }, error: null }),
      list: async () => kept,
      save: async (r) => kept.push(r),
      // Whatever would write to GitHub goes through gh, so a call shows in the stand-in's log and fails.
      create: async () => run('gh', ['issue', 'create', '--repo', 'example/demo']),
    });
    const body = { kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'Use the phone number too.' };
    assert.deepEqual(await ask1(body), { message: 'Asked for. The lead hears it.' });
    assert.deepEqual(calls, ['read']);
    assert.deepEqual(kept.map((r) => [r.n, r.status, r.issue]), [[1, 'new', null]]);
    // Not an issue, not a comment, not a pull request: nothing was asked to be written. (A private repository: test/request-issue.test.mjs.)
    await assert.rejects(ask1({ ...body, path: 'docs/adr/0099.md' }), (e) => e instanceof Refused && /not there any more/.test(e.message));
    await assert.rejects(ask1(body), (e) => e instanceof Refused && /already has a request/.test(e.message));
    assert.equal(kept.length, 1);
    assert.equal(await readFile(join(dir, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    process.env.PATH = was;
    await removeTempDir(dir);
  }
  const none = (over) => askAbout({ project: { id: 'demo', repo: 'example/demo' }, body: {}, load: async () => ({ data: null, error: 'GitHub says no.' }), list: async () => [], save: async () => assert.fail('saved'), ...over });
  await assert.rejects(none({}), /GitHub says no\./);
  await assert.rejects(none({ project: { id: 'demo' } }), /no repository/);
});

test('start takes a request: the right role, the file, the words, one pull request and never merge', () => {
  const settings = JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const project = { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/demo' };
  const go = (role, request) => {
    const o = startInstructions({ role, project, settings, boardDir: '/b', target: {}, request });
    return { ...o, prompt: o.then?.message ?? o.prompt };
  };
  const adr = saved({ kind: 'withdraw', text: 'We use another way now.' });
  const out = go('architect', adr);
  assert.equal(out.title, 'Request 1: 0001');
  for (const re of [/docs\/adr\/0001\.md/, /We use another way now\./, /Withdrawn on <date>/, /never deleted/, /one pull request/, /Never merge/, /handoffs\/request-1\.md/, /docs\/map\.md/]) assert.match(out.prompt, re);
  assert.doesNotMatch(out.prompt, /write the plan|tickets/i);
  assert.match(out.prompt, /A request from the board/);
  assert.match(out.prompt, /description of the pull request/);
  for (const r of ['architect', 'designer']) assert.match(readFileSync(new URL(`../team/roles/${r}.md`, import.meta.url), 'utf8'), /## A request from the board[\s\S]*description of the pull request[\s\S]*Never merge/);
  // A withdrawn ADR gives the reason in the team's words, with or without an issue.
  for (const r of [adr, saved({ kind: 'withdraw', issue: 41 })]) assert.match(go('architect', r).prompt, /Withdrawn on <date>: <the reason>\.[\s\S]*the team's own words, not as the user typed it[\s\S]*no person and nothing of another project/i);
  assert.doesNotMatch(out.prompt, /<their reason>/);
  // Without an issue the repository may be public: the pull request quotes nothing and names no one. With an issue it may quote.
  for (const role of ['architect', 'designer']) {
    const tab = role === 'architect' ? 'adr' : 'design';
    const open = go(role, saved({ tab, status: 'new' }));
    assert.match(open.prompt, /may be public[\s\S]*in your own words[\s\S]*do not quote their words[\s\S]*no person and nothing of another project/);
    assert.doesNotMatch(open.prompt, /Closes/);
    const closed = go(role, saved({ tab, issue: 41 }));
    assert.match(closed.prompt, /Closes #41[\s\S]*may quote their words/);
    assert.doesNotMatch(closed.prompt, /do not quote/);
    assert.match(readFileSync(new URL(`../team/roles/${role}.md`, import.meta.url), 'utf8'), /Without an issue[\s\S]*quote nothing[\s\S]*nothing of another project/);
  }
  const rule = go('designer', saved({ kind: 'delete', tab: 'design', path: 'docs/design/buttons.md', text: 'Gone.', status: 'taken' }));
  assert.match(rule.prompt, /Delete the design rule/);
  assert.throws(() => go('designer', adr), /goes to the architect: node team\.mjs start architect demo request 1/);
  assert.throws(() => go('architect', saved({ tab: 'design' })), /goes to the designer/);
  assert.throws(() => go('architect', saved({ status: 'pr', pr: 3 })), /is pr, so nobody starts/);
  assert.throws(() => go('coder', adr), /goes to the architect/);
});

test('node team.mjs start … request <n> prints that prompt, and says why when there is no such request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-requests-start-'));
  try {
    for (const n of ['team.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin', 'gh'), `#!/bin/sh\necho "$@" >> "${join(root, 'gh-calls.txt')}"\nexit 1\n`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const team = (...args) => run('node', ['team.mjs', ...args], { cwd: root, env, timeout: 15_000 });
    await writeRequest(root, 'demo', saved({ text: 'Use the phone number too.' }));
    const { stdout } = await team('start', 'architect', 'demo', 'request', '1');
    const o = JSON.parse(stdout);
    const out = { prompt: o.then?.message ?? o.prompt };
    assert.match(out.prompt, /Use the phone number too\./);
    assert.match(out.prompt, /docs\/adr\/0001\.md/);
    await assert.rejects(team('start', 'architect', 'demo', 'request', '9'), /There is no request 9/);
    await assert.rejects(team('start', 'designer', 'demo', 'request', '1'), /goes to the architect/);
    assert.equal(await readFile(join(root, 'gh-calls.txt'), 'utf8').catch(() => ''), '');
  } finally {
    await removeTempDir(root);
  }
});
