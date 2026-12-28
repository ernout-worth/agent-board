# The second row of tabs never looks like the first

A tab that groups several screens has a second row with a clearly different form. You see at once which level you are changing.

## In short
When a tab groups several screens, its second row of tabs looks clearly different from the first. You see at once which level you are changing.

Short text checked: 2026-12-28 · d648d4e5605a · 2792c14a6a4e

## Details

The first row is `.tabs`: words with a line under the current one. The second row is `.subtabs`: pills with a border, the current one filled. It does not use that underline. The current item is marked with `aria-current` in both rows.

The second row is there only for a tab with more than one screen in this project. It is a `nav` of its own, labelled "Screens of <tab>". Neither row wraps: what does not fit scrolls inside the row, with the current tab in sight. Which screens a tab holds is in `public/tabs.js`.

Example: "Context" in the first row, "ADR" as a filled pill in the second.
