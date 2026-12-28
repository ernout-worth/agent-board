# Every screen works narrow and dark

At 390 pixels wide and in dark mode you can read and do everything. Nothing falls off the side and no mark gets faint.

## In short
Every screen works on a narrow screen and in dark mode: you can read and do everything. Nothing falls off the side, and no mark gets faint.

Short text checked: 2026-12-28 · 38f76f89a46a · 83ca0e289d1e

## Details

Columns stack below 60rem. Dark values are set on `:root` inside `prefers-color-scheme: dark`; a screen uses the tokens and no colours of its own. A tinted tile (`.tone`) keeps dark ink in both modes.

Example: on a phone, the columns of a board stand under each other, each with its title.
