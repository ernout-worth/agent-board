// What a pull request is about: the three fields of the review report, the names a part may have, and the top of the panel.
// Everything here is invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { fixInstructions, fixRequest, squashMessage } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { partNames, reportProblems, startInstructions } from '../src/team.mjs';
import { issue, pull } from './demo.mjs';
import { removeTempDir } from './temp-dir.mjs';

/** The invented account that reads, and opened what these answers hold. */
const WHO = { __typename: 'User', login: 'invented' };

// The pages hook their buttons at load; this gives them somewhere to hook to. Only the markup is looked at.
const element = () => ({ addEventListener() {}, querySelectorAll: () => [] });
globalThis.document ??= { getElementById: element };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { aboutOf, aboutHtml } = await import('../public/about.js');
const { ticketHtml } = await import('../public/ticket.js');
const { state } = await import('../public/shared.js');

const template = JSON.parse(await readFile(new URL('../team/templates/review.json', import.meta.url), 'utf8'));
const sha = 'a'.repeat(40);
const pr = { number: 27, headSha: sha };
const good = { ...template, headSha: sha };
const MAP = '# Parts\n\n## Customer\nBuys.\n- place: left, outside\n\n## Shop\nSells.\n\n## Stock\nCounts.\n';
const one = (report, re, options) => {
  const p = reportProblems(report, pr, options);
  assert.equal(p.length, 1, p.join(' | '));
  assert.match(p[0], re);
};

test('the example report has the three fields and is accepted', () => {
  assert.equal(template.about.length, 2);
  assert.ok(template.part && template.verdictLine);
  assert.deepEqual(reportProblems(good, pr), []);
  assert.deepEqual(reportProblems(good, pr, { parts: ['Shop'] }), []);
});

test('a missing or badly formed field gets its own message', () => {
  const { part, about, verdictLine, ...without } = good;
  one({ ...without, about, verdictLine }, /"part" is missing/);
  one({ ...without, part, verdictLine }, /"about" must be a list of two or three/);
  one({ ...without, part, about }, /"verdictLine" is missing/);
  const sentences = (...list) => ({ ...good, about: list });
  one(sentences('One.'), /two or three/);
  one(sentences('One.', 'Two.', 'Three.', 'Four.'), /two or three/);
  one({ ...good, about: 'One. Two.' }, /two or three/);
  assert.deepEqual(reportProblems(sentences('x'.repeat(160), 'Two.', 'Three.'), pr), []);
  one(sentences('One.', ' '), /sentence 2 of "about" is missing/);
  one(sentences('x'.repeat(161), 'Two.'), /sentence 1 of "about" is 161 characters; use at most 160/);
  one(sentences('One.', 'Look at `x`.'), /sentence 2 of "about" must be one line without code/);
  one(sentences('One.\nMore.', 'Two.'), /sentence 1 of "about" must be one line/);
  one({ ...good, verdictLine: 'x'.repeat(161) }, /"verdictLine" is 161 characters/);
  one({ ...good, verdictLine: 'Fine `x`.' }, /"verdictLine" must be one line/);
  one({ ...good, verdictLine: 'Fine.\nReally.' }, /"verdictLine" must be one line/);
});

test('the report of the security specialist has none of the three', () => {
  const { part, about, verdictLine, wouldMerge, conventions, ...security } = good;
  security.findings = [{ ...security.findings[0], kind: 'security' }];
  assert.deepEqual(reportProblems(security, pr, { security: true, parts: ['Shop'] }), []);
});

test('the names a part may have come from the map, else the epic, else the reviewer', () => {
  const epics = [{ number: 3, name: 'Returns' }];
  assert.deepEqual(partNames({ map: { text: MAP }, epics }, { epic: 3 }), ['Shop', 'Stock']);
  assert.deepEqual(partNames({ map: null, epics }, { epic: 3 }), ['Returns']);
  assert.deepEqual(partNames({ map: null, epics }, { epic: null }), []);
  assert.deepEqual(partNames({ map: null }, null), []);
  one({ ...good, part: 'Customer' }, /"part" is "Customer"; use one of "Shop", "Stock"/, { parts: ['Shop', 'Stock'] });
  assert.deepEqual(reportProblems({ ...good, part: 'x'.repeat(40) }, pr, { parts: [] }), []);
  one({ ...good, part: 'x'.repeat(41) }, /"part" is 41 characters; use at most 40/, { parts: [] });
  // Without a list any name is right: a part that was renamed later holds nothing back.
  assert.deepEqual(reportProblems({ ...good, part: 'x'.repeat(80) }, pr), []);
});

test('the start of the reviewer names the parts', () => {
  const settings = { roles: { lead: { model: 'made-up-sonnet', effort: 'medium' }, reviewer: { model: 'made-up-opus', effort: 'high' } } };
  const card = { number: 3, key: 'A-3', name: 'Three', url: 'u', waitsOn: [], dependsOn: [], pr: { number: 5, url: 'p', headSha: sha } };
  const said = (parts) => {
    const r = startInstructions({ role: 'reviewer', project: { id: 'demo', name: 'Demo', repo: 'example/demo', dir: '/x' }, target: { card }, settings, boardDir: '/board', parts });
    return r.then?.message ?? r.prompt;
  };
  assert.match(said(['Shop', 'Stock']), /The "part" of your report is one of: "Shop", "Stock"\./);
  assert.match(said([]), /your own name for the part of the solution, at most 40 characters/);
});

test('`start reviewer` and `check-report` use the parts of the map', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-about-'));
  try {
    await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
    for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
    const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
    const issues = { data: { viewer: WHO, repository: { isPrivate: true, issues: page([{ number: 2, title: 'A-1 · One', url: 'https://example.test/2', state: 'OPEN', stateReason: null, body: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', closedAt: null, labels: { nodes: [] }, subIssues: { nodes: [] }, author: WHO }]) } } };
    const prs = { data: { repository: { pullRequests: page([{ number: 5, title: 'A-1 · One', url: 'https://example.test/pull/5', state: 'OPEN', isDraft: false, body: 'Closes #2', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: 'a-1', headRefOid: sha, mergeCommit: null, additions: 1, deletions: 1, changedFiles: 1, files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'src/invented.js', changeType: 'MODIFIED' }] }, closingIssuesReferences: { nodes: [{ number: 2, repository: { nameWithOwner: 'x/y' } }] }, commits: { nodes: [] }, author: WHO, isCrossRepository: false, headRepositoryOwner: WHO }]) } } };
    const map = JSON.stringify({ url: 'https://example.test/map', content: Buffer.from(MAP).toString('base64'), version: 'v' });
    await mkdir(`${dir}/bin`);
    await writeFile(`${dir}/bin/gh`, `#!${process.execPath}\nconst a = process.argv.slice(2);\nconst q = a.find((x) => x.startsWith('query=')) ?? '';\nif (q.includes('issues(first')) console.log(${JSON.stringify(JSON.stringify(issues))});\nelse if (q.includes('object(expression')) console.log('{"data":{"repository":{}}}');\nelse if (q.includes('pullRequests(first')) console.log(${JSON.stringify(JSON.stringify(prs))});\nelse if (String(a[1]).endsWith('contents/docs/map.md')) console.log(${JSON.stringify(map)});\nelse process.exit(1);\n`);
    await chmod(`${dir}/bin/gh`, 0o755);
    await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'p', name: 'P', code: 'P1AB', repo: 'x/y', dir: `${dir}/code` }] }));
    await mkdir(`${dir}/data/p/reviews`, { recursive: true });
    const run = (...args) => new Promise((resolve) => execFile('node', ['team.mjs', ...args], { cwd: dir, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, AGENT_BOARD_SESSIONS: `${dir}/sessions` } }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
    const started = await run('start', 'reviewer', 'p', 'A-1', '--lead', 'claude-opus-5-5', 'xhigh');
    assert.equal(started.code, 0, started.err);
    assert.match(JSON.parse(started.out).prompt, /is one of: "Shop", "Stock"\./);
    const check = async (part) => {
      await writeFile(`${dir}/data/p/reviews/5.json`, JSON.stringify({ ...good, pr: 5, part }));
      return run('check-report', 'p', '5');
    };
    const wrong = await check('Warehouse');
    assert.notEqual(wrong.code, 0);
    assert.match(wrong.err, /"part" is "Warehouse"; use one of "Shop", "Stock"/);
    const right = await check('Stock');
    assert.equal(right.code, 0, right.err);
  } finally {
    await removeTempDir(dir);
  }
});

const report = { headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'Invented conclusion.', checked: [], findings: [], part: 'Shop & <Till>', about: ['First <b>sentence</b>.', 'Second sentence.'], verdictLine: 'Invented line.' };
const panel = (rep, over = {}, closed = {}) => {
  const b = buildBoard({ repo: 'x/y', issues: [{ ...issue(1, 'A-1 · One'), ...closed }], prs: [pull(5, 'A-1 · One', { closes: [1], headSha: sha, ...over })], sessions: [], reports: rep ? { 5: rep } : {} });
  state.data = { id: 'p', ...b, briefs: [], securityRole: false };
  const card = b.cards[0];
  return { column: card.column, html: ticketHtml(card, state.data, { project: 'p', view: 'board', item: card.id }) };
};

test('the panel of a card in Your review starts with what it is about', () => {
  const { column, html } = panel(report);
  assert.equal(column, 'review');
  const sections = [...html.matchAll(/<section[^>]*><h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]);
  assert.equal(sections[0], 'What it is about');
  assert.match(html, /<span class="muted">Part of<\/span> <span class="tag part">Shop &amp; &lt;Till&gt;<\/span>/);
  assert.match(html, /<p class="about-text">First &lt;b&gt;sentence&lt;\/b&gt;\. Second sentence\.<\/p>/);
  assert.doesNotMatch(html, /No summary yet|<b>sentence/);
});

test('an older report says there is no summary yet, and takes nothing from the ticket', () => {
  const { part, about, verdictLine, ...old } = report;
  assert.match(panel(old).html, /<p class="about-none">No summary yet: this review is from before reviewers wrote one\./);
  assert.deepEqual(aboutOf(old), { part: '', about: [] });
  const noPart = aboutHtml({ ...report, part: ' ' });
  assert.match(noPart, /Second sentence/);
  assert.doesNotMatch(noPart, /Part of|No summary/);
});

test('the other columns do not have it', () => {
  for (const [column, rep, over, closed] of [['prereview', null], ['building', report, { isDraft: true }], ['done', report, { state: 'MERGED' }, { state: 'CLOSED', closedAt: '2026-01-02T00:00:00Z' }]]) {
    const x = panel(rep, over, closed);
    assert.equal(x.column, column);
    assert.doesNotMatch(x.html, /What it is about/);
  }
});

test('the three fields stay out of the message for the coder and out of the commit of a merge', () => {
  const p = { number: 5, headSha: sha, state: 'OPEN', title: 'One', url: 'u' };
  const rep = { ...good, pr: 5, part: 'Hidden part', about: ['Hidden one.', 'Hidden two.'], verdictLine: 'Hidden line.' };
  const fix = fixRequest({ pr: p, report: rep, picked: [0], note: 'note' });
  const card = { pr: p, sessions: [], key: 'A-1' };
  assert.doesNotMatch(fixInstructions({ project: { id: 'p' }, card, fix: { ...fix, pr: 5 }, boardDir: '/b' }).message, /Hidden/);
  assert.doesNotMatch(JSON.stringify(fix), /Hidden/);
  assert.doesNotMatch(JSON.stringify(squashMessage(p, ['One\n\nBody'])), /Hidden/);
});
