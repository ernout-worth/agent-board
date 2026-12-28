// Reads docs/security.md: the risks as a threat model, the two dates above the list and the other three parts
// as text. The format is in team/templates/security.md. A mistake never hides the rest of the file: it is
// reported with its line. A file from before the threat model (one line per risk) reads without a problem.

const SECTIONS = { 'how security works': 'how', 'risks and what we do about them': 'risks', 'sensitive data': 'data', open: 'open' };
const FIELDS = { who: 'Who', wants: 'Wants', part: 'Part', chance: 'Chance', impact: 'Impact', estimated: 'Estimated' };
const isDate = (s) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
};
const noStop = (s) => s.replace(/\.$/, '');

/**
 * `parts` are the names of the parts of the map; without them `Part` is not checked.
 * A risk from a file in the old form has `title` and `against` (the text after "Against it:") and no estimate:
 * its `number`, `chance` and `impact` are null. A measure's `state` is 'built', 'ticket' or null.
 */
export function parseSecurity(text, { parts = null } = {}) {
  const model = { updated: null, wholeLook: null, risks: [], sections: { how: '', data: '', open: '' }, problems: [] };
  const wrong = (line, text) => model.problems.push({ line, text });
  const lines = String(text ?? '').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split(/\r?\n/);
  const kept = { how: [], data: [], open: [] };
  const blocks = []; // the risks in the new form, each with its fields as written
  let section = null; // null is what stands above the first "##"
  let block = null;
  let last = null; // what an indented line goes on with
  let hasList = false;

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      section = SECTIONS[h2[1].toLowerCase()] ?? 'unknown';
      block = last = null;
      if (section === 'risks') hasList = true;
      if (section === 'unknown') wrong(n, `"${h2[1]}" is not one of the four parts. What stands under it is not read.`);
      return;
    }
    if (section === 'how' || section === 'data' || section === 'open') {
      if (/^###\s+Risk\b/i.test(line)) wrong(n, 'A risk stands under "## Risks and what we do about them".');
      kept[section].push(raw);
      return;
    }
    if (section === 'unknown' || !line) return;

    // The two lines above the list.
    if (!block && /^Threat model:/i.test(line)) {
      const m = /^Threat model:\s*updated\s+(\S+?),\s*because\s+(.+)$/i.exec(line);
      if (m && isDate(m[1])) model.updated = { date: m[1], reason: noStop(m[2]) };
      else wrong(n, 'Write this line as "Threat model: updated <YYYY-MM-DD>, because <reason>".');
      return;
    }
    if (!block && /^Looked at as a whole:/i.test(line)) {
      const date = noStop(line.slice(line.indexOf(':') + 1).trim());
      if (isDate(date)) model.wholeLook = date;
      else wrong(n, 'Write this line as "Looked at as a whole: <YYYY-MM-DD>".');
      return;
    }
    if (section === null) return;

    if (/^#/.test(line)) {
      const h3 = /^###\s+Risk\s+(\d+):\s*(.+)$/i.exec(line);
      last = null;
      block = { line: n, number: h3 ? Number(h3[1]) : null, title: h3 ? h3[2] : line.replace(/^#+\s*/, ''), fields: {}, measures: [] };
      blocks.push(block);
      model.risks.push(block);
      if (!h3) wrong(n, 'A risk starts with "### Risk <number>: <what happens, in one sentence>".');
      else if (blocks.some((b) => b !== block && b.number === block.number)) wrong(n, `Risk ${block.number} is there twice.`);
      return;
    }
    if (/^\s/.test(raw) && last) {
      last.value = `${last.value} ${line}`.trim();
      return;
    }
    const item = /^[-*]\s+(.*)$/.exec(line)?.[1];
    const field = block && item !== undefined ? /^(\w+):\s*(.*)$/.exec(item) : null;
    const key = field?.[1].toLowerCase();
    if (key === 'measure') {
      last = { line: n, value: field[2] };
      block.measures.push(last);
    } else if (key && Object.hasOwn(FIELDS, key)) {
      if (block.fields[key]) wrong(n, `"${FIELDS[key]}" is there twice in this risk.`);
      last = { line: n, value: field[2] };
      block.fields[key] ??= last;
    } else if (item !== undefined && (!block || /\bAgainst it:/.test(item))) {
      // The form of before: one line per risk.
      last = { line: n, value: item, old: true };
      model.risks.push(last);
      block = null;
    } else {
      last = null;
      wrong(n, 'This line is not understood.');
    }
  });

  for (const [name, own] of Object.entries(kept)) model.sections[name] = own.join('\n').trim();
  if (!hasList) wrong(1, 'There is no heading "## Risks and what we do about them".');
  model.risks = model.risks.map((r) => (r.old ? oldRisk(r) : newRisk(r, parts, wrong)));
  model.problems.sort((a, b) => a.line - b.line);
  return model;
}

function oldRisk({ line, value }) {
  const [, title, against = ''] = /^(.*?)(?:\s*\bAgainst it:\s*(.*))?$/s.exec(value);
  return { line, number: null, title, against, who: null, wants: null, parts: [], chance: null, impact: null, estimated: null, measures: [] };
}

function newRisk({ line, number, title, fields, measures }, parts, wrong) {
  for (const [key, name] of Object.entries(FIELDS)) if (!fields[key]?.value) wrong(fields[key]?.line ?? line, `This risk has no "${name}".`);
  const value = (key) => fields[key]?.value || null;

  const estimate = (key) => {
    if (!value(key)) return null;
    const m = /^(low|medium|high)(?:\s*[.,:;]|\s+[-–—]|$)\s*(.*)$/i.exec(value(key));
    if (!m) wrong(fields[key].line, `"${FIELDS[key]}" is low, medium or high, then a full stop and the reason.`);
    else if (!m[2]) wrong(fields[key].line, `"${FIELDS[key]}" has no reason.`);
    return m ? { level: m[1].toLowerCase(), reason: m[2] } : null;
  };

  const named = (value('part') ?? '').split(',').map((p) => noStop(p.trim())).filter(Boolean);
  if (parts) {
    const known = new Set(['whole product', ...parts.map((p) => p.toLowerCase())]);
    for (const p of named) if (!known.has(p.toLowerCase())) wrong(fields.part.line, `"${p}" is not a part on the map.`);
  }
  const estimated = value('estimated') && noStop(value('estimated'));
  if (estimated && !isDate(estimated)) wrong(fields.estimated.line, '"Estimated" is a date: YYYY-MM-DD.');

  return {
    line, number, title, against: null,
    who: value('who'), wants: value('wants'), parts: named,
    chance: estimate('chance'), impact: estimate('impact'),
    estimated: estimated && isDate(estimated) ? estimated : null,
    measures: measures.map((m) => measure(m, wrong)),
  };
}

/** "<what> [<state>] Proof: <proof>". The square brackets of a link or of code are no state. */
function measure({ line, value }, wrong) {
  const bare = value.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length));
  const states = [...bare.matchAll(/\[([^[\]]*)\](?![([])/g)];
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

  if (!out.text) wrong(line, 'This measure does not say what makes the risk smaller.');
  if (out.state === 'built' && !out.proof) wrong(line, 'A built measure names its proof after "Proof:".');
  return out;
}
