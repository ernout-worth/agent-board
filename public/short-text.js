// Where the section `## In short` of a document stands. The server works out the mark over the rest (src/short.mjs),
// and the page shows the rest under the short version.

const HEADING = /^##[ \t]+In short[ \t]*#*[ \t]*$/i;

export const linesOf = (text) => String(text ?? '').split(/\r?\n/);

/** Where the section is: its heading's line and the line after its last one, or null. A heading inside code is no heading. */
export function sectionOf(lines) {
  let fence = false;
  let start = null;
  for (const [i, line] of lines.entries()) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (fence) continue;
    else if (start === null) { if (HEADING.test(line)) start = i; }
    else if (/^#{1,2}[ \t]/.test(line)) return { start, end: i };
  }
  return start === null ? null : { start, end: lines.length };
}

/** The file without the section. */
export function withoutShort(text) {
  const lines = linesOf(text);
  const at = sectionOf(lines);
  if (at) lines.splice(at.start, at.end - at.start);
  return lines.join('\n');
}
