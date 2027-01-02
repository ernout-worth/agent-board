# KEY-1 · <What it gives, in a few words>

<Who can do what after this, and why. Two or three sentences.>

**Depends on:** #1, #2
**Prototype:** <only in a ticket that comes from a prototype: the ids of the stories it is for, with commas. Otherwise leave the line out>
**Prototype change:** <only in a ticket that changes in the product what was built of a story already: the ids, with commas. Such a story is not on the line above. Otherwise leave the line out>
**Part:** <the modules of the map it is about, `Whole product`, or nothing when you are not sure>
**Sensitive:** <no, or yes with the reason, such as "yes, it changes who may sign in". Yes for login, rights, data, integrations, the rules for merging, and an idea from someone else: see "Two lines in every ticket" in team/roles/architect.md>
**Large:** <leave the line out, or yes with the reason, such as "yes, it touches 17 files of code", for more than about twelve files of code>
**Touches:** `src/orders.mjs`, `test/orders.test.mjs`, `public/shop/`

## What to build
- <The result, and where it belongs. Not line by line how.>

## Not in this ticket
- <What belongs to another ticket, with its key.>

## Done when
- [ ] Unit test: <which test> fails without the change and passes with it.
- [ ] <Something a reviewer can check. Name the test or the screen.>

## Click through
- <What you can click through after the release, in the sandbox or a test environment: where you go, what you do, what you then see. Two to four lines, for someone who does not read the code. Nothing to see? Say why. A project without an environment: what you can click through in the app on your own computer.>

## Read first
- <The decision, spec section, design or example that matters.>
