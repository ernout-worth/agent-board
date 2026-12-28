// A page that is still open goes along when the board gets a new version (src/version.mjs). Every answer of the page's
// own requests is looked at here. What a reload would lose is said by the modules that hold it, with `keeps` in shared.js.
import { foldKey, startsOpen } from './folds.js';
import { somethingToLose } from './shared.js';

const LOADED = 'board-version-loaded';
const PLACE = 'board-version-place';

/**
 * `fetch`, watched. The first mark is the version of this page. Another one loads the page again, once per mark, unless
 * there is something to lose or a request is on its way; then `show('new')`. `show('restart')` when the board itself has
 * to be restarted, `show(null)` when nothing has to be said. An answer without a mark changes nothing.
 */
export function watchVersion({ fetch, reload, store, show, lose = somethingToLose }) {
  let own = null;
  let sending = 0;
  let going = false;
  function look(headers) {
    const mark = headers?.get('x-board-version');
    if (!mark || going) return;
    own ??= mark;
    if (headers.get('x-board-restart')) return show('restart');
    if (mark === own) return show(null);
    if (sending || lose() || store.getItem(LOADED) === mark) return show('new');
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
      if (sends) sending -= 1;
    }
  };
}

const LINES = {
  new: '<span>The board has a new version</span> <button type="button" class="quiet">Load it</button>',
  restart: '<span>The board was updated, but still runs the old version. Ask the lead to restart it.</span>',
};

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
  win.history.scrollRestoration = 'manual';
  const folds = [...panel.querySelectorAll('details')].map((x) => [foldKey(x), x.open]);
  win.sessionStorage.setItem(PLACE, JSON.stringify({ hash: win.location.hash, y: win.scrollY, panel: panel.scrollTop, folds, focus: win.document.activeElement?.id ?? '' }));
}

/** Puts you back after the page is drawn. Only right after a load that `keepPlaceFor` was called for, at the same address. */
export function backToPlace(win) {
  const kept = JSON.parse(win.sessionStorage?.getItem(PLACE) ?? null);
  if (!kept) return;
  win.sessionStorage.removeItem(PLACE);
  win.history.scrollRestoration = 'auto';
  if (kept.hash !== win.location.hash) return;
  const panel = win.document.getElementById('panel');
  const was = new Map(kept.folds);
  for (const x of panel.querySelectorAll('details')) x.open = startsOpen(was, foldKey(x), x.open);
  if (kept.focus) win.document.getElementById(kept.focus)?.focus({ preventScroll: true });
  panel.scrollTop = kept.panel;
  win.scrollTo(0, kept.y);
}
