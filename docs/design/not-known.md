# When the board does not know something, it says so

If reading failed or nothing was looked at, the screen says that in words. It never shows "nothing" or "all good" instead.

## In short
When the board does not know something, the screen says so in words. That is the case when reading failed or nothing was looked at. It never shows "nothing" or "all good" instead.

Short text checked: 2026-12-28 · 450ec8631ea8 · a63951ece959

## Details

Draw such a status with `markHtml('later', …)`: a dashed outline. A whole screen or block that could not be read says why in a notice.

Example: "Checks not known" instead of no mark at all.
