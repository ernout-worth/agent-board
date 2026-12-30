// Just enough of a page for the tests of the keyboard: the HTML of a screen as a tree, with the few selectors the page asks
// for. A browser does the rest (e2e/place.e2e.mjs).
import assert from 'node:assert/strict';

/* ---------- just enough of a page: the HTML of #view as a tree, with the few selectors the page asks for ---------- */
// What stands above the screen or is taller than it, and what the page was scrolled to.
export const look = { above: () => false, tall: () => false, scrolled: [] };
const VOID = ['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'path', 'circle', 'rect', 'line'];
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

export class Node {
  constructor(tag, attrs = {}, parent = null) {
    Object.assign(this, { tag, attrs, parentElement: parent, nodes: [] });
  }
  get tagName() { return this.tag.toUpperCase(); }
  get id() { return this.attrs.id ?? ''; }
  get className() { return this.attrs.class ?? ''; }
  get classList() { return { contains: (c) => this.className.split(/\s+/).includes(c), toggle() {} }; }
  get dataset() { return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase()), v])); }
  get disabled() { return 'disabled' in this.attrs; }
  get children() { return this.nodes.filter((n) => n instanceof Node); }
  get textContent() { return this.nodes.map((n) => (n instanceof Node ? n.textContent : n)).join(''); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  hasAttribute(name) { return name in this.attrs; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  getBoundingClientRect() { return { left: 0, right: 0, top: look.above(this) ? -200 : 100, height: look.tall(this) ? 2000 : 20 }; }
  scrollIntoView({ block } = {}) { look.scrolled.push(this.id || this.textContent); look.block = block; }
  contains(x) { return x === this || this.all().includes(x); }
  matches(selector) { return selector.split(',').some((s) => matchesChain(this, s.trim().split(/\s+/), null)); }
  closest(selector) { return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null); }
  querySelectorAll(selector) {
    return this.all().filter((n) => selector.split(',').some((s) => matchesChain(n, s.trim().split(/\s+/), this)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  get tabIndex() { return this.tab ?? (this.hasAttribute('tabindex') ? Number(this.attrs.tabindex) : undefined); }
  set tabIndex(value) { this.tab = value; }
  focus() {
    // As a browser: only a control, or what has a tabindex, takes the focus.
    if (!this.disabled && (['a', 'button', 'textarea', 'summary'].includes(this.tag) || this.tabIndex === -1)) document.activeElement = this;
  }
}

/** `parts` is a selector split on spaces, read from the right: `>` asks for the parent, `:scope` is the node that was asked. */
function matchesChain(node, parts, scope) {
  if (!matchesOne(node, parts.at(-1), scope)) return false;
  if (parts.length === 1) return true;
  if (parts.at(-2) === '>') return Boolean(node.parentElement) && matchesChain(node.parentElement, parts.slice(0, -2), scope);
  for (let up = node.parentElement; up; up = up.parentElement) if (matchesChain(up, parts.slice(0, -1), scope)) return true;
  return false;
}
function matchesOne(node, part, scope) {
  if (part === ':scope') return node === scope;
  if (part === '*') return true;
  const simple = part.match(/^[\w-]+|[.#][\w-]+|\[[^\]]+\]|:[\w-]+(\([^)]*\))?/g);
  assert.equal(simple.join(''), part, `the test's page does not know the selector ${part}`);
  return simple.every((s) => {
    if (s[0] === '.') return node.classList.contains(s.slice(1));
    if (s[0] === '#') return node.id === s.slice(1);
    if (s[0] === ':') throw new Error(`the test's page does not know ${s}`);
    if (s[0] !== '[') return node.tag === s;
    const [, name, value] = /^\[([\w-]+)(?:="(.*)")?\]$/.exec(s);
    return name in node.attrs && (value === undefined || node.attrs[name] === value);
  });
}

export function parse(html, root) {
  root.nodes = [];
  let at = root;
  for (const [, comment, close, tag, attrs, selfClosed, text] of html.matchAll(/(<!--[\s\S]*?-->)|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=/>]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    if (comment) continue;
    if (text) at.nodes.push(unescape(text));
    else if (close) {
      while (at !== root && at.tag !== close) at = at.parentElement;
      if (at !== root) at = at.parentElement;
    } else {
      const found = Object.fromEntries([...attrs.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)].map((m) => [m[1], unescape(m[2] ?? '')]));
      const node = new Node(tag, found, at);
      at.nodes.push(node);
      if (!selfClosed && !VOID.includes(tag)) at = node;
    }
  }
}
