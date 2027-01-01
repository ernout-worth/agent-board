// The step that merges without a click (AB-333), with an invented server around it. How it goes with GitHub is tested
// through the server itself (test/auto-merge-run.test.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './no-github.mjs';
import { mergeByItself } from '../src/merge-by-itself.mjs';

const card = (blocks) => ({
  number: 1, key: 'T-1', column: 'review',
  pr: { number: 5, headSha: 'a'.repeat(40) },
  autoMerge: { on: true, position: 'ordinary', specialist: false, blocks },
});

/** A server as the demo has it: nothing is read from GitHub or written down, and the demo keeps what was tried. */
function invented(blocks, { paused = false } = {}) {
  const tried = [];
  const again = [];
  return {
    tried,
    again,
    server: {
      demo: { mergeByItself: (merge) => tried.push(merge) > 0 },
      projectData: async () => ({ cards: [card(blocks)], problems: [] }),
      setAgain: (project, number, why) => again.push([number, why]),
      pauses: { whilePlaying: async (id, work) => (paused ? { held: true } : { value: await work() }) },
      switches: { whileOn: async (id, which, work) => ({ value: await work() }) },
    },
  };
}

test('the step merges a pull request that nothing holds, and writes down what it went by', async () => {
  const { server, tried, again } = invented([]);
  assert.equal(await mergeByItself(server, { id: 'p' }, { number: 5, tickets: [1] }), true);
  assert.equal(tried.length, 1);
  assert.deepEqual({ ...tried[0], at: 'then', tickets: tried[0].tickets.map((t) => t.number) }, { pr: 5, headSha: 'a'.repeat(40), ticket: 'T-1', at: 'then', result: 'merging', position: 'ordinary', tickets: [1], securityReport: false, specialist: false });
  // What an earlier look could not do is taken back.
  assert.deepEqual(again, [[5, null]]);
});

test('the step looks once more and does not merge what is held by then, or on pause', async () => {
  for (const [blocks, over] of [[[{ id: 'rules', text: 'Invented.' }], {}], [[], { paused: true }]]) {
    const { server, tried } = invented(blocks, over);
    assert.equal(await mergeByItself(server, { id: 'p' }, { number: 5, tickets: [1] }), false);
    assert.deepEqual(tried, []);
  }
  const { server, tried } = invented([]);
  assert.equal(await mergeByItself(server, { id: 'p' }, { number: 6, tickets: [] }), false);
  assert.deepEqual(tried, []);
});
