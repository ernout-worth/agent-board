# Releases

<One or two sentences: how this project rolls out, and to which environments.>

## Environments
<!-- The board reads this list and nothing else in this file. Write each environment as an item at the start of a line, as below: a numbered or indented one is not read, and then the board is not sure whether the project is live. Every commit on the default branch that changes a path below is on the tab Releases: as a build when its pull request has the line `Built from: <commit>`, otherwise as a change. `None.` when the project has no environment. An environment with an address may have a line `- address: https://…` next to `path:`; the board only shows it as a link. In a public repository, leave it out and keep the address on this computer: `addresses` in the project's settings in config.json, `{ "<name>": "https://…" }`. The line `- kind:` says what an environment is for: `production` (what the product is for: what others use or will use), `test` (to check a version before it goes further) or `sandbox` (to try things out, where nothing matters). Without the line the board does not guess from the name: it gives no advice as if it were production, and does nothing there without asking. The line `- live: yes` says that real users work with this environment now; leave it out until they do. Write it as `yes` or `no`: with anything else the board is not sure. The board sees builds only under a `path:`, so for an environment without one this line is all that tells it. It is not the same as `kind`: `production` says what the environment is for, also before anybody uses it. With `live: yes` anywhere in the list the board puts auto-merge for almost all tickets back to ordinary tickets, and asks the user to read what it means before it goes on again. On a `test` or `sandbox` environment the line `- reports: deployments` says the project makes a deployment on GitHub for each release, named exactly as here (see “How it reports”), and `- takes: 30 minutes` (whole minutes, 1 to 720) is the longest a release takes; without that line the board counts 30. -->
- `<name>`: <what this environment is>
  - path: `<the folder or file of this environment>`
  - kind: `<production, test or sandbox>`
  - live: `<yes, once real users work with it, or leave the line out>`
  - reports: `<deployments, or leave the line out>`
  - takes: `<30 minutes>`

## When we roll out
<The rule, in plain words: when a new version goes to which environment. Set by the user with the project's lead; nobody else makes it up.>

## Who rolls out
<Who does what, and what happens outside GitHub. Does a release go with a pull request? Say so, and who merges it.>

## How GitHub sees it
<What happens with a merge under the path: does it go along at once, or does it wait? A pull request that puts a new build in the folder has one line in its description: `Built from: <commit>`, the commit the build was made from.>

## How it reports
<!-- Only with `reports: deployments`. In a public repository a deployment and its description are public: no secret, no address, no name of a machine. -->
For each release: make the deployment on GitHub first, before the project's own checks, then say `in_progress`, and at the end `success` or `failure`, also when the script breaks off. Two ways:
- A job of GitHub Actions with `environment: <name>` does all of it by itself. Each job that names the environment makes a deployment of its own, and the board shows the newest one: let only one job per release name it, the one whose end says whether the release worked. Other jobs (a check before it, a test after it) leave `environment` out or use a script.
- A script does it with `gh api`. Make the deployment with `"auto_merge": false` (by default GitHub merges the main branch into the commit). GitHub refuses a deployment while a check on the commit fails or runs; `"required_contexts": []` leaves that to the project's own checks.

  ```bash
  id=$(echo '{"ref":"<commit>","environment":"<name>","auto_merge":false,"required_contexts":[]}' | gh api repos/<owner>/<repo>/deployments --input - --jq .id)
  gh api repos/<owner>/<repo>/deployments/$id/statuses -f state=in_progress
  gh api repos/<owner>/<repo>/deployments/$id/statuses -f state=success   # or: failure
  ```

## When it fails
<What happens when a rollout fails, where you see whether it worked, and how you go back.>
