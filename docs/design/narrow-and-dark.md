# Every screen works narrow and dark

At 390 pixels wide and in dark mode you can read and do everything. Nothing falls off the side and no mark gets faint.

## In short
Every screen works on a narrow screen and in dark mode: you can read and do everything. Nothing falls off the side, and no mark gets faint.

Short text checked: 2026-12-30 · 598b3597b290 · 83ca0e289d1e

## Details

Columns stack below 60rem. Dark values are set on `:root` inside `prefers-color-scheme: dark`; a screen uses the tokens and no colours of its own. A tinted tile (`.tone`) keeps dark ink in both modes.

Example: on a phone, the columns of a board stand under each other, each with its title.

Text breaks by itself. One rule on `body` in `public/style.css` breaks a word that does not fit, such as a web address, a path or a commit, so a screen adds no rule for it. Names of tabs, words on buttons and marks, and numbers stay whole: what must never break says `white-space: nowrap`, a mark in a tight row does not shrink (`flex: none`), and where a column is a little narrower than a word, as in a table or the steps on Home, it says `overflow-wrap: normal`. `e2e/long-words.e2e.mjs` tries a long word on every screen.
