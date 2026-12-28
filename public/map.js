// Reads docs/map.md: the steps, the parts and what goes between them, the decisions and the open
// questions. The format is in team/templates/map.md, also for the pieces in docs/map/. A mistake never hides the rest of the map:
// it is reported with its line, and everything that can be drawn is drawn.
import { questions as optionsOf } from './brief.js';

const RESERVED = { parts: 'parts', decisions: 'decisions', proposed: 'proposed', withdrawn: 'withdrawn', 'open questions': 'questions' };
const PLACES = ['left', 'middle', 'right'];
const FACTS = ['technical', 'does', 'never', 'inside', 'text', 'stories'];
/** The map's own file, and the folder with its pieces (src/map-files.mjs joins them into one text). */
export const MAIN_FILE = 'docs/map.md';
export const PIECE_FOLDER = 'docs/map';
/** Starts the line that stands before each piece in a joined text, with the piece's path after it. */
export const PIECE_MARK = '\u001e';
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const names = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** "Runner's log" -> "runner-s-log", for the address of the page. */
export const slugOf = (name) => name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** "Can it go twice? No." -> the question and the answer. Without a question mark there is only an answer. */
export function asQuestion(text) {
  const m = /^(.+?\?)\s+(\S.*)$/s.exec(text);
  return m ? { q: m[1], a: m[2] } : { q: '', a: text };
}

/** A relative link as written in `file`, as docs/map.md would write it, so a link means the same in a piece. */
function fromMain(url, file) {
  if (/^[a-z][a-z0-9+.-]*:|^[/#?]/i.test(url)) return url;
  try {
    const { pathname, search, hash } = new URL(url, `https://map.invalid/${file}`);
    const path = pathname.slice(1);
    return `${path.startsWith('docs/') ? path.slice(5) : `../${path}`}${search}${hash}`;
  } catch {
    return url; // a link that can't be read (only backslashes, say) stays as written and takes nothing else with it
  }
}

/** The lines of every file in the text, one after the other: `written` as the file has it, `line` with its links read from docs/map.md. */
function linesOf(source) {
  const files = [{ file: MAIN_FILE, text: [] }];
  for (const line of String(source ?? '').split('\n')) {
    if (line.startsWith(PIECE_MARK)) files.push({ file: line.slice(1).trim(), text: [] });
    else files.at(-1).text.push(line);
  }
  const lines = files.flatMap(({ file, text }) => {
    const bare = text.join('\n').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
    return bare.split(/\r?\n/).map((written, i) => ({ file, n: i + 1, written, line: file === MAIN_FILE ? written : written.replace(/(\]\(\s*)([^)\s]+)/g, (m, open, url) => open + fromMain(url, file)) }));
  });
  return { lines, many: files.length > 1 };
}

export function parseMap(source) {
  const map = { flows: [], parts: [], links: [], decisions: [], proposed: [], withdrawn: [], questions: [], problems: [] };
  // `at` counts through all files; a mistake is told with the file and the line in it.
  const { lines, many } = linesOf(source);
  const found = [];
  const wrong = (at, text, more) => found.push({ at, text, ...more });
  const fileOf = (at) => lines[at - 1].file;
  const later = []; // checks that need every part and step
  const flowFile = new Map(); // flow -> the file that started it
  const stepAt = new Map(); // step -> where it stands
  const partAt = new Map(); // part -> where it was first described
  const partFiles = new Map(); // part -> the files that describe it
  const stepLists = new Map(); // part -> file -> the step numbers on its `steps:` line
  const placed = new Map(); // part -> file -> { at, words } of its `place:` lines
  const entryAt = new Map(); // decision -> where it stands
  const running = new Map(); // part -> file -> { at, runs }: its `runs:` lines
  let flow = null;
  let file = null;
  let section = null;
  let part = null;
  let block = null; // the open question that is being read: its line and the indented lines under it (its options)
  const blocks = [];
  lines.forEach(({ file: own, written, line: raw }, i) => {
    const n = i + 1;
    if (own !== file) {
      file = own;
      section = null;
      part = null;
      block = null;
    }
    const line = raw.trim();
    if (!line) return;
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1) {
      part = null;
      block = null;
      section = RESERVED[h1[1].toLowerCase()] ?? 'flow';
      if (section !== 'flow') return;
      // A chart with the title of one in another file adds its steps to that chart.
      flow = map.flows.find((f) => same(f.title, h1[1]) && flowFile.get(f) !== file);
      if (!flow) {
        flow = { title: h1[1], steps: [] };
        map.flows.push(flow);
        flowFile.set(flow, file);
      }
      return;
    }
    if (!section) return wrong(n, 'This line stands before the first heading.');

    if (section === 'flow') {
      const step = /^(\d{1,2}|[A-Z])[.)]\s+(?:\*\*(.+?)\*\*\s*)?(.*)$/.exec(line);
      if (!step) return wrong(n, 'A step looks like "1. **Title.** What happens."');
      const [, id, title, text] = step;
      const first = map.flows.flatMap((f) => f.steps).find((s) => s.id === id);
      if (first) {
        const other = fileOf(stepAt.get(first));
        return wrong(n, other === file ? `Step ${id} is there twice.` : `Step ${id} is in two files: ${other} and ${file}.`);
      }
      const entry = { id, title: title ?? text, text: title ? text : '' };
      flow.steps.push(entry);
      stepAt.set(entry, n);
      return;
    }

    if (section === 'parts') {
      const h2 = /^##\s+(.+)$/.exec(line);
      if (h2) {
        const name = h2[1].trim();
        const slug = slugOf(name);
        const known = map.parts.find((p) => p.slug === slug);
        // A part that another file describes gets more; two headings in one file are a mistake.
        if (known && !partFiles.get(known).has(file)) {
          part = known;
          partFiles.get(known).add(file);
          return;
        }
        part = { name, slug, line: lines[n - 1].n, about: '', place: null, runs: null, outside: false, module: false, parent: null, steps: [], technical: [], does: [], never: [], inside: [], text: [], stories: [] };
        partAt.set(part, n);
        partFiles.set(part, new Set([file]));
        if (known) wrong(n, `There are two parts called "${name}".`);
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
          // `lost`: this is a line between parts that nothing can draw.
          if (!to) return wrong(n, `There is no part called "${other}".`, { lost: true });
          if (step) stepExists(step, n);
          const ends = way.toLowerCase() === 'to' ? [here, to] : [to, here];
          map.links.push({ from: ends[0].slug, to: ends[1].slug, text, step: step ?? null });
        });
        return;
      }
      const fact = /^(\w+):\s*(.+)$/.exec(item);
      const key = fact?.[1].toLowerCase();
      if (key === 'place') {
        const byFile = placed.get(part) ?? placed.set(part, new Map()).get(part);
        const said = byFile.get(file) ?? byFile.set(file, { at: n, words: new Set() }).get(file);
        // The first file that says where a part is, is what is drawn. Another file may only say the same.
        const to = byFile.keys().next().value === file ? part : {};
        for (const word of names(fact[2])) {
          const inside = /^in\s+(.+)$/i.exec(word);
          said.words.add(word.toLowerCase());
          if (PLACES.includes(word.toLowerCase())) to.place = word.toLowerCase();
          else if (same(word, 'outside')) to.outside = true;
          else if (same(word, 'module')) to.module = true;
          else if (inside) to.parent = inside[1];
          else wrong(n, `"${word}" is not a place. Use left, middle, right, outside, module or "in <part>".`);
        }
        if (part.outside && part.module) wrong(n, `"${part.name}" is outside, so it is no module of the product.`);
      } else if (key === 'runs') {
        const byFile = running.get(part) ?? running.set(part, new Map()).get(part);
        if (byFile.has(file)) wrong(n, `"${part.name}" already says where it runs.`);
        else byFile.set(file, { at: n, runs: fact[2] });
      } else if (key === 'steps') {
        const mine = fact[2].split(/[\s,]+/).filter(Boolean);
        const byFile = (stepLists.get(part) ?? stepLists.set(part, new Map()).get(part)).set(file, mine);
        part.steps = byFile.size === 1 ? mine : [...new Set([...byFile.values()].flat())];
        for (const s of mine) later.push(() => stepExists(s, n));
      } else if (key === 'stories') part.stories.push(...fact[2].split(/[\s,]+/).filter(Boolean));
      else if (FACTS.includes(key)) part[key].push(fact[2]);
      else wrong(n, 'This line is not understood. Use place, runs, steps, technical, does, never, inside, text, stories, "from <part>:" or "to <part>:".');
      return;
    }

    // An indented line under an open question belongs to it: it is an option, or its detail (AB-13 reads them).
    if (section === 'questions' && block && /^\s/.test(raw)) {
      // A list marker the board does not read (a letter, as in "a)") would be taken for more words of the question: say so.
      if (/^\s+[A-Za-z][.)]\s/.test(raw)) wrong(n, 'This option is not understood. Write an option as "  - text" or "  1. text".');
      block.lines.push(raw.trimEnd());
      block.written.push(written.trimEnd());
      return;
    }
    if (!/^[-*]\s/.test(line)) return wrong(n, 'Every line here starts with "- ".');
    const item = line.slice(1).trim();
    if (section === 'questions') {
      block = { n, lines: [raw.trimEnd()], written: [written.trimEnd()] };
      blocks.push(block);
      return;
    }
    const d = /^(?:\[(\w+)\]\(([^)\s]+)\)|(\w+))\s+(.+?):\s+(.+)$/.exec(item);
    if (!d) return wrong(n, 'A decision looks like "- [0001](adr/0001-name.md) Part: The question? The answer."');
    // `raw` is the line as written: a request on a decision names it, and the server checks it is still the same line.
    const entry = { id: (d[1] ?? d[3]).toLowerCase(), url: d[2] ?? null, parts: d[4], ...asQuestion(d[5]), raw: written.trim(), ...(many && { file }) };
    const first = [...map.decisions, ...map.proposed, ...map.withdrawn].find((x) => x.id === entry.id);
    if (first) {
      const other = fileOf(entryAt.get(first));
      wrong(n, other === file ? `Decision ${entry.id} is there twice.` : `Decision ${entry.id} is in two files: ${other} and ${file}.`);
    }
    entryAt.set(entry, n);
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
  for (const { n, lines: own, written } of blocks) {
    const read = optionsOf(own.join('\n'))?.[0];
    const q = /^(.+?):\s+(.+?)\s*(?:\[([\w-]+)\])?$/.exec(read?.item ?? own[0].trim().slice(1).trim());
    // The question as the file has it: that is how a request names it.
    const asWritten = optionsOf(written.join('\n'))?.[0]?.item ?? written[0].trim().slice(1).trim();
    if (!q) {
      wrong(n, 'An open question looks like "- Part: The question? [0014]".');
      continue;
    }
    const ref = q[3]?.toLowerCase() ?? null;
    const entry = { parts: q[1], text: q[2], ref, item: asWritten, options: read?.options ?? [], ...(many && { file: fileOf(n) }) };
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
    if (!parent) wrong(partAt.get(p), `"${p.name}" is in a part that does not exist.`);
    else if (parent.place !== 'middle') wrong(partAt.get(p), `"${p.name}" can only be in a part with the place middle.`);
    else p.parent = parent.slug;
  }
  for (const p of map.parts) {
    if (p.place || p.parent) continue;
    wrong(partAt.get(p), `"${p.name}" has no place. It is drawn in the middle.`);
    p.place = 'middle';
  }
  if (map.parts.length && !map.parts.some((p) => p.place === 'middle')) {
    wrong(partAt.get(map.parts[0]), `No part has the place middle. "${map.parts[0].name}" is drawn there.`);
    map.parts[0].place = 'middle';
  }
  for (const check of later) check();
  for (const [p, byFile] of placed) {
    const [first, ...others] = byFile;
    const key = ([, said]) => [...said.words].sort().join();
    for (const other of others.filter((o) => key(o) !== key(first))) wrong(other[1].at, `"${p.name}" has a different place in ${first[0]} and in ${other[0]}.`);
  }
  setRuns(map.parts, running, wrong);
  map.problems = found.sort((a, b) => a.at - b.at).map(({ at, ...problem }) => ({ line: lines[at - 1].n, ...problem, ...(many && { file: fileOf(at) }) }));
  return map;
}

/**
 * The one place that says where a part runs: fills in `part.runs` from the `runs:` lines, or leaves it null when the
 * map does not say. A part without a line of its own takes that of the nearest part that holds it. A part that is
 * outside has none. The same text with other capitals is one place, written as the map wrote it first.
 */
function setRuns(parts, running, wrong) {
  const own = new Map();
  for (const [part, byFile] of running) {
    if (!parts.includes(part)) continue; // a second heading with the same name: already a mistake
    if (part.outside) {
      for (const { at } of byFile.values()) wrong(at, `"${part.name}" is outside: the map only says where your own parts run.`);
      continue;
    }
    const [[firstFile, first], ...others] = byFile;
    for (const [file, other] of others) {
      if (!same(other.runs, first.runs)) wrong(other.at, `"${part.name}" runs somewhere else in ${firstFile} than in ${file}.`);
    }
    own.set(part.slug, first);
  }
  const spelled = new Map();
  for (const { runs } of [...own.values()].sort((a, b) => a.at - b.at)) {
    if (!spelled.has(runs.toLowerCase())) spelled.set(runs.toLowerCase(), runs);
  }
  const bySlug = new Map(parts.map((p) => [p.slug, p]));
  for (const part of parts) {
    const seen = new Set();
    for (let at = part; !part.outside && at && !seen.has(at); at = bySlug.get(at.parent)) {
      seen.add(at);
      const said = own.get(at.slug);
      if (!said) continue;
      part.runs = spelled.get(said.runs.toLowerCase());
      break;
    }
  }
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
