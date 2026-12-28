// The two agreements a project writes down about itself, under `## This project` in docs/conventions.md: the language it
// works in and what counts as a module. Text in, values out.

/** A line that still has a `<…>` of the template. One between backticks (`src/<name>/`) is part of what the project wrote, and so is a link. */
const untouched = (value) => /<(?!https?:)[^<>]+>/.test(value.replace(/`[^`]*`/g, ''));

/**
 * { language, modules }: each the words after `Language:` and `Modules:`, or null without them. `modules` is 'None.' for a
 * project that says it has none. The heading and the two words are fixed, in a document in any language.
 */
export function agreementsOf(text) {
  const found = { language: null, modules: null };
  let inside = false;
  for (const line of String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const heading = line.match(/^(#{1,6}) +(.+?) *#*\s*$/);
    if (heading) {
      if (heading[1].length <= 2) inside = heading[1].length === 2 && /^this project$/i.test(heading[2]);
      continue;
    }
    // The label may be in bold or italic, as tickets write theirs.
    const said = inside && line.match(/^\s*(?:[-*+] +)?[*_]*(Language|Modules)[*_]*\s*:[*_]*\s*(.*?)\s*$/i);
    if (!said || !said[2] || untouched(said[2])) continue;
    const key = said[1].toLowerCase();
    found[key] = key === 'modules' && /^none\.?$/i.test(said[2].replace(/[`*_]/g, '')) ? 'None.' : said[2];
  }
  return found;
}
