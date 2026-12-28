// Reads docs/security.md: the risks as a threat model, the two dates above the list and the other three parts
// as text. The format is in team/templates/security.md. A mistake never hides the rest of the file: it is
// reported with its line. A file from before the threat model (one line per risk) reads without a problem.

const SECTIONS = { 'how security works': 'how', 'risks and what we do about them': 'risks', 'sensitive data': 'data', open: 'open' };
const FIELDS = { who: 'Who', wants: 'Wants', part: 'Part', chance: 'Chance', impact: 'Impact', estimated: 'Estimated' };
export const isDate = (s) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
};
const noStop = (s) => s.replace(/\.$/, '');

// The lines of a risk, written as a list item. Without a risk heading above them they belong to nothing.
const FIELD_LINE = /^(who|wants|part|chance|impact|estimated|measure|proof)\s*:/i;
const DATE_LINE = /^(threat model|looked at as a whole)\s*:/i;
const NOT_UNDERSTOOD = 'This line is not understood. A risk starts with "### Risk <number>:" and has lines like "- Who: ..." and "- Measure: ..."; a line that runs on starts with more spaces than the line it belongs to.';
/** A line without its list mark ("+", "1.", "a)", a bullet) and without bold, so a field name behind them is seen. */
const unmarked = (line) => line.replace(/[*_`~]/g, '').replace(/^(?:\P{L}|(?<!\p{L})\p{L}(?!\p{L}))+/u, '');
const NO_HEADING = 'This belongs under a "### Risk <number>:" heading.';
const HEADER = 'This line stands above the first part, where only the title, "Updated:" and the two dates are read.';

/** Comments that have their lines to themselves go; the line numbers stay. Any other "<!--" is text like the rest. */
export const withoutComments = (text) => text.replace(/<!--(?:(?!<!--)[\s\S])*?-->/g, (c, at) => {
  const alone = !text.slice(text.lastIndexOf('\n', at) + 1, at).trim() && /^[ \t\r]*(\n|$)/.test(text.slice(at + c.length));
  return alone ? c.replace(/[^\n]/g, '') : c;
});

const MAKING = ['building', 'prereview', 'review'];

/**
 * Where a measure stands, from what the specialist wrote and the column of its ticket (`cards` of the board).
 * Only "built, seen" of the specialist gives 'built': a merged ticket is 'merged', which is merged and not seen.
 * 'closed': the ticket is closed and the board sees no merged pull request for it.
 * 'unknown': the board does not have the ticket, or could not read what was written, so it says nothing.
 * 'waiting': no ticket, or one nobody is building.
 */
export function measureState(measure, cards = []) {
  if (measure.state === 'built') return { state: 'built', card: null };
  if (measure.state !== 'ticket') return { state: measure.odd ? 'unknown' : 'waiting', card: null };
  const card = cards.find((c) => c.number === measure.ticket) ?? null;
  if (!card) return { state: 'unknown', card };
  if (MAKING.includes(card.column)) return { state: 'building', card };
  if (card.column === 'done' && !card.dropped) return { state: [card.pr, ...(card.otherPrs ?? [])].some((p) => p?.state === 'MERGED') ? 'merged' : 'closed', card };
  return { state: 'waiting', card };
}

/**
 * Every line of the file is read into the model or named in `problems` with its number: none is skipped or
 * joined to another without that. `parts` are the names of the parts of the map; without them `Part` is not checked.
 * A risk from a file in the old form has `title` and `against` (the text after "Against it:") and no estimate:
 * its `number`, `chance` and `impact` are null. A measure's `state` is 'built', 'ticket' or null.
 */
export function parseSecurity(text, { parts = null } = {}) {
  const model = { updated: null, wholeLook: null, risks: [], sections: { how: '', data: '', open: '' }, problems: [] };
  const wrong = (line, text) => {
    const problem = { line, text };
    model.problems.push(problem);
    return problem;
  };
  const ends = []; // where what stands under a risk heading stops: the next risk heading, or the next of the four parts
  const lines = withoutComments(String(text ?? '').replace(/^\uFEFF/, '')).split(/\r?\n/);
  const kept = { how: [], data: [], open: [] };
  const blocks = []; // the risks in the new form, each with its fields as written
  const dated = new Set();
  let section = null; // null is what stands above the first "##"
  let unread = ''; // the heading of a section that is none of the four
  let block = null;
  let last = null; // what a line that runs on, or a line under it, goes with
  let hasList = false;
  let titled = false;

  /** A line that is not understood may hold the state of the measure above it: then that state is not "nothing". */
  const lost = (n, line) => {
    if (block?.measures.length && /\[\s*(built|done|ticket)(?![\w-])|\bbuilt,\s*seen\b|\bticket\s*#\d/i.test(line)) block.measures.at(-1).odd = true;
    wrong(n, NOT_UNDERSTOOD);
  };

  const dates = (n, line) => {
    const name = DATE_LINE.exec(line)[1].toLowerCase();
    if (dated.has(name)) return wrong(n, 'This date is there twice. Only the first is read.');
    dated.add(name);
    if (name === 'threat model') {
      const m = /^Threat model:\s*updated\s+(\S+?),\s*because\s+(.+)$/i.exec(line);
      if (m && isDate(m[1])) model.updated = { date: m[1], reason: noStop(m[2]) };
      else wrong(n, 'Write this line as "Threat model: updated <YYYY-MM-DD>, because <reason>".');
    } else {
      const date = noStop(line.slice(line.indexOf(':') + 1).trim());
      if (isDate(date)) model.wholeLook = date;
      else wrong(n, 'Write this line as "Looked at as a whole: <YYYY-MM-DD>".');
    }
  };

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      section = SECTIONS[h2[1].toLowerCase()] ?? 'unknown';
      if (section !== 'unknown') ends.push(n);
      block = last = null;
      if (section === 'risks') hasList = true;
      if (section === 'unknown') {
        unread = h2[1];
        wrong(n, `"${unread}" is not one of the four parts. What stands under it is not read.`);
      }
      return;
    }
    if (section === 'how' || section === 'data' || section === 'open') {
      if (/^###\s+Risk\b/i.test(line)) wrong(n, 'A risk stands under "## Risks and what we do about them".');
      kept[section].push(raw);
      return;
    }
    if (!line) return;
    if (section === 'unknown') return wrong(n, `Not read: it stands under "${unread}".`);
    if (section === null) {
      if (DATE_LINE.test(line)) return dates(n, line);
      if (/^Updated:/i.test(line)) return;
      if (!titled && /^#\s+(?!Risk\b)/i.test(line)) return void (titled = true);
      return wrong(n, /^###\s*Risk\b/i.test(line) ? 'A risk stands under "## Risks and what we do about them".' : HEADER);
    }

    if (line.startsWith('#')) {
      if (/^#{3,}\s*Risk\b/i.test(line)) ends.push(n);
      const h3 = /^###\s+Risk\s+(\d+):\s*(.+)$/i.exec(line);
      last = null;
      block = { line: n, number: h3 ? Number(h3[1]) : null, title: h3 ? h3[2] : line.replace(/^#+\s*/, ''), fields: {}, measures: [] };
      blocks.push(block);
      model.risks.push(block);
      if (!h3) wrong(n, 'A risk starts with "### Risk <number>: <what happens, in one sentence>".');
      else if (blocks.some((b) => b !== block && b.number === block.number)) wrong(n, `Risk ${block.number} is there twice.`);
      return;
    }
    // The two lines above the list.
    if (!block && DATE_LINE.test(line)) {
      last = null;
      return dates(n, line);
    }

    const indent = /^\s*/.exec(raw)[0].replace(/\t/g, '    ').length;
    const item = /^[-*]\s+(.*)$/.exec(line)?.[1];

    if (item === undefined) {
      // A line that runs on: further in than what it belongs to, and nothing that could stand on its own.
      const own = FIELD_LINE.test(unmarked(line)) || DATE_LINE.test(unmarked(line)) || (last?.old && /\bAgainst it:/.test(line) && /\bAgainst it:/.test(last.value));
      if (last && indent > last.indent && !own) last.value = `${last.value} ${line}`.trim();
      else {
        last = null;
        lost(n, line);
      }
      return;
    }

    // Under a measure its proof may stand on a line of its own.
    if (last?.measure && indent > last.indent && /^Proof\s*:/i.test(item) && !/\bProof:/.test(last.value)) {
      last.value = `${last.value} ${item}`;
      return;
    }
    const named = FIELD_LINE.test(item) || DATE_LINE.test(item);
    // Under a risk in the form of before, a point that is further in is part of its text.
    if (last?.old && indent >= last.indent + 2 && !named && !/\bAgainst it:/.test(item)) {
      last.value = `${last.value} ${line}`;
      return;
    }

    const field = block ? /^(\w+):\s*(.*)$/.exec(item) : null;
    const key = field?.[1].toLowerCase();
    last = null;
    if (key === 'measure') {
      last = { line: n, indent, value: field[2], measure: true };
      block.measures.push(last);
    } else if (key && Object.hasOwn(FIELDS, key)) {
      if (block.fields[key]) {
        // Two levels that differ are no estimate: the board cannot choose the lower one for the reader.
        const first = (v) => /^\w*/.exec(v)[0].toLowerCase();
        if ((key === 'chance' || key === 'impact') && first(field[2]) !== first(block.fields[key].value)) block.fields[key].clash = true;
        wrong(n, `"${FIELDS[key]}" is there twice in this risk.`);
      }
      else last = block.fields[key] = { line: n, indent, value: field[2] };
    } else if (DATE_LINE.test(item)) {
      wrong(n, 'Write this as a line of its own, without "- ", above the first risk.');
    } else if (!block && FIELD_LINE.test(item)) {
      wrong(n, NO_HEADING);
    } else if ((!block || /\bAgainst it:/.test(item)) && !/^Against it:/i.test(item) && !/^([-*]\s*)+$/.test(item)) {
      // The form of before: one line per risk.
      last = { line: n, indent, value: item, old: true };
      model.risks.push(last);
      block = null;
    } else {
      lost(n, item);
    }
  });

  for (const [name, own] of Object.entries(kept)) model.sections[name] = own.join('\n').trim();
  if (!hasList) wrong(1, 'There is no heading "## Risks and what we do about them".');
  const aside = new Set(); // problems that say nothing about whether a line was read
  model.risks = model.risks.map((r) => (r.old ? oldRisk(r) : newRisk(r, parts, wrong, aside)));
  // Counted by the lines a risk heading holds, so a line that fell out of its risk still keeps it from being covered.
  for (const r of model.risks) {
    if (r.against !== null) continue;
    const end = Math.min(Infinity, ...ends.filter((n) => n > r.line));
    r.unread = new Set(model.problems.filter((p) => !aside.has(p) && p.line >= r.line && p.line < end).map((p) => p.line)).size;
  }
  model.problems.sort((a, b) => a.line - b.line);
  return model;
}

function oldRisk({ line, value }) {
  const [, title, against = ''] = /^(.*?)(?:\s*\bAgainst it:\s*(.*))?$/s.exec(value);
  return { line, number: null, title, against, who: null, wants: null, parts: [], chance: null, impact: null, estimated: null, measures: [], unread: 0 };
}

function newRisk({ line, number, title, fields, measures }, parts, wrong, aside) {
  for (const [key, name] of Object.entries(FIELDS)) if (!fields[key]?.value) wrong(fields[key]?.line ?? line, `This risk has no "${name}".`);
  const value = (key) => fields[key]?.value || null;

  const estimate = (key) => {
    if (!value(key)) return null;
    const m = /^(low|medium|high)(?:\s*[.,:;]|\s+[-–—]|$)\s*(.*)$/i.exec(value(key));
    // "low, medium or high" names more than one level: it is none.
    const several = m && /^(?:(?:or|to)\s+(?:low|medium|high)\b|(?:low|medium|high)(?:\s*(?:[,;:/]|$)|\s+(?:or|to)\b))/i.test(m[2]);
    if (!m || several) wrong(fields[key].line, `"${FIELDS[key]}" is low, medium or high, then a full stop and the reason.`);
    else if (!m[2]) wrong(fields[key].line, `"${FIELDS[key]}" has no reason.`);
    return m && !several && !fields[key].clash ? { level: m[1].toLowerCase(), reason: m[2] } : null;
  };

  const named = (value('part') ?? '').split(',').map((p) => noStop(p.trim())).filter(Boolean);
  if (parts) {
    const known = new Set(['whole product', ...parts.map((p) => p.toLowerCase())]);
    for (const p of named) if (!known.has(p.toLowerCase())) aside.add(wrong(fields.part.line, `"${p}" is not a part on the map.`));
  }
  const estimated = value('estimated') && noStop(value('estimated'));
  if (estimated && !isDate(estimated)) wrong(fields.estimated.line, '"Estimated" is a date: YYYY-MM-DD.');

  return {
    line, number, title, against: null,
    who: value('who'), wants: value('wants'), parts: named,
    chance: estimate('chance'), impact: estimate('impact'),
    estimated: estimated && isDate(estimated) ? estimated : null,
    measures: measures.map((m) => measure(m, wrong)),
    unread: 0,
  };
}

/**
 * "<what> [<state>] Proof: <proof>". The square brackets of a link or of code are no state, except when the state
 * itself is written as a link before the proof: "[ticket #12](...)".
 */
function measure({ line, value, odd }, wrong) {
  const bare = value.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length));
  const proofAt = /\bProof:/.exec(bare)?.index ?? bare.length;
  const states = [...bare.matchAll(/\[([^[\]]*)\](\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\])?/g)]
    .filter((s) => !s[2] || (s.index < proofAt && /^\s*(built(?![\w-])|ticket\s*#\d)/i.test(s[1])));
  let rest = value;
  for (const s of [...states].reverse()) rest = rest.slice(0, s.index) + rest.slice(s.index + s[0].length);
  const [, what, proof = ''] = /^(.*?)(?:\bProof:\s*(.*))?$/s.exec(rest);
  const out = { line, text: what.replace(/\s+/g, ' ').trim(), state: null, seen: null, ticket: null, proof: proof.trim() };

  const state = states[0]?.[1].trim() ?? '';
  const built = /^built,\s*seen\s+(\S+)$/i.exec(state);
  const ticket = /^ticket\s+#(\d+)$/i.exec(state);
  if (states.length > 1) wrong(line, 'A measure has one state between square brackets.');
  else if (built && isDate(built[1])) Object.assign(out, { state: 'built', seen: built[1] });
  else if (ticket) Object.assign(out, { state: 'ticket', ticket: Number(ticket[1]) });
  else if (/^built\b/i.test(state)) wrong(line, 'A built measure says when it was seen: "[built, seen <YYYY-MM-DD>]".');
  else if (state) wrong(line, `"[${state}]" is not a state. Use "[built, seen <YYYY-MM-DD>]", "[ticket #<number>]" or nothing.`);

  if (!out.state) {
    // Written, but not as a state: the board does not know where the measure stands, which is not "not started".
    const before = value.slice(0, proofAt).trim();
    const loose = /\[\s*(built|ticket\s*#)(?![\w-])[^\]]*$|`\s*\[(built,[^\]`]*|ticket\s*#\d+)\]\s*`\s*\.?$|(\((built|done|ticket)(?![\w-])[^)]*\)|\[(built|done)(?![\w-])[^\]]*\](\([^)]*\))?|\bbuilt,\s*seen\s+\d{4}-\d\d-\d\d|[–—]\s*(built|done)|\bticket\s*#\d+)\s*\.?$/i.test(before);
    if (loose && !states.length) wrong(line, 'What looks like the state of this measure is not read. Write it as "[built, seen <YYYY-MM-DD>]" or "[ticket #<number>]".');
    if (odd || loose || states.some((s) => s[1].trim())) out.odd = true;
  }
  if (!out.text) wrong(line, 'This measure does not say what makes the risk smaller.');
  if (out.state === 'built' && !out.proof) wrong(line, 'A built measure names its proof after "Proof:".');
  return out;
}
