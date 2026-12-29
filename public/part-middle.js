// One part in the middle of Specs, in the place of the drawing: the switch with the views about one part, the way
// back, what the part is, and the view. Text in, text out.
//
// A new view about one part (AB-229, AB-230): add it to PART_VIEWS in public/specs-views.js, and a line in BODY here
// with a function `(map, c, part, places) -> HTML`. A button in it goes anywhere with `data-specs-go="<address>"`.
import { esc } from './markdown.js';
import { miniHtml, setOf, stepsOf } from './specs-panel.js';
import { runsOfOne } from './part-runs.js';
import { ioOfPart } from './view-io.js';
import { aboveHtml } from './view-work.js';

/** Until AB-229: the flows of the part with the name of each of its steps. The step the address names stands out. */
function whenOfPart(map, c, part) {
  const flows = map.flows.map((flow) => {
    const steps = stepsOf(map, part.slug, flow).map(({ step, at }) => {
      const on = step === c.step;
      return `<li${on ? ' class="io-step" id="chosen-step" tabindex="-1" aria-current="step"' : ''}>Step ${at + 1} of ${flow.steps.length}: ${c.plain(step.title)}</li>`;
    });
    return steps.length ? `<li><h3>${esc(flow.title)}</h3><ul class="m-plain">${steps.join('')}</ul></li>` : '';
  }).join('');
  return flows ? `<ul class="io-flows">${flows}</ul>` : '<p class="muted">It takes part in no flow.</p>';
}

const BODY = { io: ioOfPart, when: whenOfPart, runs: runsOfOne };

/** The head: the way back, the kind and name, what it is, its page, and the drawing, small, as a button back. */
function headHtml(map, c, part, kind, places) {
  const around = map.parts.find((p) => p.slug === part.parent);
  const set = setOf(map, part.slug);
  const whole = `view=made&mark=${part.slug}`;
  const mini = miniHtml(places, c.name, (slug) => (slug === part.slug ? 'd-chosen' : set.has(slug) ? '' : 'd-calm'), `${part.name} in the whole drawing.`);
  return `<nav class="pm-path" aria-label="Where you are"><button type="button" class="quiet" id="chosen-back" data-specs-go="${esc(whole)}" data-focus="part-${esc(part.slug)}">← The whole product</button>${
    around ? `<span aria-hidden="true">›</span>${c.who(around, `part-up-${around.slug}`)}` : ''}<span aria-hidden="true">›</span><span aria-current="page">${esc(part.name)}</span></nav>
    <div class="pm-head"><div><p class="muted s-kind">${esc(kind[0].toUpperCase() + kind.slice(1))}${around ? ` in ${esc(around.name)}` : ''}</p><h2 id="chosen-title" tabindex="-1">${esc(part.name)}</h2>${part.about ? `<p>${c.inl(part.about)}</p>` : ''}${c.runsOn(part)}
      <p><a class="button quiet" id="chosen-page" href="${c.to(part)}">Open the page of ${esc(part.name)}</a></p></div>
      <button type="button" class="pm-mini" id="chosen-mini" data-specs-go="${esc(whole)}" data-focus="part-${esc(part.slug)}">${mini}<span>Show in the whole drawing</span></button></div>`;
}

export function partMiddleHtml(map, c, part, kind, places) {
  return `<p class="visually-hidden" role="status" id="middle-says"></p><div class="pm">${headHtml(map, c, part, kind, places)}${aboveHtml(map, c, part)}${BODY[c.view](map, c, part, places)}</div>`;
}
