// The tabs of a project: one table that says which tabs there are, in what order, and which screens each one holds.
// A tab is only a group of screens: a screen keeps its id and its address (`#/<project>/<screen>/<item>`).
import { esc } from './markdown.js';

const doc = (id) => (d) => (d.docs ?? []).find((t) => t.id === id);
/** A screen for the documents of the project: there when it has them, with their number behind the name. */
const docScreen = (id, name, counted = true) => ({ id, name, has: doc(id), count: counted ? (d) => doc(id)(d)?.docs?.length : undefined });
const always = () => true;

/**
 * Whether the project has the screen Releases: the one place that decides it (AB-357). Without the document about releases it has
 * none, nor when the server says that the document clearly has no environments (`none`). In doubt the screen stays.
 */
export function hasReleases(d) {
  const rel = d?.releases;
  // A notice that a switch was turned off stands only there, so the screen stays until it is gone.
  return Boolean(rel) && (!rel.none || Boolean(rel.switchNotes?.length));
}

/** In the order of the first row. `alone`: with one screen the tab takes that screen's name. */
export const TABS = [
  { name: 'Home', screens: [{ id: 'home', name: 'Home', has: always }] },
  { name: 'Context', screens: [{ id: 'specs', name: 'Specs', has: always }, docScreen('adr', 'ADR'), docScreen('design', 'Design system'), docScreen('security', 'Security', false)] },
  { name: 'Board', screens: [{ id: 'board', name: 'Tickets', has: always }, { id: 'stories', name: 'Stories', has: always }] },
  { name: 'Input', screens: [{ id: 'feedback', name: 'Input', has: (d) => d.feedback }] },
  { name: 'Designs', screens: [{ id: 'designs', name: 'Designs', has: (d) => d.designs?.length }] },
  { name: 'Prototype', screens: [{ id: 'prototype', name: 'Prototype', has: (d) => d.prototype }] },
  { name: 'Tests & releases', alone: true, screens: [{ id: 'tests', name: 'Tests', has: (d) => d.tests }, { id: 'releases', name: 'Releases', has: hasReleases }] },
  { name: 'Team', screens: [{ id: 'team', name: 'How it goes', has: always }, { id: 'plans', name: 'Per plan', has: always, count: (d) => d.numbers?.plans?.length || undefined }] },
];

/** The tabs this project has, each with the screens it has of them. `d`: what the server says about the project, or nothing while it is read. */
export const tabsOf = (d, tabs = TABS) =>
  tabs.flatMap((tab) => {
    const screens = tab.screens.filter((s) => s.has(d ?? {})).map((s) => ({ id: s.id, name: s.name, count: s.count?.(d ?? {}) }));
    if (!screens.length) return [];
    return [{ name: tab.alone && screens.length === 1 ? screens[0].name : tab.name, screens }];
  });

/** The two rows for the screen `view`. A tab links to its first screen; the second row is only for a tab with more than one. `hrefOf(screen id)` gives an address. */
export function tabRows(tabs, view, hrefOf) {
  const current = tabs.find((t) => t.screens.some((s) => s.id === view));
  // "page" is for the link to the page you are on; the tab of another of its screens is only "current".
  const mark = (id, on) => (on ? ` aria-current="${id === view ? 'page' : 'true'}"` : '');
  const link = (id, label, on) => `<a href="${esc(hrefOf(id))}"${mark(id, on)}>${label}</a>`;
  const second = current && current.screens.length > 1 ? current : null;
  return {
    first: tabs.map((t) => link(t.screens[0].id, esc(t.name), t === current)).join(''),
    second: second ? second.screens.map((s) => link(s.id, `${esc(s.name)}${s.count ? ` <span class="count">${s.count}</span>` : ''}`, s.id === view)).join('') : '',
    label: second ? `Screens of ${second.name}` : '',
  };
}
