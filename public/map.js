// Reads docs/map.md: the steps, the parts and what goes between them, the decisions and the open
// questions. The format is in team/templates/map.md. A mistake never hides the rest of the map:
// it is reported with its line, and everything that can be drawn is drawn.
import { questions as optionsOf } from './brief.js';

const RESERVED = { parts: 'parts', decisions: 'decisions', proposed: 'proposed', withdrawn: 'withdrawn', 'open questions': 'questions' };
const PLACES = ['left', 'middle', 'right'];
const FACTS = ['technical', 'does', 'never', 'inside', 'text', 'stories'];
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const names = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** "Runner's log" -> "runner-s-log", for the address of the page. */
export const slugOf = (name) => name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** "Can it go twice? No." -> the question and the answer. Without a question mark there is only an answer. */
export function asQuestion(text) {
  const m = /^(.+?\?)\s+(\S.*)$/s.exec(text);
  return m ? { q: m[1], a: m[2] } : { q: '', a: text };
}

export function parseMap(source) {
  const map = { flows: [], parts: [], links: [], decisions: [], proposed: [], withdrawn: [], questions: [], problems: [] };
  const wrong = (line, text) => map.problems.push({ line, text });
  const later = []; // checks that need every part and step
  let section = null;
  let part = null;
  let block = null; // the open question that is being read: its line and the indented lines under it (its options)
  const blocks = [];
  const lines = String(source ?? '').replace(/^﻿/, '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split(/\r?\n/);

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line) return;
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1) {
      part = null;
      block = null;
      section = RESERVED[h1[1].toLowerCase()] ?? 'flow';
      if (section === 'flow') map.flows.push({ title: h1[1], steps: [] });
      return;
    }
    if (!section) return wrong(n, 'This line stands before the first heading.');

    if (section === 'flow') {
      const step = /^(\d{1,2}|[A-Z])[.)]\s+(?:\*\*(.+?)\*\*\s*)?(.*)$/.exec(line);
      if (!step) return wrong(n, 'A step looks like "1. **Title.** What happens."');
      const [, id, title, text] = step;
      if (map.flows.some((f) => f.steps.some((s) => s.id === id))) return wrong(n, `Step ${id} is there twice.`);
      map.flows.at(-1).steps.push({ id, title: title ?? text, text: title ? text : '' });
      return;
    }

    if (section === 'parts') {
      const h2 = /^##\s+(.+)$/.exec(line);
      if (h2) {
        const name = h2[1].trim();
        part = { name, slug: slugOf(name), line: n, about: '', place: null, outside: false, module: false, parent: null, steps: [], technical: [], does: [], never: [], inside: [], text: [], stories: [] };
        if (map.parts.some((p) => p.slug === part.slug)) wrong(n, `There are two parts called "${name}".`);
        else map.parts.push(part);
        return;
      }
      if (!part) return wrong(n, 'A part starts with "## Name".');
      if (!/^[-*]\s/.test(line)) {
        part.about = part.about ? `${part.about} ${line}` : line;
        return;
      }
      const item = line.slice(1).trim();
      const link = /^(from|to)\s+(.+?):\s*(.*?)\s*(?:\[(\w{1,2})\])?$/i.exec(item);
      if (link) {
        const [, way, other, text, step] = link;
        const here = part;
        later.push(() => {
          const to = map.parts.find((p) => same(p.name, other));
          if (!to) return wrong(n, `There is no part called "${other}".`);
          if (step) stepExists(step, n);
          const ends = way.toLowerCase() === 'to' ? [here, to] : [to, here];
          map.links.push({ from: ends[0].slug, to: ends[1].slug, text, step: step ?? null });
        });
        return;
      }
      const fact = /^(\w+):\s*(.+)$/.exec(item);
      const key = fact?.[1].toLowerCase();
      if (key === 'place') {
        for (const word of names(fact[2])) {
          const inside = /^in\s+(.+)$/i.exec(word);
          if (PLACES.includes(word.toLowerCase())) part.place = word.toLowerCase();
          else if (same(word, 'outside')) part.outside = true;
          else if (same(word, 'module')) part.module = true;
          else if (inside) part.parent = inside[1];
          else wrong(n, `"${word}" is not a place. Use left, middle, right, outside, module or "in <part>".`);
        }
        if (part.outside && part.module) wrong(n, `"${part.name}" is outside, so it is no module of the product.`);
      } else if (key === 'steps') {
        part.steps = fact[2].split(/[\s,]+/).filter(Boolean);
        for (const s of part.steps) later.push(() => stepExists(s, n));
      } else if (key === 'stories') part.stories.push(...fact[2].split(/[\s,]+/).filter(Boolean));
      else if (FACTS.includes(key)) part[key].push(fact[2]);
      else wrong(n, 'This line is not understood. Use place, steps, technical, does, never, inside, text, stories, "from <part>:" or "to <part>:".');
      return;
    }

    // An indented line under an open question belongs to it: it is an option, or its detail (AB-13 reads them).
    if (section === 'questions' && block && /^\s/.test(raw)) {
      // A list marker the board does not read (a letter, as in "a)") would be taken for more words of the question: say so.
      if (/^\s+[A-Za-z][.)]\s/.test(raw)) wrong(n, 'This option is not understood. Write an option as "  - text" or "  1. text".');
      block.lines.push(raw.trimEnd());
      return;
    }
    if (!/^[-*]\s/.test(line)) return wrong(n, 'Every line here starts with "- ".');
    const item = line.slice(1).trim();
    if (section === 'questions') {
      block = { n, lines: [raw.trimEnd()] };
      blocks.push(block);
      return;
    }
    const d = /^(?:\[(\w+)\]\(([^)\s]+)\)|(\w+))\s+(.+?):\s+(.+)$/.exec(item);
    if (!d) return wrong(n, 'A decision looks like "- [0001](adr/0001-name.md) Part: The question? The answer."');
    // `raw` is the line as written: a request on a decision names it, and the server checks it is still the same line.
    const entry = { id: (d[1] ?? d[3]).toLowerCase(), url: d[2] ?? null, parts: d[4], ...asQuestion(d[5]), raw: line };
    if ([...map.decisions, ...map.proposed, ...map.withdrawn].some((x) => x.id === entry.id)) wrong(n, `Decision ${entry.id} is there twice.`);
    map[section].push(entry);
    later.push(() => (entry.parts = partsOf(entry.parts, n)));
  });

  function stepExists(id, n) {
    if (!map.flows.some((f) => f.steps.some((s) => s.id === id))) wrong(n, `There is no step ${id}.`);
  }
  function partsOf(text, n) {
    return names(text).flatMap((name) => {
      const p = map.parts.find((x) => same(x.name, name));
      if (!p) wrong(n, `There is no part called "${name}".`);
      return p ? [p.slug] : [];
    });
  }

  // The open questions, now that each has all its lines. `item` is the question as written (a request names it, and the server checks it is still the same).
  for (const { n, lines: own } of blocks) {
    const read = optionsOf(own.join('\n'))?.[0];
    const q = /^(.+?):\s+(.+?)\s*(?:\[([\w-]+)\])?$/.exec(read?.item ?? own[0].trim().slice(1).trim());
    if (!q) {
      wrong(n, 'An open question looks like "- Part: The question? [0014]".');
      continue;
    }
    const ref = q[3]?.toLowerCase() ?? null;
    const entry = { parts: q[1], text: q[2], ref, item: read?.item ?? own[0].trim().slice(1).trim(), options: read?.options ?? [] };
    map.questions.push(entry);
    later.push(() => {
      entry.parts = partsOf(entry.parts, n);
      if (ref && !['brief', 'gap'].includes(ref) && ![...map.decisions, ...map.proposed, ...map.withdrawn].some((d) => d.id === ref)) wrong(n, `There is no decision ${ref}. Use its number, "brief" or "gap".`);
    });
  }

  for (const p of map.parts) {
    if (!p.parent) continue;
    const parent = map.parts.find((x) => same(x.name, p.parent) && x !== p);
    p.parent = null;
    if (!parent) wrong(p.line, `"${p.name}" is in a part that does not exist.`);
    else if (parent.place !== 'middle') wrong(p.line, `"${p.name}" can only be in a part with the place middle.`);
    else p.parent = parent.slug;
  }
  for (const p of map.parts) {
    if (p.place || p.parent) continue;
    wrong(p.line, `"${p.name}" has no place. It is drawn in the middle.`);
    p.place = 'middle';
  }
  if (map.parts.length && !map.parts.some((p) => p.place === 'middle')) {
    wrong(map.parts[0].line, `No part has the place middle. "${map.parts[0].name}" is drawn there.`);
    map.parts[0].place = 'middle';
  }
  for (const check of later) check();
  map.problems.sort((a, b) => a.line - b.line);
  return map;
}

/** The one place that says what a module is: the parts marked `module`, in the order of the map,
 * each with the part it stands in, or null. A part that is outside is no module (the map says so). */
export function modulesOf(map) {
  return map.parts.filter((p) => p.module && !p.outside).map((part) => ({ part, parent: map.parts.find((p) => p.slug === part.parent) ?? null }));
}

/** Where everything goes: one band per part in the middle, with the parts beside it that it talks to most.
 * A link that can't be an arrow, because its ends are not next to each other, is in `other`. */
export function layout(map) {
  const part = (slug) => map.parts.find((p) => p.slug === slug);
  const top = (slug) => part(slug).parent ?? slug;
  const bands = map.parts.filter((p) => p.place === 'middle' && !p.parent).map((p) => ({ part: p, children: map.parts.filter((c) => c.parent === p.slug), left: [], right: [], down: [] }));
  const other = [];
  const links = map.links.map((l) => ({ ...l, a: top(l.from), b: top(l.to) }));
  const drawn = new Set();

  for (const p of map.parts.filter((x) => x.place !== 'middle' && !x.parent)) {
    const score = (band) => links.filter((l) => (l.a === p.slug && l.b === band.part.slug) || (l.b === p.slug && l.a === band.part.slug));
    const home = bands.reduce((best, b) => (score(b).length > score(best).length ? b : best), bands[0]);
    const wires = score(home);
    wires.forEach((l) => drawn.add(l));
    home[p.place].push({ part: p, wires: wires.map((l) => ({ ...l, toPart: l.b === p.slug })) });
  }
  bands.forEach((band, i) => {
    const next = bands[i + 1];
    if (!next) return;
    for (const l of links) {
      const down = l.a === band.part.slug && l.b === next.part.slug;
      if (!down && !(l.b === band.part.slug && l.a === next.part.slug)) continue;
      drawn.add(l);
      band.down.push({ ...l, isDown: down });
    }
  });
  for (const l of links) if (!drawn.has(l)) other.push(l);
  return { bands, other };
}
