# A mark always has words

A colour is never the only signal: every mark says in words what it means. Green, red and half-done marks also carry a sign.

## In short
Every mark says in words what it means, so colour is never the only signal. Green, red and half-done marks also carry a sign.

Short text checked: 2026-12-31 · b38b88497198 · ec20393df333

## Details

`markHtml(kind, text)` draws the words and, for `holds` (✓), `open` (✕), `partly` (◐), `elsewhere` (↗) and `apart` (–), a sign before them. The sign is hidden from a screen reader, because the words say it. A kind that does not exist throws an error.

The sign after the name of a project in the bar has its words as a title and for a screen reader, not next to it: there is no room there. Overview writes the same out next to each project. Pause and Play are buttons with their word.

Example: `markHtml('holds', 'Merged')` reads as "Merged", with a tick you see.
