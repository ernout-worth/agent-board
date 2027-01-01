// Whether the document about releases clearly says that there are no environments (AB-357). The page then leaves the screen Releases out.
import { saysNone } from './setup-points.mjs';

/** What the server sends of the releases, with `none: true` only when the board read the document and its `None.` is beyond doubt. */
export function withNone(releases) {
  const text = releases?.doc?.text;
  if (text == null || releases.error || releases.environments.length || releases.unreadable) return releases;
  // An example in a code block says nothing.
  const plain = text.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*(```|~~~)[\s\S]*?^\s*\1.*$/gm, '');
  // A code block that is never closed hides what follows from the board, so that is no clear "None.".
  if (/^\s*(```|~~~)/m.test(plain) || !saysNone(plain)) return releases;
  // A list item after it may be an environment that the board can't read.
  const under = plain.split(/^## +environments *#*\s*$/im)[1]?.split(/^#{1,6} /m)[0] ?? '';
  const more = under.split(/\r?\n/).some((line) => /^\s*([-*+]|\d+[.)]) /.test(line) && !saysNone(`## Environments\n${line.trim()}`));
  return more ? releases : { ...releases, none: true };
}
