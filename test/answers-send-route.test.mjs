// Epic: Vragen bij een baseline beantwoorden op het bord (AB-349): "Send" on the board's own server, with the stand-in for
// GitHub. Everything here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { board, ready } from './board-on-fake.mjs';

const text = (count, more = '') => ['# Security baselines', '', 'Compared: 2026-03-10, by the security specialist.', '', '## [Invented List](https://example.test/list), edition 2025',
  ...Array.from({ length: count }, (_, i) => [`- A${i + 1} [Item ${i + 1}](https://example.test/${i}): not looked at`, `  <!-- Question: Who may do ${i + 1}? Why: The code shows no step for it. -->`, ...(i === 0 && more ? [more] : [])]).flat(), ''].join('\n');

/** A board with `count` questions, each answered for the file with `words`, and the page as it was then. */
async function answered(t, count, words) {
  const b = await board(t, { roles: ['security'], start: { ...ready(), baselines: text(count) } });
  await b.get();
  for (let i = 1; i <= count; i++) {
    const res = await b.post('baseline-answer', { action: 'save', version: 'b1', baseline: 'Invented List', edition: '2025', code: `A${i}`, question: `Who may do ${i}?`, words, keep: 'file' });
    assert.equal(res.status, 200, res.text);
  }
  const page = await b.get();
  const send = () => b.post('baseline-send', { version: 'b1', lines: page.baselineSend });
  const made = async () => (await b.fake.calls()).filter((c) => c.a[0] === 'issue' && c.a[1] === 'create').length;
  const keeps = async () => [...new Set((await b.get()).baselineAnswers.map((r) => r.keep))];
  return { ...b, send, made, keeps };
}

test('"Send" reads the file again: a newer question or somebody else’s answer since the page was read refuses it', async (t) => {
  const b = await answered(t, 1, 'The owner.');
  for (const [head, baselines] of [['b', text(1).replace('Who may do 1?', 'Who may undo 1?')], ['c', text(1, '  <!-- Answered by the user, 2099-01-01: “A colleague.” -->')]]) {
    await b.fake.set({ head: head.repeat(40), baselines });
    const res = await b.send();
    assert.equal(res.status, 409, res.text);
    assert.match(res.text, /Nothing was sent: your answers or the questions changed/);
  }
  assert.equal(await b.made(), 0);
});

test('right before sending GitHub is asked whether the repository is private: only yes sends', async (t) => {
  const b = await answered(t, 1, 'The owner.');
  await b.fake.set({ privacyAlone: 'fails' });
  assert.match((await b.send()).text, /GitHub did not say whether the repository is private/);
  assert.deepEqual([await b.made(), await b.keeps()], [0, ['file']]);
  await b.fake.set({ privacyAlone: false });
  const res = await b.send();
  assert.match(res.text, /is public now/);
  assert.deepEqual([res.status, await b.made(), await b.keeps()], [409, 0, ['here']]);
});

test('many long answers are sent in one click', async (t) => {
  const b = await answered(t, 9, 'long words '.repeat(180));
  const res = await b.send();
  assert.equal(res.status, 200, res.text);
  assert.equal(await b.made(), 1);
});
