// Asking to change or withdraw a decision on the Specs tab (docs/map.md). Everything here is invented.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseMap } from '../public/map.js';
import { decisionRequestHtml, kindsOf, labelOf, linkedAdr, requestsOn, requestsOnDecision } from '../public/request.js';
import { specsHtml } from '../public/specs.js';
import { requestArgs } from '../src/github.mjs';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { askAbout, readRequests, Refused, requestFrom, requestInstructions, requestsOnPage, waitingRequests } from '../src/requests.mjs';
import { startInstructions } from '../src/team.mjs';
import { demoProject } from './demo.mjs';
import { startServer } from './free-port.mjs';

const here = new URL('..', import.meta.url).pathname;
const adr = { name: '0001.md', path: 'docs/adr/0001.md', version: 'v1', title: 'Keep files', status: 'Accepted', summary: null, text: '# x', url: 'https://example.test/0001' };
const DOCS = [{ id: 'adr', name: 'ADR', docs: [adr] }];
const TEXT = [
  '# Parts', '## Shop', '- place: middle',
  '# Decisions',
  '- [0001](adr/0001.md) Shop: Does it keep files? Yes, in the cloud.',
  '- 0004 Shop: Can it go twice? No.',
  '- [0007](adr/0099.md) Shop: Is the link wrong? Yes.',
  '# Proposed',
  '- 0005 Shop: Maybe? Perhaps.',
  '# Withdrawn',
  '- 0006 Shop: Old? Yes. Ingetrokken op 2026-12-01: it no longer holds.',
].join('\n');
const MAP = { text: TEXT, url: 'https://example.test/map', version: 'm1' };
const LINE = (id) => parseMap(TEXT).decisions.find((d) => d.id === id).raw;
const NOW = new Date('2026-12-26T10:00:00.000Z');
const click = (over = {}) => ({ kind: 'change', tab: 'specs', decision: '0001', line: LINE('0001'), text: 'Say where.', ...over });
const ask = (body = {}, over = {}) => requestFrom({ docs: DOCS, map: MAP, body: click(body), now: NOW, ...over });
const saved = (over = {}) => ({ n: 1, kind: 'change', tab: 'specs', path: 'docs/map.md', decision: '0001', line: LINE('0001'), linked: 'docs/adr/0001.md', title: 'Does it keep files?', text: 'x', at: NOW.toISOString(), issue: null, pr: null, status: 'new', ...over });
const pull = (number, state) => ({ number, state, url: `https://example.test/pull/${number}` });

test('a click on a decision becomes a request that names the decision, its line, the map and the ADR it links to', () => {
  assert.deepEqual(ask(), { n: 1, kind: 'change', tab: 'specs', path: 'docs/map.md', version: 'm1', decision: '0001', line: LINE('0001'), linked: 'docs/adr/0001.md', title: 'Does it keep files?', text: 'Say where.', at: NOW.toISOString(), issue: null, pr: null, status: 'new' });
  const plain = ask({ kind: 'withdraw', decision: '0004', line: LINE('0004') });
  assert.deepEqual([plain.kind, plain.linked, plain.title, plain.n], ['withdraw', null, 'Can it go twice?', 1]);
  // A link to an ADR that is not there is no link. The id is read in any case.
  assert.equal(ask({ decision: '0007', line: LINE('0007') }).linked, null);
  assert.equal(ask({ decision: '0004', line: LINE('0004') }, { requests: [saved({ n: 4, status: 'dropped' })] }).n, 5);
  assert.equal(ask({ text: '  spaced  ' }).text, 'spaced');
  assert.deepEqual([kindsOf('specs', null), labelOf('change', 'specs'), labelOf('withdraw', 'specs')], [['change', 'withdraw'], 'What should be different?', 'Why withdraw it? It stays readable under Withdrawn, with your reason.']);
});

test('a click that is wrong is refused with a reason: gone, changed, proposed, withdrawn, no map, no words', () => {
  const refused = (body, re, over) => assert.throws(() => ask(body, over), re);
  refused({ decision: '0099' }, /not there any more/);
  refused({ line: `${LINE('0001')} And more.` }, /changed since you opened it/);
  refused({ line: undefined }, /changed since/);
  refused({ decision: '0005' }, /proposal, not a decision yet/);
  refused({ decision: '0006', kind: 'withdraw' }, /withdrawn already/);
  refused({ decision: '0006' }, /withdrawn already/);
  refused({ kind: 'delete' }, /A decision is never deleted/);
  refused({ kind: 'burn' }, /not something you can ask for/);
  refused({}, /no docs\/map\.md in its repository/, { map: null });
  refused({}, /no docs\/map\.md/, { map: { text: '' } });
  refused({ text: '' }, /Say what should be different first/);
  refused({ kind: 'withdraw', text: ' ' }, /Give a reason first/);
  refused({ text: 'x'.repeat(2001) }, /longer than 2000/);
  // The decision is read from the map as GitHub has it: a number in the click that only looks alike is not found.
  refused({ decision: '1' }, /not there any more/);
  assert.equal(ask({ decision: '0001' }).decision, '0001');
});

test('a decision and the ADR it links to hold each other, and an ended request holds nothing', () => {
  const twice = (r, body, prs = []) => () => ask(body, { requests: [r], prs });
  assert.throws(twice(saved(), {}), /This decision already has a request/);
  assert.throws(twice(saved({ status: 'taken' }), {}), /already has a request/);
  assert.throws(twice(saved({ status: 'pr', pr: 5 }), {}, [pull(5, 'OPEN')]), /already has a request/);
  assert.equal(twice(saved({ status: 'pr', pr: 5 }), {}, [pull(5, 'CLOSED')])().n, 2);
  assert.equal(twice(saved({ status: 'pr', pr: 5 }), {}, [pull(5, 'MERGED')])().n, 2);
  assert.equal(twice(saved({ status: 'dropped' }), {})().n, 2);
  // Another decision is free, also when it has no link.
  assert.equal(twice(saved(), { decision: '0004', line: LINE('0004') })().n, 2);
  // A running request on the linked ADR holds the decision.
  const onAdr = { n: 1, kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', title: 'Keep files', text: 'x', at: NOW.toISOString(), issue: null, pr: null, status: 'new' };
  assert.throws(twice(onAdr, {}), /The ADR this decision links to already has a request/);
  // And a running request on the decision holds the ADR.
  const onAdrClick = () => requestFrom({ docs: DOCS, map: MAP, requests: [saved()], body: { kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'x' }, now: NOW });
  assert.throws(onAdrClick, /links to this ADR and already has a request/);
  // A request on a decision without a link leaves the ADR free.
  assert.equal(requestFrom({ docs: DOCS, map: MAP, requests: [saved({ decision: '0004', linked: null })], body: { kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'x' }, now: NOW }).n, 2);
});

test('the page of the ADR sees a request that was made on the decision, and the other way round', () => {
  const asked = (over = {}) => ({ ...saved(), state: 'new', ...over });
  assert.equal(requestsOn([asked()], adr).running?.decision, '0001');
  assert.equal(requestsOn([asked({ linked: null })], adr).running, null);
  const d = parseMap(TEXT).decisions[0];
  const onAdr = { n: 2, kind: 'withdraw', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'x', at: NOW.toISOString(), state: 'taken', pr: null };
  assert.equal(requestsOnDecision([onAdr], d).running, onAdr);
  assert.equal(requestsOnDecision([onAdr], parseMap(TEXT).decisions[1]).running, null);
  // A closed pull request is only news while the line is as it was.
  const closed = asked({ state: 'closed', pr: { number: 3, url: null } });
  assert.equal(requestsOnDecision([closed], d).closed, closed);
  assert.equal(requestsOnDecision([{ ...closed, line: 'older' }], d).closed, null);
  assert.deepEqual([linkedAdr('adr/0001.md'), linkedAdr('https://x.test/adr/1.md'), linkedAdr('/docs/adr/1.md'), linkedAdr('other/1.md'), linkedAdr(null)], ['docs/adr/0001.md', null, null, null, null]);
});

test('the issue for a decision names it, quotes what they typed, links the map and the ADR, and holds nothing of this computer', () => {
  const request = saved({ kind: 'withdraw', text: 'It no longer holds.' });
  assert.equal(requestTitle(request), 'Board request: Withdraw · Does it keep files?');
  assert.equal(requestBody({ repo: 'example/demo', request }), [
    'A request from the agent board: withdraw a decision on the Specs tab.',
    'Their reason to withdraw it:\n\nIt no longer holds.',
    'Decision 0001: Does it keep files?',
    'Map: [`docs/map.md`](https://github.com/example/demo/blob/HEAD/docs/map.md)',
    'It links to this ADR, which changes with it: [`docs/adr/0001.md`](https://github.com/example/demo/blob/HEAD/docs/adr/0001.md)',
  ].join('\n\n'));
  const plain = requestBody({ repo: 'example/demo', request: saved({ linked: null }) });
  assert.match(plain, /change a decision on the Specs tab[\s\S]*What should be different:[\s\S]*Decision 0001/);
  assert.doesNotMatch(plain, /ADR|document/);
  const args = requestArgs({ repo: 'example/demo', isPrivate: true, request });
  assert.equal(args.issue[args.issue.indexOf('--title') + 1], 'Board request: Withdraw · Does it keep files?');
  assert.throws(() => requestArgs({ repo: 'example/demo', isPrivate: false, request }), /not private/);
  const all = JSON.stringify(args);
  for (const leak of [process.env.HOME, process.env.USER, here, 'config.json', 'data/']) assert.ok(!leak || !all.includes(leak), leak);
});

function stand(isPrivate, over = {}) {
  const calls = [];
  const kept = [];
  const ask1 = (b = click()) => askAbout({
    project: { id: 'demo', repo: 'example/demo' },
    body: b,
    load: async () => (calls.push('read'), { data: { docs: DOCS, map: MAP, prs: [], isPrivate }, error: null }),
    list: async () => kept,
    save: async (r) => (calls.push('save'), kept.push(r)),
    create: async (r) => (calls.push(`issue:${r.tab}:${r.kind}:${r.decision}`), { number: 77 }),
    ...over,
  });
  return { calls, kept, ask: ask1 };
}

test('a private repository: one issue for the decision, made after the checks; a public one: none', async () => {
  const s = stand(true);
  assert.match((await s.ask()).message, /Issue #77 is made in the project’s private repository/);
  assert.deepEqual(s.calls, ['read', 'issue:specs:change:0001', 'save']);
  assert.deepEqual(s.kept.map((r) => [r.n, r.issue, r.decision, r.linked]), [[1, 77, '0001', 'docs/adr/0001.md']]);
  // The same decision again: held until the pull request is done.
  await assert.rejects(s.ask(), (e) => e instanceof Refused && /already has a request/.test(e.message));
  // A click that fails the checks makes no issue.
  const t = stand(true);
  await assert.rejects(t.ask(click({ decision: '0005' })), Refused);
  assert.deepEqual(t.calls, ['read']);
  // Public, unknown, or not exactly true, whatever the click claims.
  for (const isPrivate of [false, undefined, null, 'true', 1]) {
    const p = stand(isPrivate, { create: async () => assert.fail('an issue was made') });
    assert.equal((await p.ask({ ...click(), isPrivate: true, private: true, issue: 9 })).message, 'Asked for. The lead hears it.');
    assert.deepEqual([p.calls, p.kept.map((r) => r.issue)], [['read', 'save'], [null]], String(isPrivate));
  }
});

test('a decision and its ADR are never saved at the same moment', async () => {
  let release;
  const slow = stand(true, { create: () => new Promise((resolve) => (release = () => resolve({ number: 5 }))) });
  const first = slow.ask();
  await new Promise((r) => setTimeout(r, 20));
  await assert.rejects(slow.ask({ kind: 'change', tab: 'adr', path: 'docs/adr/0001.md', version: 'v1', text: 'x' }), /still being saved/);
  release();
  await first;
  assert.equal(slow.kept.length, 1);
});

const ui = (over = {}) => ({ ic: () => '', href: (r) => `#/${r.view}`, say: (t) => t, folds: {}, ago: () => '1 min ago', requests: [], privateRepo: false, req: null, ...over });
const page = (over) => specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], map: { text: TEXT, base: null } }, { project: 'x', view: 'specs' }, null, ui(over));
const asked = (over = {}) => ({ ...saved(), state: 'new', ...over });

test('the Specs tab gives each decision Change and Withdraw, a running request on its card, and no buttons under Withdrawn', () => {
  const html = page();
  assert.equal((html.match(/data-req="change"/g) ?? []).length, 3);
  assert.equal((html.match(/data-req="withdraw"/g) ?? []).length, 3);
  assert.match(html, /data-req="change" data-decision="0001"[^>]*>Change<[\s\S]*data-req="withdraw" data-decision="0001"/);
  // Not under Proposed, not under Withdrawn, not in "Still open".
  assert.doesNotMatch(html.slice(0, html.indexOf('<details class="rest m-why"')), /data-req=/);
  assert.doesNotMatch(html.slice(html.indexOf('<details class="rest m-withdrawn"')), /data-req=/);
  // The decisions stand in a fold, which is open while something of yours is in it.
  assert.doesNotMatch(html, /data-fold-id="specs\/why" open/);
  assert.match(page({ requests: [asked({ state: 'pr', pr: { number: 12, url: null } })] }), /data-fold-id="specs\/why" open/);
  assert.match(page({ req: { kind: 'change', decision: '0001', text: '', error: null, busy: false } }), /data-fold-id="specs\/why" open/);
  const running = page({ requests: [asked({ state: 'pr', pr: { number: 12, url: 'https://example.test/pull/12' } })] });
  assert.match(running, /id="req-said-0001" tabindex="-1"><strong>You asked to change this<\/strong>, 1 min ago: “x”\.[\s\S]*PR #12<\/a> waits for you\. The map changes once you merge it\./);
  // Only that card is held: its buttons are off, the others are not.
  assert.equal((running.match(/data-req="change"[^>]*disabled/g) ?? []).length, 1);
  assert.equal((running.match(/data-req="withdraw"(?![^>]*disabled)/g) ?? []).length, 2);
  // A request on the ADR it links to holds the card too, in its words.
  const onAdr = page({ requests: [{ n: 2, kind: 'withdraw', tab: 'adr', path: 'docs/adr/0001.md', text: 'old', at: 'a', state: 'taken', pr: null }] });
  assert.match(onAdr, /You asked to withdraw the ADR it links to/);
  const closed = page({ requests: [asked({ state: 'closed', pr: { number: 3, url: null } })] });
  assert.match(closed, /PR #3 was closed without merging, so nothing changed\./);
  assert.doesNotMatch(closed, /disabled/);
});

test('the form on a decision: the question per kind, the words, the line it was written about, and only on the card that was chosen', () => {
  const form = (kind, over = {}) => page({ req: { kind, decision: '0001', text: 'half <b>a</b>', error: null, busy: false }, ...over });
  assert.match(form('change'), /<label for="req-text">What should be different\?<\/label>/);
  assert.match(form('withdraw'), /Why withdraw it\? It stays readable under Withdrawn, with your reason\./);
  const f = form('change');
  assert.equal((f.match(/<form/g) ?? []).length, 1);
  assert.match(f, /data-req-form="change" data-tab="specs" data-decision="0001" data-line="- \[0001\]\(adr\/0001\.md\) Shop: Does it keep files\? Yes, in the cloud\."/);
  assert.match(f, /half &lt;b&gt;a&lt;\/b&gt;/);
  assert.match(f, /This stays on this computer\. The lead hears it\./);
  assert.match(form('change', { privateRepo: true }), /This becomes an issue in this project’s private repository on GitHub\. Write no names\./);
  // The order of the card: buttons, field, Send, Cancel.
  assert.ok(f.indexOf('data-req="withdraw" data-decision="0001"') < f.indexOf('req-text') && f.indexOf('req-text') < f.indexOf('type="submit"') && f.indexOf('type="submit"') < f.indexOf('data-req="cancel"'));
  // A draft on a document is not a draft on a decision, and a decision that holds a request shows no form.
  assert.doesNotMatch(page({ req: { kind: 'change', path: 'docs/adr/0001.md', text: '' } }), /<form/);
  assert.doesNotMatch(page({ req: { kind: 'change', decision: '0001', text: '' }, requests: [asked()] }), /<form/);
  assert.doesNotMatch(page({ req: { kind: 'delete', decision: '0001', text: '' } }), /<form/);
  // Withdrawn decisions have their own list, with no buttons, and the tab still draws without what the buttons need.
  assert.match(page(), /Withdrawn \(1\)[\s\S]*Ingetrokken op 2026-12-01/);
  assert.doesNotMatch(specsHtml({ id: 'x', name: 'X', repo: 'a/b', epics: [], map: { text: TEXT, base: null } }, { project: 'x', view: 'specs' }, null, { ic: () => '', href: () => '#', say: (t) => t, folds: {} }), /data-req/);
  assert.equal(typeof decisionRequestHtml, 'function');
});

test('the lead hears the decision, its line and its ADR; the architect takes it, the designer does not; the reason is in the team’s own words', () => {
  const project = { id: 'demo', repo: 'example/demo', name: 'Demo', dir: '/demo' };
  const request = saved({ kind: 'withdraw', text: 'No longer true.' });
  const said = requestInstructions({ project, request, boardDir: '/b' });
  assert.match(said.message, /to withdraw a decision in the specs: "Does it keep files\?" \(decision 0001, the line in the map: `- \[0001\]/);
  assert.match(said.message, /Tab: Specs\. File: `docs\/map\.md` \(https:\/\/github\.com\/example\/demo\/blob\/HEAD\/docs\/map\.md\)/);
  assert.match(said.message, /links to an ADR: `docs\/adr\/0001\.md`[\s\S]*changes in the same pull request/);
  assert.doesNotMatch(requestInstructions({ project, request: saved({ linked: null }), boardDir: '/b' }).message, /links to an ADR/);
  assert.deepEqual(waitingRequests([request]), ['#1 Withdraw "Does it keep files?" (decision 0001 in docs/map.md): not picked up yet']);
  const settings = JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url), 'utf8'));
  const go = (role, r) => { const o = startInstructions({ role, project, settings, boardDir: '/b', target: {}, request: r }); return o.then?.message ?? o.prompt; };
  assert.throws(() => go('designer', request), /Specs tab goes to the architect/);
  const prompt = go('architect', request);
  for (const re of [/decision 0001, Specs tab/, /# Withdrawn/, /Ingetrokken op <date>: <the reason>\./, /never deleted/, /the team's own words, not as the user typed it[\s\S]*in the map for good[\s\S]*no person and nothing of another project/i, /withdraw that ADR in the same pull request/, /Withdrawn on <date>/, /node team\.mjs map/, /Never merge/, /everyone can read the pull request/]) assert.match(prompt, re);
  assert.doesNotMatch(prompt, /Closes #/);
  assert.match(go('architect', saved({ kind: 'withdraw', issue: 41 })), /Closes #41/);
  const change = go('architect', saved({ linked: null }));
  assert.match(change, /Change the line of decision 0001 under `# Decisions`/);
  assert.doesNotMatch(change, /same pull request so that the two agree/);
});

test('the list for the page carries the decision, its line and its link', () => {
  const [r] = requestsOnPage([saved({ issue: 41 })], [], 'example/demo');
  assert.deepEqual([r.tab, r.decision, r.line, r.linked, r.path], ['specs', '0001', LINE('0001'), 'docs/adr/0001.md', 'docs/map.md']);
  assert.equal(requestsOnPage([{ n: 1, kind: 'change', tab: 'adr', path: 'p', status: 'new' }])[0].decision, null);
});

test('the demo has a decision with a link to an ADR and one without, and a map without mistakes', () => {
  const map = parseMap(demoProject().github().map.text);
  assert.deepEqual(map.problems, []);
  assert.deepEqual(map.decisions.map((d) => [d.id, d.url]), [['0001', 'adr/0001-use-email-for-sign-in.md'], ['0004', null]]);
  assert.equal(linkedAdr(map.decisions[0].url), 'docs/adr/0001-use-email-for-sign-in.md');
  assert.ok(demoProject().github().map.version);
});

test('the real server, with a stand-in gh: another origin is refused, a click on a decision is saved, a stale line is not', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-spec-request-'));
  let server;
  try {
    for (const n of ['server.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(root, n), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'config.json'), JSON.stringify({ port: 1, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    await mkdir(join(root, 'bin'));
    const log = join(root, 'calls.txt');
    await writeFile(join(root, 'bin', 'gh'), `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { removeTempDir } from './temp-dir.mjs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
const query = args.find((a) => a.startsWith('query=')) ?? '';
if (args[0] === 'api' && args[1] === 'graphql') {
  const page = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
  const adr = { entries: [{ name: '0001.md', path: 'docs/adr/0001.md', type: 'blob', object: { oid: 'v1', byteSize: 5, isBinary: false, isTruncated: false, text: '# Keep files\\n\\nStatus: Accepted\\n' } }] };
  const repository = query.includes('pullRequests') ? { pullRequests: page } : query.includes('issues(') ? { isPrivate: false, issues: page } : { defaultBranchRef: { name: 'main' }, adr, design: null, security: null };
  console.log(JSON.stringify({ data: { repository } }));
} else if (args[0] === 'api' && /contents\\/docs\\/map\\.md/.test(args[1])) {
  console.log(JSON.stringify({ url: 'https://github.com/example/demo/blob/main/docs/map.md', content: ${JSON.stringify(Buffer.from(TEXT).toString('base64'))}, version: 'm1' }));
} else if (args[0] === 'api') {
  process.exit(1);
}
`);
    await chmod(join(root, 'bin', 'gh'), 0o755);
    const env = { ...process.env, AGENT_BOARD_SESSIONS: join(tmpdir(), 'board-no-sessions'), PATH: `${join(root, 'bin')}:${process.env.PATH}` };
    const started = await startServer({ cwd: root, env });
    server = started.server;
    const { port } = started;
    const url = `http://localhost:${port}/api/projects/demo/requests`;
    const post = (b, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}`, ...headers }, body: JSON.stringify(b) });
    assert.equal((await post(click(), { origin: 'http://evil.example' })).status, 403);
    assert.equal((await post(click(), { 'content-type': 'text/plain' })).status, 403);
    assert.deepEqual(await readRequests(root, 'demo'), []);
    const stale = await post(click({ line: 'an older line' }));
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /changed since you opened it/);
    const res = await post(click());
    assert.equal(res.status, 200, await res.clone().text());
    // The repository is public here: nothing but reads went to GitHub.
    assert.deepEqual((await readFile(log, 'utf8')).split('\n').filter((l) => /^(issue|label|pr) /.test(l)), []);
    const [file] = await readRequests(root, 'demo');
    assert.deepEqual([file.tab, file.decision, file.linked, file.issue, file.status, file.version], ['specs', '0001', 'docs/adr/0001.md', null, 'new', 'm1']);
    const second = await post(click({ kind: 'withdraw', text: 'Again.' }));
    assert.equal(second.status, 409);
    assert.match(await second.text(), /already has a request/);
    const shown = await (await fetch(`http://localhost:${port}/api/projects/demo`)).json();
    assert.deepEqual(shown.requests.map((r) => [r.tab, r.decision, r.linked]), [['specs', '0001', 'docs/adr/0001.md']]);
  } finally {
    server?.kill();
    await removeTempDir(root);
  }
});

test('in the demo a merged withdrawal moves the decision under Withdrawn with the reason, and withdraws its ADR; a change is written into the line', () => {
  const d = demoProject();
  const old = new Date(Date.now() - 60_000).toISOString();
  const text0 = parseMap(d.github().map.text);
  d.request({ n: 1, kind: 'withdraw', tab: 'specs', path: 'docs/map.md', decision: '0001', line: text0.decisions[0].raw, linked: 'docs/adr/0001-use-email-for-sign-in.md', title: 'x', text: 'It no longer holds.', at: old, status: 'new' });
  d.request({ n: 2, kind: 'change', tab: 'specs', path: 'docs/map.md', decision: '0004', line: text0.decisions[1].raw, linked: null, title: 'y', text: 'A packed order\ncan still be cancelled.', at: old, status: 'new' });
  const after = d.github();
  const map = parseMap(after.map.text);
  assert.deepEqual(map.problems, []);
  assert.deepEqual([map.decisions.map((x) => x.id), map.withdrawn.map((x) => x.id)], [['0004'], ['0001']]);
  assert.match(map.withdrawn[0].a, /Ingetrokken op \d{4}-\d{2}-\d{2}: It no longer holds\.$/);
  assert.match(map.decisions[0].a, /Changed: A packed order can still be cancelled\.$/);
  const adr = after.docs.find((t) => t.id === 'adr').docs.find((x) => x.path === 'docs/adr/0001-use-email-for-sign-in.md');
  assert.equal(adr.status, 'Withdrawn');
  assert.notEqual(after.map.version, demoProject().github().map.version);
});
