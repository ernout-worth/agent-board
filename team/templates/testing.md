<!-- This document is in the repository. It holds no secret, no real data and no name of another project. -->
# Testing

<One or two sentences: what there is to test, and that the tester does it on this computer with invented data.>

## Start
<The command that starts the app on this computer with invented data, on a port of its own, and the address to open. Then how to stop it, the way "Stop only what you started" in the board's `team/rules.md` says.>

## Screens
<The addresses and the widths to look at, or `None.` for a project without screens.>

## Tests
<The commands for the unit tests and the end-to-end tests, and what they need. The end-to-end tests run with Playwright; if not, name the other tool and why.>

Full run: <on this computer, on GitHub, or both (which run where), and why. A run on this computer goes through the board's queue.>

Before every push: <one command for the quick checks that read the whole repository, such as that every test cleans up after itself, or `None.`>

## Never
<What the tester never opens or uses: a test environment, production, real data, a port that is the user's own. Set by the user with the project's lead; nobody else makes it up.>
