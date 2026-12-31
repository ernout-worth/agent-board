# Releases only says that something runs when the project says so

Releases shows what was merged under the path of each environment. How a release went is only there when the project reported it, as "The project says …" with the time.

## In short
Releases shows per environment what was merged, and how a release went only as "The project says …" with the time. The board never looks in an environment and never says itself that something runs or worked. When no more word comes, it says since when, never "done".

Short text checked: 2026-12-31 · e8280b680b37 · ddbfd57705f1

## Details

One card per environment, drawn by `public/releases-view.js`, next to each other when there is room: the release the project reported ("This release" while it goes on, "The last release" after, drawn by `public/release-block.js`), the latest build, what is merged and in no build yet, and what to click through. Under them what was merged, newest first, and the document short. The board's own words stay "merged", "made from" and "in no build yet", never "deployed", "live" or "running". "Open" goes to the address the project gave. The sentence next to it says that the board does not know which build is there, or, after a report that says done, which build the project says it put there and when; without an address there is nothing. The board never fetches the address. Nothing on the screen is amber: nothing here waits for you. A failed release and "Rolled back" are red. "No word", waiting to begin and "Not known" are dashed. Text from GitHub is shown as plain text.

Example: "The project says: done. Since today at 07:06", never "Live since 07:06".
