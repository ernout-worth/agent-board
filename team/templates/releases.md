# Releases

<One or two sentences: how this project rolls out, and to which environments.>

## Environments
<!-- The board reads this list and nothing else in this file. Every commit on the default branch that changes a path below is on the tab Releases: as a build when its pull request has the line `Built from: <commit>`, otherwise as a change. `None.` when the project has no environment. An environment with an address may have a line `- address: https://…` next to `path:`; the board only shows it as a link. In a public repository, leave it out and keep the address on this computer: `addresses` in the project's settings in config.json, `{ "<name>": "https://…" }`. -->
- `<name>`: <what this environment is>
  - path: `<the folder or file of this environment>`

## When we roll out
<The rule, in plain words: when a new version goes to which environment. Set by the user with the project's lead; nobody else makes it up.>

## Who rolls out
<Who does what, and what happens outside GitHub.>

## How GitHub sees it
<What happens with a merge under the path: does it go along at once, or does it wait? A pull request that puts a new build in the folder has one line in its description: `Built from: <commit>`, the commit the build was made from.>

## When it fails
<What happens when a rollout fails, where you see whether it worked, and how you go back.>
