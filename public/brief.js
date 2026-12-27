// Reads a brief by its headings, so Home can give every part its own place.

const KINDS = [
  ['must', /^non[- ]?negotiables?$/i],
  ['open', /^(still )?open( questions| points)?$/i],
  ['why', /^why$/i],
  ['story', /^(the )?story$/i],
  ['words', /^in your own words$/i],
  ['is', /^what it is$/i],
  ['not', /^what it is not$/i],
  ['goal', /^done when$/i],
  ['fixed', /^(fixed choices|decisions)$/i],
];
// Lines from the template that nobody filled in yet, and "none".
const EMPTY = /^\s*(?:[-*]\s*)?(?:<[^>]*>|none\.?|nothing\.?)?\s*$/i;

/** [{ kind, title, text }] in the brief's own order. A heading without content is left out. */
export function sections(body) {
  return String(body ?? '').split(/^(?=##\s)/m).flatMap((section) => {
    const lines = section.split(/\r?\n/);
    const title = /^##\s+(.+?)\s*$/.exec(lines[0])?.[1] ?? null;
    const text = lines.slice(title ? 1 : 0).filter((l) => !l.trim() || !EMPTY.test(l)).join('\n').trim();
    return text ? [{ kind: KINDS.find(([, re]) => title && re.test(title))?.[0] ?? 'other', title, text }] : [];
  });
}

/** { must, open, why, ... } as Markdown, and `other` for headings the template doesn't have. */
export function readBrief(body) {
  const out = { other: [] };
  for (const s of sections(body)) {
    if (s.kind === 'other') out.other.push(s);
    else out[s.kind] = out[s.kind] ? `${out[s.kind]}\n\n${s.text}` : s.text;
  }
  return out;
}

/** The items of a plain list. Null when the text is more than that, so it must be shown as it is. */
export function points(text) {
  const items = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const item = /^[-*+]\s+(.+)$/.exec(line);
    if (item) items.push(item[1].trim());
    else if (items.length && /^\s+(?![-*+]\s|\d+[.)]\s)\S/.test(line)) items[items.length - 1] += ` ${line.trim()}`;
    else return null;
  }
  return items.length ? items : null;
}

const ADVICE = /^\**(?:Recommendation|Advies):\**\s*/i;

/** "Where does it run? Recommendation: here." -> the question and the advice. Also with "Advies:". */
export function question(item) {
  const [q, ...rest] = item.split(/\s*\**(?:Recommendation|Advies):\**\s*/i);
  const advice = rest.join(' ').trim();
  return { q: q.trim(), advice: advice ? advice[0].toUpperCase() + advice.slice(1) : '' };
}

/**
 * Open questions: a list where a point may have indented options under it.
 * [{ item, q, advice, options: [{ text, detail, advised }] }], `item` being the point as written, and null when the text is more than such a list.
 * A deeper bullet under an option is its `detail`: the choice stays short, the detail is shown apart.
 * An option that starts with "Advies:" or "Recommendation:" is the lead's advice. Only the first one counts.
 */
export function questions(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const top = /^[-*+]\s+(.+)$/.exec(line);
    // An option may be a bullet or a numbered line ("1." or "1)"): both are answers.
    const sub = /^(\s+)(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    const last = out[out.length - 1];
    if (top) out.push({ item: top[1].trim(), options: [], details: [] });
    else if (sub && last) {
      last.indent ??= sub[1].length;
      // A bullet deeper than the options is a detail of the option above it, not another choice.
      if (sub[1].length > last.indent && last.options.length) last.details[last.options.length - 1] = [last.details[last.options.length - 1], sub[2].trim()].filter(Boolean).join(' ');
      else {
        last.options.push(sub[2].trim());
        last.details.push('');
      }
    }
    else if (last && /^\s+(?![-*+]\s|\d+[.)]\s)\S/.test(line)) {
      if (last.options.length) last.options[last.options.length - 1] += ` ${line.trim()}`;
      else last.item += ` ${line.trim()}`;
    } else return null;
  }
  if (!out.length) return null;
  return out.map(({ item, options, details }) => {
    let found = false;
    return {
      item,
      ...question(item),
      options: options.map((o, i) => {
        const advised = !found && ADVICE.test(o);
        if (advised) found = true;
        return { text: o.replace(ADVICE, '').trim(), detail: details[i], advised };
      }),
    };
  });
}

/** Every separate thing in a brief, to notice what is new. */
export const things = (body) => sections(body).flatMap((s) => points(s.text) ?? questions(s.text)?.map((x) => x.item) ?? [s.text]);

/** The first real paragraph of a README or epic: no headings, lists, tables, badges or HTML. */
export function firstParagraph(text) {
  const plain = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/^```[\s\S]*?^```/gm, '');
  for (const block of plain.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).filter((l) => !/^\s*#{1,6}\s/.test(l));
    const t = lines.join(' ').trim();
    if (!t || /^([-*+]\s|\d+[.)]\s|[|><])/.test(t) || /\*\*depends on/i.test(t)) continue;
    if (!t.replace(/!?\[(?:!\[[^\]]*\]\([^)]*\)|[^\]]*)\]\([^)]*\)/g, '').trim()) continue;
    return t;
  }
  return '';
}

/** The text under "## The story" in a README. */
export const storyOf = (text) => sections(text).find((s) => s.kind === 'story')?.text ?? '';

/**
 * Why a brief can't be approved yet, in plain words. Empty means it can. The server and the page both use this.
 * `answers` are the user's answers from the board, `approval` the one the user gave there. Only those with status `new` count.
 * Questions under "For the architect" are not "Open questions", so they don't count.
 */
export function approveBlocks({ status, body, answers = [], approval = null }) {
  if (status !== 'draft') return ['The brief is already approved.'];
  const why = [];
  const open = readBrief(body).open;
  // A question with an answer on its way is the lead's to finish, so it is not counted twice.
  const n = open ? (questions(open) ?? [{ item: open }]).filter((x) => !answers.some((a) => a.status === 'new' && a.question === x.item)).length : 0;
  if (n) why.push(`Answer the ${n === 1 ? 'open question' : `${n} open questions`} first.`);
  if (answers.some((a) => a.status === 'new')) why.push('The lead is still working your answers into the brief.');
  if (approval?.status === 'new') why.push('Your approval is already waiting for the lead.');
  return why;
}
