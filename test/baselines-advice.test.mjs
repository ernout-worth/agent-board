import assert from 'node:assert/strict';
import { test } from 'node:test';
import './no-github.mjs';
import { adviceOf, productionBuilds } from '../public/baselines-advice.js';
import { parseBaselines } from '../public/baselines.js';
import { baselinesFact, baselinesHtml, baselinesOf } from '../public/baselines-view.js';
import { envCardsHtml } from '../public/releases-view.js';
import { waitingOf } from '../public/decision.js';
import { countOf } from '../public/overview.js';
import { requestBody, requestTitle } from '../src/request-issue.mjs';
import { requestFrom, requestInstructions, requestsOnPage } from '../src/requests.mjs';

const line = (code, rest) => `- ${code} [Item ${code}](https://example.test/${code}): ${rest}`;
const PAST = 'covered. Risk 1. Checked: 2026-08-28. Check again: every 3 months, people leave.';
const section = (name, date, ...lines) => [`## [${name}](https://example.test/x), version 1`, ...(date ? [`Compared: ${date}, by the security specialist.`] : []), '', ...lines, ''];
const FILE = [...section('Alpha', '2026-08-28', line('A1', PAST), line('A2', PAST)), ...section('Beta', '2026-12-12', line('B1', 'covered. Risk 1.'))].join('\n');
const NOW = Date.parse('2027-01-01T12:00:00');
const build = (at, built = at.slice(0, 10).replaceAll('-', ''), status = 'ahead') => ({ kind: 'build', at: `${at}T14:00:00`, built, status });
const env = (rows, over = {}) => ({ name: 'production', kind: 'production', rows, more: false, error: null, ...over });
const releases = (...environments) => ({ environments, error: null });
const lists = (text = FILE) => parseBaselines(text).lists;
const advice = (over = {}) => adviceOf({ lists: lists(), releases: releases(env([build('2026-12-28')])), ...over });
const names = (of) => of.map((l) => l.name);
const inZone = (zone, run) => {
  const before = process.env.TZ;
  try {
    process.env.TZ = zone;
    return run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
};

test('a build on a later day than a comparison gives the advice, on the same day or before it not', () => {
  const on = (day) => names(advice({ releases: releases(env([build(day)])) }).offer);
  assert.deepEqual(on('2026-12-13'), ['Alpha', 'Beta']);
  assert.deepEqual(on('2026-12-12'), ['Alpha']);
  assert.deepEqual(on('2026-12-11'), ['Alpha']);
  assert.deepEqual(on('2026-08-28'), []);
  assert.deepEqual(on('2026-08-27'), []);
});

test('the day of a build is that of the computer the board runs on', () => {
  const rows = releases(env([{ kind: 'build', at: '2026-12-12T11:30:00Z', built: 'a', status: 'ahead' }]));
  assert.deepEqual(inZone('Pacific/Auckland', () => productionBuilds(rows).days), ['2026-12-13']);
  assert.deepEqual(inZone('America/Lima', () => productionBuilds(rows).days), ['2026-12-12']);
});

test('only environments of the kind production count, and the newest build of all', () => {
  const other = [env([build('2026-12-30')], { kind: null }), env([build('2026-12-30')], { name: 'test', kind: 'test' }), env([build('2026-12-30')], { kind: 'sandbox' })];
  assert.equal(advice({ releases: releases(...other) }).offer.length, 0);
  const two = advice({ releases: releases(env([build('2026-09-01')]), env([build('2026-12-20')], { name: 'shop' }), ...other) });
  assert.deepEqual([two.build, two.since.size, [...two.since.values()]], ['2026-12-20', 2, [2, 1]]);
});

test('a build that was rolled back does not count: the one that stands does, with its own day', () => {
  const rows = [build('2026-12-28', 'aaa', 'behind'), build('2026-12-20', 'bbb'), build('2026-09-10', 'aaa'), build('2026-08-01', 'ccc')];
  assert.deepEqual(productionBuilds(releases(env(rows))).days, ['2026-09-10', '2026-08-01']);
  assert.deepEqual(names(advice({ releases: releases(env(rows)) }).offer), ['Alpha']);
  // Back to a commit that was never a build among what was read: nothing older is known to stand.
  assert.deepEqual(productionBuilds(releases(env([build('2026-12-29', 'ddd'), build('2026-12-28', 'zzz', 'behind'), build('2026-12-20', 'bbb')]))).days, ['2026-12-29']);
});

test('changes without a build, no production and no build say nothing', () => {
  const change = { kind: 'change', at: '2026-12-28T14:00:00' };
  for (const given of [releases(env([change])), releases(env([])), releases(), null]) {
    const a = advice({ releases: given });
    assert.deepEqual([a.offer, [...a.since.values()].filter(Boolean)], [[], []]);
  }
});

test('a baseline never compared, replaced or no longer used is left alone, and a project without one gets no advice', () => {
  const text = [...section('Alpha', '2026-08-28', line('A1', PAST)),
    ...section('Never', null, line('N1', 'not looked at.')),
    '## [Old](https://example.test/x), version 1', 'Compared: 2026-08-28, by the security specialist.', 'No longer used since: 2026-09-01.', '', line('O1', PAST), ''].join('\n');
  assert.deepEqual(names(advice({ lists: lists(text) }).offer), ['Alpha']);
  assert.equal(advice({ lists: lists(text) }).since.size, 1);
  const replaced = [...section('Alpha', '2026-08-28', line('A1', PAST)), '## [Alpha](https://example.test/x), version 2', 'Compared: 2026-12-30, by the security specialist.', 'Replaces: version 1.', '', line('A1', PAST)].join('\n');
  assert.deepEqual(names(advice({ lists: lists(replaced) }).offer), []);
  assert.equal(advice({ lists: lists('# Security baselines\n\nNone.\n') }).offer.length, 0);
});

test('builds that could not be read give no advice, and each baseline says that it is not known', () => {
  for (const given of [{ environments: [], error: 'GitHub could not be read.' }, releases(env([], { error: 'no' }))]) {
    const a = advice({ releases: given });
    assert.deepEqual([a.builds, a.offer], [null, []]);
    assert.match(draw(page({ releases: given })), /Production builds since: not known/);
  }
});

const asked = (state, over = {}) => ({ n: 2, kind: 'check', lists: [{ name: 'Alpha', edition: '1' }, { name: 'Beta', edition: '1' }], state, at: '2026-12-31T10:00:00', pr: null, ...over });
const page = (over = {}, text = FILE) => ({ name: 'Shop', securityRole: true, privateRepo: true, cards: [], chats: [], choices: [], briefs: [], requests: [], releases: releases(env([build('2026-12-28')])), baselines: { text, version: 'b1', url: 'https://example.test/file' }, ...over });
const draw = (d, req = null) => baselinesHtml(d, baselinesOf(d, [1], NOW), { folds: {}, req });
const box = (html) => /<div class="advice[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
const big = (html) => [...html.matchAll(/<button type="button" data-req="check"/g)].length;

test('the advice names its day, its baselines and what comes along, with its two buttons and no second big one', () => {
  const html = draw(page());
  assert.match(box(html), /A good moment to compare again[\s\S]*merged on 28 Dec 2026, after the last comparison of these 2 baselines\. The 2 items to check again come along\./);
  assert.match(box(html), /data-req="check" data-baselines="\[\{&quot;name&quot;:&quot;Alpha&quot;[\s\S]*Ask to compare again<\/button>[\s\S]*data-req="aside"[\s\S]*Put aside<\/button>[\s\S]*It uses tokens and starts only after your click\.<\/p>/);
  assert.doesNotMatch(box(html), /stronger model/);
  assert.match(box(draw(page({ baselinesJob: { strong: true } }))), /It runs on a stronger model and costs more\./);
  assert.equal(big(html), 1);
  // The items past keep one way to be asked alone, together, and none each.
  assert.match(html, /class="quiet" data-req="check"[^>]*data-codes="A1,A2"[^>]*>Only check these 2<\/button>/);
  assert.match(html, /These 2 come along when you ask to compare again, at the top of this block\./);
  assert.doesNotMatch(html, /class="quiet small" data-req="check"/);
  assert.match(html, /<span>1 production build since<\/span>/);
  assert.match(draw(page({ releases: releases(env([build('2026-12-28'), build('2026-12-20')], { more: true })) })), /2 or more production builds since/);
  assert.match(box(draw(page({ releases: releases(env([build('2026-12-01')])) }))), /after the last comparison of Alpha, version 1\./);
});

test('without a build after the comparison only the terms speak', () => {
  const html = draw(page({ releases: releases(env([build('2026-08-01')])) }));
  assert.equal(box(html), '');
  assert.doesNotMatch(html, /production build/);
  assert.match(html, /Ask to check these 2 again[\s\S]*class="quiet small" data-req="check"/);
});

test('asked: the box and the items say where it stands, and only a ready comparison is amber', () => {
  for (const [state, words, item] of [['new', /You asked to compare again[\s\S]*Asked on 31 Dec 2026\. The lead starts/, 'Asked'], ['taken', /under way[\s\S]*Being compared/, 'Being checked'], ['pr', /new comparison is ready[\s\S]*Waits for you[\s\S]*PR #214[\s\S]*once you merge it/, 'Waits for you']]) {
    const html = draw(page({ requests: [asked(state, { pr: state === 'pr' ? { number: 214, url: null } : null })] }));
    assert.match(box(html), words);
    assert.doesNotMatch(html, /data-req="(check|aside)"/);
    assert.match(html, new RegExp(`<span class="at"><span class="tag [a-z]*">(<span aria-hidden="true">[^<]*</span> )?${item}</span></span></li>`), state);
    assert.equal(/class="tag waits/.test(box(html)), state === 'pr');
  }
});

test('closed without a merge or left out for a running request: it says so', () => {
  assert.match(box(draw(page({ requests: [asked('closed')] }))), /closed without merging, so nothing changed[\s\S]*Ask to compare again/);
  // Compared since, for example asked in the chat: the old request says nothing any more.
  assert.doesNotMatch(box(draw(page({ requests: [asked('closed', { at: '2026-08-01T10:00:00' })] }))), /closed without merging/);
  const items = { n: 1, kind: 'check', baseline: 'Alpha', edition: '1', codes: ['A1'], state: 'new', at: '2026-12-30T10:00:00' };
  const html = draw(page({ requests: [items] }));
  assert.match(box(html), /after the last comparison of Beta, version 1\.<\/p><p class="muted">Alpha, version 1 is left out: it is in a request that still runs\./);
  assert.match(html, /data-baselines="\[\{&quot;name&quot;:&quot;Beta&quot;,&quot;edition&quot;:&quot;1&quot;\}\]"/);
});

test('a list the advice leaves out keeps no big button beside it', () => {
  const both = [...section('Alpha', '2026-08-28', line('A1', PAST), line('A2', PAST), line('A3', PAST)), ...section('Beta', '2026-12-12', line('B1', PAST), line('B2', PAST))].join('\n');
  // Beta was compared after the build: its items do not come along, and its button is quiet.
  const after = draw(page({ releases: releases(env([build('2026-12-01')])) }, both));
  assert.equal(big(after), 1);
  assert.match(after, /class="quiet" data-req="check"[^>]*data-codes="B1,B2"[^>]*>Ask to check these 2 again</);
  // One item of Alpha is asked already, so the advice leaves Alpha out.
  const one = { n: 1, kind: 'check', baseline: 'Alpha', edition: '1', codes: ['A1'], state: 'new', at: '2026-12-30T10:00:00' };
  const held = draw(page({ requests: [one] }, both));
  assert.equal(big(held), 1);
  assert.match(held, /class="quiet" data-req="check"[^>]*data-codes="A2,A3"[^>]*>Ask to check the other 2 again</);
});

test('with no advice to give the page still says why, also when it was put aside', () => {
  const items = (n, baseline, code) => ({ n, kind: 'check', baseline, edition: '1', codes: [code], state: 'new', at: '2026-12-30T10:00:00' });
  const all = draw(page({ requests: [items(1, 'Alpha', 'A1'), items(2, 'Beta', 'B1')] }));
  assert.match(box(all), /Nothing to ask now: Alpha, version 1 and Beta, version 1 are in a request that still runs\./);
  assert.doesNotMatch(box(all), /<button/);
  const aside = draw(page({ baselinesAside: putAside, requests: [asked('closed'), items(3, 'Alpha', 'A1')] }));
  assert.match(box(aside), /You put the advice[\s\S]*closed without merging, so nothing changed[\s\S]*Alpha, version 1 is left out: it is in a request that still runs\./);
  // "After all" asks only what no running request holds.
  assert.match(box(aside), /data-baselines="\[\{&quot;name&quot;:&quot;Beta&quot;,&quot;edition&quot;:&quot;1&quot;\}\]"/);
});

test('put aside says nothing when no build came after a comparison', () => {
  const d = page({ baselinesAside: putAside, releases: releases(env([build('2026-08-01')])) });
  assert.equal(box(draw(d)), '');
});

test('of several requests for whole baselines the newest counts', () => {
  assert.equal(advice({ requests: [asked('new', { n: 2 }), asked('pr', { n: 3 })] }).whole.n, 3);
  const old = asked('closed', { n: 2, at: '2026-08-01T10:00:00' });
  const newer = asked('closed', { n: 3 });
  for (const requests of [[old, newer], [newer, old]]) assert.equal(advice({ requests }).closed, true);
});

test('a refusal stays to be read when there is no advice, on both screens', () => {
  const req = { kind: 'check', focus: 'advice', error: 'Nothing was asked: it changed.' };
  const none = { releases: releases(env([build('2026-08-01')])) };
  assert.match(box(draw(page(none), req)), /role="alert">Nothing was asked: it changed\./);
  const rows = [{ ...build('2026-08-01'), commit: 'c'.repeat(40), commitUrl: '', builtUrl: '', prs: [], first: true }];
  assert.match(part(card({}, req, [env(rows, { path: 'd/', what: '', pending: null })])), /role="alert">Nothing was asked: it changed\./);
});

test('a name from the file is cleaned in the request and in the issue', () => {
  const name = 'Gam @team #1 <b>';
  const text = section(name, '2026-08-28', line('A1', PAST)).join('\n');
  const r = requestFrom({ baselines: { text, version: 'b1' }, body: whole({ baselines: [{ name: parseBaselines(text).lists[0].name, edition: '1' }] }), now: NOW_DATE });
  assert.doesNotMatch(r.lists[0].title, /[<>]|@team/);
  const body = requestBody({ repo: 'example/demo', request: { ...r, lists: [{ title: `${name} [x]` }] } });
  assert.doesNotMatch(body.split('\n\n')[1], /[<>[\]]|@team|#1/);
});

test('while one comparison is asked there is no second advice, also for the baselines it leaves out', () => {
  const html = draw(page({ requests: [asked('new', { lists: [{ name: 'Alpha', edition: '1' }] })] }));
  assert.match(box(html), /You asked to compare again/);
  assert.doesNotMatch(html, /data-baselines/);
  // Beta is behind too, but gets no advice of its own: its rows keep their buttons.
  assert.deepEqual(advice({ requests: [asked('new', { lists: [{ name: 'Alpha', edition: '1' }] })] }).offer, []);
});

test('a refused click says why in the box, only in its own project', () => {
  const req = { kind: 'aside', focus: 'advice', project: 'shop', error: 'Nothing was put aside: the comparison changed.' };
  assert.match(box(draw(page({ id: 'shop' }), req)), /class="refused" role="alert">Nothing was put aside/);
  assert.doesNotMatch(draw(page({ id: 'other' }), req), /class="refused"/);
});

const putAside = { at: '2026-12-01T10:00:00', compared: '2026-12-12' };

test('put aside: gone until the first production build after 30 days, and a new comparison ends it', () => {
  const on = (day, kept = putAside) => advice({ putAside: kept, releases: releases(env([build(day)])) });
  assert.deepEqual([on('2026-12-28').offer, on('2026-12-28').aside.until], [[], '2026-12-31']);
  assert.equal(on('2026-12-31').offer.length, 0);
  assert.deepEqual(names(on('2027-01-01').offer), ['Alpha', 'Beta']);
  // A newer comparison than at the click.
  assert.deepEqual(names(on('2026-12-28', { ...putAside, compared: '2026-08-28' }).offer), ['Alpha', 'Beta']);
});

test('put aside says when it comes back, offers to ask after all, and the items have their own buttons back', () => {
  const html = draw(page({ baselinesAside: putAside }));
  assert.match(box(html), /aside on 1 Dec 2026\. It comes back at the first production build after 31 Dec 2026\.[\s\S]*Ask to compare again after all/);
  assert.match(html, /1 production build since/);
  assert.match(html, /class="quiet small" data-req="check"/);
  assert.equal(big(html), 1);
});

test('the advice is in no count of what waits for you', () => {
  const d = page();
  assert.deepEqual([waitingOf(d).length, countOf({ id: 'shop', ...d, cards: [] })], [waitingOf(page({ releases: null })).length, countOf({ id: 'shop', ...page({ releases: null }) })]);
  assert.equal(baselinesFact(baselinesOf(d, [1], NOW)), baselinesFact(baselinesOf(page({ releases: null }), [1], NOW)));
});

const NOW_DATE = new Date(NOW);
const whole = (over = {}) => ({ kind: 'check', tab: 'security', baselines: [{ name: 'Alpha', edition: '1' }, { name: 'Beta', edition: '1' }], version: 'b1', ...over });
const ask = (over = {}, more = {}) => requestFrom({ baselines: { text: FILE, version: 'b1' }, body: whole(over), now: NOW_DATE, ...more });

test('a click for whole baselines saves their names and editions, without codes, also without any build', () => {
  const r = ask();
  assert.deepEqual([r.lists, r.codes, r.title, r.status], [[{ name: 'Alpha', edition: '1', title: 'Alpha, version 1' }, { name: 'Beta', edition: '1', title: 'Beta, version 1' }], undefined, 'Alpha, version 1; Beta, version 1', 'new']);
  assert.deepEqual(requestsOnPage([r])[0].lists, r.lists);
});

test('whole baselines are refused as items are, and one that a running request holds', () => {
  const items = { n: 1, kind: 'check', baseline: 'Alpha', edition: '1', codes: ['A1'], status: 'taken' };
  for (const [body, more, words] of [
    [{}, { baselines: null }, /not there any more, or could not be read/],
    [{ version: 'b0' }, {}, /changed since you opened it/],
    [{ baselines: [] }, {}, /named no baseline/],
    [{ baselines: 'Alpha' }, {}, /named no baseline/],
    [{ baselines: [{ name: 'Beta', edition: '1' }, { name: 'Beta', edition: '1' }] }, {}, /named no baseline/],
    [{ baselines: [{ name: 'Beta', edition: '1' }, { name: 'Gone', edition: '1' }] }, {}, /not in the comparison any more/],
    [{}, { requests: [items] }, /Alpha, version 1 is in a request already/],
    [{}, { requests: [ask()] }, /is in a request already/],
  ]) assert.throws(() => ask(body, more), (e) => /^Nothing was asked: /.test(e.message) && words.test(e.message), `${words}`);
  // And items of a baseline that is asked whole are asked already.
  assert.throws(() => requestFrom({ baselines: { text: FILE, version: 'b1' }, body: { kind: 'check', tab: 'security', baseline: 'Alpha', edition: '1', codes: ['A1'], version: 'b1' }, requests: [ask()], now: NOW_DATE }), /A1 is asked already/);
});

test('only the latest request for whole baselines speaks, also when it is gone from the page', () => {
  const old = { ...ask(), status: 'pr', pr: 7 };
  const newer = { ...ask(), n: 2, status: 'pr', pr: 8 };
  assert.deepEqual(requestsOnPage([old, newer], [{ number: 7, state: 'CLOSED' }, { number: 8, state: 'MERGED' }]), []);
  assert.deepEqual(requestsOnPage([old, newer], [{ number: 7, state: 'OPEN' }, { number: 8, state: 'MERGED' }]).map((r) => r.n), [1]);
});

test('a request for items says nothing more once the whole baseline was asked after it', () => {
  const items = { n: 1, kind: 'check', tab: 'security', baseline: 'Alpha', edition: '1', codes: ['A1'], status: 'new', at: NOW_DATE.toISOString() };
  assert.deepEqual(requestsOnPage([items, { ...ask(), n: 2 }]).map((r) => r.n), [2]);
  // Of another baseline it still speaks.
  assert.deepEqual(requestsOnPage([items, { ...ask({ baselines: [{ name: 'Beta', edition: '1' }] }), n: 2 }]).map((r) => r.n), [1, 2]);
});

test('the issue names the baselines only, and the lead is told that the click is the yes, also on a stronger model', () => {
  const request = { ...ask(), issue: 4 };
  const body = requestBody({ repo: 'example/demo', request });
  assert.match(body, /compare with baselines again\.\n\n- Alpha, version 1\n- Beta, version 1\n\nComparison: \[/);
  assert.doesNotMatch(body, /A1|Item|covered|people leave/);
  assert.match(requestTitle(request), /^Board request: Ask to compare again · Alpha, version 1/);
  const told = requestInstructions({ project: { id: 'demo', repo: 'example/demo' }, request, boardDir: '/b' });
  assert.deepEqual([told.kind, told.project, told.n, told.after], ['request', 'demo', 1, 'node team.mjs request-taken demo 1']);
  assert.match(told.message, /File: `docs\/security-baselines\.md`[^\n]*github\.com\/example\/demo[^\n]*\nIt is also issue #4 in the project's private repository: the pull request says `Closes #4`\./);
  assert.match(told.message, /compare with these baselines again: Alpha, version 1; Beta, version 1\.[\s\S]*node team\.mjs start security demo request 1`\. The click is their yes to this job, also when it runs on a stronger model: start it without asking again/);
});

const card = (over = {}, req = null, environments = null) => {
  const row = (day) => ({ ...build(day), commit: 'c'.repeat(40), commitUrl: '', builtUrl: '', prs: [], first: true });
  const envs = environments ?? [env([row('2026-12-28')], { path: 'deploy/production/', what: '', pending: null })];
  const d = page({ id: 'shop', releases: releases(...envs), ...over });
  return envCardsHtml(d, { environments: envs, branch: 'main', error: d.releases.error }, { ui: { ago: () => 'then', req, now: NOW } });
};
const part = (html) => /<div class="env-cell" id="advice"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
const twoButtons = /data-req="check" data-baselines="[^"]+" data-version="b1"[^>]*>Ask to compare again<\/button>[\s\S]*data-req="aside" data-version="b1"[^>]*>Put aside<\/button>/;

test('Releases says the same on the card of production, quietly, with the same two buttons and a link to Security', () => {
  const html = part(card({ baselinesJob: { strong: true } }));
  assert.match(html, /<h3>Security baselines<\/h3><p>Last compared before this build was merged\. A good moment to compare again\. <a href="#\/shop\/security" data-want-spot="security-baselines">See where they stand<\/a>/);
  assert.match(html, twoButtons);
  assert.match(html, /It uses tokens and starts only after your click\. It runs on a stronger model and costs more\./);
  assert.doesNotMatch(html, /released|deployed|\blive\b|running|class="tag waits/i);
});

test('asked on one screen, the card says so, also when the pull request waits, and it is never amber', () => {
  for (const [state, words] of [['new', /Asked<\/span> You asked on 31 Dec 2026 to compare again\./], ['taken', /Being compared<\/span> The security specialist is at work\./], ['pr', /Comparison ready<\/span> The new comparison is in a pull request\./]]) {
    const html = part(card({ requests: [asked(state)] }));
    assert.match(html, words);
    assert.doesNotMatch(html, /data-req|class="tag waits/);
  }
});

test('compared after the build, put aside or not known: no part, and never on another environment', () => {
  const row = (day) => ({ ...build(day), commit: 'c'.repeat(40), commitUrl: '', builtUrl: '', prs: [], first: true });
  const other = (kind, name) => env([row('2026-12-30')], { kind, name, path: `deploy/${name}/`, what: '', pending: null });
  assert.equal(part(card({}, null, [env([row('2026-08-01')], { path: 'd/', what: '', pending: null })])), '');
  assert.equal(part(card({ baselinesAside: putAside })), '');
  assert.equal(part(card({ securityRole: false })), '');
  assert.equal(part(card({ privateRepo: false })), '');
  assert.equal(part(card({}, null, [other(null, 'production'), other('test', 'test'), other('sandbox', 'sandbox')])), '');
  // Two for production: the one with the newest build has it, and only that one.
  const two = card({}, null, [other('production', 'shop'), env([row('2026-12-28')], { path: 'd/', what: '', pending: null })]);
  assert.equal(two.split('<h3>Security baselines</h3>').length, 2);
  assert.match(two, /<code>shop<\/code>[\s\S]*Security baselines[\s\S]*<code>production<\/code>/);
});
