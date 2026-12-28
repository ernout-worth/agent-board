# A mark always has words

A colour is never the only signal: every mark says in words what it means. Green, red and half-done marks also carry a sign.

## In short
Every mark says in words what it means, so colour is never the only signal. Green, red and half-done marks also carry a sign.

Short text checked: 2026-12-28 · 668da7b837a4 · ec20393df333

## Details

`markHtml(kind, text)` draws the words and, for `holds` (✓), `open` (✕) and `partly` (◐), a sign before them. The sign is hidden from a screen reader, because the words say it. A kind that does not exist throws an error.

Example: `markHtml('holds', 'Merged')` reads as "Merged", with a tick you see.
