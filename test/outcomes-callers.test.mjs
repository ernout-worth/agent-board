// The places that use the outcomes, not the helpers: the ticket panel, the security report, Home, the problems of a project,
// the demo server and `team.mjs check-lookback`. Everything here is invented. The page files touch the document when they load, so it is faked first.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const element = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, style: {}, dataset: {}, innerHTML: '', textContent: '' });
globalThis.document = { getElementById: element, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.location = { hash: '' };
globalThis.window = globalThis;

const { buildBoard } = await import('../src/board.mjs');
const { readLocal } = await import('../src/project.mjs');
const { securitySection } = await import('../public/report-view.js');
const { state } = await import('../public/shared.js');
const { ticketHtml } = await import('../public/ticket.js');
const { homeHtml } = await import('../public/home.js');
const { issue, pull } = await import('./demo.mjs');

const sha = 'a'.repeat(40);
const finding = (title, over = {}) => ({ severity: 'minor', kind: 'bug', title, plain: 'Plain.', why: 'Why.', comment: 'Fix.', status: 'open', ...over });
const report = (titles) => ({ pr: 5, headSha: sha, model: 'claude-opus-5-5', createdAt: '2026-01-01T00:00:00Z', summary: 'Invented summary.', checked: ['x'], wouldMerge: true, findings: titles.map((t) => finding(t)) });
const outcome = (over) => ({ pr: 5, report: 'review', title: 'Review point', outcome: 'here', note: 'Invented line.', ...over });
const outcomes = { 5: [outcome(), outcome({ report: 'security', title: 'Secure point', outcome: 'learn', note: 'Invented agreement.' })] };

function boardOf() {
  const b = buildBoard({ repo: 'x/y', issues: [issue(1, 'A-1 · One', { labels: ['status:ready'] })], prs: [pull(5, 'A-1 · One', { closes: [1], headSha: sha })], sessions: [], reports: { 5: report(['Review point']) }, security: { 5: report(['Secure point']) }, outcomes });
  const d = { id: 'p', name: 'P', repo: 'x/y', code: 'P1', briefs: [], plans: [], steps: null, readme: null, docs: [], releases: null, reviewStats: null, securityRole: true, ...b };
  state.data = d;
  return d;
}

test('the ticket panel shows the outcome of a review point and of a security point', () => {
  const d = boardOf();
  const card = d.cards.find((c) => c.pr?.number === 5);
  const html = ticketHtml(card, d, { project: 'p' });
  assert.match(html, /<strong>Only here<\/strong>: Invented line\./);
  assert.match(html, /<strong>Learned from<\/strong>: Invented agreement\./);
  // A review outcome is not shown at the security point, and the other way round.
  const swapped = ticketHtml({ ...card, outcomes: [outcome({ report: 'security' }), outcome({ title: 'Secure point' })] }, d, { project: 'p' });
  assert.doesNotMatch(swapped, /Only here|Learned from/);
});

test('the security section shows the outcome of a security point on its own', () => {
  const d = boardOf();
  const card = d.cards.find((c) => c.pr?.number === 5);
  const html = securitySection({ ...card, securityCurrent: true, securitySessions: [] }, () => 'now', (m) => m, () => '', true);
  assert.match(html, /<strong>Learned from<\/strong>: Invented agreement\./);
  assert.doesNotMatch(html, /Only here/);
});

test('Home shows the look-back under a plan that has outcomes', () => {
  const d = boardOf();
  d.plans = [{ slug: 'one', body: '# Plan', tickets: 1, security: null, outcomes: outcomes[5], lookback: '## In short\nInvented look-back text.' }];
  const html = homeHtml(d, { project: 'p' });
  assert.match(html, /<h3>Look-back<\/h3>/);
  assert.match(html, /Only here<\/strong>: 1 point/);
  assert.match(html, /Invented look-back text\./);
  d.plans = [{ slug: 'one', body: '# Plan', tickets: 1, security: null, outcomes: [], lookback: null }];
  assert.doesNotMatch(homeHtml(d, { project: 'p' }), /Look-back/);
});

async function inFolder(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-board-callers-'));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('reading a project: a broken outcomes.json is one notice, and the other plan is still read', () => inFolder(async (root) => {
  for (const [slug, file] of [['good', JSON.stringify({ outcomes: [outcome()] })], ['bad', '{ not json']]) {
    await mkdir(join(root, 'data', 'p', 'plans', slug), { recursive: true });
    await writeFile(join(root, 'data', 'p', 'plans', slug, 'plan.md'), '# Plan');
    await writeFile(join(root, 'data', 'p', 'plans', slug, 'outcomes.json'), file);
  }
  const local = await readLocal({ id: 'p', name: 'P', dir: join(root, 'nowhere') }, root);
  assert.equal(local.notices.length, 1);
  assert.match(local.notices[0], /plan bad/);
  assert.deepEqual(local.problems, []);
  assert.equal(local.plans.find((p) => p.slug === 'good').outcomes.length, 1);
}));

test('the demo server puts the outcomes on the ticket of their pull request', async () => {
  const port = 20000 + Math.floor(Math.random() * 30000);
  const server = spawn('node', ['server.mjs', '--demo'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  try {
    let data;
    for (let i = 0; i < 50 && !data; i++) {
      data = await fetch(`http://127.0.0.1:${port}/api/projects/demo`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!data) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(data, 'the demo server did not answer');
    assert.ok(data.cards.find((c) => c.pr?.number === 429).outcomes.length >= 3);
    assert.deepEqual(data.cards.find((c) => c.pr?.number === 423).outcomes, []);
    assert.ok(data.plans[0].outcomes.length >= 3);
  } finally {
    server.kill();
  }
});

test('`check-lookback` runs from the command line: a good file passes, a wrong one fails with a line per fault', () => inFolder(async (dir) => {
  await cp(new URL('../team/', import.meta.url), `${dir}/team`, { recursive: true, filter: (f) => !f.endsWith('my-rules.md') });
  for (const f of ['team.mjs', 'src', 'public']) await cp(new URL(`../${f}`, import.meta.url), `${dir}/${f}`, { recursive: true });
  await writeFile(`${dir}/config.json`, JSON.stringify({ port: 4999, projects: [{ id: 'p', name: 'P', code: 'P1AB' }] }));
  await mkdir(`${dir}/data/p/reviews`, { recursive: true });
  await mkdir(`${dir}/data/p/plans/one`, { recursive: true });
  await writeFile(`${dir}/data/p/reviews/5.json`, JSON.stringify(report(['Review point'])));
  const put = (list) => writeFile(`${dir}/data/p/plans/one/outcomes.json`, JSON.stringify({ outcomes: list }));
  const run = () => new Promise((resolve) => execFile('node', ['team.mjs', 'check-lookback', 'p', 'one'], { cwd: dir }, (e, out, err) => resolve({ code: e?.code ?? 0, out, err })));
  await put([outcome()]);
  const good = await run();
  assert.equal(good.code, 0);
  assert.match(good.out, /complete/);
  await put([outcome({ title: 'Not there' }), outcome({ outcome: 'later' })]);
  const bad = await run();
  assert.notEqual(bad.code, 0);
  assert.match(bad.err, /has no point called "Not there"/);
  assert.match(bad.err, /"outcome" must be one of/);
}));
