// Reads docs/security-baselines.md: where the project stands next to the lists of OWASP that fit it. The format is in
// team/templates/security-baselines.md. The names of the items come from the file: the board holds none. A mistake
// never hides the rest of the file: it is reported with its line.
import { isDate, withoutComments } from './security.js';

const OUTCOMES = ['covered', 'partly', 'gap', 'does not apply', 'not looked at'];
const HEADING = /^\[([^\]]+)\]\((https?:\/\/[^()\s]+)\),\s*(edition|version)\s+(\S+)$/i;
const ITEM = /^-\s+([A-Z]+\d+)\s+(?:\[([^\]]+)\]\((https?:\/\/[^()\s]+)\)|([^:]*[^:\s]))\s*:\s*(.*)$/;
const OUTCOME = new RegExp(`^(${OUTCOMES.join('|')})(?:\\s*[.,:;]\\s*|\\s+[-–—]\\s+|$)(.*)$`, 'i');
const GAP = /^-\s+(.*?)\s*\bItems:\s*(.*?)\.?\s*\bFollow-up:\s*(.*?)\.?$/;
const riskNumbers = (text) => [...text.matchAll(/\brisk\s+(\d+)\b/gi)].map((m) => Number(m[1]));

const NOT_UNDERSTOOD = 'This line is not understood.';
const ITEM_FORM = `${NOT_UNDERSTOOD} An item is written as "- <code> [<name>](<link>): <outcome>. <what it hangs on>".`;
const GAP_FORM = `${NOT_UNDERSTOOD} A gap is written as "- <what is missing> Items: <codes>. Follow-up: <Risk <number>, ticket #<number> or no risk yet>".`;

/**
 * Text in, model out. `risks` are the numbers of the risks in docs/security.md; without them a risk that is named is
 * not checked. `state` is 'not compared' when there is no file, no date or no item that was looked at: an empty
 * comparison never looks like one that found nothing.
 */
export function parseBaselines(text, { risks = null } = {}) {
  const model = { state: 'not compared', compared: null, lists: [], gaps: [], problems: [] };
  if (!String(text ?? '').trim()) return model;
  const wrong = (line, message) => model.problems.push({ line, text: message });
  const known = risks && new Set(risks);
  const checkRisks = (line, numbers) => {
    for (const n of known ? numbers : []) if (!known.has(n)) wrong(line, `Risk ${n} is not in docs/security.md.`);
  };
  const codes = new Set();
  let dated = false;
  let titled = false;
  let inGaps = false;
  let list = null;
  let last = null; // what an indented line runs on from
  const written = []; // gaps and items, with their text still to be taken apart

  withoutComments(String(text).replace(/^\uFEFF/, '')).split(/\r?\n/).forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line) return void (last = null);
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      last = null;
      inGaps = h2[1].toLowerCase() === 'gaps';
      list = null;
      if (inGaps) return;
      const m = HEADING.exec(h2[1]);
      list = { line: n, name: m ? m[1] : h2[1], url: m?.[2] ?? null, edition: m?.[4] ?? null, reason: null, items: [] };
      if (!m) wrong(n, 'A list starts with "## [<name>](<link>), edition <year>" or "version <number>".');
      else if (model.lists.some((l) => l.name.toLowerCase() === list.name.toLowerCase())) wrong(n, `"${list.name}" is there twice.`);
      model.lists.push(list);
      return;
    }
    if (!list && !inGaps) {
      const date = /^Compared:\s*([^,\s]+?)\.?(?:,.*)?$/i.exec(line);
      if (date && !dated) {
        dated = true;
        if (isDate(date[1])) model.compared = date[1];
        else wrong(n, 'Write this line as "Compared: <YYYY-MM-DD>, by the security specialist".');
      } else if (!titled && /^#\s+/.test(line)) titled = true;
      else wrong(n, date ? 'This date is there twice. Only the first is read.' : `${NOT_UNDERSTOOD} Above the first list only the title and "Compared:" are read.`);
      return;
    }
    if (/^\s/.test(raw) && !/^[-*#]/.test(line) && last) return void (last.text = `${last.text} ${line}`);
    last = null;
    if (inGaps) {
      if (/^(-\s+)?none\.?$/i.test(line)) return;
      if (!line.startsWith('- ')) return wrong(n, GAP_FORM);
      last = { line: n, text: line, gap: true };
      return void written.push(last);
    }
    const notCompared = /^Not compared:\s*(.*)$/i.exec(line);
    if (notCompared) {
      if (list.reason !== null) return wrong(n, '"Not compared" is there twice in this list.');
      list.reason = notCompared[1];
      if (!list.reason) wrong(n, 'Say why this list is not compared.');
      return;
    }
    if (!line.startsWith('- ')) return wrong(n, ITEM_FORM);
    last = { line: n, text: line, list };
    written.push(last);
  });

  for (const entry of written.filter((e) => !e.gap)) {
    const m = ITEM.exec(entry.text);
    if (!m) {
      wrong(entry.line, ITEM_FORM);
      continue;
    }
    const [, code, linked, url = null, bare, said] = m;
    const outcome = OUTCOME.exec(said);
    const item = { line: entry.line, code, name: linked ?? bare, url, outcome: outcome?.[1].toLowerCase() ?? null, note: (outcome ? outcome[2] : said).trim(), risks: riskNumbers(said) };
    if (!url) wrong(entry.line, `${code} has no link. Write it as "[<name>](<link>)".`);
    if (!outcome) wrong(entry.line, `The outcome of ${code} is one of: ${OUTCOMES.join(', ')}.`);
    else if (item.outcome === 'does not apply' && !item.note) wrong(entry.line, `${code} "does not apply" has no reason.`);
    if (codes.has(code)) wrong(entry.line, `${code} is there twice.`);
    codes.add(code);
    checkRisks(entry.line, item.risks);
    entry.list.items.push(item);
  }

  for (const entry of written.filter((e) => e.gap)) {
    const m = GAP.exec(entry.text);
    if (!m || !m[1]) {
      wrong(entry.line, GAP_FORM);
      continue;
    }
    const [, what, asked, follow] = m;
    const gap = { line: entry.line, text: what, items: asked.split(',').map((c) => c.trim()).filter(Boolean), risks: riskNumbers(follow), tickets: [] };
    for (const part of follow.split(',').map((p) => p.trim())) {
      const ticket = /^ticket\s+#(\d+)$/i.exec(part);
      if (ticket) gap.tickets.push(Number(ticket[1]));
      else if (!/^(risk\s+\d+|no risk yet)$/i.test(part)) wrong(entry.line, `"${part}" is no follow-up. Use "Risk <number>", "ticket #<number>" or "no risk yet".`);
    }
    if (!gap.items.length) wrong(entry.line, 'This gap names no item that asks for it.');
    for (const code of gap.items) if (!codes.has(code)) wrong(entry.line, `"${code}" is not an item in this file.`);
    checkRisks(entry.line, gap.risks);
    model.gaps.push(gap);
  }

  const asked = new Set(model.gaps.flatMap((g) => g.items));
  for (const l of model.lists) {
    if (!l.items.length && l.reason === null && !written.some((e) => e.list === l)) wrong(l.line, `"${l.name}" has no items. A list that is not compared has a line "Not compared: <reason>".`);
    if (l.items.length && l.reason !== null) wrong(l.line, `"${l.name}" is not compared and yet has items.`);
    for (const item of l.items) if (item.outcome === 'gap' && !asked.has(item.code)) wrong(item.line, `${item.code} is a gap, but no line under "## Gaps" names it.`);
  }
  if (!dated) wrong(1, 'There is no line "Compared: <YYYY-MM-DD>, by the security specialist".');
  if (!model.lists.length) wrong(1, 'There is no list.');
  if (model.compared && model.lists.some((l) => l.items.some((x) => x.outcome && x.outcome !== 'not looked at'))) model.state = 'compared';
  model.problems.sort((a, b) => a.line - b.line);
  return model;
}
