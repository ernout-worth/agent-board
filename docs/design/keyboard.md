# Everything works with the keyboard, and you see where you are

Every link and button can be reached with Tab, and the one you are on has a clear outline. After an action the focus stays in a sensible place.

## In short
Every link and button works with the keyboard, and the one you are on has a clear outline. After an action you stay in a sensible place on the screen.

Short text checked: 2026-12-28 · f2609f90cc52 · c8ed1597bb19

## Details

Use `a` for a place and `button` for an action, so both work with the keyboard as they are. `:focus-visible` draws the outline. A screen that is drawn again gives the focus back to the control you were on. A screen uses `public/place.js` for this and has no way of its own.

Example: after you close a ticket's panel, the focus is back on the row you opened it from.
