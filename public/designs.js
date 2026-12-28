// The tab Designs: the thumbnails per design, and one sketch open in the panel.
import { esc } from './markdown.js';
import { href } from './shared.js';

/** The address of a sketch. `key` is its file, with the id of its design in front unless it is in the folder of config.json. */
const srcOf = (x, d) => `/designs/${esc(d.id)}/${esc(x.key.split('/').map(encodeURIComponent).join('/'))}`;

/** The sketch an address on this tab names, in whichever design it is, or undefined. */
export const screenOf = (d, key) => d.designs.flatMap((x) => x.screens).find((x) => x.key === key);

export function designsHtml(d, r) {
  if (!d.designs.length) return `<p class="empty">No designs found. The board reads the folders under <code>data/${esc(d.id)}/designs/</code> on this computer, and the project’s <code>designs</code> folder in <code>config.json</code>.</p>`;
  return d.designs
    .map(
      (design) => `<section class="design-set"><h2>${esc(design.title)}</h2><ul class="designs">${design.screens
        .map(
          (x) => `<li><a href="${esc(href({ ...r, item: x.key }))}"><span class="thumb" style="aspect-ratio:${Number(x.w)}/${Math.min(Number(x.h), Number(x.w) * 0.72)}">
        <iframe loading="lazy" tabindex="-1" aria-hidden="true" title="" src="${srcOf(x, d)}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></span>
        <span class="name">${esc(x.title)}</span></a></li>`,
        )
        .join('')}</ul></section>`,
    )
    .join('');
}
export const fit = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const frame = target.querySelector('iframe');
    if (!frame) continue;
    if (target.matches('.screen')) frame.style.zoom = Math.min(1, contentRect.width / Number(frame.dataset.w));
    else frame.style.transform = `scale(${contentRect.width / Number(frame.dataset.w)})`;
  }
});

export function designHtml(x, d) {
  const src = srcOf(x, d);
  return `<header class="panel-head"><p><span class="ref">${esc(x.file)}</span></p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(x.title)}</h2><p><a href="${src}" target="_blank" rel="noopener">Open full size</a></p></header>
    <div class="screen"><iframe title="${esc(x.title)}" src="${src}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></div>`;
}
