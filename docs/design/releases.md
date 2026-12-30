# Releases never says that something runs

Releases shows what was merged under the path of each environment. It never says that a build runs, is live or worked.

## In short
Releases shows per environment what was merged, what is in no build yet and what you can click through. It never says that something runs or that a rollout worked, because the board does not see that. An address is only a link you click.

Short text checked: 2026-12-29 · 6709b3fd3a9c · 33e93fde76b5

## Details

One card per environment, drawn by `public/releases-view.js`, next to each other when there is room: the latest build, what is merged and in no build yet, and what to click through. Under them what was merged, newest first, and the document short. The words are "merged", "made from" and "in no build yet", never "deployed", "live" or "running". "Open" goes to the address the project gave, with the sentence that the board does not know which build is there; without an address there is nothing. The board never fetches the address. Nothing on the screen is amber: nothing here waits for you. "Rolled back" is red.

Example: "Merged 2 days ago", never "Live since 2 days".
