// Pointing on the drawing of Specs: with the mouse on a block or the name of a frame, or the keyboard on it, the lines
// of that part show. Only classes change: the page is not drawn again, the address stays and nothing is announced.
// What to show for which part stands in the page already (public/specs-views.js).

const MARKS = ['d-chosen', 'd-near', 'd-calm'];
const names = (element, key) => (element.dataset[key] ?? '').split(' ');

/** Shows the drawing as pointed at `button`, and gives back what puts it as it was. */
export function pointAt(button) {
  const draw = button.closest('.d-draw');
  const slug = button.dataset.choosePart;
  const before = new Map();
  const change = (element, remove, add) => {
    if (!before.has(element)) before.set(element, element.getAttribute('class') ?? '');
    element.classList.remove(...remove);
    if (add) element.classList.add(add);
  };
  for (const other of draw.querySelectorAll('[data-choose-part]')) {
    const mine = other === button ? 'd-chosen' : names(other, 'near').includes(slug) ? 'd-near' : names(other, 'calm').includes(slug) ? 'd-calm' : '';
    change(other, MARKS, mine);
  }
  for (const line of draw.querySelectorAll('[data-else]')) {
    const look = names(line, 'strong').includes(slug) ? 'd-strong' : names(line, 'gone').includes(slug) ? 'd-off' : line.dataset.else;
    for (const element of line.localName === 'g' ? line.children : [line]) change(element, ['d-strong', 'd-calm', 'd-off'], look);
  }
  const says = draw.closest('.d-wrap').querySelector('.d-point');
  if (says) says.textContent = button.dataset.says ?? '';
  return () => {
    for (const [element, cls] of before) element.setAttribute('class', cls);
    if (says) says.textContent = '';
  };
}

let mouse = null;
let keys = null;
let shown = null;
let restore = null;
let focused = null; // what had the keyboard last
const put = new Set(); // the parts Escape put away, by their id: a redraw gives each a new element
// Where the mouse lay when the browser last said. It also says so for a mouse that did not move, when the page scrolls
// or is drawn again under it: that is not using the mouse, so it takes nothing from the keyboard.
let lay = '';
let still = false; // it did not move since the keyboard took over
let passed = false; // such a time was passed over, so the next move counts, also within one element
const spot = (e) => `${e.clientX},${e.clientY}`;

/** The mouse goes before the keyboard. Narrow there is no drawing, so nothing shows. */
function show() {
  const button = [mouse, keys].find((element) => element?.isConnected && !put.has(element.id) && element.closest('.d-draw').querySelector('.d-svg').checkVisibility()) ?? null;
  if (button === shown) return;
  restore?.();
  shown = button;
  restore = button && pointAt(button);
}

const partAt = (target) => target.closest?.('.d-draw [data-choose-part]') ?? null;

/** The mouse is on `next` now. A part it leaves may show again. */
function mouseOn(next) {
  if (mouse && mouse.id !== next?.id) put.delete(mouse.id);
  mouse = next;
  show();
}

// A finger does not point: a tap puts the part in the middle.
globalThis.document?.addEventListener('pointerover', (e) => {
  // While the page changes into a new one (a view transition) the whole document lies under the mouse: that is not
  // leaving a part. Leaving the page is `pointerleave`.
  if (e.pointerType === 'touch' || e.target === document.documentElement) return;
  if (spot(e) !== lay) still = false;
  passed = still && Boolean(keys);
  lay = spot(e);
  if (!passed) mouseOn(partAt(e.target));
});
globalThis.document?.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || spot(e) === lay) return;
  lay = spot(e);
  still = false;
  if (!passed) return;
  passed = false;
  mouseOn(partAt(e.target));
});
// A redraw gives each part a new element, and the browser does not always say that the mouse is on it again.
const view = globalThis.document?.getElementById?.('view');
if (view && globalThis.MutationObserver) {
  new MutationObserver(() => {
    if (mouse && !mouse.isConnected) mouse = document.getElementById(mouse.id)?.closest('.d-draw [data-choose-part]') ?? null;
    show();
  }).observe(view, { childList: true });
}
globalThis.document?.documentElement?.addEventListener('pointerleave', () => mouseOn(null));
globalThis.document?.addEventListener('focusin', (e) => {
  // A page that is drawn again puts the focus back where it was: that is not using the keyboard.
  const back = focused !== null && !focused.isConnected && focused.id === e.target.id;
  if (focused && focused.id !== e.target.id) put.delete(focused.id);
  focused = e.target;
  keys = e.target.matches(':focus-visible') ? partAt(e.target) : null;
  // The last one used wins: a mouse that only rests on a block does not hide where the keyboard goes.
  if (keys && !back) {
    mouse = null;
    still = true;
  }
  show();
});
// Escape clears a mark (public/docs-tab.js). The part you are on would still look marked, so it stops showing too,
// until you leave it.
globalThis.document?.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const element of [mouse, keys, partAt(e.target)]) if (element?.isConnected) put.add(element.id);
  show();
}, true);
globalThis.document?.addEventListener('focusout', () => {
  keys = null;
  show();
});
