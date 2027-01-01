// The Specs tab: a map of how the project works, drawn from docs/map.md.
import { parseMap } from './map.js';
import { specQuestionsOf } from './decision.js';
import { workOf } from './view-work.js';
import { choiceIn, flowKey, topHtml, viewsHtml } from './specs-views.js';
import { setOf, stepTarget } from './specs-panel.js';
import { esc, markdown } from './markdown.js';
import { decisionRequestHtml, requestsOnDecision, requestsOnQuestion } from './request.js';
import { changedSegHtml, hidesHtml } from './docs.js';
import { questionsHtml } from './questions.js';
import { partPageHtml } from './part-page.js';
import { screenHeadHtml } from './screen-head.js';
import { changedHtml, markHtml } from './marks.js';

const READ = new Map(); // text -> parsed map, so a refresh doesn't read the same text again
export const read = (text) => {
  if (!READ.has(text)) {
    READ.clear();
    READ.set(text, parseMap(text));
  }
  return READ.get(text);
};

const badge = (id) => `<span class="m-no${/\d/.test(id) ? '' : ' m-letter'}"><span class="visually-hidden">step </span>${esc(id)}</span>`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

/** `ui`: what the page lends: ic(name), href(route), say(line), folds, and for the buttons on a decision: ago, requests, privateRepo, req.
 * For the answers to the open questions: ago, and answer(given) -> what the piece that draws a question needs to put buttons on it. Without it the options are only shown.
 * `at`: what is chosen, as the address writes it: { view, part, flow, line }. `item`: the part whose page is open. */
export function specsHtml(d, r, item, ui) {
  if (!d.map) return emptyHtml(d, r, ui);
  const map = read(d.map.text);
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const paged = item && part(item);
  const { view, flow, part: chosen, marked, line, step, place } = choiceIn(map, ui.at);
  const inl = (text) => markdown(text, d.repo, { base: d.map.base }).replace(/^<p>|<\/p>$/g, '');
  // A part is a link already, so a link in its text becomes plain text there.
  const plain = (text) => inl(text).replace(/<\/?a\b[^>]*>/g, '');
  const to = (p) => esc(ui.href({ project: r.project, view: 'specs', item: p.slug }));

  const fold = (id, cls, title, html) => `<details class="rest ${cls}" data-fold-id="${id}"${ui.folds?.[id] ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
  // With a part chosen, the questions and the decisions under the views are about it.
  const wanted = (items) => (chosen ? items.filter((x) => x.parts.includes(chosen.slug)) : items);

  /* decisions and questions */
  const nameOf = (slugs) => esc(slugs.map((s) => part(s).name).join(', '));
  const number = (id) => (/^\d+$/.test(id) ? Number(id) : id);
  const decisionLink = (x, word) => (x.url ? inl(`[${word} ${number(x.id)}](${x.url})`) : `${word} ${esc(number(x.id))}`);
  const refOf = (id) => {
    if (id === 'brief') return `<a href="${esc(ui.href({ project: r.project, view: 'home' }))}">From the brief</a>`;
    const decided = map.decisions.find((x) => x.id === id);
    const proposed = map.proposed.find((x) => x.id === id);
    return decided ? decisionLink(decided, 'Decision') : proposed ? decisionLink(proposed, 'Proposal') : '';
  };
  const under = (slugs, ref) => `<span class="m-mini">${[nameOf(slugs), ref].filter(Boolean).join(' · ')}</span>`;
  const qa = (x) => (x.q ? `<span class="m-q">${inl(x.q)}</span><span class="m-a">${inl(x.a)}</span>` : `<span class="m-a">${inl(x.a)}</span>`);
  const isChanged = (x) => Boolean(d.changes && Object.hasOwn(d.changes.decisions, x.id));
  const changedOf = (x) => (isChanged(x) ? changedHtml(d.changes.decisions[x.id], ui.now) : '');
  const card = (x) => `<li>${qa(x)}${changedOf(x)}<div><span class="muted">${nameOf(x.parts)}</span>${decisionLink(x, 'Decision')}</div>${ui.ago ? decisionRequestHtml(x, ui) : ''}</li>`;
  // A decision that was withdrawn stays readable, without buttons. Its answer ends with the date and the reason.
  const gone = (x) => `<li>${qa(x)}<div><span class="muted">${nameOf(x.parts)}</span>${decisionLink(x, 'Decision')}</div></li>`;
  const taken = wanted(map.withdrawn);
  const withdrawn = taken.length ? fold('specs/withdrawn', 'm-withdrawn', `Withdrawn (${taken.length})`, `<ul class="m-cards">${taken.map(gone).join('')}</ul>`) : '';
  const decided = wanted(map.decisions);
  // "All" or only what changed lately, as on ADR and Design system (AB-154).
  const changed = decided.filter(isChanged);
  const recent = Boolean(d.changes && ui.recent);
  const listed = recent ? changed : decided;
  const seg = d.changes && decided.length ? changedSegHtml(d.changes.since, decided.length, changed.length, recent, ui.now ?? Date.now(), 'Which decisions') : '';
  const onlyChanged = recent && decided.length ? '<p class="muted part-on">Showing what changed only. <button type="button" class="quiet" data-docs-changed="">Show all</button></p>' : '';
  const unseen = recent ? decided.filter((x) => !isChanged(x) && requestsOnDecision(ui.requests, x).running?.state === 'pr') : [];
  const hides = hidesHtml(unseen.map((x) => inl(x.q ?? x.a).replace(/<\/?a\b[^>]*>/g, '')), ' data-docs-changed=""');
  const why = `${
    decided.length
      ? `${seg}<p class="muted">${recent ? `${listed.length} of ` : ''}${plural(decided.length, 'technical decision')}${chosen ? ` about ${esc(chosen.name)}` : ''}.</p>${onlyChanged}${hides}<ul class="m-cards">${listed.map(card).join('')}</ul>`
      : map.decisions.length ? `<p class="m-gap">No decision in the map is about ${esc(chosen.name)}.</p>`
      : '<p class="m-gap">No technical decisions yet. The architect writes them down together with the plan. Each one gets a card here, with the part it is about.</p>'
  }${withdrawn}`;
  // A form you opened, or a request that is on its way, is not folded out of sight.
  const busy = /<form |id="req-said-/.test(why);
  const decisions = `<details class="rest m-why" data-fold-id="specs/why"${ui.folds?.['specs/why'] ?? busy ? ' open' : ''}><summary><h2>Why it is built this way <span class="count">${decided.length}</span></h2>${changed.length ? `<span class="changed-count">${markHtml('later', `${changed.length} changed`)}</span>` : ''}</summary>${why}</details>`;

  const gaps = wanted(map.questions).filter((q) => q.ref === 'gap');
  const questions = wanted(map.questions).filter((q) => q.ref !== 'gap');
  const proposals = wanted(map.proposed);
  // Every open question is drawn like a question of a brief: its options as buttons, the advice marked, a field for your own answer.
  const waiting = (x) => requestsOnQuestion(ui.requests, x).running;
  // Where the answer goes depends on the repository: a private one also gets an issue, so the user is told to write no names.
  const hint = ui.privateRepo ? 'Your choice or your own words become an issue in this project’s private repository on GitHub. Write no names.' : 'This stays on this computer. The lead hears it. The team puts your answer in its own words in the map.';
  const answer = ui.answer ? { ...ui.answer(waiting), hint } : null;
  const ask = (q) => questionsHtml([{ item: q.item, q: q.text, advice: '', options: q.options }], { inline: inl, answer, large: false });
  const closed = (q) => {
    const c = requestsOnQuestion(ui.requests, q).closed;
    return c ? `<p class="notice">${c.pr?.url ? `<a href="${esc(c.pr.url)}" target="_blank" rel="noopener noreferrer">PR #${c.pr.number}</a>` : `PR #${c.pr?.number}`} was closed without merging, so nothing changed.</p>` : '';
  };
  const question = (q) => `<li>${closed(q)}${ask(q)}${under(q.parts, refOf(q.ref))}</li>`;
  const proposal = (x) => `<div class="m-prop"><strong>Proposed, not accepted yet</strong>${qa(x)}${under(x.parts, decisionLink(x, 'Proposal'))}</div>`;
  const gap = (q) => `<div class="m-prop"><strong>Not written down yet</strong>${closed(q)}${ask(q)}${under(q.parts, '')}</div>`;
  const SHOWN = 4;
  const rest = questions.length > SHOWN + 1 ? questions.slice(SHOWN) : [];
  const anyOpen = gaps.length + questions.length + proposals.length;
  // The number at the top and the row on Home count every part, so the block says what the filter keeps out of it.
  const elsewhere = map.questions.length + map.proposed.length - anyOpen;
  const hidden = elsewhere ? `<p class="muted">${plural(elsewhere, 'open question')} ${elsewhere === 1 ? 'is' : 'are'} about other parts. <button type="button" class="quiet" data-part-show="" data-then="still-open">Show all parts</button></p>` : '';
  const open = `<section class="m-open${anyOpen ? ' tone' : ' m-none'}"><h2 id="still-open" tabindex="-1">${ui.ic('ask')}Still open</h2>${anyOpen ? '' : `<p>Nothing is open ${chosen ? `about ${esc(chosen.name)}` : 'now'}.</p>`}${hidden}
    ${proposals.map(proposal).join('')}
    ${gaps.map(gap).join('')}
    ${questions.length ? `<ul class="m-asks">${questions.slice(0, questions.length - rest.length).map(question).join('')}</ul>` : ''}
    ${rest.length ? `<details class="rest" data-fold-id="specs/open"${ui.folds?.['specs/open'] ? ' open' : ''}><summary>${rest.length} more questions</summary><ul class="m-asks">${rest.map(question).join('')}</ul></details>` : ''}</section>`;

  // Where a part runs. The line is only missed when the map says it of other parts.
  const runsOn = (p) => {
    if (p.outside || !map.parts.some((x) => x.runs)) return '';
    // A part that stands for others says on how many places those are, when they say it (AB-354).
    const inside = p.runs ? [] : [...setOf(map, p.slug)].filter((slug) => slug !== p.slug).map(part);
    const placed = inside.filter((x) => x.runs);
    if (placed.length) {
      const some = placed.length < inside.length ? `${placed.length} of its ${inside.length} parts` : inside.length === 1 ? 'Its one part' : 'Its parts';
      return `<p>${some} ${placed.length === 1 ? 'is' : 'are'} on ${plural(new Set(placed.map((x) => x.runs)).size, 'place')}.</p>`;
    }
    return `<p>Runs on: ${p.runs ? esc(p.runs) : markHtml('later', 'Not known')}</p>`;
  };

  // A step in words is a link to the part that does it, at that step.
  const stepWords = (s) => {
    const at = stepTarget(map, s.id, (f) => flowKey(map, f));
    return at ? `<a href="${esc(ui.href({ project: r.project, view: 'specs', query: at }))}" data-want-spot="chosen-step">${plain(s.title)}</a>` : inl(s.title);
  };

  // What the map says about one part, for its page.
  const factsOf = (p) => {
    const facts = (title, items, icon) => (items.length ? `<div><h3>${title}</h3><ul>${items.map((t) => `<li>${ui.ic(icon)}<span>${inl(t)}</span></li>`).join('')}</ul></div>` : '');
    const talks = new Map();
    for (const l of map.links) {
      if (l.from !== p.slug && l.to !== p.slug) continue;
      const other = l.from === p.slug ? l.to : l.from;
      const t = talks.get(other) ?? { sends: [], receives: [] };
      t[l.from === p.slug ? 'receives' : 'sends'].push(inl(l.text));
      talks.set(other, t);
    }
    const [sends, receives] = ['comes back:', 'goes there:'];
    const talk = [...talks].map(([slug, t]) => `<li><a href="${to(part(slug))}">${esc(part(slug).name)}</a><span>${part(slug).outside ? '(outside) ' : ''}${[t.receives.length ? `${receives} ${list(t.receives)}` : '', t.sends.length ? `${sends} ${list(t.sends)}` : ''].filter(Boolean).join('; ')}</span></li>`);
    const inParts = map.parts.filter((c) => c.parent === p.slug);
    const doing = map.flows.flatMap((f) => f.steps).filter((s) => p.steps.includes(s.id) || map.links.some((l) => l.step === s.id && [l.from, l.to].includes(p.slug)));
    const stories = p.stories.map((key) => {
      const e = d.epics.find((x) => x.key === key || x.name === key || x.name.startsWith(`${key} · `));
      return `<li>${e ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.key && !e.name.startsWith(e.key) ? `${e.key} · ${e.name}` : e.name)}</a>` : `${esc(key)} <span class="muted">(not found on GitHub)</span>`}</li>`;
    });
    return {
      about: `<p>${inl(p.about)}</p>${runsOn(p)}${p.technical.length ? `<p class="muted">Technical name: ${p.technical.map(inl).join('; ')}</p>` : ''}${p.outside ? '<p class="muted">We don’t make this. It is already there.</p>' : ''}${p.parent ? `<p class="muted">Part of <a href="${to(part(p.parent))}">${esc(part(p.parent).name)}</a></p>` : ''}`,
      does: facts(p.module ? 'What it does by itself' : 'What it does', p.does, 'check'),
      never: facts('What it will never do', p.never, 'cross'),
      inside: p.inside.length || inParts.length ? `<div><h3>What is in it</h3><ul class="m-plain">${p.inside.map((t) => `<li>${inl(t)}</li>`).join('')}${inParts.map((c) => `<li><a href="${to(c)}">${esc(c.name)}</a></li>`).join('')}</ul></div>` : '',
      doing: doing.length ? `<div><h3>Steps it takes part in</h3><ul class="m-does">${doing.map((s) => `<li>${badge(s.id)}<span>${stepWords(s)}</span></li>`).join('')}</ul></div>` : '',
      talk: talk.length ? `<div><h3>What it talks to</h3><ul class="m-talk">${talk.join('')}</ul></div>` : '',
      text: p.text.length ? `<div><h3>The exact text</h3><ul class="m-plain">${p.text.map((t) => `<li>${inl(t)}</li>`).join('')}</ul></div>` : '',
      stories: stories.length ? `<div><h3>Stories</h3><ul class="m-plain">${stories.join('')}</ul></div>` : '',
    };
  };
  const mistakes = map.problems.length
    ? `<div class="notice m-notice"><p><strong>The map’s text has ${plural(map.problems.length, 'mistake')}.</strong> What could be read is drawn.</p><ul>${map.problems.map((p) => `<li>${p.file ? `${esc(p.file)} line` : 'Line'} ${p.line}: ${esc(p.text)}${p.lost ? ' This line is not drawn.' : ''}</li>`).join('')}</ul></div>`
    : '';
  const draft = d.map.draft
    ? `<div class="m-draft"><p><strong>This map is a draft.</strong> ${d.repo ? 'It is only on this computer. Let the architect check it and put it in the repository.' : 'It goes into the repository once there is one.'}</p>${d.repo ? ui.say(`/team ${d.code ?? d.id} check the specs map and put it in the repository`) : ''}</div>`
    : '';
  if (paged) {
    const f = factsOf(paged);
    const drawn = { notices: mistakes + draft, about: f.about, facts: f.does + f.never + f.talk + f.inside + f.doing + f.text + f.stories, proposal: (x) => `<li>${proposal(x)}</li>`, question: (q) => (q.ref === 'gap' ? `<li>${gap(q)}</li>` : question(q)), decision: card };
    return partPageHtml(d, r, map, paged, ui, drawn);
  }

  const technical = map.parts.filter((p) => p.technical.length);
  // A name in the drawing, in a list or in a panel: one button that chooses that part.
  const who = (p, id, cls = '') => `<button type="button" class="d-who${cls && ` ${cls}`}${p === marked ? ' d-marked' : ''}" id="${esc(id)}" data-choose-part="${esc(p.slug)}">${esc(p.name)}${p === marked ? '<span class="visually-hidden">, marked</span>' : ''}</button>`;
  // A draft that stands in while the repository was not read yet must not wipe the places of the map that is there.
  const remember = d.map.draft && d.repo && !d.readAt ? undefined : ui.remember;
  const views = viewsHtml(map, { name: d.name, view, flow, chosen, marked, step, line, place, work: workOf({ ...d, requests: ui.requests }, map), ticket: (card) => esc(ui.href({ project: r.project, view: 'home', item: card.id })), board: esc(ui.href({ project: r.project, view: 'board' })), folds: ui.folds, to, who, plain, inl, badge, runsOn, memory: ui.memory ?? '', remember });
  return `<div class="m-page">${screenHeadHtml('specs', d)}${topHtml(d, specQuestionsOf({ ...d, requests: ui.requests }), ui)}
    <p class="muted">${plural(map.parts.length, 'part')} on the map · ${plural(map.flows.length, 'flow')} · ${plural(map.decisions.length, 'decision')}</p>
    ${mistakes}
    <div>${views}</div>
    ${chosen ? `<p class="muted part-on">Questions and decisions about ${esc(chosen.name)} only. <button type="button" class="quiet" data-part-show="">Show all parts</button></p>` : ''}
    ${open}${decisions}
    ${technical.length ? fold('specs/code', '', 'For the agents: where each part is in the code', `<ul class="v-code">${technical.map((p) => `<li><strong>${esc(p.name)}</strong> ${p.technical.map(inl).join('; ')}</li>`).join('')}</ul>`) : ''}
    ${draft}${d.map.url ? `<p class="muted m-source">From <a href="${esc(d.map.url)}" target="_blank" rel="noopener noreferrer">docs/map.md</a>${d.map.folder ? ' and the folder docs/map/' : ''} on GitHub.</p>` : ''}</div>`;
}

function emptyHtml(d, r, ui) {
  // The reason is at the top of the page. "No map yet" would claim something nobody knows.
  const head = `${screenHeadHtml('specs', d)}${topHtml(d, null, ui)}`;
  if (d.mapUnread) return `<div class="m-empty">${head}<h2>Can’t show the map</h2><p>${d.mapUnread.includes('docs/map/') ? 'The map' : 'docs/map.md'} could not be read on GitHub just now. Use Refresh to try again.</p></div>`;
  const step = d.steps?.find((s) => s.current);
  const before = step && ['describe', 'brief', 'plan'].includes(step.id);
  return `<div class="m-empty">${head}<h2>No map yet</h2><p>Here you will see how ${esc(d.name)} works: the parts, what goes between them, the steps, and why it is built that way.</p>${
    before
      ? `<p>The architect draws it together with the plan, after you approve the brief. <strong>Now: ${esc(step.now)}.</strong> Paste this line in a new session in Claude desktop.</p>${ui.say(step.say)}<p><a href="${esc(ui.href({ project: r.project, view: 'home' }))}">Read the brief on Home</a></p>`
      : `<p>The architect can make it from the specs and decisions in the repository. Paste this line in a new session in Claude desktop.</p>${ui.say(`/team ${d.code ?? d.id} make the specs map`)}`
  }</div>`;
}
