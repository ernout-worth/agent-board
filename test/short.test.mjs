import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './no-github.mjs';
import { docsHtml } from '../public/docs.js';
import { requestsOnPage, requestFrom, requestInstructions, askAbout } from '../src/requests.mjs';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { readDocs } from '../src/docs.mjs';
import { markedText, markOf, markShort, sentencesOf, shortOf } from '../src/short.mjs';
import { startInstructions } from '../src/team.mjs';
import { removeTempDir } from './temp-dir.mjs';

const FILE = '# Orders are kept\n\nStatus: Accepted\nPart: Checkout\n\n## In short\nAn order is never deleted. A cancelled one stays visible.\n\n## Why\nWe answer questions about old orders.\n';
const checked = (text = FILE) => markedText(text, '2026-09-09');

test('a file in step, one whose details changed, one without the section', () => {
  assert.deepEqual(shortOf(checked()), { state: 'step', rule: 'An order is never deleted.', meaning: 'A cancelled one stays visible.', checked: '2026-09-09' });
  assert.equal(shortOf(checked().replace('old orders', 'all orders')).state, 'check');
  assert.equal(shortOf(checked().replace('Status: Accepted', 'Status: Withdrawn')).state, 'check');
  assert.deepEqual(shortOf('# T\n\nStatus: Accepted\n\nText.\n'), { state: 'none' });
  assert.deepEqual(shortOf('# T\n\n## In short\n\n## Why\nx\n'), { state: 'none' });
  assert.deepEqual(shortOf('# T\n\n```\n## In short\nNo.\n```\n'), { state: 'none' });
});

test('a short text changed by hand is one to check, and says so; so is the line of before with one mark', () => {
  const changed = checked().replace('never deleted', 'kept for good');
  assert.deepEqual(shortOf(changed), { state: 'check', rule: 'An order is kept for good.', meaning: 'A cancelled one stays visible.', checked: '2026-09-09', edited: true });
  // Changed details say that first: then the text has to be read against them.
  assert.equal(shortOf(changed.replace('old orders', 'all orders')).edited, undefined);
  assert.equal(shortOf(checked(changed)).state, 'step');
  // What the card does not show does not count: white space, markup and a comment.
  assert.equal(shortOf(checked().replace('never deleted. A', '**never** deleted.\n<!-- note -->\nA')).state, 'step');
  assert.deepEqual([shortOf(checked().replace(/ · [0-9a-f]+\n/, '\n')).state, shortOf(checked().replace(/ · [0-9a-f]+\n/, '\n')).checked], ['check', null]);
  const files = [['0001-a.md', changed]];
  assert.match(cards(docsHtml({ repo: 'o/r', name: 'Shop' }, { project: 'demo' }, docsOf(files)[0], null, '', ui()))[0], /The short text changed after it was checked\. <a href/);
  assert.match(open('0001-a.md', {}, docsOf(files)), /<p>The short text changed after it was checked\.<\/p>/);
});

test('an abbreviation does not end a sentence, and a comment is no text of the card', () => {
  for (const one of ['Gebruik een wachtwoord i.p.v. een pincode.', 'Namen, adressen enz. in het Nederlands.', 'At most max. 20 per order.', 'Neem min. 8 tekens.', 'Zie nr. 4 en ca. 10 regels.', 'Prices are incl. tax.', 'Wait approx. "ten" seconds.']) assert.deepEqual(sentencesOf(one), [one]);
  assert.deepEqual(sentencesOf('Set the max. That is all. Why? Because.'), ['Set the max.', 'That is all.', 'Why?', 'Because.']);
  assert.deepEqual(shortOf('## In short\n<!-- Write one rule. -->\nOne rule. <!-- Two.\nThree. -->\nWhat it means.\n'), { state: 'check', rule: 'One rule.', meaning: 'What it means.', checked: null });
  assert.deepEqual(shortOf('## In short\n<!-- Write one rule. -->\n'), { state: 'none' });
});

test('a short version that was never marked is one to check', () => {
  assert.deepEqual([shortOf(FILE).state, shortOf(FILE).checked], ['check', null]);
});

test('white space and line ends do not change the mark; one word in the details does', () => {
  assert.equal(markOf(FILE.replace(/\n/g, '\r\n')), markOf(FILE));
  assert.equal(markOf(FILE.replace('We answer', '\n\nWe   answer')), markOf(FILE));
  assert.notEqual(markOf(FILE.replace('old', 'new')), markOf(FILE));
  assert.equal(markOf(FILE.replace('never', 'rarely')), markOf(FILE));
});

test('the mark is written under the short text, over an old one, and four sentences are refused', () => {
  const once = checked();
  assert.match(once, new RegExp(`A cancelled one stays visible\\.\n\nShort text checked: 2026-09-09 · ${markOf(FILE)} · [0-9a-f]{12}\n\n## Why\n`));
  const twice = markedText(once.replace('old orders', 'all orders'), '2026-10-01');
  assert.equal(twice.match(/Short text checked/g).length, 1);
  assert.deepEqual([shortOf(twice).state, shortOf(twice).checked], ['step', '2026-10-01']);
  const atEnd = markedText('# T\r\n\r\n## In short\r\nOne.\r\n', '2026-10-01');
  assert.match(atEnd, new RegExp(`${markOf('# T')} · [0-9a-f]{12}\r\n$`));
  assert.equal(shortOf(atEnd).state, 'step');
  assert.ok(checked('# T\n\n## In short\nOne. Two, e.g. These. Three.\n'));
  assert.equal(sentencesOf('See e.g. The list. Done.').length, 2);
  assert.throws(() => checked('# T\n\n## In short\nOne. Two. Three. Four.\n'), /4 sentences/);
  assert.throws(() => checked('# T\n\nNo section.\n'), /no section/);
  assert.throws(() => checked('# T\n\n## In short\n'), /no text/);
});

test('node team.mjs short writes the line in the file, and refuses a text that is too long', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-short-'));
  try {
    const here = fileURLToPath(new URL('..', import.meta.url));
    for (const n of ['team.mjs', 'src', 'public', 'team']) await cp(join(here, n), join(dir, n), { recursive: true });
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ port: 4999, refreshSeconds: 60, projects: [{ id: 'demo', name: 'Demo', code: 'D3M0', repo: 'example/demo' }] }));
    const file = join(dir, 'rule.md');
    await writeFile(file, FILE);
    const run = () => spawnSync('node', ['team.mjs', 'short', 'demo', file], { cwd: dir, encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(shortOf(await readFile(file, 'utf8')).state, 'step');
    await writeFile(file, FILE.replace('A cancelled', 'One. Two. A cancelled'));
    assert.match(run().stderr, /at most 3/);
    await assert.rejects(markShort(join(dir, 'gone.md')), /There is no file/);
  } finally {
    await removeTempDir(dir);
  }
});

/* ---------- the page ---------- */
const blob = (text, over = {}) => ({ oid: 'abc', byteSize: text.length, isBinary: false, isTruncated: false, text, ...over });
const FILES = [['0001-a.md', checked()], ['0002-b.md', checked().replace('old orders', 'all orders')], ['0003-c.md', '# Mail\n\nStatus: Accepted\n\nMail goes through one service.\n']];
const docsOf = (files = FILES) => readDocs({ defaultBranchRef: { name: 'main' }, adr: { entries: files.map(([name, text]) => ({ name, path: `docs/adr/${name}`, type: 'blob', object: blob(text) })) } }, 'o/r');
const ui = (over = {}) => ({ ic: () => '', href: (r) => `#/${r.project}/${r.view}/${r.item ?? ''}`, ago: () => 'just now', folds: {}, requests: [], req: null, ...over });
const list = (over) => docsHtml({ repo: 'o/r', name: 'Shop' }, { project: 'demo' }, docsOf()[0], null, '', ui(over));
const open = (name, over, tabs = docsOf()) => docsHtml({ repo: 'o/r', name: 'Shop' }, { project: 'demo' }, tabs[0], name, '', ui(over));
const cards = (html) => html.match(/<li class="rule[\s\S]*?<\/li>/g);

test('a card in step shows the rule and what it means; one to check says since when; one without shows the first lines and nothing made up', () => {
  const [step, check, none] = cards(list());
  assert.match(step, /<span class="ref">0001<\/span><span class="tag holds" id="[^"]*">/);
  assert.match(step, /0001-a\.md">An order is never deleted\.<\/a><\/strong><p>A cancelled one stays visible\.<\/p><\/li>/);
  assert.match(check, /<span class="tag later">Check the short text<\/span>/);
  assert.match(check, /The details changed after the short text was checked on 9 Sept? 2026\. <a href="#\/demo\/adr\/0002-b\.md">Compare<\/a>/);
  assert.match(none, /<span class="tag later">No short version yet<\/span>/);
  assert.match(none, /0003-c\.md">Mail<\/a><\/strong><p>Mail goes through one service\.<\/p><p class="ask-short"><button[^>]*data-req="short" data-tab="adr" data-path="docs\/adr\/0003-c\.md" data-version="abc">Ask for a short version<\/button>/);
});

test('the head of the screen counts the short versions', () => {
  assert.ok(list().includes('1 short version is in step with its file · 1 to check · 1 file has none yet'));
  const big = docsOf([['a.md', checked()], ['b.md', checked()], ['c.md', 'x'.repeat(300_000)]]);
  assert.ok(docsHtml({ repo: 'o/r', name: 'Shop' }, { project: 'demo' }, big[0], null, '', ui()).includes('2 short versions are in step with their file · 0 to check · 0 files have none yet · 1 could not be read'));
});

test('an opened document starts with the short version, says whether it still matches, and folds the rest per heading', () => {
  const html = open('0001-a.md');
  assert.ok(html.indexOf('An order is never deleted.') < html.indexOf('The rest of the file'));
  assert.match(html, /It is the top of <code>docs\/adr\/0001-a\.md<\/code>, the file the agents read\. Not a copy\./);
  assert.match(html, /checked against the details on 9 Sept? 2026\. The details are the same since\./);
  assert.match(html, /<details class="doc-part" data-fold-id="doc:docs\/adr\/0001-a\.md:0"><summary>Why<\/summary>/);
  assert.match(html, /<summary>Read the whole file<\/summary>/);
  assert.match(open('0001-a.md', { folds: { 'doc:docs/adr/0001-a.md:0': true } }), /a\.md:0" open>/);
  assert.match(open('0002-b.md'), /The details changed after the short text was checked on/);
  const plain = open('0003-c.md');
  assert.doesNotMatch(plain, /The short version|The rest of the file/);
  assert.match(plain, /Mail goes through one service/);
  assert.match(plain, /data-req="short"/);
});

/* ---------- the request ---------- */
const click = (over = {}) => ({ kind: 'short', tab: 'adr', path: 'docs/adr/0003-c.md', version: 'abc', ...over });
const ask = (body = click(), requests = []) => requestFrom({ docs: docsOf(), requests, body, now: new Date('2026-10-01T10:00:00Z') });

test('“Ask for a short version” makes a request that names the file, and a second one on it is refused', () => {
  const request = ask();
  assert.deepEqual([request.kind, request.path, request.title, request.status], ['short', 'docs/adr/0003-c.md', 'Mail', 'new']);
  assert.throws(() => ask(click(), [request]), /already has a request/);
  assert.throws(() => ask(click(), [{ n: 1, tab: 'specs', linked: 'docs/adr/0003-c.md', status: 'new' }]), /already has a request/);
  assert.throws(() => ask(click({ path: 'docs/adr/0001-a.md' })), /short version already/);
  assert.throws(() => ask(click({ version: 'old' })), /changed since/);
  assert.throws(() => ask(click({ tab: 'specs' })), /for an ADR or a design rule/);
});

test('the request says on the page, to the lead, on the issue and to the writer what is asked', async () => {
  const request = ask();
  const onPage = requestsOnPage([request]);
  const html = open('0003-c.md', { requests: onPage });
  assert.match(html, /You asked for a short version of this<\/strong>, just now\./);
  assert.doesNotMatch(html, /data-req="short"/);
  assert.match(list({ requests: onPage }), /Being changed/);
  assert.match(requestInstructions({ project: { id: 'demo', repo: 'example/demo' }, request, boardDir: '/b' }).message, /short version of a document: "Mail"[\s\S]*docs\/adr\/0003-c\.md/);
  assert.equal(requestTitle(request), 'Board request: Ask for a short version · Mail');
  assert.match(requestBody({ repo: 'example/demo', request }), /a short version for a document on the ADR tab[\s\S]*0003-c\.md/);
  const prompt = startInstructions({ role: 'architect', project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/x' }, target: {}, request, settings: JSON.parse(readFileSync(new URL('../team/settings.json', import.meta.url))), boardDir: '/b' });
  assert.match(prompt.then?.message ?? prompt.prompt, /## In short[\s\S]*node team\.mjs short demo/);
  let saved;
  await askAbout({ project: { id: 'demo', repo: 'example/demo' }, body: click(), load: async () => ({ data: { docs: docsOf(), isPrivate: false } }), list: async () => [], save: async (r) => (saved = r) });
  assert.equal(saved.kind, 'short');
});

test('one click sends it; a refusal is shown next to the button', async () => {
  const listeners = {};
  const said = { textContent: '', focus() {} };
  const focused = [];
  const link = { getAttribute: () => '#/demo/adr/0003-c.md', focus: () => focused.push('card') };
  const view = { addEventListener: (type, f) => (listeners[type] ??= []).push(f), querySelectorAll: (s) => (s === '.rule strong a' ? [link] : []), querySelector: (s) => (s === '[data-req="short"][data-path="docs/adr/0003-c.md"]' ? { focus: () => focused.push('button') } : null) };
  const nothing = { addEventListener() {}, focus() {} };
  globalThis.document = { getElementById: (id) => ({ view, said })[id] ?? (id.startsWith('req-') ? null : nothing), addEventListener() {}, activeElement: null };
  const { requestDraft } = await import('../public/request-tab.js');
  const { state } = await import('../public/shared.js');
  state.data = { id: 'demo' };
  const sent = [];
  const button = { dataset: { req: 'short', tab: 'adr', path: 'docs/adr/0003-c.md', version: 'abc' } };
  const press = async () => {
    listeners.click.forEach((f) => f({ target: { closest: (s) => (s === '[data-req]' ? button : null) } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  globalThis.fetch = async (url, options) => (sent.push([url, JSON.parse(options.body)]), { ok: true, json: async () => ({ message: 'Asked for.' }) });
  await press();
  assert.deepEqual(sent, [['/api/projects/demo/requests', { kind: 'short', tab: 'adr', path: 'docs/adr/0003-c.md', version: 'abc', text: '' }]]);
  assert.deepEqual([said.textContent, requestDraft(), focused], ['Asked for.', null, ['card']]);
  globalThis.fetch = async () => ({ ok: false, text: async () => 'Not now.' });
  await press();
  assert.deepEqual([requestDraft().error, focused.at(-1)], ['Not now.', 'button']);
  assert.match(list({ req: requestDraft() }), /<p class="notice" role="alert">Not now\.<\/p>/);
});

/* ---------- what is told to whoever writes it ---------- */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const prompt = (request, role = 'architect') => startInstructions({ role, project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/x' }, target: {}, request, settings: JSON.parse(read('team/settings.json')), boardDir: '/b' });
const said = (p) => p.then?.message ?? p.prompt;

test('whoever writes or changes a short text is told who it is for and to mark it again', () => {
  const who = /for someone who reads no code, in the language of the document\. The first sentence is the heading of the card/;
  for (const path of ['team/roles/architect.md', 'team/roles/designer.md']) {
    assert.match(read(path), who);
    assert.match(read(path), /kind `short`/);
  }
  assert.match(said(prompt(ask())), who);
  assert.match(read('team/roles/coder.md'), /## In short[\s\S]*reads no code[\s\S]*heading of the card[\s\S]*node team\.mjs short/);
  const mark = /## In short[\s\S]*node team\.mjs short demo/;
  const doc = { n: 1, tab: 'adr', path: 'docs/adr/0001-a.md', title: 'A', status: 'new' };
  const decision = { n: 2, tab: 'specs', decision: '0001', line: '- 0001 Shop: Why? So.', linked: 'docs/adr/0001-a.md', path: 'docs/map.md', title: 'Why?', status: 'new' };
  for (const request of [doc, decision]) for (const kind of ['change', 'withdraw']) assert.match(said(prompt({ ...request, kind })), mark, `${request.tab} ${kind}`);
});

test('the design rule about cards and the README describe the card with its short version', () => {
  for (const path of ['docs/design/cards-and-rows.md', 'README.md']) assert.match(read(path), /the rule and what it means \(without a short version the title and the first paragraph\), at most two tags for the module/, path);
});
