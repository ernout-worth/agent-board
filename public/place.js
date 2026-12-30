// You stay where you are when a screen is drawn again (AB-251): the page and the lists in it stay scrolled, the keyboard
// stays on the same control without scrolling to it, and a field keeps its cursor. Every screen and the panel use this.
// A control is found again by something fixed: its id, or the row it is in and its name in that row.

const CONTROLS = 'a, button, input, select, textarea, summary';
const ROWS = '.rows > li, .parts > li';

/** Gives the element the keyboard without moving the page. What is no control gets a tabindex for it. */
export function focusOn(el) {
  if (!el) return;
  if (!el.matches?.(CONTROLS) && !el.hasAttribute?.('tabindex')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/** How much of the start of an element has to be on the screen for it to count as in view. */
const START = 150;
/**
 * The page moves only when the start of the element is not in view, and then no further than needed. What is taller than
 * the window is shown from its first line.
 */
export function bringIntoView(el) {
  const { top, height } = el.getBoundingClientRect();
  // While the sentence about a merge shows, the page ends above it.
  const said = el.ownerDocument?.getElementById('merged') ?? globalThis.document?.getElementById('merged');
  const end = said && !said.hidden ? said.getBoundingClientRect().top : innerHeight;
  if (top < 0 || top + Math.min(height, START) > end) el.scrollIntoView({ block: height > end ? 'start' : 'nearest' });
}

/** The id of what has the keyboard inside `root`, or "". */
export const focusedId = (root) => {
  const el = (root.ownerDocument ?? document).activeElement;
  return el && root.contains?.(el) ? el.id : '';
};

/* ---------- what is fixed about a section, a list, a row and a control ---------- */

/** A heading that is a link is named by the link. The number behind a heading changes while you are in the block, so it is no part of the name. */
function headingName(section) {
  const heading = section?.querySelector('h2');
  const link = heading?.querySelector('a');
  if (link) return link.textContent;
  const count = heading?.querySelector('.count');
  return count ? heading.textContent.slice(0, -count.textContent.length).trim() : (heading?.textContent ?? '');
}
/** A section can hold a second list under a closed line, which is known by the class of that line. */
const foldOf = (list) => list.closest('details')?.className ?? '';
const listsOf = (scope, fold) => [...(scope?.querySelectorAll('ul, ol, tbody') ?? [])].filter((l) => foldOf(l) === fold);
const rowOf = (el) => el.closest?.(ROWS) ?? el.closest?.('li, tr') ?? null;
/** Which question a control answers, or "" for one that answers none. Two questions can offer the same answers. */
function questionOf(el) {
  const asked = el.closest?.('.qa')?.dataset;
  return asked ? JSON.stringify([asked.to, asked.q, asked.scope]) : '';
}
/** The link that says where a row goes. The link to its part, as on ADR, is the same for many rows. */
const ownLinkOf = (row) => [...row.querySelectorAll('a[href]')].find((a) => !a.classList.contains('part-link'));
/** What a row is about: its id, its question, the name of its part, where its first link goes, or else its words. */
function rowName(row) {
  if (row.id) return row.id;
  const asked = row.querySelector('.qa[data-to]')?.dataset;
  if (asked) return [asked.to, asked.q].join(' ');
  return row.querySelector(':scope > a > strong')?.textContent ?? ownLinkOf(row)?.getAttribute('href') ?? row.textContent.slice(0, 80);
}
/** A control within its row or section: two buttons of a row can go where its name goes, so their look tells them apart. */
function controlName(el) {
  // A summary is named by its fold: its words hold a number that changes.
  const fold = el.tagName === 'SUMMARY' ? { ...el.parentElement.dataset } : {};
  return JSON.stringify([el.tagName, el.getAttribute?.('href'), el.getAttribute?.('name'), el.className, { ...el.dataset }, fold, questionOf(el)]);
}
const named = (scope, name) => [...scope.querySelectorAll(`${CONTROLS}, h2, h3, [tabindex]`)].filter((x) => controlName(x) === name);

/* ---------- before and after ---------- */

/** Where the keyboard is in `root`, in words that still mean something after the redraw. Null when it is not in there. */
function keyboardIn(root, doc) {
  const el = doc.activeElement;
  if (!el || el === doc.body || (root.contains && !root.contains(el))) return null;
  const at = { id: el.id || '' };
  if (el.selectionStart != null) at.caret = [el.selectionStart, el.selectionEnd];
  if (!el.closest) return at;
  const section = el.closest('section');
  const row = rowOf(el);
  Object.assign(at, { section: section && { name: headingName(section), cls: section.className, at: [...root.querySelectorAll('section')].indexOf(section) }, control: controlName(el), asked: questionOf(el) });
  // The same control can stand more than once in its question, row or section.
  const scope = (at.asked ? el.closest('.qa') : row) ?? section ?? root;
  at.nth = Math.max(0, named(scope, at.control).indexOf(el));
  if (row) {
    const list = row.parentElement;
    const fold = foldOf(list);
    at.row = { name: rowName(row), at: [...list.children].indexOf(row), self: el === row, fold, cls: list.className, list: listsOf(section ?? root, fold).indexOf(list) };
  } else at.listed = Boolean(section?.querySelector('ul.rows, ul.parts'));
  return at;
}

/** The elements in `root` that are scrolled, itself too, each named by its id or its look. */
function scrolledIn(root) {
  const all = [root, ...(root.querySelectorAll?.('*') ?? [])];
  return all.filter((x) => x.scrollTop || x.scrollLeft).map((x) => {
    const id = x === root ? '' : x.id;
    const key = x === root || id || !x.className ? null : `.${String(x.className).trim().split(/\s+/).join('.')}`;
    const nth = key ? [...root.querySelectorAll(key)].indexOf(x) : 0;
    return x === root || id || key ? { id, key, nth, top: x.scrollTop, left: x.scrollLeft } : null;
  }).filter(Boolean);
}

/** Where you are: plain data, so it can also be kept while the page loads again. */
export function placeOf(root, doc = root.ownerDocument ?? document) {
  return {
    // While the sentence about a merge shows, the page scrolls in its body and not in the window (merged.js).
    page: [doc.documentElement, doc.body].map((x) => x?.scrollTop ?? 0),
    scrolled: scrolledIn(root),
    keyboard: keyboardIn(root, doc),
  };
}

/** A choice gets the keyboard on its row and not on a control in it, so a second Enter answers nothing. */
const focusRow = (row) => focusOn((row.classList.contains('choice') ? null : ownLinkOf(row)) ?? row);

function putKeyboard(root, was, doc, moved) {
  const give = (el) => {
    // A field or button that is locked while something is sent: the screen that sends says where the keyboard goes.
    if (el.disabled) return;
    focusOn(el);
    if (was.caret) el.setSelectionRange?.(...was.caret);
  };
  const found = was.id ? doc.getElementById(was.id) : null;
  // Only what stands in the part that was drawn again, and only under the same question: two can have one id.
  const byId = found && (!root.contains || root.contains(found)) && questionOf(found) === (was.asked ?? '') ? found : null;
  if (byId && !byId.disabled) return give(byId);
  if (moved || !was.control) return;
  // An answer is found by its question, wherever that stands now. Never the same answer of another question.
  if (was.asked) {
    const again = named(root, was.control)[was.nth];
    if (again) return give(again);
  }

  // The section with the same heading. Without one, those of the same look, the one at the same place first.
  const sections = was.section ? [...root.querySelectorAll('section')] : [];
  const there = sections[was.section?.at];
  const titled = was.section?.name ? sections.filter((s) => headingName(s) === was.section.name) : [];
  // Two sections can have one heading: the one at the same place goes first.
  if (titled.includes(there)) titled.unshift(...titled.splice(titled.indexOf(there), 1));
  const alike = titled.length ? titled : [there, ...sections].filter((s) => s && s.className === was.section.cls);
  const section = alike[0];
  /** The heading over a section: its own, or that of the block it stands in. */
  const headingOver = (s) => s && (s.querySelector('h2') ?? headingOver(s.parentElement?.closest('section')));
  /** The row that took its place, else the heading of the list: that one is brought into view. */
  const moveOn = (rows) => {
    const next = rows?.[was.row.at] ?? null;
    const to = next ?? headingOver(section) ?? root.querySelector('.you h2') ?? root.querySelector('h2') ?? root.querySelector('h1');
    if (!to) return;
    if (next) focusRow(next);
    else focusOn(to);
    bringIntoView(to);
  };

  if (!was.row) {
    const again = named(section ?? root, was.control)[was.nth];
    if (again) return give(again);
    if (was.listed) moveOn(null);
    return;
  }
  // The list at the same place first: two lists can hold a row of the same name.
  const lists = (was.section ? alike : [root]).flatMap((s) => listsOf(s, was.row.fold));
  const here = listsOf(section ?? (was.section ? null : root), was.row.fold)[was.row.list];
  const ordered = here ? [here, ...lists] : lists;
  const same = ordered.flatMap((l) => [...l.children]).find((r) => rowName(r) === was.row.name);
  if (!same) return moveOn([...(ordered.find((l) => l.className === was.row.cls)?.children ?? [])]);
  if (was.row.self) return focusOn(same);
  const again = named(same, was.control)[was.nth];
  if (again && !again.disabled) return give(again);
  // Locked while something is sent: the screen that sends says where the keyboard goes. Home has no such screen for a
  // button to merge that is locked by new data, so there the row gets it, unless the button is one of an answer.
  if (again && (again.closest('.qa') || !same.closest('.home'))) return;
  // Gone from a row that stays: the keyboard goes to the row.
  focusRow(same);
}

/**
 * Puts you back where `placeOf` found you. `moved`: the address changed, so this is another place and nothing took the
 * place of a control that is not there: only a control with the same id gets the keyboard again.
 */
export function putBack(root, { page, scrolled, keyboard }, { doc = root.ownerDocument ?? document, moved = false } = {}) {
  for (const { id, key, nth, top, left } of scrolled) {
    const el = id ? doc.getElementById(id) : key ? root.querySelectorAll(key)[nth] : root;
    if (el) Object.assign(el, { scrollTop: top, scrollLeft: left });
  }
  // Whichever of the two scrolls the page now gets the place, also when the other one did before.
  const y = Math.max(0, ...page);
  for (const x of [doc.documentElement, doc.body]) if (x && x.scrollTop !== y) x.scrollTop = y;
  // Last: a row that took the place of the one you were on may still have to be brought into view.
  if (keyboard) putKeyboard(root, keyboard, doc, moved);
}

/** As `keepPlace`, for the scrolling only: the screen says itself where the keyboard goes, and the page stays where it is. */
export function keepScroll(root) {
  const place = placeOf(root);
  return () => putBack(root, { ...place, keyboard: null });
}

/** Call it before `root` is drawn again, and what it gives back after. */
export function keepPlace(root) {
  const place = placeOf(root);
  return (how) => putBack(root, place, how);
}
