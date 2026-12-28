# When the board does not know something, it says so

If reading failed or nothing was looked at, the screen says that in words. It never shows "nothing" or "all good" instead.

## Details

Draw such a status with `markHtml('later', …)`: a dashed outline. A whole screen or block that could not be read says why in a notice.

Example: "Checks not known" instead of no mark at all.
