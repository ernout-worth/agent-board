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
let put = null; // the part that Escape put away, by its id: a redraw gives it a new element

/** The mouse goes before the keyboard. Narrow there is no drawing, so nothing shows. */
function show() {
  let button = [mouse, keys].find((element) => element?.isConnected && element.closest('.d-draw').querySelector('.d-svg').checkVisibility()) ?? null;
  if (button && button.id !== put) put = null;
  if (button?.id === put) button = null;
  if (button === shown) return;
  restore?.();
  shown = button;
  restore = button && pointAt(button);
}

const partAt = (target) => target.closest?.('.d-draw [data-choose-part]') ?? null;

// A finger does not point: a tap puts the part in the middle.
globalThis.document?.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  mouse = partAt(e.target);
  show();
});
globalThis.document?.documentElement?.addEventListener('pointerleave', () => {
  mouse = null;
  show();
});
globalThis.document?.addEventListener('focusin', (e) => {
  keys = e.target.matches(':focus-visible') ? partAt(e.target) : null;
  show();
});
// Escape clears a mark (public/docs-tab.js). The part you are on would still look marked, so it stops showing too,
// until you go to another one.
globalThis.document?.addEventListener('keydown', (e) => {
  const at = e.key === 'Escape' ? shown ?? partAt(e.target) : null;
  if (!at) return;
  put = at.id;
  show();
}, true);
globalThis.document?.addEventListener('focusout', () => {
  keys = null;
  show();
});
