// "What happens when?" of one part in the middle: the part is one high block, and every flow it takes part in runs
// through it as a row, with the step before on the left and the step after on the right. Text in, text out; only CSS
// draws the block and the arrows (public/drawing.css). Narrow, the same HTML reads from top to bottom.
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { doersOf, linesOf, setOf, stepKey } from './specs-panel.js';

/** From this number of steps in a row on, only their names: the block grows with them. */
const WITH_TEXT = 3;

/**
 * The rows of one part in one flow. Steps it does that follow each other are one row `{ first, last }` (places in the
 * flow). Does it do none, then one row per step it has a line with, `{ at, lines: [{ gives, line }] }`; `gives`: the part
 * gives it, to the step at `at`.
 */
export function rowsOf(map, slug, flow) {
  const set = setOf(map, slug);
  const does = flow.steps.flatMap((step, at) => (doersOf(map, step.id).some((p) => set.has(p.slug)) ? [at] : []));
  if (does.length) {
    return does.reduce((rows, at) => {
      if (rows.at(-1)?.last === at - 1) rows.at(-1).last = at;
      else rows.push({ first: at, last: at });
      return rows;
    }, []);
  }
  const lines = linesOf(map, slug);
  return flow.steps.flatMap((step, at) => {
    const own = lines.filter((l) => l.link.step === step.id).map((line) => ({ gives: !line.gives, line })).sort((a, b) => Number(b.gives) - Number(a.gives));
    return own.length ? [{ at, lines: own }] : [];
  });
}

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One part in all its flows. */
export function whenOfPart(map, c, part) {
  const set = setOf(map, part.slug);
  const holds = set.size > 1;
  const name = (slug) => map.parts.find((p) => p.slug === slug);
  const flows = map.flows.map((flow, i) => ({ flow, i, rows: rowsOf(map, part.slug, flow) })).filter((f) => f.rows.length);
  if (!flows.length) {
    const none = map.flows.length ? 'It takes part in no flow on the map.' : 'The map has no flows yet, so it takes part in no flow.';
    return `<p class="muted">${none} The architect names the steps on the map; you don’t have to do anything.</p>`;
  }
  const lane = ({ flow, i, rows }) => {
    const key = c.flowKey(flow);
    const of = (at) => `Step ${at + 1} of ${flow.steps.length}`;
    const number = (at) => `<span class="visually-hidden">${of(at)}: </span><span class="m-no" aria-hidden="true">${at + 1}</span>`;
    // The name of the flow and a step of the part open the whole flow in the drawing, with the part marked.
    const whole = `data-specs-go="${esc(String(new URLSearchParams({ view: 'when', mark: part.slug, flow: key })))}" data-focus="flow-title"`;
    // The part that does the step before or after comes in the middle, at that step.
    const by = (at, id) => {
      const step = flow.steps[at];
      const doers = doersOf(map, step.id);
      if (!doers.length) return markHtml('later', 'Part not known');
      return `<span class="muted">by</span> ${doers.map((p) => `<button type="button" class="d-who" id="part-pw-${i}-${id}-${esc(p.slug)}" data-specs-go="${esc(String(new URLSearchParams({ part: p.slug, view: 'when', flow: key, step: stepKey(flow, step) })))}" data-focus="chosen-step">${esc(p.name)}</button>`).join(' and ')}`;
    };
    const side = (cls, words, at, id, edge) => {
      const step = flow.steps[at];
      if (step) return `<div class="${cls} pw-card"><span class="visually-hidden">${words}: </span><span class="pw-label" aria-hidden="true">${words}</span>${number(at)}<span class="pw-title">${c.plain(step.title)}</span><span class="pw-by">${by(at, id)}</span></div>`;
      return edge ? `<p class="${cls} pw-end muted">${edge}</p>` : `<div class="${cls} pw-none"></div>`;
    };
    const own = (at, text) => {
      const step = flow.steps[at];
      const on = step === c.step;
      const doers = holds ? doersOf(map, step.id).filter((p) => set.has(p.slug)) : [];
      return `<li${on ? ' class="pw-on" id="chosen-step" tabindex="-1" aria-current="step"' : ''}>${number(at)}<div><button type="button" class="d-link" id="step-own-${i}-${at}" ${whole}>${c.plain(step.title)}</button>${
        text && step.text ? `<span class="muted">${c.inl(step.text)}</span>` : ''}${doers.length ? `<span class="pw-by"><span class="muted">by</span> ${doers.map((p) => esc(p.name)).join(' and ')}</span>` : ''}</div></li>`;
    };
    const said = ({ gives, line: { link, mine, near } }) => {
      const who = mine === part.slug ? '' : `${esc(name(mine).name)} `;
      const verb = gives ? 'gives' : 'gets from';
      return `<p>${who}${who ? verb : `${verb[0].toUpperCase()}${verb.slice(1)}`} ${esc(name(near).name)}: ${link.text ? c.inl(link.text) : 'the map does not say what'}</p>`;
    };
    const row = (r, n) => {
      if (r.lines) {
        // The step stands once: where the part gets from it, where it gives to it, or, when both, in the part itself.
        const gets = r.lines.some((l) => !l.gives);
        const gives = r.lines.some((l) => l.gives);
        const past = gets && gives ? `<div class="pw-past">${number(r.at)}<span class="pw-title">${c.plain(flow.steps[r.at].title)}</span><span class="pw-by">${by(r.at, `${n}-p`)}</span></div><p class="muted">This step goes past ${esc(part.name)}.</p>` : '';
        return `<li class="pw-row">${side('pw-before', 'At step', gets && !gives ? r.at : -1, `${n}-b`)}<div class="pw-mid">${past}${r.lines.map(said).join('')}</div>${side('pw-after', 'At step', gives && !gets ? r.at : -1, `${n}-a`)}</li>`;
      }
      const steps = Array.from({ length: r.last - r.first + 1 }, (_, k) => r.first + k);
      return `<li class="pw-row">${side('pw-before', 'Before', r.first - 1, `${n}-b`, 'The process starts here')}<div class="pw-mid"><ol class="pw-own">${
        steps.map((at) => own(at, steps.length <= WITH_TEXT)).join('')}</ol></div>${side('pw-after', 'After', r.last + 1, `${n}-a`, 'The process ends here')}</li>`;
    };
    const done = rows.filter((r) => !r.lines).reduce((n, r) => n + r.last - r.first + 1, 0);
    const does = !done ? 'Does no step itself' : `Does ${many(done, 'step')}${rows.length > 1 ? `, at ${rows.length} moments` : ''}`;
    return `<li class="pw-flow"><div class="pw-row pw-lane"><div class="pw-name"><h3><button type="button" class="d-link" id="flow-name-${i}" ${whole}>${esc(flow.title)}</button></h3><p class="muted">${many(flow.steps.length, 'step')}</p></div><p class="pw-mid pw-does">${does}</p></div><ul class="pw-rows">${rows.map(row).join('')}</ul></li>`;
  };
  return `<div class="pw"><div class="pw-row pw-head" aria-hidden="true"><span class="pw-before">Before</span><span class="pw-mid">${esc(part.name)}</span><span class="pw-after">After</span></div><ul class="pw-flows">${flows.map(lane).join('')}</ul></div>`;
}
