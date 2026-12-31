# Tests is what happened, Releases is what you can do

Tests shows what the tester saw. Releases shows what you can click through yourself. The two link to each other, and neither repeats the other's list.

## In short
Tests shows what the tester saw, in its own words and in the past tense. Releases shows what you can do: the steps for you, in an environment. They link through the commit, and the board never says that one ticket was tested.

Short text checked: 2026-12-31 · 9f9f9f921dee · 30071aa881ed

## Details

A report knows the commit it tested, a build the commit it was made from. `src/tested.mjs` compares the two; `public/tested-view.js` draws "Was it tested?" on Releases and "In a build?" on Tests, both with the sentence on what the board does not say. Your steps stay with the build on Releases; Tests only links to them. A comparison that GitHub could not give reads "Not known", never "All in tested code". A project with only one of the two screens shows nothing about the other. A number stands only when everything it counts was read: a cut-off answer gives no count, and Tests says it when Releases could not be read.

Example: "Partly in tested code", never "Ticket tested".
