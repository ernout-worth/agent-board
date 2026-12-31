<!-- This document is in the repository. It holds no secret, no real data and no name of another project. -->
# Testing

<One or two sentences: what there is to test, and that the tester does it on this computer with invented data.>

## Start
<The command that starts the app on this computer with invented data, on a port of its own, and the address to open. Then how to stop it: by its own process, never by its name or its port.>

## Screens
<The addresses and the widths to look at, or `None.` for a project without screens.>

## Tests
<The commands for the unit tests and the end-to-end tests, and what they need. The end-to-end tests run with Playwright; if not, name the other tool and why.>

## Never
<What the tester never opens or uses: a test environment, production, real data, a port that is the user's own. Set by the user with the project's lead; nobody else makes it up.>

## Try it yourself
<Where the user tries what was built. `- where:` with the name of an environment in docs/releases.md, or `this computer`.

With an environment, add `- fill:` with the one command or button that puts the invented data there, and also puts it back to the start. It puts there the same data as under `## Start`, gives the same result when it runs twice, and refuses every other environment. The user chooses the password of the test accounts once; the command reads it from a place outside the repository and never prints it. No command yet? Leave the line out. An address that isn't public goes in `config.json`, never here.

With `this computer`, add `- start:` with one command and `- address:` on 127.0.0.1 or localhost. This data is invented too.>
