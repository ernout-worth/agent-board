import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { docsHtml, filterDocs } from '../public/docs.js';
import { requestHtml } from '../public/request.js';
import { requestFrom } from '../src/requests.mjs';
import { tabsOf } from '../public/tabs.js';
import { DOC_TABS, docsQuery, groupsOf, readDocs, statusKind, statusOf, summaryOf, titleOf, readBaselines } from '../src/docs.mjs';
import { demoProject } from './demo.mjs';

const blob = (text, over = {}) => ({ oid: 'abc', byteSize: text?.length ?? 0, isBinary: false, isTruncated: false, text, ...over });
const entry = (name, text, over = {}) => ({ name, path: `docs/adr/${name}`, type: 'blob', object: blob(text), ...over });
const answer = (adr, design = null) => ({ defaultBranchRef: { name: 'main' }, adr, design });

test('the title is the first # heading, otherwise the file name', () => {
  assert.equal(titleOf('Intro\n## Not this\n# The title\n', 'a.md'), 'The title');
  assert.equal(titleOf('no heading', 'a.md'), 'a.md');
  assert.equal(titleOf(null, 'a.md'), 'a.md');
});

test('the status is the Status: line, without stars', () => {
  assert.equal(statusOf('# T\n\nStatus: Accepted\n'), 'Accepted');
  assert.equal(statusOf('# T\n\n**Status:** Proposed\n'), 'Proposed');
  assert.equal(statusOf('# T\n\n**Status**: Superseded by 7\n'), 'Superseded by 7');
  assert.equal(statusOf('# T\n\nThe status quo\n'), null);
});

test('a folder gives its .md files by name, without README.md', () => {
  const tabs = readDocs(answer({ entries: [entry('0002-b.md', '# B'), entry('README.md', '# Index'), entry('0001-a.md', '# A\nStatus: Accepted'), entry('notes.txt', 'x'), entry('sub', null, { type: 'tree', object: {} })] }), 'o/r');
  assert.equal(tabs.length, 1);
  assert.deepEqual(tabs[0].docs.map((x) => x.name), ['0001-a.md', '0002-b.md']);
  const [a] = tabs[0].docs;
  assert.deepEqual([a.title, a.status, a.version, a.path], ['A', 'Accepted', 'abc', 'docs/adr/0001-a.md']);
  assert.equal(a.url, 'https://github.com/o/r/blob/main/docs/adr/0001-a.md');
  assert.equal(a.text, '# A\nStatus: Accepted');
});

test('a folder or file that is not there, or is empty, gives no tab', () => {
  assert.deepEqual(readDocs(answer(null, null), 'o/r'), []);
  assert.deepEqual(readDocs(answer({ entries: [] }), 'o/r'), []);
  assert.deepEqual(readDocs(answer({ entries: [entry('README.md', '# x')] }), 'o/r'), []);
  assert.deepEqual(readDocs(null, 'o/r'), []);
});

test('a path to one .md file is one document', () => {
  const tabs = readDocs({ defaultBranchRef: { name: 'main' }, rules: blob('# Rules\nStatus: Draft') }, 'o/r', [{ id: 'rules', name: 'Rules', path: 'docs/rules.md' }]);
  assert.deepEqual(tabs.map((t) => [t.id, t.docs.length, t.docs[0].name, t.docs[0].title]), [['rules', 1, 'rules.md', 'Rules']]);
});

test('a document that is too big or not text keeps its title and link only', () => {
  const [big, bin] = readDocs(answer({ entries: [entry('a.md', 'x', { object: blob('# Big', { byteSize: 5_000_000 }) }), entry('b.md', null, { object: blob(null, { isBinary: true }) })] }), 'o/r')[0].docs;
  assert.deepEqual([big.text, big.title, big.url.endsWith('/a.md')], [null, 'a.md', true]);
  assert.equal(bin.text, null);
});

test('one question holds every tab in the table', () => {
  const q = docsQuery();
  for (const t of DOC_TABS) assert.ok(q.includes(`${t.id}:object(expression:"HEAD:${t.path.replace(/\/$/, '')}")`), t.id);
  assert.equal(q.match(/repository\(/g).length, 1);
});

test('the Security tab is one file: docs/security.md, after Design system; without the file there is no tab', () => {
  assert.deepEqual(DOC_TABS.map((t) => t.id), ['adr', 'design', 'security']);
  assert.equal(DOC_TABS[2].path, 'docs/security.md');
  assert.deepEqual(readDocs({ defaultBranchRef: { name: 'main' }, adr: null, design: null, security: null }, 'o/r'), []);
  const tabs = readDocs({ defaultBranchRef: { name: 'main' }, adr: null, design: null, security: blob('# Security\n\nHow it works.') }, 'o/r');
  assert.deepEqual(tabs.map((t) => [t.id, t.name, t.single, t.docs[0].path]), [['security', 'Security', true, 'docs/security.md']]);
  assert.equal(readDocs(answer({ entries: [entry('a.md', '# A')] }), 'o/r')[0].single, false);
});

test('a tab of one file shows the document at once, without a list, search field or back link', () => {
  const d = { repo: 'example/demo' };
  const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}` };
  const [tab] = readDocs({ defaultBranchRef: { name: 'main' }, rules: blob('# Rules\n\n## One part\n\nText.') }, 'example/demo', [{ id: 'rules', name: 'Rules', path: 'docs/rules.md' }]);
  const html = docsHtml(d, { project: 'demo' }, tab, null, '', ui);
  assert.match(html, /One part/);
  assert.match(html, /blob\/main\/docs\/rules\.md/);
  assert.doesNotMatch(html, /doc-q|m-back|docs-groups/);
});

test('the search holds every word, in title or text', () => {
  const docs = [{ title: 'Buttons', text: 'One main button' }, { title: 'Colour', text: 'Never only colour' }, { title: 'Bare', text: null }];
  assert.deepEqual(filterDocs(docs, 'button').map((x) => x.title), ['Buttons']);
  assert.deepEqual(filterDocs(docs, 'never COLOUR').map((x) => x.title), ['Colour']);
  assert.equal(filterDocs(docs, '  ').length, 3);
  assert.deepEqual(filterDocs(docs, 'bare').map((x) => x.title), ['Bare']);
});

test('the page lists titles and statuses, and opens one document at the address of its file', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}` };
  const tab = d.docs[0];
  const list = docsHtml(d, { project: 'demo' }, tab, null, '', ui);
  // A document with a short version shows the rule as its heading.
  assert.match(list, /A customer signs in with an email address\./);
  assert.match(list, /In force/);
  assert.match(list, /href="#\/demo\/adr\/0001-use-email-for-sign-in\.md"/);
  assert.doesNotMatch(docsHtml(d, { project: 'demo' }, tab, null, 'deleted', ui), /0001-use-email/);
  const open = docsHtml(d, { project: 'demo' }, tab, '0001-use-email-for-sign-in.md', '', ui);
  assert.match(open, /A customer signs in/);
  assert.match(open, /blob\/main\/docs\/adr\/0001-use-email-for-sign-in\.md/);
  assert.match(open, /Back to ADR/);
});

const tabOf = (readme, names) => readDocs(answer({ entries: [...(readme == null ? [] : [entry('README.md', readme)]), ...names.map((n) => entry(n, `# ${n}\n\nAbout ${n}.`))] }), 'o/r')[0];

test('headings with a list make groups, in the order of the README and of its links', () => {
  const tab = tabOf('# Index\n\nIntro text with [a](a.md).\n\n## First\n- [B](b.md)\n- [A](./a.md#top)\n\n## Second\n1. [C](c.md)\n', ['a.md', 'b.md', 'c.md']);
  assert.deepEqual(tab.groups, [{ name: 'First', docs: ['b.md', 'a.md'] }, { name: 'Second', docs: ['c.md'] }]);
});

test('headings with a table make groups', () => {
  const tab = tabOf('## Rules\n| Rule | Text |\n|---|---|\n| [One](one.md) | x |\n| [Two](two.md) | y |\n', ['one.md', 'two.md']);
  assert.deepEqual(tab.groups, [{ name: 'Rules', docs: ['one.md', 'two.md'] }]);
});

test('a document no heading links to goes into a last group without a name; a link to a file that is not there is ignored', () => {
  const tab = tabOf('## A\n- [A](a.md)\n- [Gone](gone.md)\n\n## Empty\n- [Gone too](gone.md)\n', ['a.md', 'z.md']);
  assert.deepEqual(tab.groups, [{ name: 'A', docs: ['a.md'] }, { name: null, docs: ['z.md'] }]);
});

test('a folder without README.md, or without ## headings in it, is one flat list', () => {
  assert.equal(tabOf(null, ['a.md']).groups, null);
  assert.equal(tabOf('# Only a title\n- [A](a.md)\n', ['a.md']).groups, null);
  assert.equal(groupsOf(undefined, ['a.md']), null);
});

test('a heading inside a code block is not a group', () => {
  assert.equal(groupsOf('```\n## Not a group\n- [A](a.md)\n```\n', ['a.md']), null);
});

test('the line of text is the first plain paragraph after the title, after a status line and a heading', () => {
  const text = '# ADR-1 · Title\n\nStatus: Accepted\nDate: 2026-01-01\n\n## Context\n\n| a | b |\n|---|---|\n\n- a list item\n\n<!-- a comment\nover two lines -->\n\nThe **real** text, with a [link](x.md) and `code`.\nIt goes on.\n\nSecond paragraph.';
  assert.equal(summaryOf(text), 'The real text, with a link and code. It goes on.');
  assert.equal(summaryOf('# T\n\n## Only headings\n- x\n'), null);
  assert.equal(summaryOf(null), null);
});

test('a long paragraph is cut at about 200 characters, at a word', () => {
  const out = summaryOf(`# T\n\n${'word '.repeat(80)}`);
  assert.ok(out.length <= 201, out.length);
  assert.match(out, /word…$/);
});

test('the summary comes with each document', () => {
  assert.equal(tabOf(null, ['a.md']).docs[0].summary, 'About a.md.');
});

test('the page shows group names as headings, the line of text, and searches the line', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const ui = { ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}` };
  const tab = d.docs[0];
  const list = docsHtml(d, { project: 'demo' }, tab, null, '', ui);
  assert.match(list, /<summary><h2>Accounts<\/h2><span class="count">3<\/span><\/summary>/);
  assert.match(list, /<summary><h2>Orders<\/h2><span class="count">2<\/span><\/summary>/);
  assert.match(list, /<p>There is no separate user name to remember\./);
  const at = (name) => list.indexOf(`href="#/demo/adr/${name}`);
  assert.ok(at('0001') < at('0002') && at('0002') < at('0003'));
  assert.equal(list.match(/<h2/g).length, 3);
  const found = docsHtml(d, { project: 'demo' }, tab, null, 'whole number', ui);
  assert.match(found, /0003-prices/);
  assert.doesNotMatch(found, /0001-use-email/);
});

const uiOf = (folds) => ({ ic: () => '', href: (r) => `#/${[r.project, r.view, r.item].filter(Boolean).join('/')}`, folds });

test('every group is a details with a summary that holds a heading, open until closed; the unnamed one is "Other"', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const tab = d.docs[0];
  const html = docsHtml(d, { project: 'demo' }, tab, null, '', uiOf({ 'docs:adr:Orders': false }));
  const groups = html.match(/<details class="docs-group[^>]*>/g);
  assert.equal(groups.length, 3);
  assert.equal(html.match(/<details class="docs-group[^>]*><summary><h2>/g).length, 3);
  assert.match(groups[0], /data-fold-id="docs:adr:Accounts" open/);
  assert.doesNotMatch(groups[1], / open>/);
  assert.match(html, /<h2>Other<\/h2><span class="count">1<\/span>/);
  assert.match(groups[2], /data-fold-id="docs:adr:~rest" open/);
  assert.match(html, /data-docs-fold="collapse"[^]*data-docs-fold="expand"/);
});

test('searching shows a group with a match open, without saving it; a group without a match is gone', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const tab = d.docs[0];
  const html = docsHtml(d, { project: 'demo' }, tab, null, 'whole number', uiOf({ 'docs:adr:Orders': false }));
  assert.equal(html.match(/<details/g).length, 1);
  assert.match(html, /<details class="docs-group rest" open>/);
  assert.doesNotMatch(html, /data-fold-id/);
});

test('a tab without groups has no buttons and no details', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const tab = { ...d.docs[0], groups: null };
  const html = docsHtml(d, { project: 'demo' }, tab, null, '', uiOf({}));
  assert.doesNotMatch(html, /data-docs-fold|<details|<h2/);
});

test('the line of text keeps underscores in words, the inside of backticks and a < b, and takes out real markup', () => {
  assert.equal(summaryOf('# T\n\nWe store the `user_id` field.'), 'We store the user_id field.');
  assert.equal(summaryOf('# T\n\nIf a < b and c > d then sort.'), 'If a < b and c > d then sort.');
  assert.equal(summaryOf('# T\n\nSome *emphasis*, __strong__ and _this_ <b>bold</b> text with snake_case_name.'), 'Some emphasis, strong and this bold text with snake_case_name.');
});

test('a sentence that starts with a few words and a colon is part of the paragraph; a block of Key: value lines is not', () => {
  assert.equal(summaryOf('# T\n\nIn short: we use one database for all shops.\nThat keeps it simple.'), 'In short: we use one database for all shops. That keeps it simple.');
  assert.equal(summaryOf('# T\n\nContext: the shop grows fast, so we need a queue.'), 'Context: the shop grows fast, so we need a queue.');
  assert.equal(summaryOf('# T\n\n**Status:** Proposed\nDate: 2026-01-01\n\nThe text.'), 'The text.');
});

test('Key: value lines under the title are skipped, also with a link, commas, a date with dots, or text right under them', () => {
  assert.equal(summaryOf('# T\n\nStatus: Superseded by [ADR-0005](0005-x.md)\n\nThe text.'), 'The text.');
  assert.equal(summaryOf('# T\n\nStatus: Accepted\nDate: 2026-01-01\nDeciders: Anna, Ben and Carl\n\nThe text.'), 'The text.');
  assert.equal(summaryOf('# T\n\nStatus: Accepted, supersedes ADR-0002\nDate: 1.1.2026\n\nThe text.'), 'The text.');
  assert.equal(summaryOf('# T\n\nStatus: Accepted\nThe text right under it.'), 'The text right under it.');
});

test('every design rule of this repository stands in a group of docs/design/README.md', () => {
  const folder = new URL('../docs/design/', import.meta.url);
  const rules = readdirSync(folder).filter((n) => n.endsWith('.md') && n !== 'README.md').sort();
  const groups = groupsOf(readFileSync(new URL('README.md', folder), 'utf8'), rules);
  assert.deepEqual(groups.map((g) => g.name), ['Colour and marks', 'Screens', 'For everyone']);
  assert.deepEqual(groups.flatMap((g) => g.docs).sort(), rules);
});

/** The kinds that the table of public/tabs.js gives no screen: none that comes with the documents of that kind. */
const withoutScreen = (kinds) => {
  const screens = (docs) => tabsOf({ docs }).flatMap((t) => t.screens.map((x) => x.id));
  return kinds.map((k) => k.id).filter((id) => !screens([{ id, docs: [{}] }]).includes(id) || screens([]).includes(id));
};

test('every kind of document has its screen, and a kind without one is found', () => {
  assert.deepEqual(withoutScreen(DOC_TABS), []);
  assert.deepEqual(withoutScreen([...DOC_TABS, { id: 'runbook' }, { id: 'board' }]), ['runbook', 'board']);
});

test('a status under its own heading is read, and is not the description', () => {
  const file = '# T\n\n## Status\n\n<!-- one of: Proposed, Accepted -->\nAccepted\n\n## Context\n\nThe first real paragraph.';
  assert.equal(statusOf(file), 'Accepted');
  assert.equal(summaryOf(file), 'The first real paragraph.');
  assert.equal(statusOf('# T\n\n## STATUS ##\n- **Superseded by ADR-7**\n'), 'Superseded by ADR-7');
  assert.equal(statusOf('# T\n\n## Status\n> Accepted\n'), 'Accepted');
  assert.equal(summaryOf('# T\n\n## Status\nAccepted\nThe text right under it.'), 'The text right under it.');
  const [doc] = cardDocs([['0007-x.md', file]]);
  assert.deepEqual([doc.status, doc.statusKind, doc.summary], ['Accepted', 'holds', 'The first real paragraph.']);
  // Nothing below the heading, or no line of text there: no status.
  for (const s of ['## Status\n', '## Status\n\n## Context\n\nAccepted', '## Status\n\n| a |\n', '## Status\n```\nAccepted\n```', '```\n## Status\nAccepted\n```', '### Status\nAccepted', '## Status of the work\nAccepted']) assert.equal(statusOf(`# T\n\n${s}`), null, s);
  // A `Status:` line gives what it gave, and the text under a heading stays where it was.
  const both = '# T\n\nStatus: Proposed\n\n## Status\n\nAccepted';
  assert.equal(statusOf(both), 'Proposed');
  assert.equal(summaryOf('# T\n\nStatus: Proposed\n\n## Status\n\nIt waits for a second look.'), 'It waits for a second look.');
});

test('a `Status:` line in a comment or a code block does not hide the heading, and a date line under it is passed over', () => {
  for (const hidden of ['<!--\nStatus: Proposed | Accepted\n-->', '```yaml\nstatus: active\n```']) {
    const file = `# T\n\n## Status\n\n${hidden}\nAccepted\n\n## Context\n\nText.`;
    assert.deepEqual([statusOf(file), summaryOf(file)], ['Accepted', 'Text.'], hidden);
  }
  const dated = '# T\n\n## Status\n\nDate: 2026-01-01\n\nAccepted\n\n## Context\n\nText.';
  assert.deepEqual([statusOf(dated), summaryOf(dated)], ['Accepted', 'Text.']);
  // Without a heading, what was read before is still read.
  assert.equal(statusOf('# T\n\n<!--\nStatus: Proposed\n-->\nText.'), 'Proposed');
});

test('a dash or colon before a date, and markup at the end that nobody sees, keep the mark', () => {
  for (const s of ['Accepted - 2026-01-31', 'Accepted — 2026-01-31', 'Accepted: 2026-01-31', 'Accepted, – 31 January 2026', 'Accepted\\', 'Accepted<br>', 'Accepted <br/>', 'Accepted <!-- still to']) assert.equal(statusKind(s), 'holds', s);
  for (const s of ['Superseded by [ADR-7][1]', 'Withdrawn: 2026-01-31']) assert.equal(statusKind(s), 'withdrawn', s);
  for (const s of ['Accepted - no', 'Accepted: ', 'Accepted -', 'Accepted <br> not']) assert.equal(statusKind(s), null, s);
});

test('the link of a card is described by its mark, and a card without one has no such reference', () => {
  const described = (file, requests) => {
    const html = oneCard(file, requests);
    const id = html.match(/<a [^>]*aria-describedby="([^"]*)"/)?.[1];
    if (id === undefined) return null;
    assert.equal(html.split(` id="${id}"`).length, 2, html);
    assert.doesNotMatch(id, /\s/);
    return html.match(new RegExp(`<span class="[^"]*" id="${id}">(.*?)</span>(?=</span><strong>)`))[1].replace(/<[^>]*>[^<]*<\/span> |<[^>]*>/g, '');
  };
  assert.equal(described(['0007-x.md', '# T\n\nStatus: Accepted']), 'In force');
  assert.equal(described(['0007-x.md', '# T\n\nStatus: Withdrawn']), 'Withdrawn');
  assert.equal(described(['0007-x.md', '# T\n\nStatus: Accepted, then rejected']), 'Accepted, then rejected');
  assert.equal(described(['0007-x.md', '# T\n\nStatus: Accepted'], asked('pr')), 'Waits for you');
  assert.equal(described(['0007-x.md', '# T\n\nText.']), null);
  assert.equal(described(['my file.md', '# T\n\nStatus: Accepted']), 'In force');
});

test('statusKind knows the words for in force and withdrawn, in English and Dutch, and nothing else', () => {
  for (const s of ['Accepted', 'accepted, supersedes ADR-0002', 'Decided', 'In force', 'Geaccepteerd', 'Aanvaard', 'Aangenomen', 'Besloten', 'Vastgesteld', 'Van kracht', 'Geldig']) assert.equal(statusKind(s), 'holds', s);
  for (const s of ['Withdrawn', 'Superseded by ADR-7', 'Deprecated', 'Ingetrokken', 'Vervangen door ADR-7']) assert.equal(statusKind(s), 'withdrawn', s);
  for (const s of ['Proposed', 'Not accepted', 'Voorstel', 'Niet geaccepteerd', 'Acceptance pending', '', null, undefined]) assert.equal(statusKind(s), null, String(s));
});

// One table for the mark, the buttons and the server.
const STATUSES = [
  ['holds', ['Accepted', 'Accepted 2026-01-31', 'Geaccepteerd', 'Accepted, supersedes ADR-2']],
  ['withdrawn', ['Withdrawn', 'Superseded by ADR-7', 'Vervangen door ADR-7']],
  [null, ['Accepted, replaced by ADR-9', 'Accepted, then rejected', 'Accepted: no', 'In force no longer', 'Approved, replaces the superseded ADR-3', 'Proposed, replaces the withdrawn ADR-3', 'No longer withdrawn', 'Nooit ingetrokken']],
].flatMap(([kind, all]) => all.map((status) => [status, kind]));

test('a status gives a mark only when it starts with a known word and the rest is empty or a known form', () => {
  for (const [status, kind] of STATUSES) assert.equal(statusKind(status), kind, status);
});

test('the known forms after the word: a date, a reference to an ADR, a link as its words, and no comment', () => {
  for (const s of ['Accepted.', 'Accepted (2026-01-31)', 'Accepted on 31 January 2026', 'Geaccepteerd op 31 januari 2026', 'Accepted, 31-01-2026', 'Accepted January 31, 2026', 'Accepted 2026-01-31, supersedes ADR 0002', 'Accepted, supersedes [ADR-0002](0002-x.md)', 'Accepted <!-- or: Proposed -->']) assert.equal(statusKind(s), 'holds', s);
  for (const s of ['Superseded by [ADR-7](0007-x.md)', 'Withdrawn (on 2026-01-31)', 'Deprecated, by ADR-7']) assert.equal(statusKind(s), 'withdrawn', s);
  for (const s of ['Accepted 2026', 'Accepted by the team', 'Accepted, supersedes ADR-2 in part', 'Accepted [not](x.md)', 'Unaccepted', 'Acceptedness']) assert.equal(statusKind(s), null, s);
});

test('the mark, the buttons and the server say the same about every status', () => {
  for (const [status, kind] of STATUSES) {
    const docs = cardDocs([['0007-x.md', `# T\n\nStatus: ${status}\n\nText.`]]);
    const gone = kind === 'withdrawn';
    assert.equal(/>Withdrawn<\/span>/.test(cardsOf(docs)), gone, status);
    assert.equal(/data-req="withdraw"/.test(requestHtml(docs[0], 'adr', { requests: [], ago: () => '', req: null })), !gone, status);
    assert.match(requestHtml(docs[0], 'adr', { requests: [], ago: () => '', req: null }), /data-req="change"/, status);
    const click = () => requestFrom({ docs: [{ id: 'adr', docs }], body: { kind: 'withdraw', tab: 'adr', path: docs[0].path, version: docs[0].version, text: 'Why.' } });
    if (gone) assert.throws(click, /withdrawn already/, status);
    else assert.equal(click().kind, 'withdraw', status);
  }
});

test('statusKind says nothing when the words point both ways or are denied, so the card shows the status as written', () => {
  for (const s of ['Accepted, later withdrawn', 'Accepted, replaces the withdrawn ADR-3', 'Accepted; ADR-0003 is superseded by this one', 'Decided against', 'Decided not to do this', 'Besloten dit niet te doen', 'Not superseded', 'Niet ingetrokken']) {
    assert.equal(statusKind(s), null, s);
    assert.ok(oneCard(['a.md', `# T\n\nStatus: ${s}`]).includes(`<span class="tag" id="mark-docs%2Fadr%2Fa.md">${s}</span>`), s);
  }
});

// Documents as the server gives them, from the text of the files.
const cardDocs = (files) => readDocs(answer({ entries: files.map(([name, text, over]) => entry(name, text, over)) }), 'o/r')[0].docs;
const cardsOf = (docs, requests = [], id = 'adr', name = 'ADR') => docsHtml({ repo: 'o/r', name: 'Shop' }, { project: 'demo' }, { id, name, docs, groups: null }, null, '', { ...uiOf({}), requests });
const oneCard = (file, requests) => cardsOf(cardDocs([file]), requests).match(/<li class="rule[\s\S]*?<\/li>/)[0];
const asked = (state) => [{ n: 1, path: 'docs/adr/0007-x.md', state }];

test('a card shows the number from the file name, the title, the first paragraph and the mark', () => {
  const html = oneCard(['0007-x.md', '# The title\n\nStatus: Accepted\n\nThe first paragraph.\n\nThe second.']);
  assert.match(html, /<span class="ref">0007<\/span><span class="tag later">No short version yet<\/span><span class="tag holds" id="mark-docs%2Fadr%2F0007-x\.md"><span aria-hidden="true">✓<\/span> In force<\/span>/);
  assert.match(html, /<strong><a href="#\/demo\/adr\/0007-x\.md" aria-describedby="mark-docs%2Fadr%2F0007-x\.md">The title<\/a><\/strong><p>The first paragraph\.<\/p><p class="ask-short">/);
  assert.doesNotMatch(html, /second/);
  assert.doesNotMatch(oneCard(['plain.md', '# T\n\nText.']), /class="ref"/);
});

test('a request wins over the status in the file: taken or new is being changed, with a pull request it waits for you', () => {
  for (const status of ['Accepted', 'Withdrawn', 'Proposed']) {
    const file = ['0007-x.md', `# T\n\nStatus: ${status}\n\nText.`];
    for (const state of ['new', 'taken']) assert.match(oneCard(file, asked(state)), /class="rule">[\s\S]*<span class="tag making" id="[^"]*">Being changed<\/span>/, `${status} ${state}`);
    const pr = oneCard(file, asked('pr'));
    assert.match(pr, /class="rule asks">[\s\S]*<span class="tag waits" id="[^"]*">Waits for you<\/span>/, status);
    assert.doesNotMatch(pr, /In force|Withdrawn|Proposed/);
  }
  assert.match(oneCard(['0007-x.md', '# T\n\nStatus: Accepted'], asked('closed')), /In force/);
});

test('a withdrawn document has a neutral mark, an unknown status is shown as written, and no status is no mark', () => {
  assert.match(oneCard(['a.md', '# T\n\nStatus: Superseded by ADR-7']), /class="rule gone">[\s\S]*<span class="tag" id="[^"]*">Withdrawn<\/span>/);
  assert.match(oneCard(['a.md', '# T\n\nStatus: Trial until March']), /<span class="tag" id="[^"]*">Trial until March<\/span>/);
  // The one mark it has says nothing about a status.
  assert.deepEqual(oneCard(['a.md', '# T\n\nText.']).match(/class="tag[^"]*">[^<]*/g), ['class="tag later">No short version yet']);
});

test('a document too large shows its title and says so', () => {
  const html = oneCard(['0007-big.md', '# Big', { object: blob('# Big', { byteSize: 5_000_000 }) }]);
  assert.match(html, />0007-big\.md<\/a><\/strong><p class="muted">This document is too large, or is not text, to show here\.<\/p>/);
});

test('text from a document is made safe on its card', () => {
  const html = oneCard(['0007-"><img src=x>.md', '# <img src=x onerror=title>\n\nStatus: <img src=x onerror=status>\n\nA `<img src=x onerror=text>` here.']);
  assert.doesNotMatch(html, /<img/);
  for (const name of ['title', 'status', 'text']) assert.ok(html.includes(`onerror=${name}&gt;`), name);
});

test('ADR and Design system give the same markup for the same documents, apart from the name of the screen', () => {
  const docs = cardDocs([['0001-a.md', '# A\n\nStatus: Accepted\n\nText.'], ['b.md', '# B\n\nStatus: Draft']]);
  const without = (html) => html.replace(/<header class="screen-head">[\s\S]*?<\/header>/, '');
  const adr = without(cardsOf(docs, [], 'adr', 'ADR'));
  const design = without(cardsOf(docs, [], 'design', 'Design system'));
  assert.equal(design.replaceAll('/demo/design/', '/demo/adr/').replaceAll('Search in Design system', 'Search in ADR').replaceAll('data-tab="design"', 'data-tab="adr"'), adr);
  assert.match(cardsOf(docs, [], 'design', 'Design system'), /<header class="screen-head"><h1>Design system<\/h1>/);
});

test('the list and the Security file start with the head of their screen', () => {
  const d = { repo: 'example/demo', name: 'Demo', ...demoProject().github() };
  const [adr, , security] = d.docs;
  assert.match(docsHtml(d, { project: 'demo' }, adr, null, '', uiOf({})), /^<div class="docs docs-cards"><header class="screen-head"><h1>ADR<\/h1>/);
  assert.match(docsHtml(d, { project: 'demo' }, security, null, '', uiOf({})), /^<div class="docs docs-security"><header class="screen-head"><h1>Security<\/h1>/);
  assert.doesNotMatch(docsHtml(d, { project: 'demo' }, adr, adr.docs[0].name, '', uiOf({})), /screen-head/);
});

test('every mark of a card is in the demo', () => {
  const d = { repo: 'example/demo', ...demoProject().github() };
  const requests = demoProject().requests().map((r) => ({ ...r, state: r.status }));
  const html = d.docs.slice(0, 2).map((t) => docsHtml(d, { project: 'demo' }, t, null, '', { ...uiOf({}), requests })).join('');
  for (const mark of ['In force', 'Withdrawn', 'Being changed', 'Waits for you', '>Proposed<']) assert.ok(html.includes(mark), mark);
});

test('the comparison with the baselines is read as a document; one that is too large, or no file at all, has no text', () => {
  const read = (baselines) => readBaselines({ defaultBranchRef: { name: 'main' }, baselines }, 'o/r');
  assert.equal(read(null), null);
  assert.equal(read(undefined), null);
  assert.equal(read({ oid: 'a', byteSize: 3, isBinary: false, isTruncated: false, text: 'abc' }).text, 'abc');
  assert.equal(read({ oid: 'a', byteSize: 900_000, isBinary: false, isTruncated: false, text: 'abc' }).text, null);
  assert.equal(read({ oid: 'a', byteSize: 3, isBinary: false, isTruncated: true, text: 'a' }).text, null);
  // Something of that name that is not a file, such as a folder, is there but cannot be read.
  assert.equal(read({ entries: [] }).text, null);
});

const changedTab = () => ({ id: 'adr', name: 'ADR', groups: null, docs: [['a.md', 'Alpha', null], ['b.md', 'Beta', { kind: 'new', at: '2026-06-04T10:00:00Z' }], ['c.md', 'Gamma', { kind: 'changed', at: '2026-06-07T10:00:00Z' }]].map(([name, title, changed]) => ({ name, path: `docs/adr/${name}`, title, text: title, status: null, short: null, ...(changed && { changed }) })) });
const changedScreen = (since, recent) => docsHtml({ repo: 'o/r', changes: { since, decisions: {} } }, { project: 'p', view: 'adr' }, changedTab(), undefined, '', { href: () => '#', ic: () => '', requests: [], recent, now: Date.parse('2026-06-10T10:00:00Z') });
const plain = (html) => html.replace(/<[^>]*>/g, '');

test('the filter shows the cards that changed, with their number, and each says when', () => {
  const all = changedScreen('2026-01-01T00:00:00Z', false);
  assert.match(plain(all), /All 3Changed in 14 days 2/);
  assert.match(plain(all), /Alpha[\s\S]*Beta[\s\S]*New 6 days ago[\s\S]*Gamma[\s\S]*Changed 3 days ago/);
  assert.doesNotMatch(all, /Showing what changed only/);
  const only = changedScreen('2026-01-01T00:00:00Z', true);
  assert.doesNotMatch(only, /Alpha/);
  assert.match(plain(only), /Beta[\s\S]*Gamma/);
  assert.match(plain(only), /Showing what changed only\. Show all/);
  assert.match(only, /data-docs-changed="1" aria-pressed="true"/);
});

test('while the board looks for less than 14 days the filter says since when', () => {
  assert.match(plain(changedScreen('2026-06-01T12:00:00Z', false)), /Changed since 1 Jun 2/);
  assert.match(plain(changedScreen('2026-05-27T09:00:00Z', false)), /Changed in 14 days 2/);
});

test('without knowing what changed there is no filter and no number', () => {
  const html = docsHtml({ repo: 'o/r' }, { project: 'p', view: 'adr' }, changedTab(), undefined, '', { href: () => '#', ic: () => '', requests: [], recent: true });
  assert.doesNotMatch(html, /data-docs-changed/);
  assert.match(plain(html), /Alpha/);
});


test('under the filter only the changed cards that hold for the whole product are counted as more', () => {
  const map = '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n';
  const rule = (name, part, changed) => ({ name, path: `docs/adr/${name}`, title: name, text: `# ${name}\n\nPart: ${part}\n`, status: null, short: null, ...(changed && { changed: { kind: 'new', at: '2026-06-04T10:00:00Z' } }) });
  const tab = { id: 'adr', name: 'ADR', groups: null, docs: [rule('a.md', 'Cart', true), rule('b.md', 'Whole product', true), rule('c.md', 'Whole product')] };
  const said = (recent) => plain(docsHtml({ repo: 'o/r', map: { text: map }, changes: { since: '2026-01-01T00:00:00Z', decisions: {} } }, { project: 'p', view: 'adr' }, tab, undefined, '', { href: () => '#', ic: () => '', requests: [], part: 'm:Cart', recent }));
  assert.match(said(false), /2 more hold for the whole product/);
  assert.match(said(true), /1 more that changed holds for the whole product/);
  tab.docs[1].changed = undefined;
  assert.match(said(true), /No others that changed hold for the whole product\./);
  assert.doesNotMatch(said(true), /No others hold/);
  assert.match(said(false), /2 more hold for the whole product/);
});

test('a card that waits for you is named while the choice or the part hides it', () => {
  const map = '# Parts\n\n## Shop\nSells.\n- place: middle\n\n## Cart\nHolds.\n- place: in Shop, module\n';
  const tab = changedTab();
  const requests = [{ path: 'docs/adr/a.md', tab: 'adr', state: 'pr', n: 1, pr: { number: 3 } }];
  const screen = (more) => docsHtml({ repo: 'o/r', map: { text: map }, changes: { since: '2026-01-01T00:00:00Z', decisions: {} } }, { project: 'p', view: 'adr' }, tab, undefined, '', { href: () => '#', ic: () => '', requests, ...more });
  assert.doesNotMatch(screen({}), /This filter hides/);
  assert.match(plain(screen({ recent: true })), /This filter hides 1 card that waits for you: “Alpha”\. Show all/);
  assert.match(screen({ recent: true }), /<button type="button" class="quiet" data-docs-changed="">Show all/);
  // The part hides it the same way, and then the button takes the part off.
  assert.match(screen({ part: 'm:Cart' }), /This filter hides[\s\S]*?<button type="button" class="quiet" data-part-show="">Show all/);
});
