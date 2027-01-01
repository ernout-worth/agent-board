# A filter you use every day is two buttons next to each other

What you switch often stands in sight as buttons side by side, each with its number. One click turns it on, and one click turns it off.

## In short
A filter you use often is a set of buttons side by side, always in sight, each with its number. One click turns it on, and one click turns it off. A filter that hides something that waits for you says so, and says which.

Short text checked: 2027-01-01 · 4d470137debf · 60944dd4c2a1

## Details

Use `.seg`: a `div` with `role="group"` and a name, holding buttons with `aria-pressed`; the pressed one is filled. The number is a `.count` in the button. A choice from a long list, such as the epics, stays a `select`. A filter that hides something that waits for the user says so, and says which.

Example: "All tickets 50" and "Needs you 3" above the Board.

Something that asks the same question as a list that is there already is a choice in that list, not a control of its own. The list of epics on Board and Stories starts at "active epics" and has "all epics (12 finished)" for the finished ones too. It hides nothing that waits for the user.
