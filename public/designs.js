// The tab Designs: the thumbnails, and one design open in the panel.
import { esc } from './markdown.js';
import { href } from './shared.js';

export function designsHtml(d, r) {
  if (!d.designs.length) return '<p class="empty">No designs found. Set this project’s <code>designs</code> folder in <code>config.json</code>.</p>';
  return `<ul class="designs">${d.designs
    .map(
      (x) => `<li><a href="${esc(href({ ...r, item: x.file }))}"><span class="thumb" style="aspect-ratio:${Number(x.w)}/${Math.min(Number(x.h), Number(x.w) * 0.72)}">
        <iframe loading="lazy" tabindex="-1" aria-hidden="true" title="" src="/designs/${esc(d.id)}/${esc(encodeURIComponent(x.file))}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></span>
        <span class="name">${esc(x.title)}</span></a></li>`,
    )
    .join('')}</ul>`;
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
  const src = `/designs/${esc(d.id)}/${esc(encodeURIComponent(x.file))}`;
  return `<header class="panel-head"><p><span class="ref">${esc(x.file)}</span></p><button type="button" class="quiet" data-close>Close</button>
      <h2 id="panel-title">${esc(x.title)}</h2><p><a href="${src}" target="_blank" rel="noopener">Open full size</a></p></header>
    <div class="screen"><iframe title="${esc(x.title)}" src="${src}" data-w="${Number(x.w)}" style="width:${Number(x.w)}px;height:${Number(x.h)}px"></iframe></div>`;
}
