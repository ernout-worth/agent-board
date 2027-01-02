// The one message on the user's phone when a project can't go on without them: only text, in three places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the lead sends one message only when nothing can go on, and says what happens when it can\'t or shouldn\'t', async () => {
  const part = /\n### When it stands still\n([\s\S]*?)\n##/.exec(await read('team/roles/lead.md'))[1];
  assert.match(part, /Only when nothing in the project can start, be reviewed or be merged without the user\./);
  assert.match(part, /`PushNotification`.*under 200 characters.*No secret, no address and no personal data/);
  // The message holds the question itself, and the chat is enough to answer it without the board.
  assert.match(part, /It holds the question itself, not only that there is one:.*choices, with the advice first\./);
  const [, good] = /Good: "([^"]*)"/.exec(part);
  assert.ok(good.length < 200 && /\? .*\(advised\) or /.test(good), good);
  assert.match(part, /Too little: "[^"]*"/);
  assert.match(part, /without the board and without what was said before/);
  // An answer in the chat merges nothing: agents don't merge.
  assert.match(part, /A merge is the one thing an answer can't do:.*on GitHub/);
  assert.match(part, /Once per subject\. Does the same thing still wait later\? Then no second one\./);
  assert.match(part, /\*\*Not\*\* while the project is on pause, and not while the user is talking with you\./);
  assert.match(part, /only with Remote Control on.*turn it on only when they say so\..*does it say that nothing was sent\?/);
});

test('the guide and the map say the same as the lead\'s rules', async () => {
  const [guide, map] = await Promise.all([read('GUIDE.md'), read('docs/map.md')]);
  assert.match(guide, /nothing can go on until you answer or merge.*the question and its choices.*once for each thing, never for progress.*on pause.*Remote Control.*only when you say so/);
  assert.match(guide, /only a merge stays your own click, on GitHub/);
  assert.match(map, /\n- D361 Team: [^\n]*de vraag, de keuzes[^\n]*één keer[^\n]*pauze[^\n]*Remote Control/);
});
