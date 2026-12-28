// The panel of a file (a diagram or a note) that belongs to a brief, with its zoom buttons.
import { diagramHtml, kindOf } from './diagrams.js';
import { changeFile } from './brief-view.js';
import { esc } from './markdown.js';
import { $, render } from './shared.js';

const drawn = new Map();
export function fileHtml(b, f, d) {
  return fileViewHtml(f.name, `${d.id}/${b.slug}/${f.name}/${f.updatedAt}`, `/api/projects/${d.id}/files/${encodeURIComponent(b.slug)}/${encodeURIComponent(f.name)}`, async (res) => (await res.json()).text,
    b.status === 'approved' ? '' : `<button type="button" class="quiet" data-remove-file="${esc(f.name)}" data-slug="${esc(b.slug)}">Remove from brief</button>`);
}
/** The panel of a file read from `url`; `textOf` takes its text from the answer. */
export function fileViewHtml(name, key, url, textOf, remove = '') {
  const hit = drawn.get(key);
  if (!hit) {
    drawn.set(key, {});
    fetch(url)
      .then(async (res) => (res.ok ? diagramHtml(name, await textOf(res)) : Promise.reject(new Error(await res.text()))))
      .catch((e) => {
        setTimeout(() => drawn.delete(key), 5000);
        return { html: `<p class="notice" role="alert">${esc(e instanceof TypeError ? 'The board’s server did not answer.' : e.message)}</p>` };
      })
      .then((result) => {
        drawn.set(key, result);
        render();
      });
  }
  const zoom = hit?.zoom ? '<button type="button" class="quiet" data-zoom="0.67" aria-label="Smaller">−</button><button type="button" class="quiet" data-zoom="1.5" aria-label="Larger">+</button><button type="button" class="quiet" data-zoom="fit">Whole drawing</button>' : '';
  return `<header class="panel-head"><p class="muted">${esc(kindOf(name))}</p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(name)}</h2>${zoom || remove ? `<p class="actions">${zoom}${remove}</p>` : ''}</header>${hit?.html ?? '<p class="muted">Reading the file…</p>'}`;
}
/** "fit" for the whole drawing, or a factor. `at` is the point that stays in view, in the box. */
export function zoomTo(step, at) {
  const box = $('panel').querySelector('.drawing');
  if (!box) return;
  const all = [...box.querySelectorAll('svg')].map((x) => x.viewBox.baseVal);
  const room = innerHeight - box.getBoundingClientRect().top - 40;
  const fitting = Math.min(1, (box.clientWidth - 4) / Math.max(...all.map((v) => v.width)), Math.max(room, 200) / all.reduce((sum, v) => sum + v.height, 0));
  const now = Number(box.style.getPropertyValue('--zoom')) || fitting;
  const next = step === 'fit' ? fitting : Math.min(3, Math.max(0.05, now * step));
  const [x, y] = at ?? [box.clientWidth / 2, box.clientHeight / 2];
  const [left, top] = [(box.scrollLeft + x) / now, (box.scrollTop + y) / now];
  box.style.setProperty('--zoom', next);
  box.scrollTo(left * next - box.clientWidth / 2, top * next - box.clientHeight / 2);
}

/** Zoom, click on the drawing, or remove the file. True when the click was one of those. */
export function fileClick(e) {
  const zoom = e.target.closest('[data-zoom]')?.dataset.zoom;
  if (zoom) return zoomTo(zoom === 'fit' ? zoom : Number(zoom)) ?? true;
  const drawing = e.target.closest('.drawing');
  if (drawing) {
    const corner = drawing.getBoundingClientRect();
    return zoomTo(2, [e.clientX - corner.left, e.clientY - corner.top]) ?? true;
  }
  const gone = e.target.closest('[data-remove-file]');
  if (gone) return changeFile(gone.dataset.slug, 'remove', { name: gone.dataset.removeFile }) ?? true;
  return false;
}
