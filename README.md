# Agent board

A local board that shows what the agents are working on, per project, and the team that does the work. On GitHub the board only changes something when you click.

![The board, with invented tickets](docs/board.png)

This version is based on [the original Agent board](https://github.com/eelvelt/agent-board), with thanks to its maker.

## Set it up with Claude

Open Claude desktop, go to the Code tab, start a new session in the folder where you keep your projects, and paste this:

```text
Set up the agent board on this computer for me. It is here: https://github.com/ernout-worth/agent-board
Read SETUP.md in that repository and do the steps with me, one at a time. Ask me before you install something or write outside the board's folder, and let me sign in myself. I'm not technical, so keep it simple.
```

Claude installs what is missing, after your yes, and helps you add your first project. Rather do it yourself? Follow the [step-by-step guide](GUIDE.md).

You need the Claude desktop app with a plan that has Claude Code, and a GitHub account. It is made for and tested on Windows. The board should also run on a Mac with `npm start`, but nobody has tried that yet.

## What stays on your computer

Your projects, briefs, plans, handoffs and review reports are in `config.json` and `data/`. Your own rules for the agents are in `team/my-rules.md`. Git ignores all of these, so a `git push` doesn't take them along. The board only listens on your own computer, and reads GitHub with the GitHub CLI's sign-in. It has no tracking, and needs no packages to run; only [the tests through the screens](#tests) use one.

To get a newer version, run `git pull` in the folder and start the board again.

## Start

```powershell
.\start-board.ps1
```

Or double-click `start-board.cmd`. It opens http://localhost:4317. The board needs Node 22 or newer and a signed-in GitHub CLI (`gh auth status`).

`npm run demo` starts a second board on port 4318 with invented tickets in every column. One ticket moves every 20 seconds.

A page that is still open goes along with a new version of the board. The server makes a short mark of its code (`server.mjs`, `src/` and `public/`) when it starts and sends it with the data; after a restart with other code an open page loads itself again, at the same place. While there is something you would lose (typed text, a changed tick, an open question, a request on its way or sent less than a minute ago) a line at the top says so instead, with "Load it". When the files on disk changed but the board was not restarted, the line asks for a restart. The files of the page are sent with `no-store`, so Back and a tab the browser reopens get the page as it is now.

## Home

Every project opens on Home: what waits for you, how far each epic is, who of the team has the turn ("With the team": one row per brief or ticket, at most three per role, and a choice you answered that the lead has not handled yet) and what is good to start next. The line of an epic is its first paragraph. Briefs, plans and the whole README are below it, folded. A project that has no tickets yet shows its steps and its brief instead. At the foot of Home stands "How the work flows", folded: one picture of how the parts of this project feed each other, with a link to each.

What the project is, and its story, are under **Context, Specs**: the first paragraph of the README on GitHub's default branch and, folded, the part "## The story" of the brief or of the README.

Home gives the headings of `team/templates/brief.md` their own tiles. Another heading gets a tile at the bottom. A list shows with icons; anything else shows as written. In "Open questions", the text after "Recommendation:" or "Advies:" shows as the lead's advice, and options indented under a question show as a list with the advised one marked. Questions for the architect go under "For the architect" and get a tile of their own. Lines from the template that nobody filled in are left out. As long as a brief is a draft, Home reads it every 3 seconds, and marks what came in while the page was open as "New" for two minutes.

Diagrams and notes belong to a brief and are optional: `data/<project>/briefs/<brief>/*.bpmn`, `.dmn`, `.mmd`, `.mermaid`, `.puml`, `.plantuml`, `.md` or `.txt`, at most 2 MB. Add them on Home, or put them in the folder. The board draws BPMN, shows DMN as tables and the others as text. A file that is named under "Open questions" shows there. "Remove from brief" moves a file to the folder `removed`. An approved brief can't get or lose files on the board.

Every role that starts from a brief, or from a ticket in a brief's epic, gets the non-negotiables and the diagrams in its instructions.

A project can start without a repository: **+**, then **Start a new project**. That makes `data/<project>/briefs/<project>.md`, and Home shows the brief and its stage until there are tickets. A `.txt` or `.md` file can be the start: its text goes in the brief under "In your own words", with headings as bold lines, and the file itself is kept with the brief. The lead connects the repository with `node team.mjs connect`, or you do it on Home.

## Project codes

Every project has a generated code in `config.json`, shown on Home and in the projects window. `/team <code>` starts the lead, who runs `node team.mjs open <code>`: it prints the stage, the briefs, what waits and the last lead's handoff. The id works too. A project can start without a name; `node team.mjs name <code> "<name>"` gives it one. The code and the folder in `data/` stay the same.

## Handoffs

Every agent leaves `data/<project>/handoffs/<ticket>.md` for the next one, in the format of `team/templates/handoff.md`. `<ticket>-design`, `plan-<brief>`, `request-<number>`, `map` and `lead` are the others. `node team.mjs start` names the ones to read: those of the ticket, of the tickets it depends on, and of the plan. The reviewer gets none, and no brief either: only the ticket, the PR and the non-negotiables. The scrum assistant writes none.

## Tabs

The board has at most six tabs, each with its screens. A tab with more than one screen in the project has a second row under the first. A project only has the tabs and screens it has something for.

| Tab | Screens |
|---|---|
| Home | Home |
| Context | Specs, ADR, Design system, Security |
| Board | Tickets, Stories |
| Input | Feedback |
| Designs | Designs |
| Tests & releases | Tests, Releases. There is no screen Tests yet, so the tab is called Releases and has no second row |

A tab is only a group of screens: every screen has its own address, `#/<project>/<screen>/<item>`, and old links keep working. The order is one table in `public/tabs.js`.

## Specs

The screen Specs (Context, Specs) shows `docs/map.md` from the default branch in three views, one at a time, and one part in the middle when you click it. The first is one drawing of the whole product that the board makes from the map; no view draws every line at once. Above them stands one strip with "What it is" from the README, the story folded, and how many open questions wait for you. The board remembers the view per project.

1. **What is it made of?** The whole product as one drawing. Every part is a block with its name and, when it fits, the first sentence of what the map says of it. What is outside stands left or right, as the map says; the rest stands in a frame with the name of the product, and a part that holds others is a frame around them. A module, a technical part and something outside look different. While nothing is chosen only the lines between parts of the product are drawn, one per pair, with an arrow at each end where something arrives. Above it stands how many parts, groups and lines you see (a frame around other parts is a group, unless the map marks it a module), next to it how many of each kind there are and how to read it. A block is a button that puts its part in the middle (see below). Under it the fold "All … lines in words" has every line of the map, per part that gives, with the flow and the name of its step, or "in no flow". Narrower than 60rem there is no drawing but a list of every part, per group, with what it does and what it talks to.
2. **What happens when?** One flow as numbered steps, each with all its parts and who gives what to whom: what goes out of the product, what comes into it and what goes between its own parts. The lines that are in no step stand once under the steps, whichever flow you choose.
3. **What goes in and out?** The product in the middle, and on both sides who is outside: what comes in and to which part, what goes out and from which. A line between two parts that are both outside stands under it.

**One part in the middle.** A block, the name of a frame, a name in a list and the list **Part** put that part in the middle, in the place of the drawing (`public/part-middle.js`). Above it stand the switch with the views about one part, **← The whole product** and the group it stands in, its kind, name, what it is, "Open the page of …" and the drawing, small, as a button back. From "What is it made of?" you land in "What goes in and out?" (`public/view-io.js`): on the left what goes in, on the right what goes out, one block per part at the other end with the text of each line and its step, and in the middle what the part does and never does; for a group only what crosses its edge, with its parts in the middle. From another view you stay in that view. "What happens when?" lists the flows of the part with the name of each of its steps. A step written in words, here or on the page of a part, is a link to the part that does it (the one with the step on `steps:`, else the one that gets its first line), at that step. Narrow, the same stands from top to bottom.

**Back in the whole product** (← The whole product, the small drawing or Escape) you see "What is it made of?" with your part **marked**: a thick border, its lines in colour and the rest calm, and next to the drawing a short panel (`public/specs-panel.js`) with "Put … in the middle again", "Show everything again" and the link to its page. Escape once more shows everything again (Escape does nothing while you type or while a panel of the board is open). In "All … lines in words" each line can be shown in the drawing: then that line and its two parts stand out, and the panel says what goes over it and at which step.

**The address** holds what you see: `#/<project>/specs?view=when&part=checkout&flow=when-a-customer-orders&step=pay`. `part` is the part in the middle, `mark` the part that is marked in the whole product (never both), `flow` and `step` go by their names, and `line=cart.checkout` shows a line. Each choice is one step for Back. An address without these takes the view and part you had last; what the map does not have is left out, without a word.

Next to the views stands the list **Part**, with every part of the map: it is the same choice. A module chosen there stays chosen on ADR and Design system. Under the views stand the open questions and the decisions of the map (the decisions in a fold), about the part in the middle (with a mark they are about everything), with "Show all parts". Folded below: where each part is in the code. A map that names no modules shows its parts without that split. A line that names a part that does not exist is not drawn, and the mistake above the map says so. The views are in `public/specs-views.js`; `public/drawing.js` places the parts and lines, the same way for the same map, and `public/drawing-view.js` puts them on the page (styles in `public/drawing.css`). When the map changes a little, the other blocks stay where they were. For that the board keeps per project, in this browser only (`localStorage`, key `specs-places:<project>`), how wide and high the frames are and which part stands where, by the short name of the part, never in the repository or on GitHub. A part that is gone leaves its place empty, a new part takes an empty place in its own frame or a new row at its end, and a block moves only when that makes the drawing clearly better. With more than a third of the parts new or gone, or with something kept that can't be used, the board draws as if it is the first time. Marking a part moves no block. The screen reads `docs/map.md` from the default branch. A project can also have the folder `docs/map/`, with a small file per ticket in the same format; the board reads them all with `docs/map.md` as one map, so two tickets that run at the same time don't write in the same file. As long as `docs/map.md` isn't there, it draws `data/<project>/map.md` and says that it is a draft. The format is in `team/templates/map.md`:

- `# Parts`, `# Decisions`, `# Proposed`, `# Withdrawn` and `# Open questions` are fixed. Every other `#` heading is a list of steps, with numbers or capital letters.
- A part has a place: `left`, `middle`, `right` or `in <part>`, and `outside` if you don't make it. The board chooses the places in the drawing; `left` and `right` say on which side something outside stands.
- The word `module` on that line (`place: in Lemon Shop, module`) marks a part that is a module of the product; what counts as one is the project's own agreement, and only the word counts, not where the part stands. A part that is `outside` can't be a module, and `node team.mjs map` says how many modules the map names.
- `runs:` under a part says where it runs (`- runs: Web server`), one per part. The same text, also with other capitals, is the same place. A part that holds others says it for those without a line of their own. A part that is `outside` has none, and two files that say different things about one part are a mistake. Where a part opens, the board shows it, or "Not known" when other parts have one; `node team.mjs map` says how many parts have a place.
- `from <part>:` and `to <part>:` are the arrows, with the step between `[ ]`. Every link is in the lines in words under the drawing.
- In a decision, the text up to the first question mark is the question and the rest is the answer. A number is there once in `# Decisions`, `# Proposed` and `# Withdrawn` together. `# Withdrawn` holds the decisions that were withdrawn, as lines of the same form, the answer ending with the date and the reason ("Ingetrokken op <date>: <reason>."); an open question may point to one. They stand in a folded list "Withdrawn (n)" under the decisions, without buttons; the fold remembers its state like "more questions".
- **Asking to change a decision.** Each decision under "Why it is built this way" has **Change** and **Withdraw**, with the same form and the same words as a document under Context, ADR (Withdraw says "It stays readable under Withdrawn, with your reason."). A decision under `# Proposed` or `# Withdrawn` has none. Send goes to the same route, `POST /api/projects/<id>/requests`, with `{ kind, tab: "specs", decision, line, text }`: `decision` is the number, `line` the decision's line in its file (`docs/map.md` or a file in `docs/map/`) exactly as the page showed it. The server reads the map fresh from GitHub (with its blob sha, kept as `version`; with files in `docs/map/` a value that changes when any of them does) and checks that the decision is still under `# Decisions` with that same line, that `kind` is `change` or `withdraw`, that the text is there, and that neither the decision nor the ADR it links to has a request that has not ended. When the decision links to a file in `docs/adr/` that exists, the request keeps its path as `linked`, and a running request on either one holds the other (the page shows it on both). It is saved like the others, `{ n, kind, tab: "specs", path, version, decision, line, linked, title, text, at, issue, pr, status }`, and in a private repository it becomes an issue too (title `Board request: <Change|Withdraw> · <the decision's question>`; the body names the decision, quotes what you typed and links the file the decision is in, which is also `path`, and the ADR). A public repository gets no issue. The request goes to the architect: `node team.mjs start architect <project> request <n>`.

A mistake is shown above the map with its line; the rest is still drawn. `node team.mjs map <project> [file]` does the same check.

**A page per part.** Every part has a page, at (`#/<project>/specs/<part>`, `public/part-page.js`): what the map says about it, a row of counts, and the blocks Open questions (with their buttons), Decisions (the ADR cards with this part and the decisions of the map for it), Design rules and Work (the tickets with this part per epic, and the ones that wait for you). A block shows three cards at most (further decisions of the map and open questions fold away on the page itself) and one line for the rest, "All on ADR →" opens that screen with the module chosen (for another part: "Other parts"), and a block with nothing in it is left out. What holds for the whole product is counted, not repeated. Whether a module really works alone is not something the board concludes: it shows the texts the map links to. "Show it in the drawing" goes to Specs with the part marked.

## ADR and Design system

The screens ADR and Design system are under the tab Context, after Specs, with the number of documents after their name. A project has them only when it has at least one document for them. They read the default branch on GitHub: `docs/adr/` and `docs/design/`. A folder gives every `.md` file in it except `README.md`, sorted by name; a path to one `.md` file works too. Another kind of document takes two lines: one in `DOC_TABS` in `src/docs.mjs`, which says where it is read, and one in the table in `public/tabs.js`, which gives it its screen. Security is a screen of its own, from one file, `docs/security.md`, and only when the file exists (see "Security").

- **The head.** Every screen under Context (Specs, ADR, Design system, Security) starts with its title, two sentences on what it is and what the agents use it for, with the name of the project filled in, and one line that says where it reads from. The words are the board's own (`public/screen-head.js`); a project does not write them.
- **The part.** A decision or a rule says which module of the product it is about on one line under its title, `Part: Checkout, Cart`, next to `Status:`; a ticket has `**Part:** Checkout, Cart` next to `**Depends on:**`. The names are the parts of `docs/map.md` (case does not matter), and `Whole product` is for what holds everywhere. The line counts only above the first `## ` heading. The board never guesses: nothing comes from a title, a folder, an epic or a file name. Without the line it says "No part yet", and a name that is not on the map is named under the card (a line with only such names also says "No part yet"). On a project with modules on its map (a part with the word `module`), ADR and Design system have the list **Part** first under the head: All parts, each module in the order of the map, Whole product, "Other parts" when something names a part that is no module, and "No part yet" when something has none. The choice is kept per project in this browser and is the same on both screens. With a module chosen, a line under the cards says how many hold for the whole product, with a button that shows them. A card shows at most two tags and how many more ("+3"); the opened document shows all. A tag opens the page of that part on Specs. A project without modules, or without a map, has no list and no tags.
- **The short version.** An ADR or a design rule starts with one section, `## In short`, under its title and the lines `Status:` and `Part:`: the rule in one sentence and at most two sentences on what it means. Under it stands `Short text checked: <date> · <mark of the details> · <mark of the short text>`. The first mark is a short fingerprint of the file without that section (white space and line ends do not count), the second of the short text as the card shows it; both are worked out on this computer. `node team.mjs short <project> <file>` writes the line in a file, over an old one, and refuses a short text of more than three sentences. The card shows the rule as its heading with the meaning under it, and the screen counts under its head how many are in step, how many to check and how many files have none. When the details changed after the short text was checked, the card says "Check the short text", with the day it was checked and **Compare**; the board does not know the day the details changed. A short text that was changed without the command says "The short text changed after it was checked". A file without the section shows its title and first lines, "No short version yet" and **Ask for a short version**: one click, a request like the others (kind `short`), which the lead gives to the architect (ADR) or the designer (design rule). The opened document starts with the short version, says whether it still matches, and folds the rest of the file per heading, with "Read the whole file". The marks do not say that a short text is right, so the reviewer reads it against the details in every pull request that changes such a file.
- **The cards.** ADR and Design system show one card per document: the number from the file name when it has one, the rule and what it means (without a short version the title and the first paragraph), at most two tags for the module, one mark for the status and, when needed, one for the short version. A click opens the document. The marks: **In force** (the status in the file says accepted, decided or in force, in English or Dutch), **Withdrawn** (withdrawn, superseded or deprecated, also in Dutch), **Being changed** (your request on it is new or taken) and **Waits for you** (its pull request is open). A request wins over the file. A status the board does not know, one that says both in force and withdrawn, and one with not, against or niet in it is shown as written, and a file without one has no mark.

- **Asking for a change.** An open document on ADR or Design system has the buttons **Change** and **Withdraw** (ADR) or **Delete** (design rule) under the line with status and path; a document whose status says withdrawn, replaced or deprecated (also in Dutch, any case) only has Change, on both screens. A button opens a small form with one required field (at most 2000 characters) and Send and Cancel (Escape closes it too, and the focus goes back to the button). What you typed stays when the page refreshes. Send goes to `POST /api/projects/<id>/requests` with `{ kind, tab, path, version, text }`, behind the same checks as the other buttons (own host name, own page, JSON). The server reads the documents fresh from GitHub and checks that the tab is `adr` or `design`, that `kind` fits it (`withdraw` only for an ADR that is not withdrawn yet, `delete` only for a design rule), that the document is still there and has the version (blob sha) the page showed, that the text is there and at most 2000 characters, and that the document has no request that has not ended (the function is `requestFrom` in `src/requests.mjs`). Then it writes `data/<project>/requests/<n>.json`, `{ n, kind, tab, path, version, title, text, at, issue: null, pr: null, status }`, with the next free number. **Where it goes** is decided on the server, on that same fresh read of GitHub, and only when GitHub says `isPrivate` is exactly `true`: then, and only then, the request also becomes one issue in the project's own repository, as the project's `account`. A public repository, one that says `false` and one whose privacy is unknown keep the request on this computer; nothing the page sends can choose otherwise (the route has no field for it, and an unknown field is ignored). If GitHub can't be read, the server refuses, as for every click. What goes to GitHub: the label `board-request` (made when the repository has none, description "A request from the agent board"), then one issue with that label. Its title is `Board request: <Change|Withdraw|Delete> · <title of the document>` (no backticks, at most 100 characters). Its body holds what you typed, the tab, and the document's path with a link to it on the default branch; nothing else: no name, no account, no path on this computer. The function that builds the `gh` arguments (`requestArgs` in `src/github.mjs`, text in `src/request-issue.mjs`) refuses a repository that is not private itself, and shares the code that makes the issue with the one for ideas (`addIdea`). The issue number goes in the file (`issue`). If the issue fails, nothing is saved and the page says why; if the file fails after the issue, the page says the issue is there but the lead was not told, with its number. Under the field a private repository says "This becomes an issue in this project's private repository on GitHub. Write no names."; after Send the line shows the issue with a link. The lead's message names the issue, and the pull request says `Closes #<issue>`; the board never updates or closes the issue itself. The board never changes a document itself.
- **Where a request stands** is worked out, not saved: `new` (just sent), `taken` (the lead has it), `pr` (its pull request is open), `merged`, `closed` (closed without merging) or `dropped` (you no longer want it). The lead sets `taken` with `node team.mjs request-taken <project> <n>` and the pull request with `node team.mjs request-pr <project> <n> <PR number | none>`; whether the pull request was merged or closed is what GitHub says. The document shows what you asked and where it stands, in your words as text; the card shows "Being changed" or "Waits for you"; Change and Withdraw/Delete are off with the reason next to them while it runs. After a merge the board shows the document as GitHub has it, and nothing more. After a close it says that nothing changed, and the buttons are back. `node team.mjs watch` prints a new request as `{ "kind": "request", project, n, message, after }`; `open` and `status` list the ones that wait. What the lead does is in "A request from the board" in `team/roles/lead.md`.
- The list shows each document's title (its first `# ` heading, otherwise the file name), its status (the line `Status:`, if there is one) and a line of text under it: the first paragraph of plain text after the title. Headings, tables, lists, quotes, comments and `Key: value` lines are skipped, markup is taken out, and it is cut at about 200 characters, at a word. The search field filters on title, that line and text.
- **Groups** come from the folder's own `README.md`. Each `## ` heading in it is a group, in that order, with the documents of the same folder that it links to (in a list or a table), in the order of the links. A document no heading links to goes into a last group called "Other". No `README.md`, or no `## ` heading in it: one flat list. A link to a file that is not there is ignored. A group without a match in the search is not shown. Each group is a `details` with its name as a heading (`h2`) and the number of documents next to it, so a screen reader can jump between them and the keyboard opens and closes them. A click on the name opens or closes the group; "Collapse all" and "Expand all" above the list do all at once (only with more than one group). The board remembers which groups are open, per project and per tab, in the same place as the lanes of Board; a group nobody touched is open. While there is text in the search field, every group with a match is shown open, whatever was remembered, and emptying the field brings back what was remembered.
- A click shows the whole document. Links in it that point to other files go to GitHub. The address is `#/<project>/<screen>/<file>`, so a link works, and back too.
- A document that is too big, or not text, shows only its title and a link.
- These screens only read. Changing or removing a document is not in the board yet.

## Security

Security shows the file as a list of attacks, not as a document. `public/security.js` reads the file and `public/security-view.js` draws it.

- **The head** says when the threat model was last updated and why, that chance and impact are an estimate, and links to the whole file. Under it a row of counts: what is high and not fully covered, the attacks by mark, the measures by state and the open questions. The counts are of the whole list, also with a filter on.
- **The list** has three groups. Low, medium and high count as one, two and three; chance times impact of six or more is High, three or four is Medium, lower is Low. Within the same number what is open stands first, then partly, then covered. An attack without a readable chance or impact stands under "Not estimated", never under Low. Unless it is Covered it may be high: the first count says so, and **High, not fully covered** keeps it. Chance and impact are a word and three squares, never a colour.
- **The mark** of an attack is **Covered** when it has measures and all are built, **Open** when none is built and **Partly** otherwise. An attack with a line the board could not read, anywhere under its heading, is never Covered.
- **The state of a measure** (`measureState`): **Built** only when the specialist wrote `built, seen <date>`; **Merged, not seen** when its ticket has a merged pull request and the specialist did not write that; **Closed, not seen** when the ticket is closed without one; **Being built** when its ticket is in Building, Pre-review or Your review; **Not started** when its ticket is in Ready or dropped, or it has none; **Not known** when the board does not have the ticket, or could not read what is written as the state. A proof named for a measure that is not built yet is shown as what it is to be proven by.
- **Make ticket** on a measure without a ticket saves a request of the kind `ticket` (see "Asking for a change"), only for a private repository with the security specialist on. The lead writes the ticket, shows it to you before it is placed, and adds `[ticket #<number>]` to the measure in a pull request. The request itself is an issue in the private repository at once; until the ticket is there the measure says "Asked" and names that issue. The server checks that the measure is still in the file as shown, has no ticket and was not asked already.
- **Without a threat model** (a file with one line per risk) it says "No threat model yet", with the risks as the file has them and "Not estimated". With the specialist off, or a public repository, it shows the risks as written with one line that says why. In neither case does an attack get a mark.
- **Filters:** **Part** (on a map with modules) and **All** next to **High, not fully covered**. The page of a module on Specs has a block **Risks** with the attacks that name it.
- **Compared with the baselines**, under the attacks, shows `docs/security-baselines.md` (`team/templates/security-baselines.md`), which the board reads with the other documents; `public/baselines-view.js` draws it. First the gaps in the words of the file, each with the items that ask for it, its risk, its ticket, or "No risk yet" and "No ticket yet"; an item marked `gap` that no line under "Gaps" names stands there too. Then per list the edition and the counts per outcome: **Covered**, **Partly covered**, **Gap**, **Does not apply** and **Not looked at**; a list that is not used says why. **"N changes since"** names the tickets marked sensitive with a pull request merged after the day of the comparison, and **"N changes that day"** those merged on the day itself, which may or may not be in it; the days are those of the computer that shows the board. The row of counts says how many gaps there are and when it was compared, and in the same bold line how many items were not looked at. Without the file it says "Not compared yet", which does not mean all is fine; lines the board does not understand are counted and listed. The board holds no list of baseline items, so it cannot tell that a list in the file is incomplete. There is no score and no seal. With the specialist off, or a public repository, there is no block.

## Feedback

The screen Feedback is under the tab Input, which comes after Board. A project has it only when GitHub says the repository is private, also when there are no reports or ideas yet (then it says "No reports from the app yet." and has the field for a new idea). A public repository never gets it, even with `feedback` or `idea` issues. The columns come from the issue itself: New (open, no `status:` label), Accepted (`status:accepted`), In progress (`status:ticket`, with the column of that ticket on Board), Done (closed as completed), and Rejected, folded under the columns (closed as not planned, or `status:rejected`). The labels `kind:`, `level:` and `env:` show as tags. A click opens the whole text (a report in Accepted also has Make ticket). A feedback issue without `status:ticket` is no card on Board or Stories, and not in `node team.mjs status`. 

**Ideas.** Below the four columns is a separate column, Ideas ("Your own ideas, by epic"), with its own count. An idea is an open issue with the label `idea` and without the label `feedback`: an issue with `feedback` stays a report, also with `idea` or `kind:idea` on it. The epic of an idea is its label `epic:<number>`; when that number is an open epic of the repository, the idea sits under that epic, otherwise (or without the label, or when the epic is closed or not an epic) under "No epic". With more `epic:` labels the first open epic counts. Groups follow the order of the epics on Board, "No epic" last; inside a group ideas keep the order they came in. A click opens the text, the epic and the link to the issue. An idea without `status:ticket` is no card on Board or Stories, is never an epic, and is not in `node team.mjs status`. A public repository shows none.

**Typing an idea.** At the top of the Ideas column is the field "New idea" (several lines, at most 2000 characters) with the button **Add idea**. What you typed stays in the field when the page refreshes. The server checks on fresh GitHub data that the repository is private; a public one, or one that can't be read, is refused, and so is empty text or too much of it. Exactly this goes to GitHub, as the project's account: the label `idea` is made when the repository has none (description "An idea, typed on the agent board"), then one issue with that label. Its title is the first line of the text (white space joined, cut at a word with "…" when it is over 100 characters) and its body is the whole text. No name, account, path or project of the board goes with it. The function that builds the `gh` arguments (`ideaArgs` in `src/github.mjs`) refuses a repository that is not private itself, so no other caller can send one either. When GitHub has the issue, the server writes `data/<project>/ideas/<issue number>.json` for the lead, `{ number, title, url, requestedAt, status: "new" }` (`src/idea-requests.mjs`). Does that fail? The page says "Added on GitHub, but the lead was not told. Tell the lead." The new idea starts under No epic; the lead sorts it. Changing or removing an idea is done on GitHub.

**Make ticket on an idea.** Every idea in the Ideas column, and the open idea, has the button **Make ticket**: one click, no second question, as for a report. The server checks on fresh GitHub data that the repository is private and that #n is an open idea (label `idea`, not `feedback`) without `status:ticket`; otherwise it refuses and says why (route `POST /api/projects/<id>/ideas/<number>/ticket`, through the same checks as the other clicks: only this computer, only the board's own page, only JSON). On GitHub, as the project's account, the same issue changes (no second issue): the label `status:ticket` is made when the repository has none and put on it, and `IDEA-<number> · ` goes in front of the title, unless the title starts with `IDEA-<its own number>` already (a title like "USB-3: …" gets it too). The labels `idea` and `epic:<n>` stay. The function that builds the `gh` arguments (`ideaTicketArgs` in `src/github.mjs`) refuses a repository that is not private itself. The idea leaves the Ideas column ("Made a ticket: IDEA-<number> is on Board now.") and is an ordinary card on Board with the key `IDEA-<number>` (also when someone takes the key out of the title), in Ready until work starts. It sits in the lane of the epic named by its label `epic:<n>`, when #n is an epic; a sub-issue or the list of an epic puts it elsewhere and wins. The lead writes the ticket out, as for a report.

**Deciding.** A report in New has **Accept** and **Reject**; one in Accepted has **Reject** too. The server checks again on fresh GitHub data that the repository is private and the report is in the right column, and refuses a click on a public repository.

- **Accept** puts the label `status:accepted` on the issue.
- **Reject** asks for a reason (at most 300 characters). It goes on GitHub as the comment `Afgewezen: <reason>`, so write no names. The issue gets `status:rejected` (other `status:` labels come off) and is closed as not planned. To bring one back, reopen it on GitHub and remove the label.
- A `status:` label that the repository does not have yet is created by the same click.
- Both write as the project's `account`. Nothing else on the issue changes, and the board never touches the title.
- **Make ticket** (in Accepted) makes the report a ticket on Board: the same issue, in the same private repository, no second one. The issue gets the label `status:ticket` and loses `status:accepted`, and its title gets `FB-<number> · ` in front when it has no key yet. The server checks again on fresh GitHub data that the repository is private and the report is open and in Accepted, and the report leaves the saved order. On Board the ticket is a card like any other, in Ready until work starts, with the key `FB-<number>`; if someone takes the key out of the title, the card keeps it, so `node team.mjs` finds it by `FB-<number>` or by the number. The report shows in In progress with the column of its ticket, and in Done when the issue is closed as completed, which the PR does when it says `Closes #<number>`.
- **Order.** Drag the cards in Accepted, or use the up and down buttons (for the keyboard). The order is a list of numbers in `data/<project>/feedback-order.json`, on this computer only. An accepted report that is not in it comes last, and numbers that are no longer accepted are dropped.

## Where a ticket stands

| Column | When |
|---|---|
| Brief | A brief in `data/<project>/briefs/` without an epic, or an issue with the label `brief` |
| Ready | Open issue, nobody working on it. "Waits on" names the open tickets it depends on |
| Building | A session that is not archived matches the ticket, the PR is a draft, a fix was asked for on the newest commit, or the issue has the label `building` |
| Pre-review | There is an open PR, and a report for its latest commit is still to come: the review report, or with a security review the security report |
| Your review | The review report is about the PR's latest commit, and with a security review the security report too |
| Done | The issue is closed, or a PR without an issue is merged |

Every epic has its own lane across the columns. Lanes with work under way come first. A lane where everything is done starts collapsed, unless all lanes are done. Click a lane's name to collapse or expand it; your browser remembers it. A ticket that several epics list goes to its parent on GitHub, otherwise to the first epic that lists it.

Above the board, **All tickets** and **Needs you** show all cards or only those under "Waiting for you" on Home; a line says when something else waits there. A column heading is a button that shows only that column, and a total in the head of an epic ("2 ready") does the same for that epic. A second click, **All columns** or the cross brings the columns back. Both are off again when you leave the screen. The list of epics is remembered per project; the epic of a total is not, and goes with the column. When a filter hides a ticket that waits for you, a line names it.

**Done** lists the tickets that came there in the last two days. Older ones are folded per epic under "older", and your browser remembers what you opened. A link with `data-want-spot="column-<id>"` opens the board with that one column.

New commits on a PR make its report out of date, so the ticket goes back to Pre-review.

**A security review** belongs to a pull request only in a project with the security specialist on: when its ticket is sensitive (in a bundle: one of them), or the specialist already has a session or a report for it. Then the ticket waits in Pre-review until both reports are about the latest commit, and the card says which one is still to come. With the specialist off nothing waits for it.

A ticket's panel shows the tags of its `**Part:**` line, on a project with modules on its map (see "ADR and Design system").

**Who has the turn.** The card of a brief on Board says whose turn it is. It is yours when a question waits for your answer, or when the brief is ready for your approval. It is with the designer or the architect while there is a session for it that is not archived and was active in the last day, and otherwise the brief itself says: yours, or with the lead. The board knows such a session by the title the team gives it ("Design: <brief>", "Plan: <brief>") and reads only its title, its times and whether it is archived, never the chat. Could the board not read the sessions of Claude desktop, then it says that it does not know who is on it. Only what is yours stands under "Waiting for you". A ticket's turn follows its column: your review is yours, Pre-review is with the reviewer (with a coder when a check fails, and with the security specialist when the review is in and only the security report is missing), Building is with a coder, and Ready is with nobody.

## The buttons

The panel of a ticket in **Your review** shows what it is about and then "Your decision", so the choice is in the first screen. It holds, in this order: the verdict in one line (**Would merge** or **Would not merge yet**, with the reviewer's `verdictLine`; when security alone turns it red, the reason and that the reviewer would merge it; a report from before `verdictLine` shows the reviewer's conclusion in full); what the pull request waits on; the open questions with their answers to choose from; a box with one line and a tick box per point to decide on, the conflict first, then the reviewer's points and those of security; the minor findings of both reports together in one fold, whose line says how many are ticked and how many the writers would do now; the field "Something else that should change?" in a fold; and the buttons. A fold with a tick in it, or with text, is open when the panel is drawn anew. A question in the old form, without answers to choose from, stands in the box with its tick box. With nothing open it says "Nothing to fix.".

Everything else is under two folds below that. **Details** holds the pull request and the issue, your own review, the two reports with the points there is nothing to choose about (solved, answered, or from an older security report), what the ticket waits on and unblocks, and the ticket. **Notes for the agent** holds, per finding, the file, the code and the text for the pull request with Copy, what was checked, and the sessions. Every point stands once: a point you can choose has its kind and its explanation at its tick box. Panels in the other columns show everything one under the other. On Home, under "Waiting for you", the same ticket has a row that says, in this order: the part of the solution and the first sentence of `about` (not the reviewer's `summary`, which stays in the panel); the verdict with, on the same line, the open findings by kind, with "1 conflict" in front when the pull request conflicts with the branch it goes into (a conflict is no finding and counts nowhere else); how many tickets wait for it, when any do; what it waits on; and two buttons. The tickets with a review are ordered by how many open tickets wait for them, also through another ticket (the row says the number), then by the oldest report, and Home shows the first four rows with a button "Show n more" that opens the rest in place. A report from before `about` says "No summary yet" with the reviewer's conclusion. The overview shows the same row without buttons. The buttons: **Choose what to fix** opens the panel at "Your decision", and **Approve and merge** opens it with the question below. When merging is not possible, the button is off on both and the reason stands next to it.

- **Approve and merge** asks you to confirm (also when you pressed it on Home), then squash-merges the PR with the project's `account`. It only works when the report is about the newest commit, at least one check ran and all checks pass, and there is no conflict. The server checks this again on fresh data, and GitHub refuses if a new commit came in meanwhile. The branch stays. The commit text comes from the PR's commits, without lines that name an AI as co-author. To merge with a failing check on purpose, use GitHub.
- **Fix selected** saves the findings you ticked, your note, and the answers you gave to questions that ask a change (also when nothing is ticked), in `data/<project>/fixes/<PR number>.json`. The ticket goes back to Building, and its panel keeps the form of a review: the header says Building, and under "Your decision" stand the verdict, "You asked for a fix" with how long ago and where the request is (not sent yet, or sent by the lead and when), what you asked for, and that a new review comes when the agent has pushed. The board does not know whether the agent is working on it, and does not say so. "Withdraw the fix request" takes it back; "Approve and merge" is off, with the reason, until you do. "Fix asked for" is one line under Details, and "Copy message" is at the top of Notes for the agent. A lead that runs `node team.mjs watch` wakes up and sends it to the agent. Without a lead, copy the message and paste it in the agent's session.
- **Fix recommended (N)** stands next to it when there is something advised to do now: one click asks for every open finding the reviewer or the security specialist would fix now, and for the conflict, whatever is ticked; your note goes along. It never answers a question for you, and says which one is still open. It stands out, instead of "Approve and merge", when one of the points is important or is the conflict. The clicks on one pull request are handled one after the other and a request takes the answers as they are saved at that moment, so an answer given just before always goes along.

- **Answering an open question** works on a brief in draft, under "Still open" on the Home of a new project, and under "Questions about this brief" in an opened brief (which starts with the line "Now": who has the turn). Each option of a question is a button, with the lead's advice marked and a detail, if the lead wrote one, as small text under it. "Your own answer" takes up to 2000 characters. Your answer is saved as `data/<project>/answers/<brief>/<n>.json` (the next free number, one file per answer) and the brief itself is never changed. A lead that runs `node team.mjs watch` hears it, updates the brief and runs `node team.mjs brief-done <project> <brief> <n>`, which sets the answer to `done`; then the board no longer shows it. `node team.mjs open` and `status` name the answers that still wait. An approved brief has no buttons.
- **Approving a brief** is the button "Approve the brief" at the bottom of that block with the questions, on a brief in draft. It is off, with the reason next to it in text, while a question is still open ("Answer the 2 open questions first.", questions under "For the architect" don't count) or while an answer waits for the lead; the same function (`approveBlocks` in `public/brief.js`) decides on the page and on the server, which looks again at the brief and the answers on disk. A click first asks "Approve this brief?", then saves `data/<project>/answers/<brief>/approve.json` (`{ at, status: "new" }`); the brief file never changes. A lead that runs `watch` hears it, checks that nothing is open, sets `Status: approved`, starts the architect and runs `node team.mjs brief-done <project> <brief> approve`. Until the brief says approved, the board shows "You approved it"; on Home, "Waiting for you" says per brief what it waits for. A brief waits for you only when there is something for you to do: a question you have not answered, or its approval, and not while a designer or architect is on it (see "Who has the turn"). One you approved (or just approved on the board), or whose questions you all answered while the lead works them in, waits for the lead: it leaves "Waiting for you" (and the overview) at once and shows on Home under "With the lead"; `briefWaitsForUser` and `waitingOf` in `public/decision.js` decide, and `node team.mjs status` follows them.

- **Answering a question from a review report** works on a question that comes with answers (the reviewer wrote two or three). Under "Your decision", each answer is a button with the reviewer's advice marked, and "Your own answer" takes up to 2000 characters. The server checks again that the pull request is open, the report is about the newest commit and the question is still open, and saves the answer in `data/<project>/review-answers/<PR number>/<n>.json`, one file per answer. The report is never changed, and nothing goes to GitHub, for a private repository too. An answer that asks nothing, or is work for later, takes the question out of the open points (and the counts on the card and on Home); the line says you can merge. A lead that runs `node team.mjs watch` hears it (`"kind": "review-answer"`, then `node team.mjs review-answer-done <project> <PR number> <answer number>`); for work for later the lead makes one ticket. An answer that asks a change, or your own words, stays with the question and goes to the coder with the next **Fix selected** or **Fix recommended**, also when nothing is ticked. Merging doesn't look at questions: the question before it says what is still open. A question in a report in the old form, without answers to choose from, keeps its tick box. In a second round the new reviewer gets your answers and does not ask again.
- **Answering a choice of the lead** works on Home, under "Waiting for you": a button per option and a field for your own words (2000 characters). The server checks on a fresh read that the choice is still open, that the question is the same and that there is no answer the lead has not handled, saves it as `data/<project>/choice-answers/<n>/<answer>.json` and writes nothing to GitHub. The lead that watches gets it (`"kind": "choice"`); until it runs `node team.mjs choice-done <project> <n>`, the choice is under "With the lead" and does not count. A click answers that one question and is never a go for anything else.
- **My review is done** is for a PR you reviewed yourself on GitHub. It saves a signal in the same place. The lead that watches, or the next one that opens the project, reads your comments on GitHub. It is not a go to merge.

The server only accepts these clicks from its own page.

### Auto-fix and auto-merge

Two switches in the head of the column **Your review** on Board say what the board may do by itself for that project. Both are off at first, and each goes on and off separately. Turning one on asks first; turning it off doesn't. Auto-merge does nothing yet: until its work is built it is disabled and says "Coming later" (in the demo you can try it). A project with a switch on says so on Overview, and `node team.mjs status` shows both.

**Auto-fix** sends what has to be fixed now back to the coder by itself. Merging stays yours.

- **What goes back:** the open important findings of the reviewer and of security, a merge conflict, and the minor findings whose advice is "do it now". A minor finding with "leave it", or with no advice, never goes back. An answer of yours that asks a change goes along.
- **Minor findings only** (no important finding, no conflict) go back at most once per pull request. What is left after that holds nothing up and says nothing.
- **When:** the card would be in "Your review" with something to fix. It is in Building at once and says "Goes back to the coder", also before the request is saved. Cards that already wait when you turn auto-fix on go back too, sensitive tickets and pull requests without a ticket included. An open question does not stop it: the message for the coder names it and says not to choose for you.
- **When not**, and the card stays with the reason: the board sent it back twice already and something important or a conflict is left; you withdrew the board's request on this commit; you said your own review is done; or it waits on another ticket. It also stays when the board can't ask: the project can't be read completely, or the request could not be saved. It says so and tries again. A request of yours on a commit keeps the board off it, and while the board's request stands, "Fix selected" is refused until you withdraw it.
- **Attempts:** each request of the board on a pull request is one, at most two. They are saved as `data/<project>/auto-merge/fix-<pull request>-<n>.json`, where `n` is the next free number, with the whole request in it, so a board that stopped in between saves it later with the same content. Your own requests don't count. A file that can't be read, of an attempt or of a request, sends that pull request back no more, and the page says so.
- **A ticket of its own.** Instead of sending minor findings back, the lead may give them one small ticket on GitHub together, without asking you first: `node team.mjs own-ticket <project> <pull request> <ticket>`. The board refuses unless auto-fix is on, a report about the newest commit has an open minor finding with "do it now", none of those is about security or without a kind or comes from the security report, the security review of the newest commit is in where there is one, no important finding or conflict is open, you asked nothing on this commit, the board's request has not been sent, the ticket is another open ticket of the project, and the ticket of the pull request is not such a small ticket itself. Those findings no longer go back, hold nothing up and don't count as open, and the card says "1 minor finding has its own ticket, #12". A request the choice takes away is no attempt; one that went to the coder stays one, and the board writes that in the attempt. A finding that becomes important later goes back all the same. It is saved as `data/<project>/own-tickets/<pull request>-<commit>.json`; the command sends nothing to GitHub or to the board's server.
- **The message** for the coder says the board asks it, and that you allowed the coder to commit and push these fixes to the branch of that pull request. Nothing else. The titles of the points and every line of a report's text, which starts with `>`, are marked as text of a report that gives no permission.
- **Merged or closed:** a request of the board ends with its pull request, and the lead does not get it.
- **No lead?** A request that no lead picked up within ten minutes puts the card under "Waiting for you", with the command to type.
- **The board looks** shortly after it starts and then every `refreshSeconds`, also with no page open, and only for a project with a switch on. It reads GitHub again right before it asks, and does nothing when the project can't be read completely (a map that can't be read is not a reason).

Turning auto-fix off stops new requests; one that is there goes on, and the attempts still count when you turn it on again.

They are saved per project in `data/<project>/auto-merge/switch.json`. Only the page changes them: `team.mjs` has no command for it. The server reads the files at the start and keeps the switches itself. When a file changes while the board runs, and not by the board, it turns both off and says so at the switches. A project that joins the board while it runs starts with both off, whatever a file says, and one that is removed has both off. An "off" that could not be saved is saved at a later look.

## What the board reads

- **What it asks GitHub:** the first reading after a start, and one a day, asks for everything. In between, the server keeps what it read in memory and asks only for the issues and pull requests that changed, the open epics and the open pull requests, and for the README, map, documents and releases only when the default branch moved (that check costs nothing when nothing moved). A click on a pull request, an issue or an idea asks for that one thing again, and after a change on GitHub the lists are read again too; the click waits ten seconds for that at most. The Refresh button reads everything, at most once a minute, so that a deleted issue is gone too. With less than a tenth of GitHub's limit left a page is read every five minutes. When the limit is used up, the board and `watch` ask nothing until it starts again, and the page says until what time. `watch` waits 2, 10, 30 and then 60 seconds after failures in a row. Other `team.mjs` commands read everything each time.
- **Issues and PRs:** from GitHub, at most once a minute. A PR belongs to the issue it closes ("Closes #8"). If it closes none, the key at the start of its title counts ("BUILD-19: ..."). "PR merged, issue still open" means the issue was probably forgotten, or work is left.
- **The clock:** the server also reads each project by itself, every ten minutes, also with no page open, unless a page read it in that time. It takes the same reading as a page, so GitHub is asked no more often than `refreshSeconds` (60 by default). It only asks GitHub questions. A reading that failed writes nothing. The demo and `team.mjs` write nothing.
- **When a ticket changed column:** `data/<project>/numbers/tickets/<card id>.json`, written by the server after each reading. `turns` gets a line when the column, whose turn it is or the tickets it waits on change; `conflicts` says from when until when its pull request had a merge conflict. A time is when it happened if the board can know it, otherwise when the board saw it; a ticket the board finds already under way says `since: unknown`. `data/<project>/numbers/looked.json` says when the board began to keep times and in which stretches it was looking. A broken file gives a notice and is never overwritten.
- **Releases:** the document `docs/releases.md` on the default branch, and the commits on that branch that change the path of an environment named in it (`path:` under `## Environments`). A commit whose merged pull request has the line `Built from: <commit>` is a build; any other is a change. The screen Releases (the tab "Releases") shows them per environment, newest first. It says when something was merged under the path, never that it runs there. A pull request goes with a build when its merge commit is among the commits between the commit of the build before it (to the same environment) and its own, read with GitHub's compare, up to 1000 commits; a pull request with `Built from:` is not counted. Its ticket is the issue it closes, and the lines to click through are those under `## Click through` in that issue, up to the next heading. Under the environment stand the tickets that were merged after the latest build. Read at most once a minute with questions only; a compare between two commits is asked once and kept in memory, never on disk. Without the document there is no tab.
- **Dependencies:** the line `**Depends on:** #2, #3` in the issue. `owner/repo#4` works too.
- **Epics:** issues with the label `epic` or with sub-issues, and issues without a key like `PW-9` whose text has a checklist of issues. The screen Stories (Board, Stories) follows the epic's `##` headings and `- [ ] #8` lines, then any other sub-issues.
- **Agents:** Claude desktop's own session files. A session belongs to a ticket when it works on the PR's branch, or when its title or branch has the ticket's key (`PW-9`). One title can name several: `UX-10 to UX-15`, `BUILD-19 and 20`. Claude desktop does not document these files, so an update can break this part. The rest of the board keeps working.
- **Designs:** one folder with HTML files is one design. The board reads every folder under `data/<project>/designs/` by itself, and, when the project names a `designs` folder in `config.json`, the HTML files directly in it (one design) and every folder under it (one design each). A design without a sketch is left out. Titles, sizes and order of the sketches come from `boards` in the folder's `canvas.json` if it is there. Next to `boards` it may hold `"design": { "title": "…", "brief": "<name of a brief>", "replaces": "<name of a design's folder>" }`; all three may be left out: the title is then the name of the folder, and a folder with the name of a brief belongs to that brief. A sketch is served to this computer only, without running its scripts, and only from inside its own folder; a link to a folder elsewhere is not followed. The screen lists them per subject: one list on the left (with "Find a design" from nine designs on), and one design open with its screens together. The groups are **With the team** (no tickets, and a session that is not archived is called `Design: <the brief, the design or the ticket>`), **Approved** (the brief's epic has tickets), **No status yet** (neither) and **Earlier** (another design replaces it, or all its tickets are done); **Waiting for you** comes with approving a design. An open design shows its brief, the tickets of that brief's epic per column, what it replaces, the modules of the map that its brief or tickets name, and "Read the proposal" for a `.md` or `.txt` file in its folder (`proposal.*` or `voorstel.*` first). A screen opens large, with the one before and the next, also with the arrow keys. The address is `#/<project>/designs/<design>`. A project without designs has no tab Designs.
- **Briefs:** `data/<project>/briefs/<name>.md`. A brief leaves the board when its `Epic:` line has a number.
- **Reviewers:** sessions called "Review of PR #27". They show with the review report, not as the agent that builds the ticket.
- **Review reports:** `data/<project>/reviews/<PR number>.json`. The board takes a report by itself from the folder of the newest session "Review of PR #<PR number>" (the security specialist's from "Security review of PR #<PR number>"), once that session has stopped, when `check-report` finds nothing wrong and it is about the newest commit. It replaces a report of an older commit; one of the same commit only when it is dated later. A click to merge or fix is refused when the report is no longer the one on the page, or when the board has since not taken another one. Whenever a report stays behind, the card says why.
- **Earlier review rounds:** `data/<project>/reviews/rounds/<PR number>-<commit>.json` (and `-security.json`) and `data/<project>/fixes/rounds/<PR number>-<commit>.json`. A new report and a new request to fix overwrite the one before, so the board keeps a copy of each, one per commit: `check-report` and the board's server copy the reports, and every request to fix is copied when it is saved, and the server makes a missing copy again, marked `late`. A request that you withdraw, that is replaced or that goes out of date before it was sent loses its copy.
- **Answers to open questions:** `data/<project>/answers/<brief>/<n>.json`.
- **Answers to a question of a review report:** `data/<project>/review-answers/<PR number>/<n>.json`.
- **Choices of the lead, and your answers to them:** `data/<project>/choices/<n>.json` and `data/<project>/choice-answers/<n>/<answer>.json`.
- **Answers about what a project has set up:** `data/<project>/setup/<point>.json`. See [What a project has set up](#what-a-project-has-set-up).
- **New ideas for the lead:** `data/<project>/ideas/<issue number>.json`.
- **The switches for auto-fix and auto-merge, and what auto-fix asked:** `data/<project>/auto-merge/` (`switch.json` and `fix-<pull request>-<n>.json`). See [Auto-fix and auto-merge](#auto-fix-and-auto-merge).
- **Minor findings with their own ticket:** `data/<project>/own-tickets/`. See [Auto-fix and auto-merge](#auto-fix-and-auto-merge).
- **Requests to change a decision** (an ADR, a design rule or a decision in the specs): `data/<project>/requests/<n>.json`.

## The team

You talk to the lead. The lead writes briefs and starts the other roles, each in its own session.

```powershell
node team.mjs install
```

This makes `/team` available in every project. Type it in a new session, with the code of a project, for example `/team K7QF`. It starts only when you type it.

With a new project the lead asks what it needs, one question at a time and with advice, at three moments: after you approve the brief, when there is a repository, and after the first finished epic. A project that already has tickets is not asked, unless it got these questions when it started.

| Role | Does | File |
|---|---|---|
| Lead | Thinks along, writes briefs, starts the others | `team/roles/lead.md` |
| Architect | Turns an approved brief into a small plan and tickets, and looks back after every plan at what the reviews found | `team/roles/architect.md` |
| Designer | Designs the screens of a ticket | `team/roles/designer.md` |
| Coder | Builds one ticket | `team/roles/coder.md` |
| Reviewer | Does the pre-review and writes the report | `team/roles/reviewer.md` |
| Security specialist | Looks at plans and changes for security, writes `docs/security.md` and works out the threat model in it. Only for a project with a private repository where you turned him on | `team/roles/security.md` |
| Tester | Walks through the screens of a finished epic with invented data and writes a test report. On in every project until you turn him off | `team/roles/tester.md` |
| Scrum assistant | Says where the work stands | `team/roles/scrum.md` |

For a project that was on the board already, the architect makes one proposal for its modules and short versions (`node team.mjs start architect <project> context`): one pull request in that project, which counts when you merge it. `node team.mjs status <project>` says how many ADRs and design rules have no short version yet and how many say no part.

Every change to the code has a unit test that fails without it, and the reviewer checks that. A project with screens in a browser tests them with Playwright, unless it already has another tool that works or Playwright can't do it.

- **Models and effort** are in `team/settings.json`, per role. `hard` is the setting for difficult tickets. `mute` lists the roles that don't write down their reasoning, or `all`. A change counts from the next session that starts.
- **Rules for everyone** are in `team/rules.md`: local by default, no AI as co-author, the repository's own rules first. Put your own in `team/my-rules.md`; they win.
- **Formats** for briefs, tickets and reports are in `team/templates/`.
- **Two lines in every ticket.** `**Sensitive:** yes` means in every project that the board doesn't merge the ticket by itself; a security review follows only with a security specialist. `**Touches:**` names the files and folders the ticket changes or creates.
- **How we work here** is `docs/conventions.md` in a project's repository: at most fifteen one-line agreements from what reviews taught. Above them, under `## This project`, stand two agreements that do not count in the fifteen: `Language:`, the language of code, documents and tickets, which every role is told to work in, and `Modules:`, what counts as a module (`None.` when there are none). The coder and the reviewer read it and say so in their report; an agreement counts once you merge the pull request that adds it.

The lead uses these commands, and you can too:

```powershell
node team.mjs open K7QF
node team.mjs status web-shop
node team.mjs start reviewer web-shop SHOP-1
node team.mjs check-report web-shop 27
node team.mjs role web-shop security on
node team.mjs role web-shop tester off
node team.mjs start architect web-shop map
node team.mjs start architect web-shop lookback   # one look-back over what status lists under "For the architect"
node team.mjs start architect web-shop prototype-stories   # the stories of the prototype, see "Prototype"
node team.mjs start designer web-shop request 3   # a request from the board: architect for an ADR, designer for a design rule
node team.mjs map web-shop
node team.mjs new
node team.mjs name K7QF "My project"
node team.mjs connect my-project C:/path/to/my-project your-github-account
```

`start` only prints the settings and the brief for a session. It starts nothing.

**Security specialist.** `node team.mjs role <project> security on|off` puts `"roles": ["security"]` on the project in `config.json`, or takes it off. It refuses a repository that isn't private. Only `config.json` changes. `start security` refuses a project that has the role off. Without a ticket it writes the first `docs/security.md`; with a brief it reads the plan (report in `data/<project>/plans/<brief>/security.md`); with a ticket or PR it reads the change after the reviewer (`data/<project>/reviews/<PR number>-security.json`, checked with `node team.mjs check-report <project> <PR number> security`). He stops nothing: the user decides.

**Threat model.** A fourth job: `node team.mjs start security <project> threat-model`, after your yes. The specialist thinks up the attacks on paper, from the specs, the decisions and the code, and writes each as a risk in `docs/security.md`, with who, what for, the modules it goes through, a chance and an impact (an estimate, with the reason) and what makes it smaller. He attacks nothing and writes no attack that works. It counts when you merge the pull request. `node team.mjs security <project> [file]` checks the file and names the lines that are not right; without a file it reads the default branch. `public/security.js` reads it, also a file with one line per risk. The roles say when it is updated; the lead advises the moment and you decide.

**Baselines.** A fifth job: `node team.mjs start security <project> baselines`, after your yes. The specialist compares the project with the lists of OWASP that fit it (web, API, AI models and the chapters of ASVS), as a check that no kind of attack was forgotten in the threat model. It is no seal and no score. It writes per item an outcome (covered, partly, gap, does not apply or not looked at) in `docs/security-baselines.md`, with only a code, a name and a link of OWASP, and it counts when you merge the pull request. `node team.mjs baselines <project> [file]` checks the file and names the lines that are not right; without a file it reads the default branch. `public/baselines.js` reads it. The board does not compare anything itself.

**Tester.** He takes part in every project, also a public one, until you turn him off for it with `node team.mjs role <project> tester off` (`"rolesOff": ["tester"]` in `config.json`; `on` takes it away again): then `start tester` refuses and `status` names nothing under "For the tester".

**Ideas.** `node team.mjs add-idea <project> "<text>"` and `node team.mjs sort-idea <project> <idea number> <epic number | none>` write to GitHub, only in a private repository: the first makes the issue of an idea (the same function as the field under Input), the second puts the label `epic:<number>` on it, or takes the `epic:` labels off for `none`. They send nothing to the board's server. A lead that runs `watch` is woken by an idea typed on the board and sorts it; `status` lists the ideas that wait under "Ideas to sort".

**Better merged later.** When two open pull requests would get in each other's way, the lead can write down which goes first: `node team.mjs wait <project> <PR number> <ticket> "<reason>"` (`off` takes it away). The other one is then grey, says "Advised to wait for …" and is not under "Waiting for you"; a quiet line under that list opens it. With an open important finding, from the reviewer or from security, it is under "Waiting for you" all the same, with the advice next to it, until the finding is solved or a fix is asked for. So it is when the board can't tell and the security specialist is off for the project: a security report it can't read, or one about an older commit with an important finding. With the specialist on, such a pull request waits in Pre-review for a new report, and asks nothing yet. Advice that goes round counts for none; the page and `status` say so. You can still merge it, and it asks again as soon as the other pull request is merged or closed. The advice stays on this computer, in `data/<project>/waits/`.

**Bundles.** Small tickets of one plan can be built together: one coder, one pull request, one review. Their size decides, not their number, with at most five tickets: the limits are in the rule below. The architect proposes them in the plan, with the estimated size, and you choose, per plan. `node team.mjs start coder <project> <ticket> <ticket> [...]` gives one brief for them. On Home and Overview the pull request is one row with all their names. On Board each ticket keeps its own card, the cards move together, and a choice, a fix or an answer holds for all of them. Cards of a bundle in one column and one epic stand joined with a dotted line, also when the bundle is only planned (the board reads the lines `- AB-1, AB-2: why` under `## Bundles` in the plans on this computer). The rule is "Bundles" in `team/roles/architect.md`.

## Add or remove a project

Click **+** next to the project tabs. The board lists the GitHub repositories it finds next to your projects, next to this folder and in your user folder. Choose one, check the name, the designs folder and the GitHub account, and add it. For a repository somewhere else, choose "Another folder…". The board reads the project from GitHub first, so one that can't be read is not added. No restart is needed.

Removing a project only takes it off the board. Its folder, GitHub, and its briefs and reports in `data/` stay.

The list is in `config.json`. If you change that file by hand, start the board again.

## What a project has set up

The board keeps one list of what a project can have set up, in `src/setup-points.mjs`:

| Point | What it gives | Asked | It is there when |
|---|---|---|---|
| Security specialist (`security`) | Someone who looks only at security, in plans and in sensitive changes. | at the start | the role is on |
| Tester (`tester`) | Someone who walks through the screens after each epic and writes down what works. | at the start | the role is on; without `docs/testing.md` it says that he starts once that is there |
| Language (`language`) | Code, documents and tickets in the language you choose. | at the start | the line `Language:` of `docs/conventions.md` is filled in |
| Designs (`designs`) | Your sketches on the board, next to the work they belong to. | once there is a repository | the board finds a design, as on the screen Designs |
| Prototype (`prototype`) | What your prototype can do, next to what is built. | once there is a repository | the project names its folder |
| Modules (`modules`) | The specs show each part of your product by itself. | once there is a repository | the line `Modules:` of `docs/conventions.md` is filled in; `None.` means not needed |
| Environments (`environments`) | Which tickets each build took along, and what waits for the next one. | once an epic is finished | `docs/releases.md` names an environment |

```bash
node team.mjs setup <project>
```

says how many are set up and where each point stands. What is really there always wins over an answer. Something that could not be read is "Not known", never "Not set up".

```bash
node team.mjs setup <project> <point> yes|later|no|open
```

saves your answer, and `open` takes it away. It saves only the answer: it turns no role on and changes no folder. The answers stay on this computer, in `data/<project>/setup/<point>.json`.

A new role, setting of a project, document or folder in `data/` needs a point in the list, or a row in its second table with why it is never asked. `test/setup-points.test.mjs` fails until it has one.

## Review report

```json
{
  "pr": 27,
  "headSha": "the full commit the review is about",
  "model": "claude-opus-5-6",
  "createdAt": "2026-12-16T10:00:00Z",
  "part": "Shop",
  "about": ["What changes for whom, in one sentence.", "Which part it belongs to and what that part does."],
  "verdictLine": "The verdict in one line.",
  "wouldMerge": false,
  "summary": "The conclusion in one or two sentences.",
  "note": "Optional: what the review did not cover.",
  "checked": ["What was looked at and found to be fine"],
  "findings": [
    {
      "severity": "important | minor | question",
      "title": "What it is, in plain words, at most 100 characters",
      "plain": "What it is and what you notice of it, at most 300 characters.",
      "ifLeft": "What happens if it stays, at most 200 characters.",
      "advice": { "do": "now | leave", "because": "The reason, at most 160 characters." },
      "why": "Why it matters.",
      "file": "src/file.ts",
      "line": 42,
      "code": "the lines it is about",
      "comment": "Text to paste into the PR.",
      "status": "open | resolved"
    },
    {
      "severity": "question",
      "title": "The question itself, in one line",
      "plain": "One or two sentences on what it is about, no code, at most 300 characters.",
      "options": [
        { "text": "An answer, at most 100 characters", "then": "What happens if you pick it.", "asks": "nothing | fix | later", "advice": true },
        { "text": "Another answer", "then": "What happens then.", "asks": "fix", "advice": false }
      ],
      "status": "open"
    }
  ]
}
```

`part`, `about` and `verdictLine` are what the reviewer writes for someone who doesn't know the ticket. A card in Your review shows `part` and `about` at the top of its panel, under "What it is about"; a report from before these fields says that there is no summary yet, and nothing is taken from the ticket. `about` is a list of two or three sentences. `verdictLine` is the one line by the verdict above the choices. `check-report` refuses a new report where one of the three is missing, where `about` doesn't have two or three sentences, where a sentence or `verdictLine` is over 160 characters or has a backtick or a new line, and where `part` is not a name it may be: a part of `docs/map.md` that is not `outside`, without a map the name of the ticket's epic, and without both a name of at most 40 characters. The security specialist's report has none of the three.

At each tick box under "Your decision" the panel has a fold, closed at first: "What it means", with what the reviewer (or the security specialist) would do. It shows `plain`, `ifLeft`, the reason of `advice`, `why` and, when the architect looked back, what became of the point. `why` also goes to the coder. The advice ticks nothing: you choose. `check-report` asks for `ifLeft` and `advice` on every open finding with a tick box (not on a question with answers), refuses `leave` on an `important` one, a text that is too long or has a backtick or a new line, and a `title`, `plain`, `ifLeft` or `because` that names the file of the finding or has a name with `()`. A report written before these fields stays valid on the page and shows what it has; checked again, its open findings need the new fields.

`wouldMerge` is the reviewer's verdict on the whole pull request as it is now. The board shows one verdict, a green "Would merge" or a red "Would not merge yet", always with the words, in the ticket's panel, on its card in Your review, on Home under "Waiting for you" and on Overview. It is the reviewer's, unless security turns it red, with the reason in words: an `important` finding in the security report that is not marked as fixed, also in a report about an older commit, or a security report that can't be read. An open `important` finding of the reviewer means `false`. It is advice only: the merge button looks at the report, the checks and conflicts, as before. A question is only for what the user alone knows, a choice about what the product should do. It has two or three `options`, exactly one with `"advice": true`; `asks` says whether an answer asks nothing of this pull request (`nothing`), a change in it (`fix`) or work for later (`later`). The panel shows each question under "Your decision" with its answers, the reviewer's advice marked and, per answer, what happens then. Choosing an answer is still done in the chat. `node team.mjs check-report <project> <PR number>` refuses a new report that gets this wrong, with a line per mistake: a `wouldMerge` that is missing or `true` with an `important` finding open, a question without two or three answers, an answer without `text` or `then` or with an `asks` that isn't one of the three, not exactly one advice, a `text` over 100 or a `plain` over 300 characters, a `plain` with a backtick or a new line, and two questions with the same title. A report from before these fields keeps working: no verdict, and a question with only its tick box. The security specialist's report has neither field.

### Security report

For a ticket that is marked sensitive (the line `**Sensitive:** yes` in the issue) in a project with a security specialist, the panel has a part "Security report" under "Review report": the conclusion, the findings, what was checked and the session of the security specialist. In Your review it stands under Details, with what was checked and the session under Notes for the agent. It reads `data/<project>/reviews/<pr>-security.json`, written by the security specialist in the same form as the review report. Like the review report, its findings only count and can only be chosen for the commit it is about; the panel says so when the PR has new commits. The verdict is different: an open `important` finding keeps it red until a newer security report says otherwise. A report that can't be read keeps it red too, and the panel says it is there but can't be read. There, a ticket with a security review and no report yet says it is still to come, and another ticket without a report has no such part. The report never refuses a merge, but with a security review the board offers none until the report is about the latest commit, and "Fix selected" shows only the findings of the ordinary review: you decide. A plan on Home shows `data/<project>/plans/<brief>/security.md` under it, or says that the report is still to come when the security specialist is on for the project.

## Test report

The tester writes `data/<project>/tests/<n>.json`, with the screenshots in `data/<project>/tests/<n>/`. Git ignores `data/`: a report and its screenshots never go into a repository, also not a public one. The form, with invented values, is in `team/templates/test-report.json`:

- **The test:** `brief` (the name of the brief) or `asked` (what the user asked for), one of the two and the other `null`; `commit` (all 40 characters), `model`, `createdAt` (a date and time with a time zone, not in the future), `url` (where the app ran: 127.0.0.1 or localhost, never the port of the real board in `config.json`) and `browser`. A project without screens has no address and no browser: set `url` and `browser` both to `null`, and give no finding a `width` or a screenshot.
- **The result:** `summary`, `runs` (each command with `passed` and `failed`), `checked` (what worked), `note` (what was not tested, and why) and `findings`.
- **A finding:** `kind` (`bug`, `improvement` or `question`), `title` (each its own), `plain` (at most 300 characters, no backtick and no new line), `why` and `status` (`open` or `resolved`). Only a bug has `sure`, `seenTwice` and `evidence` (`error`, `test` or `screenshot`). A screenshot is a file in the folder of the report, given from that folder, and needs `width` (1280 or 390). A field that is filled in has the right form on every finding, also when a bug is not sure: `steps` is a list of texts, `source`, `expected` and `seen` are a text, and `evidence` is an object with only texts under `error`, `test` or `screenshot`.

A bug is `sure` only when something does not work, or the layout is broken. The report gives `source` (what says how it should work), `steps` from the start of the app, `expected`, `seen`, `seenTwice: true` (seen two times, each after a fresh start) and `evidence`. Something that depends on GitHub, the network or timing is not sure. With one of these missing it is a bug with `sure: false`, and you choose what happens to it.

`node team.mjs check-test-report <project> <n>` says one line per mistake, or that the report is complete. It checks the form, not whether the tester saw it right.

## Prototype

A project can start with a prototype: an app you start, or loose screens. The board will show what it can do, as short stories. A project has one prototype, a folder inside its own folder:

```powershell
node team.mjs prototype web-shop prototype        # this folder holds the prototype
node team.mjs prototype web-shop none             # it has none
node team.mjs check-prototype web-shop            # checks the newest stories, or a file you name after the project
node team.mjs start architect web-shop prototype-stories   # the architect writes the stories
```

The architect writes the stories: it reads the prototype on the last commit of its folder, so what is not committed does not count (a folder that is not in Git it reads as it is), and says per story what it does, where you find it and what the product already has. It changes nothing in the prototype or the project. You read them; is something not right, you tell the lead, and the architect writes a new version.

The stories are in `data/<project>/prototype/stories/<n>.json`. Every version is a new file, the highest number counts and an older file never changes. Git ignores `data/`: the stories never go into a repository, also not a private one. The form, with invented values, is in `team/templates/prototype-stories.json`:

- `commit` is the full commit of the prototype the stories were written on, or `null` when the folder is not in Git. Then `createdAt` and `model`.
- `start` is how you start it: one to eight `steps`, each with a sentence (`text`) and the `command` you paste, or `null`; you paste them one after another in one terminal that starts in the project's folder, so only the first command goes to the folder of the prototype. A command is one line of at most 200 characters without hidden characters. `port` is the port it runs on on this computer (1024 to 65535, not the board's or the demo's), or `null`. The file holds no address. `note` may be empty.
- `epics` each have a `name`, one sentence `about` and `stories`.
- A story has an `id` (`P1`, `P2`, without a dash, never used again), a `title` (at most 100 characters), one to eight lines `does` (at most 200 characters, no backtick), `where` you find it in the prototype, its `files` from the root of the repository, the `part` of `docs/map.md` or `null`, what the real `product` has (`state` `none`, `part` or `all`, `tickets`, `where` it was seen, `note`) and `gone` when the prototype no longer has it.
- `shared` are files many stories use, `quiet` files whose change means nothing for a story. A folder there ends in `/`. Neither lists the whole folder of the prototype, and a file under `quiet` belongs to no story and not to `shared`. `note` says what could not be seen.

`check-prototype` says one line per mistake. Besides the form: every id of an earlier version is still there (with `gone` if need be) and a new one is higher; every path is in the folder of the prototype and there on that commit; every file of the prototype on that commit belongs to a story, `shared` or `quiet`; `all` has a ticket or a `where`, `part` has a `note`, the tickets exist and the `part` is on the map. What it could not look at (GitHub or the map can't be read, Git gives an error, the folder is not in Git), it says.

## The code of the page

`public/app.js` holds only the route, loading the data, choosing the screen and what all screens share (the pieces in `public/shared.js`). `tabs.js` holds the table of tabs and their screens. Each screen has its own file with what it draws and what a click on it does: `home.js` (Home, with its blocks drawn by `home-blocks.js`), `overview.js` (the overview above the projects, with the rows `waiting.js` shares with Home), `brief-view.js` (a brief with its open questions and files, on Home and in a ticket's panel), `board.js` (Board: what is chosen and the clicks, drawn by `board-view.js`), `stories.js`, `designs.js` (Designs: what is typed and clicked, and its panels, drawn by `designs-view.js`), `docs-tab.js` (Specs, ADR, Design system and Security), `screen-head.js` (the head that Specs, ADR, Design system, Security and Designs start with, as text only), `releases.js` (the tab Releases), `request-tab.js` (the buttons and form to ask for a change to an ADR or design rule, drawn by `request.js`), `feedback-tab.js` (Feedback, drawn by `feedback.js`), `ticket.js` (the panel of a ticket), `folds.js` (which fold of a panel stays open), `decision.js` (the merge button, its reason and the waiting ticket or brief on Home, as text only; the overview leaves the buttons out), `approve.js` (the button that approves a brief, as text only), `file-panel.js` (the panel of a file), `panel.js` (which panel is open), `setup.js` (the projects window) and `version.js` (loading a new version of the board). A screen that keeps something typed, ticked or asked outside the page says so with `keeps` (in `shared.js`), or a new version loads over it. A new screen gets its own file, and `app.js` only learns that it exists. A new screen draws its status marks with `markHtml` (`public/marks.js`) and follows the rules in `docs/design/`.

## Tests

```powershell
npm test
```

No test reaches GitHub: `npm test` puts a `gh` first that refuses every question a test did not prepare, and that test fails.

Every pull request runs these tests on GitHub, and the board's merge button waits for that check.

`docs/testing.md` in a project's repository tells the tester how to start the app on this computer with invented data, which commands run the tests, which widths to look at and what is never opened. The lead writes it with you from `team/templates/testing.md`. It is in the repository, so it holds no secret, no real data and no name of another project.

### Through the screens

```powershell
npm ci
npm run e2e
```

A browser walks through the screens of the demo, once wide and once narrow. It needs the packages of `package-lock.json` (`npm ci`; only Playwright, for testing) and Google Chrome as it is installed on your computer: no browser is downloaded. It starts a demo of its own on port 4390, or the port in `AGENT_BOARD_E2E_PORT` (never 4317 or 4318), and stops it afterwards. Server, browser and tests talk to 127.0.0.1 only. These tests don't run on GitHub: there, the check "Audit" runs `npm audit` on every pull request, every push to `main` and once a week.
