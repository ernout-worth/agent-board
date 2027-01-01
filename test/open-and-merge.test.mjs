// A ticket opens on top of the page you are on, and closes after a merge (AB-98). Invented data from the demo; nothing is merged anywhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBoard } from '../src/board.mjs';
import { demoProject } from './demo.mjs';

// Just enough of a page: the elements by their id, what listens on them, and whether the panel is open.
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) {
    const at = {
      id, open: false, hidden: false, textContent: '', innerHTML: '', value: '', scrollTop: 0, listeners: {},
      addEventListener: (type, fn) => (at.listeners[type] ??= []).push(fn),
      showModal: () => (at.open = true),
      close: () => (at.open = false),
      classList: { toggle() {} },
      contains: () => false,
      querySelector: () => null,
      querySelectorAll: () => [],
      focus() {},
      click() {},
      getBoundingClientRect: () => ({ top: 0, height: 0 }),
    };
    elements.set(id, at);
  }
  return elements.get(id);
};
globalThis.document = { getElementById: element, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.location = { hash: '' };
globalThis.history = { pushState: (s, t, url) => (location.hash = url), replaceState: (s, t, url) => (location.hash = url) };

const { justMerged } = await import('../public/decision.js');
const { drawMerged, focusNextRow, forgetMerged, rowPlace, sayMerged } = await import('../public/merged.js');
const { renderPanel } = await import('../public/panel.js');
const { homeHtml } = await import('../public/home.js');
const { overviewHtml } = await import('../public/overview.js');
const { releasesHtml } = await import('../public/releases.js');
const { hooks, route, state } = await import('../public/shared.js');
const { askMerge, ticketClick, ticketHtml } = await import('../public/ticket.js');

const demo = demoProject();
const gh = demo.github();
const built = buildBoard({ repo: 'example/demo', issues: gh.issues, prs: gh.prs, external: gh.external, sessions: demo.sessions(), reports: demo.reports(), security: demo.security(), briefs: demo.briefs(), fixes: {}, reviewAnswers: {} });
const project = () => ({ id: 'demo', name: 'Demo shop', repo: 'example/demo', ...structuredClone(built), briefs: demo.briefs().map((b) => ({ ...b, files: [] })), plans: [], choices: [], chats: [], requests: [], securityRole: false, steps: null });
const ticket = () => state.data.cards.find((c) => c.pr?.number === 423);

const draw = () => {
  const r = route();
  drawMerged(r);
  renderPanel(state.data, r);
};
hooks.render = draw;
state.projects = [{ id: 'demo', name: 'Demo shop' }, { id: 'other', name: 'Other' }];

/** The panel of the ticket is open on that tab, and the board answers a merge with `answer`. */
async function merge(view, answer, after = () => {}, query = '') {
  justMerged.clear();
  state.data = project();
  const card = ticket();
  Object.assign(card, { reportSeen: 'shown-review', securitySeen: 'shown-security' });
  location.hash = `#/demo/${view}/${card.id}${query}`;
  draw();
  assert.equal(element('panel').open, true);
  const calls = [];
  globalThis.fetch = async (url, options) => {
    // A click says which reports were on the page.
    const { report, securityReport } = JSON.parse(options.body);
    assert.deepEqual([report, securityReport], ['shown-review', 'shown-security']);
    return calls.push(url), answer;
  };
  hooks.load = async () => {
    calls.push('load');
    after();
    draw();
  };
  hooks.overview = async () => calls.push('overview');
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'merge' } } : null) } });
  assert.deepEqual(calls, ['/api/projects/demo/prs/423/merge', 'load', ...(answer.ok ? ['overview'] : [])]);
  return card;
}
const ok = { ok: true, json: async () => ({ message: 'Merged.' }) };
const merged = () => Object.assign(ticket(), { column: 'done', pr: { ...ticket().pr, state: 'MERGED', mergedAt: new Date().toISOString() } });

for (const view of ['home', 'board']) {
  test(`after a merge on ${view} the ticket is closed, the tab stays and one sentence says it was merged`, async () => {
    await merge(view, ok, merged);
    assert.equal(location.hash, `#/demo/${view}`);
    assert.equal(element('panel').open, false);
    assert.equal(element('merged').hidden, false);
    assert.equal(element('merged').textContent, 'DEMO-3 was merged');
    assert.equal(element('said').textContent, 'DEMO-3 was merged');
  });

  test(`a refused merge on ${view} keeps the panel open with the reason`, async () => {
    element('merged').textContent = '';
    element('merged').hidden = true;
    const card = await merge(view, { ok: false, text: async () => 'A check fails.' });
    assert.equal(location.hash, `#/demo/${view}/${card.id}`);
    assert.equal(element('panel').open, true);
    assert.match(element('panel').innerHTML, /role="alert">A check fails\./);
    assert.equal(element('merged').textContent, '');
  });
}

test('after a merge the screen under the panel keeps what was chosen on it (AB-336)', async () => {
  await merge('plans', ok, merged, '?plan=returns');
  assert.equal(location.hash, '#/demo/plans?plan=returns');
});

test('the sentence is not shown in another project or on the overview, and goes at the next ticket', async () => {
  await merge('home', ok, merged);
  drawMerged({ project: 'other', view: 'home' });
  assert.equal(element('merged').hidden, true);
  drawMerged({ project: null, overview: true });
  assert.equal(element('merged').hidden, true);
  draw();
  assert.equal(element('merged').hidden, false);
  location.hash = `#/demo/home/${state.data.cards.find((c) => c.pr?.number === 429).id}`;
  draw();
  assert.equal(element('merged').hidden, true);
  location.hash = '#/demo/home';
  draw();
  assert.equal(element('merged').hidden, true);
});

test('when the board still reads the old state after a merge, there is no button to merge again', async () => {
  const card = await merge('home', ok);
  assert.equal(element('panel').open, false);
  const row = homeHtml(state.data, { project: 'demo', view: 'home' });
  assert.doesNotMatch(row, new RegExp(`data-home-merge="${card.id}"`));
  assert.match(row, /You merged this pull request/);
  const panel = ticketHtml(ticket(), state.data, { project: 'demo', view: 'home', item: card.id });
  assert.doesNotMatch(panel, /id="approve"|data-confirm|data-act="fix"|data-act="reviewed"/);
  assert.match(panel, /You merged this pull request/);
});

test('the rows on Home and on the overview open the ticket on top of Home of their project', () => {
  justMerged.clear();
  state.data = project();
  const home = homeHtml(state.data, { project: 'demo', view: 'home' });
  const overview = overviewHtml({ projects: [state.data] });
  for (const html of [home, overview]) {
    assert.match(html, /href="#\/demo\/home\/[^"]+"/);
    assert.doesNotMatch(html, /href="#\/demo\/board\//);
  }
});

test('the links in Releases still go to the tab Board', () => {
  const t = state.data.cards[0];
  const rows = [{ kind: 'change', at: new Date().toISOString(), sha: 'abc1234', title: 'x', prs: [], tickets: [{ id: t.id, key: t.key, name: t.name }] }];
  const rel = { branch: 'main', doc: { path: 'docs/releases.md', text: 'Invented.' }, environments: [{ name: 'Test', path: 'test/', rows }] };
  assert.match(releasesHtml(state.data, rel, { ago: () => 'just now' }), new RegExp(`href="#/demo/board/${t.id}"`));
});

test('"Approve and merge" on Home opens the ticket on top of Home', () => {
  state.data = project();
  location.hash = '#/demo/home';
  const card = ticket();
  const button = { dataset: { homeMerge: card.id } };
  for (const fn of element('view').listeners.click) fn({ target: { closest: (s) => (s === '[data-home-merge]' ? button : null) } });
  assert.equal(location.hash, `#/demo/home/${card.id}`);
  askMerge(card);
});

// A few rows of "Waiting for you" as a page has them: a row's own link, and on some a link to the ticket it waits on.
const rowsOf = (...rows) => {
  let focused = null;
  const link = (href, own) => ({ href, own, matches: () => true, focus: () => (focused = `${own ? 'own' : 'waits'} ${href}`) });
  // Knows the three selectors the board uses: a row's own link, any link to an address, and any link to an address outside "waits on".
  const find = (links, selector) => {
    const href = /\[href="([^"]+)"\]/.exec(selector)?.[1];
    const ownOnly = selector.startsWith(':scope > ') || selector.includes(':not(.waits-on a)');
    return links.find((a) => (!href || a.href === href) && (!ownOnly || a.own)) ?? null;
  };
  const items = rows.map(([own, waitsOn]) => {
    const links = [link(own, true), ...(waitsOn ? [link(waitsOn, false)] : [])];
    return { links, querySelector: (selector) => find(links, selector), getBoundingClientRect: () => ({ top: 0, height: 0 }) };
  });
  const view = element('view');
  const before = { querySelector: view.querySelector, querySelectorAll: view.querySelectorAll };
  view.querySelectorAll = (selector) => (selector === '.you .rows > li' ? items : []);
  view.querySelector = (selector) => find(items.flatMap((li) => li.links), selector);
  return { items, focused: () => focused, restore: () => Object.assign(view, before) };
};

test('a row above that waits on the merged ticket is not taken for its row: the focus goes to the row after the merged one', () => {
  const page = rowsOf(['#/a', '#/b'], ['#/b'], ['#/c']);
  try {
    const place = rowPlace('#/b');
    assert.equal(place, 1);
    page.items.splice(1, 1); // merged: its row is gone, the one above still says it waits on it
    focusNextRow(place, '#/b');
    assert.equal(page.focused(), 'own #/c');
  } finally {
    page.restore();
  }
});

test('after a redraw, closing a ticket puts the focus on its own row and not on a "waits on" link', () => {
  state.data = project();
  const card = state.data.cards.find((c) => c.key === 'DEMO-3');
  const url = `#/demo/home/${card.id}`;
  location.hash = url;
  draw();
  assert.equal(element('panel').open, true);
  const page = rowsOf(['#/a', url], [url]);
  try {
    location.hash = '#/demo/home';
    draw();
    assert.equal(element('panel').open, false);
    assert.equal(page.focused(), `own ${url}`);
  } finally {
    page.restore();
  }
});

test('the page stays where it was scrolled to when the sentence comes and goes', () => {
  // Only one of the two scrolls at a time: the other one is at the top.
  const scroller = () => {
    let top = 0;
    return { get scrollTop() { return top; }, set scrollTop(v) { top = element('merged').hidden === this.scrollsWhenHidden ? v : 0; } };
  };
  const root = Object.assign(scroller(), { scrollsWhenHidden: true });
  const body = Object.assign(scroller(), { scrollsWhenHidden: false });
  forgetMerged();
  Object.assign(document, { documentElement: root, body });
  try {
    root.scrollTop = 300;
    sayMerged('demo', 'DEMO-3 was merged');
    drawMerged({ project: 'demo' });
    assert.equal(body.scrollTop, 300);
    body.scrollTop = 500;
    forgetMerged();
    assert.equal(root.scrollTop, 500);
  } finally {
    delete document.documentElement;
    delete document.body;
  }
});

test('the question before a merge says why security turns the verdict red', () => {
  const asked = (over) => {
    justMerged.clear();
    state.data = project();
    const card = Object.assign(state.data.cards.find((c) => c.key === 'DEMO-13'), over);
    location.hash = `#/demo/home/${card.id}`;
    askMerge(card);
    draw();
    return /<p id="confirm-text">(.*?)<\/p>/s.exec(element('panel').innerHTML)[1];
  };
  assert.match(asked({}), /Security: 1 important finding is still open\./);
  assert.match(asked({ securityCurrent: false }), /The security report is about an older commit, so the board can’t tell if its important finding is fixed\./);
  assert.match(asked({ securityReport: null, securityCurrent: false, securityUnreadable: true }), /The security report can’t be read/);
  assert.doesNotMatch(asked({ securityReport: null, securityCurrent: false }), /ecurity/);
});

test('for a bundle that question says both: which tickets go along and why security turns it red', () => {
  justMerged.clear();
  state.data = project();
  const card = Object.assign(state.data.cards.find((c) => c.key === 'DEMO-13'), { together: [{ id: '999', key: 'DEMO-99', name: 'Invented', number: 999, wontClose: false }] });
  location.hash = `#/demo/home/${card.id}`;
  askMerge(card);
  draw();
  const question = /<p id="confirm-text">(.*?)<\/p>/s.exec(element('panel').innerHTML)[1];
  assert.match(question, /DEMO-99/);
  assert.match(question, /Security: 1 important finding is still open\./);
});

test('what is sent is what is ticked, also after a report that only has another date', async () => {
  const data = project();
  const card = data.cards.find((c) => c.pr?.number === 423);
  state.data = data;
  location.hash = `#/demo/board/${card.id}`;
  card.reportSeen = 'first';
  draw();
  const important = card.report.findings.flatMap((f, i) => (f.severity === 'important' && f.status !== 'resolved' ? [i] : []));
  const minor = card.report.findings.findIndex((f) => f.severity === 'minor');
  const boxes = card.report.findings.map((f, i) => ({ dataset: { pick: String(i) }, checked: false }));
  element('panel').querySelectorAll = (s) => (s === '[data-pick]' ? boxes : []);
  const tick = { dataset: { pick: String(minor) }, checked: true, closest: () => null };
  for (const listen of element('panel').listeners.input) listen({ target: tick });
  boxes[minor].checked = true;
  // Only the date differs, so the page reads the same. The ticks go back, and the boxes show that.
  card.report = { ...card.report, createdAt: new Date(Date.parse(card.report.createdAt) + 5000).toISOString() };
  card.reportSeen = 'second';
  draw();
  assert.deepEqual(boxes.flatMap((b, i) => (b.checked ? [i] : [])), important);
  let sent;
  globalThis.fetch = async (url, options) => ((sent = JSON.parse(options.body)), { ok: false, text: async () => 'no' });
  hooks.load = async () => {};
  await ticketClick({ target: { closest: (s) => (s === '[data-act]' ? { dataset: { act: 'fix' } } : null) } });
  assert.deepEqual(sent.findings, important);
  element('panel').querySelectorAll = () => [];
});

test('another report on the next read sets the ticks again and asks about merging again', () => {
  const data = project();
  const card = data.cards.find((c) => c.pr?.number === 423);
  const r = { project: 'demo', view: 'board', item: card.id };
  state.data = data;
  card.reportSeen = 'first';
  askMerge(card);
  assert.match(ticketHtml(card, data, r), /class="confirm"/);
  card.reportSeen = 'second';
  assert.doesNotMatch(ticketHtml(card, data, r), /class="confirm"/);
});
