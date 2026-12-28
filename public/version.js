// A page that is still open goes along when the board gets a new version (src/version.mjs). Every answer of the page's
// own requests is looked at here. What a reload would lose is said by the modules that hold it, with `keeps` in shared.js.
import { foldKey, startsOpen } from './folds.js';
import { somethingToLose } from './shared.js';

const LOADED = 'board-version-loaded';
const PLACE = 'board-version-place';
// How long after your own click the page does not load by itself, so what came of the click can be read.
const AFTER_SEND_MS = 60_000;

/**
 * `fetch`, watched. The first mark is the version of this page. Another one loads the page again, once per mark, unless
 * there is something to lose, a request is on its way or one was less than a minute ago; then `show('new')`. `show('restart')` when the board itself has
 * to be restarted, `show(null)` when nothing has to be said. An answer without a mark changes nothing.
 */
export function watchVersion({ fetch, reload, store, show, lose = somethingToLose, now = Date.now }) {
  let own = null;
  let sending = 0;
  let going = false;
  let sentAt = null;
  function look(headers) {
    const mark = headers?.get('x-board-version');
    if (!mark || going) return;
    own ??= mark;
    if (headers.get('x-board-restart')) return show('restart');
    if (mark === own) return show(null);
    const justSent = sentAt !== null && now() - sentAt < AFTER_SEND_MS;
    // Without storage there is no telling whether this mark was loaded before, so the page only says it.
    if (sending || justSent || lose() || !store || store.getItem(LOADED) === mark) return show('new');
    going = true;
    store.setItem(LOADED, mark);
    reload();
  }
  return async (url, options) => {
    const sends = (options?.method ?? 'GET') !== 'GET';
    if (sends) sending += 1;
    try {
      const res = await fetch(url, options);
      if (!sends) look(res.headers);
      return res;
    } finally {
      if (sends) {
        sending -= 1;
        sentAt = now();
      }
    }
  };
}

const LINES = {
  new: '<span>The board has a new version</span> <button type="button" class="quiet">Load it</button>',
  restart: '<span>The board was updated, but still runs the old version. Ask the lead to restart it.</span>',
};

/** The storage of this tab, or null in a browser that keeps nothing: there, reaching for it throws. */
export function tabStore(win) {
  try {
    return win.sessionStorage ?? null;
  } catch (e) {
    if (e.name !== 'SecurityError') throw e;
    return null;
  }
}

/** The line at the top. Written only when it changes, so it is read out once and the keyboard stays on its button. */
export function versionLine(box, load) {
  let shown = null;
  box.addEventListener('click', (e) => e.target.closest('button') && load());
  return (which) => {
    if (which === shown) return;
    shown = which;
    box.innerHTML = LINES[which] ?? '';
  };
}

/** Where you are on the page, kept while it loads again. The address stays by itself, and so do the folds of the page. */
export function keepPlaceFor(win) {
  const panel = win.document.getElementById('panel');
  const store = tabStore(win);
  if (!store) return;
  win.history.scrollRestoration = 'manual';
  // While the sentence about a merge shows, the page scrolls in its body and not in the window (merged.js).
  const y = Math.max(win.scrollY, win.document.body.scrollTop);
  const list = win.document.querySelector('.design-list')?.scrollTop ?? 0;
  const folds = [...panel.querySelectorAll('details')].map((x) => [foldKey(x), x.open]);
  store.setItem(PLACE, JSON.stringify({ hash: win.location.hash, y, list, panel: panel.scrollTop, folds, focus: win.document.activeElement?.id ?? '' }));
}

/** Puts you back after the page is drawn. Only right after a load that `keepPlaceFor` was called for, at the same address. */
export function backToPlace(win) {
  const store = tabStore(win);
  const kept = JSON.parse(store?.getItem(PLACE) ?? null);
  if (!kept) return;
  store.removeItem(PLACE);
  win.history.scrollRestoration = 'auto';
  if (kept.hash !== win.location.hash) return;
  const panel = win.document.getElementById('panel');
  const was = new Map(kept.folds);
  for (const x of panel.querySelectorAll('details')) x.open = startsOpen(was, foldKey(x), x.open);
  if (kept.focus) win.document.getElementById(kept.focus)?.focus({ preventScroll: true });
  panel.scrollTop = kept.panel;
  const list = win.document.querySelector('.design-list');
  if (list) list.scrollTop = kept.list;
  win.scrollTo(0, kept.y);
}
