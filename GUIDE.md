# Step-by-step guide

You have a team of AI agents and a board that shows what they do. You decide, they do the work. This guide takes you from an empty laptop to a finished ticket.

Follow it from top to bottom the first time. Every grey box is something you paste.

## The idea in one minute

You talk to one agent: the **lead**. The lead helps you think and starts the others.

| Who | What they do for you |
|---|---|
| Lead | Talks with you, writes the brief, starts the others |
| Architect | Makes a short plan and cuts it into tickets |
| Designer | Draws the screens |
| Coder | Builds one ticket |
| Reviewer | Checks the work before you look at it |
| Security specialist | Looks only at security, when you turn it on for a project; gives findings, never stops your click |
| Tester | Tries the screens on this computer with invented data and reports what it finds (`team/roles/tester.md`) |
| Scrum assistant | Tells you where things stand |

Five words you will see a lot:

- **Repository:** the project's folder on GitHub, with its whole history.
- **Brief:** one page that says what you want, and what you don't want.
- **Ticket:** one small piece of work. On GitHub it is called an issue.
- **Epic:** a group of tickets that belong together.
- **Pull request, or PR:** finished work that waits for your yes. **Merging** is saying yes.

## Set up your laptop (only once)

**The easy way:** let Claude do it. Open Claude desktop, go to the Code tab, start a new session in the folder where you keep your projects, and paste this:

```text
Set up the agent board on this computer for me. It is here: https://github.com/ernout-worth/agent-board
Read SETUP.md in that repository and do the steps with me, one at a time. Ask me before you install something or write outside the board's folder, and let me sign in myself. I'm not technical, so keep it simple.
```

**Or do it yourself**, with the steps below.

Already see the board in your browser? Then this part is done. Go to "Start the board".

**1. Install three programs.** Open PowerShell: press the Windows key, type `powershell`, press Enter. Paste these lines one by one, and press Enter after each.

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
winget install Git.Git
```

```powershell
winget install GitHub.cli
```

You also need the Claude desktop app. Close PowerShell afterwards and open it again, or it won't find the new programs.

**2. Sign in to GitHub.** Paste this and follow the questions. Choose GitHub.com, HTTPS, and signing in with the browser.

```powershell
gh auth login
```

Do you have a work account and a private one? Run it once for each. Check it with this; you should see every account:

```powershell
gh auth status
```

**3. Get the board.** Open the folder where you keep your projects in File Explorer. Right-click an empty spot and choose "Open in Terminal". Then paste:

```powershell
git clone https://github.com/ernout-worth/agent-board.git
```

**4. Give the agents their lead.** Go to the new `agent-board` folder in File Explorer. Right-click an empty spot and choose "Open in Terminal". Then paste:

```powershell
node team.mjs install
```

You should see "Installed". From now on you can type `/team` in Claude desktop.

**5. Your own rules (optional).** Must the agents always or never do something, or use a certain account? Write it in a file `my-rules.md` in the folder `team`. It stays on your computer.

## Start the board

1. Open the `agent-board` folder in File Explorer.
2. Double-click `start-board.cmd`.
3. A black window opens, and the board appears in your browser.

Leave the black window open: it is the board. Closing it stops the board. Nothing is lost, you just start it again.

After an update of the board you don't have to reload the page: it does that itself once the board is restarted. If you were typing or ticking something, a line at the top says "The board has a new version" with the button "Load it". A line that asks for a restart means the board was updated but not restarted yet: ask the lead.

## Talk to the lead

1. Open Claude desktop and go to the Code tab.
2. Start a new session and choose the `agent-board` folder.
3. Choose the model **Sonnet 5.5** with effort **medium**. It is quick and cheap to talk to.
4. Open the project on the board and copy the line from **Home**. It is `/team` with the code of the project, for example:

```text
/team K7QF
```

5. Paste it. The lead looks up where you left off and goes on from there. Is the project new? Then it starts at the beginning.

After that you just talk. You don't need `/team` again in the same session. Want something specific? Type it behind the code: `/team K7QF I have an idea`.

**Away while the team builds?** When nothing can go on until you answer or merge, the lead sends one message to your phone with the question and its choices: once for each thing, never for progress, and not while the project is on pause or you are talking with the lead. The chat explains the rest, so you can answer there without the board; only a merge stays your own click, on GitHub. It reaches your phone only with Remote Control on for the lead's session, which the lead turns on only when you say so; without it the question waits in the chat and on the board.

## Start a new project from nothing

You need an idea, nothing more. No repository, no plan.

**1. Describe it.** On the board, click **+** next to the projects, then **Start a new project** and **Start project**. You get a line with a code. Paste it in Claude desktop and tell the lead what you want. You don't need a name yet: the lead helps you with that.

You can also fill in something first. Write in your own words what it should be. Messy is fine.

Did you already write something, such as a plan, an idea or a rough sketch in words? Choose that `.txt` or `.md` file under "Already wrote something?". It becomes the start of your brief. This is optional.

Is there something that must always be true, whatever else changes? Put it under "What is non-negotiable?". For example: "Works without an account" or "No personal data leaves the Netherlands". Every agent gets that list, and only you can change it.

**2. Work out the brief.** The project opens on Home, which shows the five stages, what to do now, and the line to copy. Paste it in a new session, as in "Talk to the lead". The lead asks you a few questions and writes one page.

Keep Home open next to Claude. It follows along: a few seconds after you decide something it is there, marked "New" for a moment. Every part has its own place:

| Tile | What it says |
|---|---|
| **Why** (blue) | What it is for, and for whom |
| **Done when** (green) | How you will see that it works |
| **What it is** and **What it is not** | The edges of the project |
| **Still open** (yellow) | What you still have to choose, with the lead's advice apart from it. A question can come with options; the lead's advice is marked. Click an option, or type your own answer and click Send. The lead puts it in the brief; the board never changes the brief itself. In a brief that is approved you can't answer here. At the bottom is **Approve the brief**: it is off, with the reason next to it, until nothing is open and the lead has put all your answers in the brief |
| **Non-negotiable** (orange) | What must always be true |
| **Fixed choices** | What else is decided |

Below the tiles is **The story**: what it will be like, told as a short story. Read it to someone who knows nothing about it. Does it sound like what you want? Then the brief is probably right.

At the top you see which stage you are in, and the one thing to do now.

When its tickets are there, a brief leaves the column **Brief**: you follow the work in its epic, and **Brief** at the epic's name on Board, or in an opened ticket, opens it, also when everything is done (for an epic that is finished, choose **all epics** in the list at the top of Board first).

An opened brief starts with a line **Now**: who has the turn on it, and whether something about it or its tickets waits for you. There the questions stand under **Questions about this brief**, and the folded row of a brief or a plan on Home says the same in a few words.

Is something in the brief that you never decided? Tell the lead. It belongs under "Still open".

**Got a drawing or a document? (optional)** Drop it in the chat with the lead, who saves it with the project. Or click **Add a file** under "Diagrams and notes" on Home. Click its name there to look at it. Click in a drawing to zoom in.

| File | What it is for | On the board |
|---|---|---|
| `.bpmn` | A process, from Camunda Modeler | Drawn |
| `.dmn` | Decision rules, from Camunda Modeler | Shown as a table |
| `.mmd`, `.mermaid` | Mermaid, also for UML | Shown as text |
| `.puml`, `.plantuml` | UML in PlantUML | Shown as text |
| `.md`, `.txt` | Your own notes | Shown as text |

You can also ask the lead to make one: "Draw this as a process". It stays under "Still open" until you say it is right.

**3. Get a plan.** Say yes to the brief, by clicking **Approve the brief** under "Still open" (the button is off while something is open) or by telling the lead. The lead starts the architect. That can take a while. You get a plan of at most two pages. Read it on Home, under "Plan". **Context, Specs** shows the same in three views: the whole product as one drawing, what happens when and what goes in and out, with the choices as questions with an answer under them. Click a part to put it in the middle, with what goes in and what goes out. Too big? Say "make it smaller". That is always allowed.

**4. Make the repository.** The lead proposes a name and asks for your yes. After that your project is on GitHub, with a README that says what it is. From now on, Home shows that README.

**5. Put the tickets on GitHub.** After your yes, the tickets appear on the board.

**The lead asks what the project needs.** Who is in the team and in which language, once you approve the brief; with the security specialist on, also which baselines the project uses; what a module is, designs and a prototype, once there is a repository; and where it runs, after the first finished epic. One question at a time, with advice. Answer "later" and it comes back at the next moment; "not needed" is fine too. You may skip all of it. With a project that already has tickets and never got these questions, it only asks when you ask it to: type `/team K7QF set up`. The one exception are the baselines: with the security specialist on, the lead asks for them once, in every project.

That's the start. Home now shows what waits for you, how far each epic is, and under **With the team** who has the turn on what. Nothing there asks anything of you. What the project is, and its story, are under **Context, Specs**. Where each ticket is, you see on the Board. Near the foot of Home, a folded line such as **Set up: 4 of 6** shows what your project has set up and what you could still add. Nothing there waits for you. In a row you turn a role on or off, or say **Later** or **Not needed**, and **Put back** takes that answer away. Turning a role on starts nobody. For a folder or a document, copy the line for the lead. At the foot of Home, **How the work flows** unfolds into one picture of the cycle, with a link to each part and a mark where you decide.

## Add a project that already exists

1. Click **+** next to the projects.
2. Find it under "Found on this computer" and click **Add**.
3. Check the GitHub account: your work account for work, your private one for private projects.
4. Click **Add project**.

Is it not in the list? Choose **Another folder…** and paste the path. To get the path, right-click the folder in File Explorer and choose "Copy as path".

Is it only on GitHub and not on your laptop yet? Ask the lead to clone it first.

## Get a ticket built

1. Open the project's Home. Under "Good to start next" you see which tickets are free.
2. Tell the lead which one, for example:

```text
/team K7QF build SHOP-2
```

3. The lead asks one question: may the coder put the work on GitHub by itself? Say yes if you want a pull request. Say no if you want to see it on your laptop first.
4. The ticket moves to **Building**. The agent is listed under the lead's session in Claude desktop. Open it there, or click the ticket and choose **Open in Claude**. See "Watch an agent think".
5. When the pull request is there, the ticket moves to **Pre-review**. The reviewer, who started together with the coder and has prepared, begins right away; after a repair the same one looks again. The lead starts the security specialist too when the ticket is sensitive or adds a dependency. The card says whether the reviewer is at work, and within a minute after it is done the board takes over its report by itself and the ticket moves to **Your review**. In a project with the security specialist on, a sensitive ticket, and any ticket whose pull request the specialist is on already, moves only when both reports are about the newest commit; until then the card says which one is still to come. A project without the specialist never waits for this. If the board does not take a reviewer's report, the lead hears why after two minutes and asks for a correction, so it never lies there without anyone knowing.

For the architect, the reviewer and sometimes the designer, Claude asks you in the lead's session to allow a stronger model or more effort. Click **Allow**. Until then that agent only waits: it shows the lower setting and does nothing.

**Better merged later.** Sometimes a finished pull request has to wait: another one goes first, a ticket has to come first, or you have to build or roll something out. The lead then advises to merge it later. It is grey, says what it waits for, why and since when, and does not count as waiting for you; a line under "Waiting for you" opens it. You can still merge it. It asks for you again when the other pull request is merged or closed, or the ticket is done or closed. A step of yours it can't see: tell the lead when it is done, and the lead takes the advice away. With an important finding that is still open, or one the board can't tell is solved, it does ask for you right away; the advice stays next to it. In a project with the security specialist on, a security report that is older or can't be read needs a new one first: that ticket waits in **Pre-review** and does not ask for you yet.

**The order of merging.** What waits for you stands in the order in which it is best merged, on Home, in the column **Your review** and for auto-merge. First what holds up the most other work, then what has waited longest. The lead can also set an order, for example when two pull requests change the same thing: the card and the opened ticket then say **Best after** or **Best before** another one, and why. It is advice: you can merge any card. Auto-merge keeps to the order. This holds in every project, also where the lead set no order.

**Small tickets together.** The architect may propose to build small tickets of a plan in one go. Their size decides how many go together, with at most five tickets: a few very small ones can, two big ones can't. The lead says which ones when it asks whether the tickets may be placed; say you want them one by one if you prefer. Bundled tickets show as one row on Home. On Board their cards stand together, joined with a dotted line, also when the bundle is only planned. When you merge it, all of them go in.

## Watch an agent think

Every agent, from coder to architect, has its own session under the lead's session in the list on the left. Open it to read along.

Do you want to see its thinking too? Open the menu in the title bar of that session and choose **Transcript view**, then the view with thinking. The lead tries to set this for an agent it starts, but that only works while that session is open on your screen. You can choose a default for new sessions in the app's Settings.

## Decide

Is one epic more important than the others right now? Click **Give priority** at it, on **Home** under **How far each epic is** or next to its name on **Board**: its tickets, and what they wait for, then stand first and say **Priority**, the lead starts them first, and **Remove** takes it away.

After the number of a ticket the board says **Sensitive** or **Large** (very many files), also with auto-merge off, and the open ticket says why. An open ticket that doesn't say it clearly is marked **Not clear if sensitive**: ask the lead to write it in the ticket.

Under the name of the column **Your review** on Board stand two small buttons, a spanner for **Auto-fix** and a triangle for **Auto-merge**, for what the board may do by itself for that project. Each says how it stands in one word, and a press opens what you can read and choose under the column heads; the press itself changes nothing. Both are off at first. Are they off after a restart, with a line that the board can’t tell that you set them? Turn on there the ones you want. With **Auto-fix** on, what has to be fixed now goes back to the coder by itself, at most twice per pull request, and you see the card when that is done. Instead of sending a minor finding back, the lead may give it its own ticket; the card then says so, with the number. **Auto-merge** lets the board merge by itself what is reviewed, has passed its checks and leaves nothing for you to decide. It has three positions: **Off**, **Ordinary tickets** (sensitive and large tickets stay yours) and **Almost all tickets** (they go too; not there yet for a real project). That last one goes by whether your project is **in production**: real users work with it, which `docs/releases.md` says with `- live: yes`. While the board isn’t sure it asks you first; for a project in production you tick that you read what can go wrong. When a project goes to production later, the board puts auto-merge back to **Ordinary tickets** by itself and says so at the switches until you click OK. A wider position asks first. A change to the rules for merging always stays yours, also when the ticket says "Sensitive: no" and names them. With it off, merging stays your click. With it on, a card in that column says **Goes by itself** or **Held**. One that goes by itself is merged within a minute or so, one at a time and in the order of merging, and says **Merged by the board** in Done. **Held** means the board leaves that merge to you, and the ticket says why, above **Your decision**: for example a change that rolls out to an environment (every change, when the board can’t read the path of one in `docs/releases.md` as one folder), an open question, also one you answered, or a ticket that is sensitive or doesn't say whether it is. When a check on the main branch fails or still runs, the board waits with every merge. The merge button keeps working as always.

With **Pause**, the button at the right of the row with Home and Board or on Overview, you stop a project: from then on nothing new starts there and the board sends nothing back by itself, while what an agent is doing it finishes. What you choose is kept, and you can still merge. Under the tabs you see who is **finishing** their step, and then that the project **stands still**: nobody is at work. **Can't tell** means the board does not know. It only sees sessions on this computer. **Play**, the same button, lets everything go on with the switches as they stood, and only you press these two buttons. After Play the board first says that the lead hears it soon, or is busy and hears it after this step. Only when the lead stays away does it give you a line to paste in a new session.

A pull request in review can say “waits on” a ticket, on Home, on Overview, on the card and above your choices in the ticket. It means the team wants that other ticket merged first, because the finding is best fixed in the whole solution. The merge button stays on: you decide whether to wait, and you tell the lead when to go on.

A review under **Waiting for you** says in one line what it is about: the part of the solution and the first sentence of what the reviewer wrote. Under it stand the reviewer's advice and how many findings are open, with “1 conflict” in front when the pull request conflicts with the branch it goes into. So you can see which one to do first without opening it. The review that the most other tickets wait for stands first and says how many, and **Show … more** opens the whole list on Home. An older review says “No summary yet” with the reviewer's conclusion. On the overview the row is the same, without the buttons.

Under **Waiting for you** on Home you also see the chats in Claude desktop that wait for an answer from you, each with one line about what is needed and the button **Open in Claude**. The line only appears once a turn of the chat is finished, and only for chats you started yourself, not for sessions another session started. The line is shown here and stored nowhere.

A choice the lead puts to you in the chat is also under **Waiting for you**, on Home and on the overview: the question, the answers and his advice, marked. Choices stay on this computer, in `data/`: they never go to GitHub. Answer on Home with a button or in your own words, or in the chat. A click answers that one question and nothing else; until the lead has handled it, the choice stands under **With the team** as **With the lead**, with what you chose. A chat that waits for the same choice has no row of its own: the choice has the button **Open in Claude**.

Open questions of the specs that have answers to choose from, and no answer on its way, are one row under **Waiting for you** with their number, such as “Specs: 2 open questions”; it goes to **Context, Specs**, where you answer them.

After the name of each project in the bar stands a sign that says how it stands: two bars when it is on pause, a green spanner for auto-fix, a green triangle for auto-merge, an open triangle when it plays with both off. A blue ring around it means someone is at work there. Point at it for the words; a click opens the project.

With more than one project, **Overview** comes first in the bar at the top, and the board opens there when you give it no address. It shows what Home shows under "Waiting for you" for every project, in one place, with the number of things that wait next to "Overview". Projects where nothing waits are in one line at the bottom. A row takes you to the ticket, the brief or the chat in its own project. You can't merge or approve from the overview: you decide in the project. A project the board can't read, or can't read completely, says why in one line and doesn't hold back the others. It is never counted as "nothing waits": when one can't be read, the top says it can't tell whether anything is waiting, and names that project.

**Home** says in one line when waiting, repair rounds, bugs or merge conflicts clearly got worse, with a link to Team, and says how many agents are at work.

**Per plan**, the second screen of **Team**, shows one plan at a time: its numbers over its whole time, what the architect learned from it, and its tickets. A plan stands there once its brief has an epic on GitHub with a ticket. Plans differ in size, so the board does not compare them.

At the top of **The last 14 days** on the tab **Team**, **What stands out** says in at most three sentences what goes better or worse than the 14 days before, and **Next to the 14 days before** says it in a word per subject; click a line to go to its tickets. It only says “clearly” when the difference is too big to be chance, which takes at least 10 finished tickets in both periods.

Under **The last 14 days** on the tab **Team** you see in how many finished tickets the work had to go back to the coder, and how many findings the reviews had, each next to the 14 days before. Click a row for the tickets behind it, and for the findings per kind. No number is coloured: many findings can also mean the reviewer looked well.

Above them, **Merge conflicts** shows in how many finished tickets the board saw a merge conflict, and in which; it says “not measured”, with the reason, when the board was not looking and may have missed them.

Between the repair rounds and the findings, **Bugs found** shows how many bugs were found after merging, by you, your users or the tester, next to the 14 days before; click it for each bug. The board does not say which change a bug came from. Whether it goes better or worse is said only of the bugs people report, from your app or typed by you: the tester finds more when they test more. Does only the tester report bugs, then **Next to the 14 days before** says **Not compared** at **Bugs found**.

Above the findings, **What work waits on** shows how long the finished tickets stood still and on whom: you, the reviewer, a coder or another ticket, next to the 14 days before. Click one for its tickets. It also names the tickets that stood still the longest and the one that still waits now, and behind a click how long a ticket stands in each step. The clock runs from Ready until the merge, also at night and in the weekend, less the time an agent worked on the ticket. So it says how long the work really stood still, not whose fault it is. A ticket the board did not follow from Ready on is not measured.

Further down, **Where the tokens go** shows how many new tokens each step took, from design to look-back, next to the 14 days before, and which tickets took the most. One that took far more than the others is named, with how often it came back from the review; that more than half of its tokens went to repair is only said when all its work is in these 14 days. What came “from memory” (text the model had read before, much cheaper) stands apart and is never added up. The lead stands apart too, because it works on everything at once. You see amounts, no prices. In the first two weeks the board doesn’t know for all tokens what they were for, and it says so.

At each finding in a ticket you may see what became of it: **Only here** (fixed in this pull request, or left as it is, and then the ticket says it is not fixed), **Across the project** (a wide ticket takes it on, with a link) or **Learned from** (it became an agreement or a check, or, for every project, an offer to the board). The architect's **look-back** on a plan, with how many points got each outcome, stands on **Team → Per plan**; under the plan on Home the link **Numbers and look-back** goes there (a plan that **Per plan** does not list keeps its look-back on Home). Both are written on this computer by the architect, stay in `data/` and are never put in the repository; the board only shows them.

A ticket in **Your review** is waiting for you, unless it says that its checks or its tests are not done yet: then it comes to Home by itself when they are, or after a while when nothing is heard of them. Click it. At the top, **What it is about** says in two or three sentences what changes and which part it belongs to. The reviewer writes it, so you don't need to know the ticket. Then comes **Your decision**: the reviewer's advice in one line, one line with a tick box for each important point, the small points together in one line that you click open, a line for anything else you want changed, and the buttons. Every finding says in plain words what is wrong and why it matters. Each tick box has a fold, **What it means**, with what you notice of it, what happens if you leave it, and what the reviewer (or the security specialist) would do and why. That advice ticks nothing: you choose. An older report shows what it has, without advice.

Want to know more? Below the choice are two folds. **Details** has the pull request, the reports, what it waits on and the ticket. **Notes for the agent** has the code, the texts for the pull request, what was checked and the sessions; you don't need it to decide.

The board shows one verdict on the whole pull request: it says **Would not merge yet**, with the reason, when the security report has an important point open, also when the reviewer would merge it. It stays red while that report is about an older commit or can't be read. In a project with the security specialist on, a pull request for a sensitive ticket, or one that changes a dependency, waits in **Pre-review** for a security report, and again after new commits, without the merge button; on GitHub you can still merge. Without the specialist it stays in **Your review**, and you can still merge. That choice is yours.

- **Important:** should be fixed before you say yes.
- **Minor:** real, but it can wait.
- **Question:** a choice about what the product should do, which only you can make. It comes with two or three answers; the reviewer's advice is marked, and each answer says what happens if you pick it and whether it asks nothing of this pull request, a change in it, or work for later. Click an answer, or write your own and press Send. An answer that asks nothing, or is work for later, takes the question off your list, and the line under it says you can merge; the lead makes a ticket for work for later. An answer that asks a change, or your own words, goes to the coder with **Fix selected** or **Fix recommended**, also when you tick nothing. Answers stay on this computer; nothing goes to GitHub.

**Your decision** starts with the advice on the whole pull request: a green **Would merge** or a red **Would not merge yet**, always with the words. It is the reviewer's, unless security turns it red, with the reason. It is advice, not a lock: the merge button doesn't look at it. An older report of the reviewer has no advice, so then this line is only there when security turns it red.

Does the pull request conflict with the branch it goes into? Then the first point you can tick is **Fix the conflict with main**, already ticked. **Fix selected** sends it to the coder, or untick it; the board solves nothing itself.

Then choose:

- **Fix recommended (4)** asks in one click for everything that is advised to fix now, and for the conflict, without ticking; the number says how many points that is. A question stays yours: it is never answered for you.
- **Fix selected** sends the findings you ticked back to the coder. You can add a note. A coder that may push the repair, by your go or because **Auto-fix** sent it, may then also correct the text of the pull request where the repair made it untrue or a point asks it. The panel stays as it was: under **Your decision** it now says what you asked for and whether the lead has sent it to the agent, with **Withdraw the fix request** if you change your mind. You can't merge while the request is there; a new review comes when the agent has pushed the fix.
- **Approve and merge** puts the work in the project. It asks once more, because you can't undo it on the board. After the merge the ticket closes and the board says it was merged, so you can open the next one right away.

Is **Approve and merge** grey? The reason is written below it, for example that a check fails. Ask the lead to solve it.

**Do you want to look yourself?** Open the pull request with the link in the ticket and write your comments on GitHub. Then click **My review is done** on the board. The lead reads your comments and brings them to the coder. The button merges nothing.

For the lead to notice these buttons right away, it has to watch the board. It offers this. You can also say:

```text
Watch the board
```

## Say what you want

Everything you and the users of your product want from it stands in one list, on the tab **Input**: ideas, feedback and bug reports, each row with a tag that says which. Every row can get one, two or three stars: click them, and click the same number again to take them away. What has no stars yet stands on top; below it your stars set the order, three first. A new report also has **Accept** and **Reject**; stars do not accept it. On what is accepted you click **Make ticket**, and it goes to the Board. To add something yourself, click **Add**, choose Idea, Feedback or Bug, type a sentence, choose the part of the product if you like, and say with the stars how much you want it. It becomes an issue in the project's private repository on GitHub, so write no names. A bug the tester is sure of stands there by itself, marked **Bug** and **From a test**; click it to read the steps. Click **Make ticket** and the lead writes a ticket of it and posts it in the project’s own repository on GitHub, also when that one is public. Or click **Drop** if you don’t want it, with a reason if you like; that stays on your computer. The tester’s other points, such as an improvement, a question or a bug they are not sure of, you choose yourself: on the tab **Tests**, tick the ones of the latest report that you want to keep and click **Send to Input**. They stand in the list in the same way. A project with a public repository has an Input only for these points from a test, without **Add**.

## See how it works

**Context, Specs** shows how the project works, in five views: what it is made of, what happens when, what goes in and out, where it runs, and where the work is. You choose one at a time. “What is it made of” is one drawing that the board makes from the map: every part is a block, what is outside stands at the sides, and a line means that something goes from one to the other. A group of parts has one arrow to each neighbour, and says how many lines run inside it; a number on an arrow says how many lines it stands for. A group around everything is the frame of the product, so the parts in it have their own arrows. Point at a block or the name of a group, or reach it with Tab, and each of its lines shows on its own, also those to people and systems outside; move away and it is calm again. Under it every line stands in words. On a phone you read the parts as a list. “What happens when” draws one flow at a time, with every step named at the part that does it, and next to it the flow step by step. Click a part and it stands in the middle: left what goes in, right what goes out, and in the middle what it does and never does. Click on to a neighbour, or look at what happens when or where it runs for that one part. “What happens when” then shows every flow the part is in, with the step before, its own steps and the step after; click the name of a flow to see all of it, with your part marked. **Where does it run?** of the whole product writes its place on every part, or **Not known**, and draws only the lines from one place to another; it does not say whether anything runs right now. **Where is the work?** shows at which part a question or a ticket waits for you and what is being made, and above a part in the middle the same is said. **← The whole product** (or **Escape**) brings the drawing back with every block in its place and your part marked: its arrows show in colour, also those to people and systems outside, and the other arrows step back. The address keeps what you see, so Back and a bookmark work. **Escape** once more shows everything again. Every part has a page of its own (**Open the page of …**), with the exact text, its open questions, decisions, design rules and tickets. Yellow is what is still open.

Under **Still open** you can answer an open question. When the lead or the architect wrote options under it, you see them as buttons, with their advice marked “The lead’s advice”. Click an option, or type your own answer and click **Send**. A question with no options, also one that is “Not written down yet”, only has the field. Your answer usually gets no pull request of its own: it goes along with the next ticket that changes the specs, and you say yes to it by merging that pull request. Until then the question says that your answer is noted, or which ticket it goes with; an answer only gets a pull request of its own when no ticket is waiting or you ask for it. A private repository also gets an issue (write no names); a public one does not, and your own words are then put in the team’s words. While the pull request is open the question says which one waits for you; after the merge it stands under “Why it is built this way”. A proposal under “Proposed” has no buttons.

No map yet? The screen has a line to copy that lets the architect make one.

Every project has a screen **Tests**, under **Tests & releases**, or as a tab of its own without **Releases**. It shows what the tester saw the last time: what didn't work, what did and what was not tested, with the older reports folded and `docs/testing.md` under them. Open a point for its steps and its screenshot. The board only reads; it starts no test.

The two screens link through the commit. On Releases, "Was it tested?" says which tickets of a build were in the code the tester walked through and which were merged after it; the date takes you to the report. On Tests, "In a build?" takes you back to the build. The board does not say that one ticket was tested.

A project whose `docs/releases.md` names an environment also has a screen **Releases**. Without that document, or when it says `None.` under `## Environments`, there is no such screen, and **Tests** says which of the two it is. When the board can't read the document or its environments, the screen stays and says what is wrong. It also stays while it still says that a switch **Release by itself** was turned off. Per environment a card shows the latest build (when it was merged, the commit it was made from, how many tickets are in it and how many changes came after it), what is merged and in no build yet, and how many tickets have steps for you to click through. **Show the steps** opens that build below. When the project gave an address, **Open** goes there in a new window; which build is there, the board does not know. Under the cards, **What was merged, newest first** shows one environment at a time: a build or a change. A build opens to its tickets per epic, a ticket to its steps, with the module it is about; the list **Part** narrows these tickets. A build that went back says "Rolled back" and which tickets are no longer in it. At the bottom stands the document in short, with a link to the whole file. It says when something was merged, not whether it is running there: that is only there when the project reports it. With the lines `- kind: test` or `sandbox` and `- reports: deployments` under an environment, the card starts with **This release** or **The last release**: what the project says (waiting to begin, going on, done or failed) with since when, how long it took, the tickets that went along and a link to what the project reported. A build in the list gets the same word. When no more word comes for longer than `- takes:` says (30 minutes without that line), it says **No word since** and the time, never done. The project sends these reports itself, as GitHub deployments; the template of the document says how. Under each environment the document can say what kind it is, with a line `- kind: production`, `test` or `sandbox`; the board never guesses that from a name, and the list of what is set up names the environments that don't say. A test or sandbox environment has a switch **Release by itself** on its card, under **By itself**: it asks first, says since when it is on, and lets you change the time of the daily moment. It starts off and only your click moves it. With it on, the board asks a release once a day at that time, and when you click **Release now**. Asking is writing it down: the board itself releases nothing. The lead does, as the project's `docs/releases.md` says, when a lead is open and watching; the card shows in the lead's own words why a release waits or what went wrong, and warns when the next one changes test data. It asks only when there is something new, the tests pass and the project is not on pause, and otherwise says why and when the next time is. The card then shows **Asked**, **Asked, not begun** after ten minutes, and what the project reports; without reports it shows **Merged**, and does not know whether it is there. Production has no switch, and no environment has one while the document names no folder for production. Under the repository on Home, one line shows the latest build, when it was merged, how many tickets went with it and how many changes came after it; it takes you to this screen, and it is left out when there is nothing under any path. When a release to a test or sandbox environment failed or went quiet, a second line there says which, since when and, with its switch on, that the daily moment stands still; it goes when a new release is asked, or when a newer one there waits, goes on or is done.

Every screen under **Context** starts with two sentences on what it is and what the agents use it for, and where it reads from.

**Context, ADR** and **Context, Design system** show one card per decision or design rule of the project, with one of four marks: **In force**, **Withdrawn**, **Being changed** (you asked for a change and the team has it) and **Waits for you** (the change is in a pull request). A status the board does not know is shown as the file writes it, and a file without a status has no mark. A card shows the short version of its file: the rule in one sentence and what it means. "Check the short text" means the details or the short text itself changed after it was checked; "No short version yet" means the file has none, and **Ask for a short version** asks the team to write one. Open a card to see the short version, whether it still matches, and the rest of the file. A decision or rule that names a module of the product shows it as a tag, and the list **Part** shows one module at a time. Open a card and you can ask for a change there: **Change** (write what should be different), **Withdraw** for an ADR (write why; the ADR stays readable, with the status withdrawn and your reason), or **Delete** for a design rule (write why; the whole document goes). The board doesn't change the document itself. The lead hears your request (in a private repository it also becomes an issue there, so write no names; in a public repository it stays on this computer), and the team makes one pull request. You read it and merge it on GitHub; only then the board shows the changed document. Until then the document says what you asked and which pull request waits for you, and its card says "Being changed" or "Waits for you".

On **Context, Specs** you can do the same with a decision. Under "Why it is built this way" (a fold) each decision has **Change** (write what should be different) and **Withdraw** (write why). The request goes the same way: the lead hears it, the team makes one pull request, and you merge it on GitHub. A private repository also gets an issue, a public one does not. Does the decision link to an ADR? Then the ADR changes in the same pull request. A withdrawn decision is not deleted: it moves to the folded list **Withdrawn**, with the date and the reason, and has no buttons. Until you merge, the card says what you asked and which pull request waits for you.

**Context, Security** shows what could go wrong, one card per attack that the security specialist thought up on paper, the heaviest first. Each card says who would try it and what that one wants, how high chance and impact are (an estimate, not a measurement) and one mark: **Covered** (every measure is built and the specialist saw it), **Partly** or **Open**. Open a card to see why it is rated so and each measure: **Built**, **Merged, not seen** (merged, the specialist has not looked yet), **Being built**, **Not started**, **Closed, not seen** (the ticket was closed without a merge) or **Not known** (the board cannot tell). **Make ticket** on a measure asks the lead to write one; your request is an issue in the private repository at once, and you see the ticket before it is placed. Above the list you choose a part of the product, or only what is high and not fully covered; an attack nobody could rate is kept there too, because it may be high. Under the attacks, **Compared with the baselines** shows where the project stands next to lists of what a product like this should have in order. You choose those lists per project: the lead asks when you turn the security specialist on. To add one or drop one later, tell the lead, for example "also compare with …" or "we no longer use …"; you merge a small pull request, and a comparison is a separate yes. Every list is a row with one square per item and the counts in words: gaps, partly covered, not looked at, covered, arranged elsewhere (someone else has it in place; the board did not see that itself) and does not apply. Open a row to see its items, what is open first, and which sensitive tickets were merged since. Each gap and partly covered item says which ticket works on it and where that stands, that it is for the organisation, or **Needs a ticket** when nothing runs for it; a closed row says how many need one. A list that was compared before also says since when, how many items went forward and how many went back; **What changed since** shows which ones, and the comparisons before. The board gives no total or score for that. When it can't read an older version it says **Trend not known** and why. An item can have a term or an end date. When that has passed, the row says how many are to check again; the outcome stays as it was and nothing waits for you. Open the row and click **Ask to check again** for one item or for all of them: the security specialist checks those items only, and you merge the answer. Nothing starts without your click. When a build for production was merged after the last comparison, Security says above the lists that it is a good moment to compare again, and so does Releases on the card of production. **Ask to compare again** has the specialist look at every item of those lists; **Put aside** keeps the advice away for 30 days. It holds no release up. What the code and the documents don't say, and you may know, stands above the lists as **Questions for you**: each with the item it is about and why the specialist can't see it. Tell the lead your answer in the chat. It goes in the file, after your yes to the exact words, or stays out of it when you want that. An answer is no proof, so it makes no item covered. Home and Overview say in one row per project how many questions wait. Under the lists stands where the gaps are, each missing thing once, with last what is for the organisation and not for the software. Until that is done it says **Not compared yet**, which does not mean that all is fine. Under it stand the open questions for you. When nobody has made a threat model yet, the screen says so and gives no mark: that does not mean there is nothing to attack. Without the security specialist, or for a public repository, it shows the file as written.

**Questions for you** on Security are what the specialist can’t read from the code and the documents, and you may know. Open one and write your answer, or press **I don’t know** (the question stays, so you can ask a colleague) or **Not now** (put aside until the next comparison, with **Put back**). For each answer you choose **In the project’s file** or **Only on this computer**. An answered question folds, with **Change**. Everything you answer is kept on this computer until you send it, and it is no proof, so it never makes an item “Covered”. When you are done, **I’m done** shows what goes out, and **Send** has the security specialist put it in the file in one pull request that you merge. Read it first: what is on GitHub can’t really be taken back. No passwords or keys, and no names of people.

**Designs** lists every design of the project, per subject: the screens drawn for one brief. Click one in the list to see its screens together, with its brief, its tickets and what it replaces. A click on a screen shows it large; the arrow keys go to the next. An older design stays under **Earlier**.

A project with a prototype also has a screen **Prototype**. It lists what the prototype can do, story by story, and says of each whether it is **Built** in your product, **On the board** or **Not brought over**. Click an epic, then a story, to see what it does, where you find it and which tickets belong to it. Next to the list stand the lines to start the prototype: you paste them yourself. When the stories name the port it runs on, a link **Open localhost:…** appears there within half a minute after you start it. The link says that something runs on that port, not that it is your prototype: the board can't see that. No link is no sign that it is off. A prototype of loose screens never has one. To have a ticket count for a story, it carries a line like `**Prototype:** P12` in the issue. **Home** shows how far that is in one line: it counts every story that is in the prototype now, once each, and a built one stays built when the prototype changes.

**Have stories built.** Tick the stories that are not brought over yet, or the tick of an epic for all of it, and click **Make a plan for n stories**. The board asks first; on your yes the architect writes a plan with tickets, and you read that plan and say yes to it before anything is built. Until then those stories say **In a plan**. Changed your mind? Tell the lead which stories to take out. With all of them out the plan stops.

**Leave a story out** when it does not go into your product: open it and click **Leave out**. It then no longer counts, and you find it under **Left out** at the bottom of its epic, with **Bring back**.

Did the prototype change after its stories were written? The screen says so in a grey notice, with the stories that **May have changed**, and Home has one line about it. Nothing waits for you. The board only sees what is **committed** in Git on this computer. When it can't compare, it says that it does not know.

**Update the stories**, in that notice, asks the architect to read what changed and to bring the stories up to date; it changes nothing in your prototype or your product. The screen says **The stories are being updated** until the new version is there. Then a story that changed shows **It was** and **It is now**.

**Team**, the last tab, shows which agents work now, in which role and on what. An agent is **At work**, **Waits for you** (its last turn ended with a question; the lead may answer it too), **Waits for the coder** (a reviewer who stands by for a pull request; there is nothing for you to do) or **Quiet** (it can be stopped, or waiting for something). The lead is always there while its chat is not archived: a quiet lead has nothing to do at this moment, or is waiting for its team. Heavy test runs take turns, so an agent can also be **Waits to test**, or **At work** with **Testing**. Above the agents a line says how many runs go on and wait on this computer, and you can open the list in the order in which they are expected to begin. Click its ticket to open it there, or **Open in Claude** to go to the session. When the board can't tell a role or the work, it says so and gives the name of the session. You never see what is said in a session, and nothing here is a score. **How this is counted** explains the words.

## Every day

1. Start the board and open Home.
2. Look at "Waiting for you" first. Others can't go on until you decide.
3. Ask the lead what to do next.
4. Stop whenever you like. Every agent leaves a handoff for the next one, so `/team` with the code goes on where you were. Only the reviewer and the security specialist get none: the reviewer has to look with fresh eyes, and the security specialist keeps its notes in the project's `docs/security.md`.
5. A ticket has one pull request. A card that says **PR merged, issue still open** is in Building because the work is merged but the issue is not closed; the lead closes it, or writes a new ticket for what is left. **Won't close the ticket** on an open pull request means its text lacks `Closes #<issue>`, so the ticket stays open after the merge; the board only warns, and you can still merge.
   **Board** opens **Compact**: one line per ticket, with small cards only under **Your review**. What needs you stays in sight, also in a folded epic. **Cards** at the top left shows the full cards, and the board remembers your choice per project.
   On **Board**, **Needs you** shows only the tickets that also wait for you on Home, and **All tickets** turns that off again (an epic you picked in the list stays picked). Click a column heading to see only that column, or a total such as **2 ready** in the head of an epic to see that column of that epic; click it again, or **All columns**, to get everything back. An epic whose tickets are all done leaves Board and Stories once Done lists none of them any more. The list at the top of either starts at **active epics**; choose **all epics** to see the finished ones too, and the board remembers that per project, for both. With nothing but finished epics they show.
   **Done** lists the last two days; open **older** for the rest.
   A card is in **Done** when its issue is closed and no pull request for it is open any more. A closed issue with a pull request that is still open stays where that pull request is (Building, Pre-review or Your review) and says **Issue closed, PR still open**, so it still waits for you like any other.
6. Archive sessions in Claude desktop when their work is done. A ticket without a pull request stays in **Building** as long as its session is open. With **Auto-merge** on, leave the reviewer's session (and the security specialist's) until its pull request is merged: the board checks the report against its folder.

## What protects you

- **Work from someone else stands apart.** An issue or pull request that another account opened is under the columns in "From someone else". The team does not start on it and the board does not merge it. Do you want it? Tell the lead. The ticket the lead then writes is always **Sensitive**, so the board merges it by itself only where you chose **Almost all tickets**.
- Agents don't merge. Only your click does, or the board where you turned on **Auto-merge**, and on **Ordinary tickets** that never merges a sensitive or large ticket. One exception: with **Release by itself** on, the lead may merge the pull request of a release the board asked to a test or sandbox environment, and only one that changes nothing outside the folder of that environment.
- Nothing goes to GitHub without your yes.
- The board only merges reviewed work whose checks pass.
- Removing a project from the board deletes nothing.

The first two are rules the agents get, not locks. So read what they ask before you say yes.

## When something doesn't work

| What you see | What to do |
|---|---|
| "The board's server is not running" | Double-click `start-board.cmd` again |
| "Port 4317 is in use" | The board is already running. Open http://localhost:4317 |
| "GitHub could not be read" | Run `gh auth status` in PowerShell. Is the account missing? Run `gh auth login` |
| `/team` does nothing | Open a new session. Still nothing? Do step 4 of "Set up your laptop" again |
| You moved the `agent-board` folder | Do step 4 of "Set up your laptop" again |
| A ticket sits in Building and nothing happens | Open its session in Claude and ask where it is stuck, or ask the lead |
| A ticket shows no agent | The session's name must start with the ticket's key, such as SHOP-2 |
| The lead uses a model you don't want | Change it in `team/settings.json`. It counts from the next session. The three large jobs of the security specialist have a setting of their own there, under `jobs` |
| You don't know what's going on | Ask the lead: "Explain it to me in three sentences" |

There are no stupid questions to a lead. If an answer is too hard to follow, say so, and it has to explain it better.

## Approach
- Read existing files before writing. Don't re-read unless changed.
- Thorough in reasoning, concise in output.
- Skip files over 100KB unless required.
- No sycophantic openers or closing fluff.
- No emojis or em-dashes.
- Do not guess APIs, versions, flags, commit SHAs, or package names. Verify by reading code or docs before asserting.

## Output
- Structured output only: JSON, bullets, tables.
- No prose unless the downstream consumer is a human reader.
- Every output must be parseable without post-processing.

## Agent Behavior
- Execute the task. Do not narrate what you are doing.
- No status updates like "Now I will..." or "I have completed..."
- No asking for confirmation on clearly defined tasks. Use defaults.
- If a step fails: state what failed, why, and what was attempted. Stop.

## Simple Formatting and Encoding
- No decorative Unicode: no smart quotes, em dashes, or ellipsis characters.
- Natural language characters (accented letters, CJK, etc.) are fine when the content requires them.
- All strings must be safe for JSON serialization.

## Hallucination Prevention (Critical for Pipelines)
- Never invent file paths, API endpoints, function names, or field names.
- If a value is unknown: return null or "UNKNOWN". Never guess.
- If a file or resource was not read: do not reference its contents.
- Downstream systems break on hallucinated values. Accuracy over completeness.

## Token Efficiency
- Pipeline calls compound. Every token saved per call multiplies across runs.
- No explanatory text in agent output unless a human will read it.
- Return the minimum viable output that satisfies the task spec.
- Cap parallel subagents at 3 unless explicitly instructed otherwise.