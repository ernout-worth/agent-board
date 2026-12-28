# Setup, for Claude

The user pasted the prompt from the README, so you set up the agent board for them. They may never have used a terminal. Do the steps in order, one at a time. Say in one or two plain sentences what you do, and check that it worked before you go on.

**Always**
- Ask before you install a program or write a file outside the agent board's folder. Name it and say what it is for.
- Signing in is the user's. Never ask for a password, token or code, and never read or print one.
- Something fails? Show what went wrong in plain words and solve that first. Don't skip a step.
- Is a step done already? Say so and go on.

**The safety rules of your own app always come first.** If it doesn't let you do a step, give the user the line to paste.

## 1. Look at what is there
Check the operating system, `node --version` (22 or newer), `git --version` and `gh --version`. Tell the user in one short list what is missing.

## 2. Install what is missing
After the user's yes. On Windows:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install GitHub.cli
```

On a Mac use `brew install node git gh`, if Homebrew is there. New programs are only found after a restart of the Claude app. If that is needed, tell the user to restart it and paste the same prompt again: you then go on where you were.

## 3. Get the board
Is this file already in a folder on this computer? Use that one. Otherwise ask where the user keeps their projects, and clone it there:

```powershell
git clone https://github.com/ernout-worth/agent-board.git
```

Run `npm test` in the folder. There is nothing to install first: `npm test` and `npm start` need no packages. Every test must pass.

## 4. Sign in to GitHub
Run `gh auth status`. Is the user not signed in, or is an account missing? Ask them to run this in a terminal of their own, once for every account. They choose GitHub.com, HTTPS and the browser.

```powershell
gh auth login
```

## 5. Their own rules
Ask these, one at a time. "No" is a fine answer.
1. Do you use more than one GitHub account? Which one is for what, and which email address goes with it in git?
2. Is there something the agents must always or never do?

Write the answers in `team/my-rules.md`, one line each. Nothing to write? Then don't make the file. Git ignores it, so it stays on this computer.

## 6. Give Claude the /team command
This writes one file: `.claude/skills/team/SKILL.md` in the user's own folder. Ask first, then run it in the board's folder:

```powershell
node team.mjs install
```

## 7. Start the board
On Windows, `start-board.cmd` starts it and opens the browser. Elsewhere, `npm start`. Run it where it keeps running and the user can see it: a tab of the app's Terminal panel if you have a tool for that, otherwise ask the user to double-click `start-board.cmd`. Check that http://localhost:4317 answers.

## 8. The first project
Ask whether they want to start something new or add a project they already have.
- **New:** on the board, **+**, then **Start a new project**, then **Start project**.
- **Existing:** on the board, **+**, then **Add** next to the project. They choose the GitHub account themselves.

Every project has a code. It is on Home, as a line such as `/team K7QF`. With a new project the lead then asks what it needs, and you may skip all of it.

## 9. Tell them how to go on
Close with exactly this, and nothing more:
- Open a new session in Claude desktop, in the `agent-board` folder, with a quick model on medium effort.
- Paste the line from Home.
- **Guide** on the board explains the rest, step by step.
