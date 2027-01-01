// The cards of Releases, the rows under them and the short document. Every project, commit and address here is invented.
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { environmentsOf, withAddresses, withTickets } from '../src/releases.mjs';
import { partsOfDoc, releasesHtml, stepsIn, ticketHtml } from '../public/releases.js';
import { releaseLines } from '../public/release-block.js';
import { envCardsHtml } from '../public/releases-view.js';
import { board } from './board-on-fake.mjs';
import { issue, pull } from './fake-gh.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };

const ui = { ago: (at) => `ago(${at.slice(0, 10)})` };
const d = { id: 'p', name: 'Lemon Shop', repo: 'o/r' };
const sha = (c) => c.repeat(40);
const ticket = (number, lines = null, parts) => ({ number, id: String(number), key: `LS-${number}`, name: `Invented ${number}`, lines, also: false, ...(parts && { parts }) });
const group = (...tickets) => ({ epic: null, tickets });
const prRef = (number) => ({ number, title: `Pull ${number}`, url: `https://github.com/o/r/pull/${number}` });
const change = (at, over = {}) => ({ kind: 'change', at, commit: sha('d'), commitUrl: '', built: null, prs: [prRef(9)], title: 'Invented change', tickets: [], noTicket: [], ...over });
const report = (withLines, withoutLines = [], noTicket = [], commits = 0) => {
  const size = (g) => g.reduce((n, x) => n + x.tickets.length, 0);
  return { counts: { prs: size(withLines) + size(withoutLines) + noTicket.length, tickets: size(withLines) + size(withoutLines), lines: size(withLines), commits }, withLines, withoutLines, noTicket, more: false };
};
const build = (at, built, r, over = {}) => ({ kind: 'build', at, commit: sha(built), commitUrl: '', built: built.repeat(7), builtUrl: '', prs: [prRef(5)], title: 'Build', status: 'ahead', ...r, ...over });
const env = (name, rows, over = {}) => ({ name, what: 'where we try', path: `deploy/${name}`, rows, more: false, pending: null, ...over });
const rel = (...environments) => ({ doc: { path: 'docs/releases.md', url: 'https://github.com/o/r/blob/main/docs/releases.md', title: 'Releases', text: '# Releases\n\nEvery build goes to the sandbox first.\n\n## When we roll out\nOn Fridays.\n' }, branch: 'main', environments, error: null });
const cards = (r) => envCardsHtml(d, r, { ui });
/** What can be read: without the tags and their spaces. */
const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

const full = () => {
  const b = build('2026-01-05T10:00:00Z', 'a', report([group(ticket(1, '- one\n- two'), ticket(2, '- three'))], [group(ticket(3))]));
  const pending = { ...report([group(ticket(4, '- x'), ticket(5))], [group(ticket(6), ticket(7), ticket(8))], [prRef(30)]), base: 'a' };
  return env('sandbox', [change('2026-01-07T10:00:00Z'), change('2026-01-06T10:00:00Z'), b], { pending });
};

test('the server says of a document with "None." that there is no environment, and of one with an environment not', async (t) => {
  const none = await board(t, { start: { releases: '# Releases\n\n## Environments\nNone.\n' } });
  assert.equal((await none.get()).releases.none, true);
  const one = await board(t, { start: { releases: '# Releases\n\n## Environments\n- `sandbox`: x\n  - path: `a/`\n' } });
  assert.equal((await one.get()).releases.none, undefined);
});

test('the card names the latest build, the changes after it, what is in no build yet, and how many tickets have steps', () => {
  const text = words(cards(rel(full())));
  assert.match(text, /Latest build Merged ago\(2026-01-05\)/);
  assert.match(text, /made from aaaaaaa/);
  assert.match(text, /3 tickets in it · 2 changes merged after it/);
  assert.match(text, /Merged, in no build yet 5/);
  assert.match(text, /LS-4 Invented 4 LS-5 Invented 5 LS-6 Invented 6 and 2 more tickets LS-7 Invented 7 LS-8 Invented 8/);
  assert.match(text, /and 1 pull request without a ticket/);
  assert.match(text, /To click through 2 2 of the 3 tickets in the latest build have steps for you to follow in sandbox \./);
  assert.match(cards(rel(full())), /data-rel-env="sandbox" data-rel-steps="releases\/sandbox\/aaaaaaa"/);
  // With four tickets all of them stand by name.
  const four = env('sandbox', full().rows, { pending: { ...report([group(ticket(1), ticket(2), ticket(3), ticket(4))]), base: 'a' } });
  assert.doesNotMatch(words(cards(rel(four))), /more ticket/);
});

test('an address in the document becomes a link, the one on this computer wins, and anything but http or https is text', () => {
  const text = '## Environments\n- `sandbox`: x\n  - path: `a/`\n  - address: <https://sandbox.example.com/>\n- `shop`: y\n  - address: [there](http://shop.example.com)\n- `odd`: z\n  - address: `javascript:alert(1)`\n- `plain`: n\n';
  assert.deepEqual(environmentsOf(text).map((e) => e.address), ['https://sandbox.example.com/', 'http://shop.example.com', 'javascript:alert(1)', undefined]);
  const html = cards(rel(...environmentsOf(text).map((e) => env(e.name, [], e))));
  assert.match(html, /<a class="env-open" href="https:\/\/sandbox\.example\.com\/" target="_blank" rel="noopener noreferrer">Open <span class="addr">sandbox\.example\.com<\/span>/);
  assert.match(html, /<a class="env-open" href="http:\/\/shop\.example\.com"/);
  assert.match(html, /Address: <code>javascript:alert\(1\)<\/code>\. It is not one web address that starts with https:\/\/ or http:\/\/, so it is no link\./);
  const spaced = cards(rel(env('sandbox', [], { address: 'https://shop.example.com (customers)' })));
  assert.doesNotMatch(spaced, /env-open/);
  assert.doesNotMatch(html, /href="javascript/);
  assert.equal(html.match(/Which build is there, the board does not know\./g).length, 2, 'only next to a link');

  const own = withAddresses(rel(...environmentsOf(text).map((e) => env(e.name, [], e))), { sandbox: 'https://mine.example.org', plain: 'https://plain.example.org', gone: 'https://gone.example.org', odd: 4 });
  assert.deepEqual(own.environments.map((e) => e.address), ['https://mine.example.org', 'http://shop.example.com', 'javascript:alert(1)', 'https://plain.example.org']);
  assert.deepEqual(withAddresses(rel(env('constructor', [])), {}).environments[0].address, undefined);
});

test('the board puts the address of the settings of the project on its environment', async (t) => {
  const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - path: `a/`\n  - address: https://sandbox.example.com\n';
  const b = await board(t, { start: { releases } });
  const file = join(b.dir, 'config.json');
  const config = JSON.parse(await readFile(file, 'utf8'));
  config.projects[0].addresses = { sandbox: 'https://mine.example.org' };
  await writeFile(file, JSON.stringify(config));
  assert.equal((await b.get()).releases.environments[0].address, 'https://mine.example.org');
});

test('a rolled back build, no environment and an environment without a path say what they know, and nothing says that something runs', () => {
  const before = build('2026-01-04T10:00:00Z', 'c', report([group(ticket(1, '- one'))]));
  const earlier = build('2026-01-02T10:00:00Z', 'b', report([group(ticket(2, '- two'))]));
  const back = build('2026-01-05T10:00:00Z', 'b', report([]), { status: 'behind', lost: { prs: 2, groups: [group(ticket(1), ticket(9))], noTicket: [], more: false } });
  const rolled = releasesHtml(d, rel(env('shop', [back, before, earlier])), ui);
  assert.match(words(rolled), /Latest build Rolled back Back to bbbbbbb/);
  assert.match(words(rolled), /the build of ccccccc was merged 1 day before 2 tickets are no longer in it\./);
  assert.match(words(rolled), /The steps to click through are with the build of bbbbbbb/);
  assert.match(rolled, /data-rel-steps="releases\/shop\/bbbbbbb"/);
  assert.match(words(rolled), /Rolled back 2 tickets no longer in it/);
  assert.match(words(rolled), /No longer in it:/);

  const none = releasesHtml(d, rel(), ui);
  assert.match(words(none), /No environment\. This project has no environment: nothing is rolled out\./);
  assert.doesNotMatch(none, /class="envs"/);

  const nowhere = releasesHtml(d, rel(env('preview', [], { path: null })), ui);
  assert.match(words(nowhere), /Latest build Not known The document names no path for this environment, so the board cannot see what was merged for it\. That does not mean nothing was\./);
  assert.doesNotMatch(nowhere, /env-open|What was merged/);

  for (const html of [rolled, none, nowhere, releasesHtml(d, rel(full()), ui)]) assert.doesNotMatch(words(html), /\b(running|runs|deployed|is live|succeeded)\b/i);
});

test('the merges that could not be read give no claim of "no build"', () => {
  const html = releasesHtml(d, { ...rel(env('shop', [])), error: 'GitHub could not be read: timeout' }, ui);
  assert.match(words(html), /Not read What was merged under deploy\/shop is not known\./);
  assert.doesNotMatch(html, /No build yet|Nothing has been merged/);
});

test('the rows under the cards are those of the chosen environment, and a ticket opens to its steps', () => {
  const two = rel(full(), env('shop', [build('2026-01-03T10:00:00Z', 'e', report([group(ticket(20, '1. Open it.\n2. Close it.\n3. Look.'))]))]));
  const first = releasesHtml(d, two, ui);
  assert.match(first, /aria-pressed="true" data-rel-env="sandbox"/);
  assert.doesNotMatch(first, /data-fold-id="releases\/shop\/eeeeeee\/ticket-20"/);
  const shop = releasesHtml(d, two, { ...ui, env: 'shop' });
  assert.match(shop, /<details data-fold-id="releases\/shop\/eeeeeee\/ticket-20"><summary><a href="#\/p\/board\/20">[\s\S]*?3 steps[\s\S]*?<ol>[\s\S]*?Close it\./);
  assert.equal(stepsIn('- a\n  - inside a\n- b\nprose'), 2);
  assert.doesNotMatch(ticketHtml(d, ticket(3), 'p/'), /<details/);
  // Five environments or more: a list takes the place of the buttons.
  const many = releasesHtml(d, rel(...['a', 'b', 'c', 'd', 'e'].map((n) => env(n, []))), ui);
  assert.match(many, /<select id="rel-env">/);
  assert.doesNotMatch(many, /class="seg"/);
});

test('the filter Part narrows the tickets under the cards, and the cards keep their counts', () => {
  const map = { text: '# Parts\n\n## Cart\nHolds.\n- place: middle, module\n\n## Mail\nSends.\n- place: middle, module\n' };
  const part = (name) => ({ parts: [name], whole: false, unknown: [] });
  const b = build('2026-01-05T10:00:00Z', 'a', report([group(ticket(1, '- one', part('Cart')), ticket(2, '- two', part('Mail')))], [], [prRef(31)]));
  const c = change('2026-01-06T10:00:00Z', { tickets: [ticket(3, null, part('Mail'))] });
  const r = rel(env('sandbox', [c, change('2026-01-05T11:00:00Z', { title: 'Loose end' }), b]));
  const all = releasesHtml({ ...d, map }, r, ui);
  assert.match(all, /<select id="part-filter">/);
  assert.match(all, /LS-3[\s\S]*Loose end[\s\S]*LS-1[\s\S]*LS-2/);
  assert.match(all, /class="tag part">Cart</);
  const cart = releasesHtml({ ...d, map }, r, { ...ui, part: 'm:Cart' });
  const history = cart.slice(cart.indexOf('class="sect history"'));
  assert.match(history, /LS-1/);
  assert.doesNotMatch(history, /LS-2|LS-3|Loose end|without a ticket/);
  assert.match(words(history), /1 in Cart/);
  assert.match(words(cart), /2 of the 2 tickets in the latest build/);
  assert.doesNotMatch(releasesHtml(d, r, { ...ui, part: 'm:Cart' }), /part-filter/, 'no modules, no filter');
});

test('the document stands short: its first paragraph, every heading folded, and the whole file behind a link', () => {
  const text = '# Title\n<!-- a note -->\n\nFirst paragraph.\n\nSecond one.\n\n## When\n```\n## not a heading\n```\n\n## Who\nThe lead.\n';
  const doc = partsOfDoc(text);
  assert.equal(doc.first, 'First paragraph.');
  assert.deepEqual(doc.sections.map((s) => s.title), ['When', 'Who']);
  const html = releasesHtml(d, { ...rel(), doc: { ...rel().doc, text } }, ui);
  assert.match(html, /<h2 id="rel-doc" tabindex="-1">How Lemon Shop rolls out<\/h2>/);
  assert.match(html, /Open the whole file/);
  assert.match(html, /<details class="more rest" data-fold-id="releases\/doc\/Who"><summary>Who<\/summary>/);
  assert.doesNotMatch(html, /Second one|a note/);
});

test('a ticket of the releases keeps the module the board read from it', () => {
  const parts = { parts: ['Cart'], whole: false, unknown: [] };
  const rows = [{ kind: 'change', prs: [{ number: 9 }] }];
  const joined = withTickets(rel(env('sandbox', rows)), { cards: [{ id: '1', number: 1, key: 'LS-1', name: 'One', body: '', parts }], epics: [], prs: [{ number: 9, state: 'MERGED', closes: [1], title: 'Pull 9' }] });
  assert.deepEqual(joined.environments[0].rows[0].tickets[0].parts, parts);
});

test('a rollback points only to a build that shows steps, and says when it counts at least', () => {
  const lost = { prs: 1, groups: [group(ticket(9))], noTicket: [], more: true };
  const back = build('2026-01-05T10:00:00Z', 'b', report([]), { status: 'behind', lost });
  const first = build('2026-01-02T10:00:00Z', 'b', {}, { first: true, status: undefined });
  const html = cards(rel(env('shop', [back, first])));
  assert.match(words(html), /At least 1 ticket is no longer in it\./);
  assert.match(words(html), /sees no build of bbbbbbb with steps to click through/);
  assert.doesNotMatch(html, /data-rel-steps/);
  // An earlier rollback to the same commit has no steps either: the build before it has.
  const again = build('2026-01-04T10:00:00Z', 'b', report([]), { status: 'behind', commit: sha('c'), lost });
  const real = build('2026-01-01T10:00:00Z', 'b', report([group(ticket(2, '- two'))]), { commit: sha('e') });
  assert.match(cards(rel(env('shop', [back, again, real]))), /data-rel-steps="releases\/shop\/eeeeeee"/);
});

test('a card claims no more than was read, and counts no ticket where there is none', () => {
  assert.match(words(cards(rel(env('shop', [change('2026-01-06T10:00:00Z')])))), /No build yet 1 change merged/);
  const old = words(cards(rel(env('shop', [change('2026-01-06T10:00:00Z')], { more: true }))));
  assert.match(old, /No build seen .*Older commits were not read\./);
  assert.doesNotMatch(old, /No build yet/);
  const b = build('2026-01-05T10:00:00Z', 'a', report([]));
  const loose = words(cards(rel(env('shop', [b], { pending: { ...report([], [], [prRef(30)]), base: 'a' } }))));
  assert.match(loose, /Merged, in no build yet 1 pull request without a ticket/);
});

test('a rolled back row counts nothing for the chosen part', () => {
  const map = { text: '# Parts\n\n## Cart\nHolds.\n- place: middle, module\n' };
  const tagged = ticket(1, null, { parts: ['Cart'], whole: false, unknown: [] });
  const back = build('2026-01-05T10:00:00Z', 'b', report([]), { status: 'behind', lost: { prs: 1, groups: [group(tagged)], noTicket: [], more: false } });
  const html = releasesHtml({ ...d, map }, rel(env('shop', [back])), { ...ui, part: 'm:Cart' });
  assert.doesNotMatch(words(html), /0 in Cart/);
  assert.match(html, /LS-1/);
});

test('a build that was read only in part is not given as the whole, and no steps means no button for them', () => {
  const cell = (r, more) => cards(rel(env('shop', [build('2026-01-05T10:00:00Z', 'a', r, { more })]))).split('To click through')[1];
  const none = cell(report([]), true);
  assert.match(words(none), /No ticket was found in the commits that were read\. The first 1000 commits were read; there are more\./);
  assert.doesNotMatch(none, /has no tickets|class="count"/);
  const stepless = cell(report([], [group(ticket(1))]), true);
  assert.match(words(stepless), /No ticket that was read of the latest build has steps to click through\. The first 1000/);
  assert.doesNotMatch(stepless, /data-rel-steps|class="count"/);
  const some = cell(report([group(ticket(1, '- one'))], [group(ticket(2))]), true);
  assert.match(words(some), /1 of the 2 tickets that were read in the latest build has steps .* The first 1000/);
  assert.match(some, /<span class="count">1\+<\/span>/);
  assert.doesNotMatch(cell(report([], [group(ticket(1))]), false), /data-rel-steps|first 1000/);
});

test('a rollback to a build the board does not see says nothing of what is there now', () => {
  const back = build('2026-01-05T10:00:00Z', 'b', report([]), { status: 'behind', lost: { prs: 0, groups: [], noTicket: [], more: false } });
  const text = words(cards(rel(env('shop', [back]))));
  assert.match(text, /so the steps for this build are not known\./);
  assert.doesNotMatch(text, /there now/);
});

test('where the project reports: the release above the latest build, its sentence at "Open", its word on that build, and many tickets folded (AB-312)', () => {
  const now = Date.parse('2026-01-05T12:00:00Z');
  const release = { id: 1, state: 'done', since: '2026-01-05T11:00:00Z', lastWord: '2026-01-05T11:00:00Z', spoke: true, began: null, tookMinutes: null, quiet: false, description: null, logUrl: null };
  const along = report([], [group(...[11, 12, 13, 14, 15, 16].map((n) => ticket(n)))]);
  const sandbox = env('sandbox', full().rows, { address: 'https://sandbox.example.com', report: { release, commit: sha('a'), compare: [sha('b'), sha('a')], along, readAt: now, error: null, takes: 30, takesNamed: false } });
  sandbox.rows = sandbox.rows.map((r) => (r.kind === 'build' ? { ...r, said: release } : r));
  const html = envCardsHtml(d, rel(sandbox), { ui: { ...ui, now } });
  assert.ok(html.indexOf('The last release') < html.indexOf('Latest build'));
  assert.match(words(html), /The project says it put aaaaaaa here, today at /);
  assert.doesNotMatch(html, /Which build is there/);
  assert.match(words(html), /6 tickets went along\. LS-11 Invented 11 LS-12 Invented 12 LS-13 Invented 13 and 3 more tickets LS-14/);
  assert.match(html, /data-fold-id="releases\/sandbox\/release"(?! open)/);
  assert.match(envCardsHtml(d, rel(sandbox), { ui: { ...ui, now }, folds: { 'releases/sandbox/release': true } }), /data-fold-id="releases\/sandbox\/release" open/);
  assert.match(words(releasesHtml(d, rel(sandbox), { ...ui, now })), /Build of aaaaaaa .*? ✓ The project says: done, /);
  const plain = words(cards(rel(full())));
  assert.doesNotMatch(plain, /The project|release/i);
});

test('a new state of a release has a line of its own to say, the same state none (AB-312)', () => {
  const at = (state, quiet = false, id = 1) => releaseLines([env('sandbox', [], { report: { release: { id, state, quiet } } }), env('production', [])]);
  assert.deepEqual([...at('done')], [['sandbox', { key: '1:done:false', text: 'sandbox: The project says: done.' }]]);
  assert.equal(at('going', true).get('sandbox').text, 'sandbox: No word from the project any more.');
  assert.notEqual(at('done').get('sandbox').key, at('done', false, 2).get('sandbox').key);
});

test('the page of the board carries what the project reported, also after GitHub stopped answering (AB-312)', async (t) => {
  const releases = '# Releases\n\n## Environments\n- `sandbox`: x\n  - kind: sandbox\n  - path: `a/`\n  - reports: deployments\n';
  const word = { state: 'SUCCESS', description: null, createdAt: '2026-01-05T11:00:00Z', logUrl: null };
  const deployed = { databaseId: 1, createdAt: '2026-01-05T11:00:00Z', commitOid: sha('c'), description: null, environment: 'sandbox', statuses: { nodes: [word] }, latestStatus: word };
  const earlier = { ...deployed, databaseId: 0, createdAt: '2026-01-04T11:00:00Z', commitOid: sha('a'), statuses: { nodes: [{ ...word, createdAt: '2026-01-04T11:00:00Z' }] }, latestStatus: { ...word, createdAt: '2026-01-04T11:00:00Z' } };
  // The merge between the two releases, and the ticket it closes.
  const merge = pull(5, { state: 'MERGED', mergedAt: '2026-01-05T10:00:00Z', mergeCommit: { oid: sha('c') }, closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [{ number: 1, repository: { nameWithOwner: 'o/r' } }] } });
  const b = await board(t, { start: { releases, deployments: [earlier, deployed], issues: [issue(1)], prs: [merge], compare: { status: 'ahead', total: 1, shas: [sha('c')] } } });
  const report = async (query) => (await b.get(query)).releases.environments[0].report;
  const first = await report();
  assert.deepEqual([first.release.state, first.error], ['done', null]);
  assert.deepEqual([...first.along.withLines, ...first.along.withoutLines].flatMap((g) => g.tickets.map((x) => x.number)), [1]);
  await b.fake.set({ down: true });
  const after = await report('?refresh');
  assert.equal(after.release.state, 'done');
  assert.ok(after.error, 'the card says that what it shows is old');
});
