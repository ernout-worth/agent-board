// The Specs tab: a map of how the project works, drawn from docs/map.md.
import { layout, modulesOf, parseMap } from './map.js';
import { choiceFor, inChoice, partFilterHtml } from './parts.js';
import { specQuestionsOf } from './decision.js';
import { topHtml, viewsHtml } from './specs-views.js';
import { esc, markdown } from './markdown.js';
import { decisionRequestHtml, requestsOnQuestion } from './request.js';
import { questionsHtml } from './questions.js';
import { partPageHtml } from './part-page.js';
import { screenHeadHtml } from './screen-head.js';
import { markHtml } from './marks.js';

const READ = new Map(); // text -> parsed map, so a refresh doesn't read the same text again
const read = (text) => {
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
 * For the answers to the open questions: ago, and answer(given) -> what the piece that draws a question needs to put buttons on it. Without it the options are only shown. `item`: the part that is open. */
export function specsHtml(d, r, item, ui) {
  if (!d.map) return emptyHtml(d, r, ui);
  const map = read(d.map.text);
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const chosen = item && part(item);
  const inl = (text) => markdown(text, d.repo, { base: d.map.base }).replace(/^<p>|<\/p>$/g, '');
  // A part is a link already, so a link in its text becomes plain text there.
  const plain = (text) => inl(text).replace(/<\/?a\b[^>]*>/g, '');
  const to = (p) => esc(ui.href({ project: r.project, view: 'specs', item: p.slug }));
  const about = (slug) => ({ questions: map.questions.filter((q) => q.parts.includes(slug)), proposed: map.proposed.filter((q) => q.parts.includes(slug)) });

  const label = (p) => {
    const { questions, proposed } = about(p.slug);
    const open = questions.length + proposed.length;
    return `<strong>${esc(p.name)}${p.steps.map(badge).join('')}${open ? `<span class="m-chip">${open} open</span>` : ''}</strong><span class="m-mini">${plain(p.about)}</span>`;
  };
  const linkTo = (p, cls) => `<a class="${cls}" href="${to(p)}"${p === chosen ? ' aria-current="true"' : ''}>${label(p)}</a>`;
  const boxClass = (p) => `m-part ${p.outside ? 'm-out' : 'tone'}${p === chosen ? ' m-sel' : ''}`;
  const side = (x, isRight) => {
    // An arrow points to the part in the middle, or away from it.
    const wires = x.wires.map((w) => `<span class="m-wire${w.toPart === isRight ? '' : ' m-left'}"><span>${w.step ? badge(w.step) : ''}${inl(w.text)}<span class="visually-hidden"> (from ${esc(part(w.from).name)} to ${esc(part(w.to).name)})</span></span></span>`).join('');
    const box = linkTo(x.part, boxClass(x.part));
    return `<div class="m-pair">${isRight ? `<div class="m-wires">${wires}</div>${box}` : `${box}<div class="m-wires">${wires}</div>`}</div>`;
  };
  const middle = (b) => {
    const inside = b.part.inside.length ? `<ul class="m-areas">${b.part.inside.map((t) => `<li>${inl(t)}</li>`).join('')}</ul>` : '';
    const children = b.children.length ? `<div class="m-in">${b.children.map((c) => linkTo(c, `m-part${c.outside ? ' m-out' : ''}${c === chosen ? ' m-sel' : ''}`)).join('')}</div>` : '';
    return `<div class="${boxClass(b.part)} m-big">${linkTo(b.part, 'm-hit')}${inside}${children}</div>`;
  };
  const ARROW = { down: '<path d="M6 1v42M1 37l5 6 5-6"/>', up: '<path d="M6 45V3M1 9l5-6 5 6"/>' };
  const down = (l) => `<span><svg viewBox="0 0 12 46" aria-hidden="true">${ARROW[l.isDown ? 'down' : 'up']}</svg>${l.step ? badge(l.step) : ''}<span>${inl(l.text)}<span class="visually-hidden"> (from ${esc(part(l.from).name)} to ${esc(part(l.to).name)})</span></span></span>`;
  const { bands, other } = layout(map);
  const fold = (id, cls, title, html, summary = '') => `<details class="rest ${cls}" data-fold-id="${id}"${ui.folds?.[id] ? ' open' : ''}><summary${summary}>${title}</summary>${html}</details>`;
  // With modules on the map, the filter Part narrows the questions and the decisions under the views.
  const modules = modulesOf(map).map((m) => m.part.name);
  const partsFor = (x) => ({ parts: x.parts.map((s) => part(s).name), whole: false, unknown: [] });
  const picked = modules.length ? choiceFor(ui.part, modules) : '';
  const wanted = (items) => (picked ? items.filter((x) => inChoice(partsFor(x), picked, modules)) : items);
  const drawing = `<div class="m-map${bands.length === 1 ? ' m-single' : ''}" role="group" aria-label="Map of the parts">${bands
    .map(
      (b, i) => `<div class="m-band"><div class="m-side">${b.left.map((x) => side(x, false)).join('')}</div><div class="m-mid">${middle(b)}</div><div class="m-side m-r">${b.right.map((x) => side(x, true)).join('')}</div></div>${
        b.down.length ? `<div class="m-down">${b.down.map(down).join('')}</div>` : i < bands.length - 1 ? '<div class="m-down"></div>' : ''
      }`,
    )
    .join('')}${other.length ? fold('specs/also', 'm-also', `Also connected (${other.length})`, [...new Set(other.map((l) => l.from))].map((from) => `<h4>${esc(part(from).name)}</h4><ul>${other.filter((l) => l.from === from).map((l) => `<li>${l.step ? badge(l.step) : ''}→ ${esc(part(l.to).name)}: ${inl(l.text)}</li>`).join('')}</ul>`).join('')) : ''}</div>`;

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
  const card = (x) => `<li${chosen && x.parts.includes(chosen.slug) ? ' class="m-hot"' : ''}>${qa(x)}<div><span class="muted">${nameOf(x.parts)}</span>${decisionLink(x, 'Decision')}</div>${ui.ago ? decisionRequestHtml(x, ui) : ''}</li>`;
  // A decision that was withdrawn stays readable, without buttons. Its answer ends with the date and the reason.
  const gone = (x) => `<li>${qa(x)}<div><span class="muted">${nameOf(x.parts)}</span>${decisionLink(x, 'Decision')}</div></li>`;
  const taken = wanted(map.withdrawn);
  const withdrawn = taken.length ? fold('specs/withdrawn', 'm-withdrawn', `Withdrawn (${taken.length})`, `<ul class="m-cards">${taken.map(gone).join('')}</ul>`) : '';
  const shownName = picked.startsWith('m:') ? picked.slice(2) : { whole: 'the whole product', other: 'other parts', none: 'no part' }[picked];
  const decided = wanted(map.decisions);
  const decisions = `<section class="m-why"><h2>Why it is built this way</h2>${
    decided.length
      ? `<p class="muted">${plural(decided.length, 'technical decision')}${picked ? ` about ${esc(shownName)}` : ''}.${chosen && map.decisions.some((x) => x.parts.includes(chosen.slug)) ? ` The marked ones are about ${esc(chosen.name)}.` : ''}</p><ul class="m-cards">${decided.map(card).join('')}</ul>`
      : map.decisions.length ? `<p class="m-gap">No decision in the map is about ${esc(shownName)}.</p>`
      : '<p class="m-gap">No technical decisions yet. The architect writes them down together with the plan. Each one gets a card here, with the part it is about.</p>'
  }${withdrawn}</section>`;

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
  const open = `<section class="m-open${anyOpen ? ' tone' : ' m-none'}"><h2 id="still-open" tabindex="-1">${ui.ic('ask')}Still open</h2>${anyOpen ? '' : `<p>Nothing is open ${picked ? `about ${esc(shownName)}` : 'now'}.</p>`}${hidden}
    ${proposals.map(proposal).join('')}
    ${gaps.map(gap).join('')}
    ${questions.length ? `<ul class="m-asks">${questions.slice(0, questions.length - rest.length).map(question).join('')}</ul>` : ''}
    ${rest.length ? `<details class="rest" data-fold-id="specs/open"${ui.folds['specs/open'] ? ' open' : ''}><summary>${rest.length} more questions</summary><ul class="m-asks">${rest.map(question).join('')}</ul></details>` : ''}</section>`;

  const steps = map.flows.length
    ? `<aside class="m-steps" aria-label="The steps">${map.flows.map((f) => `<h2>${esc(f.title)}</h2><ol>${f.steps.map((s) => `<li>${badge(s.id)}<span><strong>${inl(s.title)}</strong> <span class="muted">${inl(s.text)}</span></span></li>`).join('')}</ol>`).join('')}</aside>`
    : '<aside class="m-steps"><p class="muted">No steps are written down yet.</p></aside>';

  // Where a part runs. The line is only missed when the map says it of other parts.
  const runsOn = (p) => {
    if (p.outside || !map.parts.some((x) => x.runs)) return '';
    return `<p>Runs on: ${p.runs ? esc(p.runs) : markHtml('later', 'Not known')}</p>`;
  };

  // What the map says about one part: the panel next to the drawing and the page of a module show the same.
  const factsOf = (p, words = ['sends', 'receives']) => {
    const facts = (title, items, icon) => (items.length ? `<div><h3>${title}</h3><ul>${items.map((t) => `<li>${ui.ic(icon)}<span>${inl(t)}</span></li>`).join('')}</ul></div>` : '');
    const talks = new Map();
    for (const l of map.links) {
      if (l.from !== p.slug && l.to !== p.slug) continue;
      const other = l.from === p.slug ? l.to : l.from;
      const t = talks.get(other) ?? { sends: [], receives: [] };
      t[l.from === p.slug ? 'receives' : 'sends'].push(inl(l.text));
      talks.set(other, t);
    }
    const [sends, receives] = words;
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
      doing: doing.length ? `<div><h3>Steps it takes part in</h3><ul class="m-does">${doing.map((s) => `<li>${badge(s.id)}<span>${inl(s.title)}</span></li>`).join('')}</ul></div>` : '',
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
  if (chosen?.module && !chosen.outside) {
    const f = factsOf(chosen, ['comes back:', 'goes there:']);
    const drawn = { notices: mistakes + draft, about: f.about, facts: f.does + f.never + f.talk + f.inside + f.doing + f.text + f.stories, proposal: (x) => `<li>${proposal(x)}</li>`, question: (q) => (q.ref === 'gap' ? `<li>${gap(q)}</li>` : question(q)), decision: card };
    return partPageHtml(d, r, map, chosen, ui, drawn);
  }

  const detail = () => {
    const p = chosen;
    const f = factsOf(p);
    const why = map.decisions.filter((x) => x.parts.includes(p.slug));
    const { questions: asked, proposed } = about(p.slug);
    return `<aside class="m-detail" aria-labelledby="detail-title"><a class="m-back" href="${esc(ui.href({ project: r.project, view: 'specs' }))}">${ui.ic('back')}Back to Specs</a>
      <div><h2 id="detail-title" tabindex="-1">${esc(p.name)}</h2>${f.about}</div>
      ${f.does}${f.never}${f.inside}${f.doing}${f.talk}
      ${why.length ? `<div><h3>Why it is like this</h3><ul class="m-plain">${why.map((x) => `<li>${inl(x.q || x.a)} ${decisionLink(x, 'Decision')}</li>`).join('')}</ul></div>` : ''}
      ${asked.length + proposed.length ? `<p class="m-mark"><strong>${list([asked.length ? plural(asked.length, 'open question') : '', proposed.length ? plural(proposed.length, 'proposal') : ''].filter(Boolean))}</strong> about this part. See “Still open”.</p>` : ''}
      ${f.text}${f.stories}</aside>`;
  };

  const technical = map.parts.filter((p) => p.technical.length);
  // A draft that stands in while the repository was not read yet must not wipe the places of the map that is there.
  const remember = d.map.draft && d.repo && !d.readAt ? undefined : ui.remember;
  const views = viewsHtml(map, {
    name: d.name, view: ui.view, flow: ui.flow ?? 0, chosen, folds: ui.folds, to, plain, inl, badge, memory: ui.memory ?? '', remember,
    link: (p) => `<a id="part-${esc(p.slug)}" href="${to(p)}"${p === chosen ? ' aria-current="true"' : ''}>${esc(p.name)}</a>`,
  });
  return `<div class="m-page">${screenHeadHtml('specs', d)}${topHtml(d, specQuestionsOf({ ...d, requests: ui.requests }), ui)}
    <p class="muted">${plural(map.parts.length, 'part')} on the map · ${plural(map.flows.length, 'flow')} · ${plural(map.decisions.length, 'decision')}</p>
    ${mistakes}${modules.length ? partFilterHtml([...map.questions, ...map.decisions].map(partsFor), modules, picked) : ''}
    ${picked ? `<p class="muted part-on">Questions and decisions about ${esc(shownName)} only. <button type="button" class="quiet" data-part-show="">Show all parts</button></p>` : ''}
    <div class="v-main${chosen ? ' v-with' : ''}"><div>${views}</div>${chosen ? detail() : ''}</div>${open}${decisions}
    ${technical.length ? fold('specs/code', '', 'For the agents: where each part is in the code', `<ul class="v-code">${technical.map((p) => `<li><strong>${esc(p.name)}</strong> ${p.technical.map(inl).join('; ')}</li>`).join('')}</ul>`) : ''}
    ${fold('specs/whole', 'm-whole', 'The whole map, as the agents read it', `<header class="m-intro"><div><h2>How ${esc(d.name)} works</h2><p class="muted">Follow the numbers. Choose a part to see more.</p></div><p class="m-key muted"><span><i class="m-ours"></i>We make this</span><span><i class="m-theirs"></i>Already there, outside</span></p></header><div class="m-view">${drawing}${steps}</div>`, ' id="whole-map"')}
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
