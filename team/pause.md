# Pause and play

For every role. The user can put a project on pause on the board. Then you finish the step you are in, save it and wait.

## When you ask

Before you begin, before each next step, and each time something wakes you: a message, a start sign, a red check, a conflict, a finished test run. Opening a pull request, a push, a start sign and a repair are steps of their own.

```
node "<the board's folder>/team.mjs" next <project> "<what you do next>"
```

Run the board's own `team.mjs`, not a copy in a worktree. "Go on." means go on. Anything else: do not begin that step.

## What a step is

| Role | Your step is done when |
|---|---|
| Lead | one thing is handled: one session started, or one message sent and its `after` run |
| Architect | one file of the plan, the map or the look-back is written |
| Designer | one sketch is finished |
| Coder | the piece you are on is committed with its tests passing, and pushed if you have the go for that. In a bundle at the latest after each ticket. Opening the pull request and giving the reviewer the start sign are new steps |
| Reviewer, security specialist | the report on this commit is written and checked. A start sign is a new step |
| Tester | the test report is written and the app you started is stopped |
| Scrum assistant | the overview is given |

## How you wait

Save your work, also half of it, in a commit on your own branch when you have the go for commits; otherwise leave it and name it. Update your handoff. Stop the programs you started. The lead keeps `watch` running, or starts it when it is not: that is how it hears Play. The board's own server stays on too. Then end your turn with one line. No waiting in a loop and no looking again.

## Waiting for a turn to test

Who waits for a turn stops waiting: on pause `node team.mjs turn` begins no run of that project, ends with 75 and notes the run for after Play. Nothing was tested: write in your handoff that it is still to do. A run that is already going may finish.

## Going on

Only after a message that the project plays. Run `next` first. A reviewer looks up the newest commit again. A test run that did not begin is started again.

The lead checks after Play that everyone who was at work goes on, also who left no note.

## The user in your own session

What they ask you there, you do. It starts nothing else.
