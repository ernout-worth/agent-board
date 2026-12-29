import assert from 'node:assert/strict';
import { test } from 'node:test';

// board.js listens on the page when it loads; only that much of a page is needed.
globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
// These read the full cards; the board opens compact (AB-147).
globalThis.localStorage = { getItem: (k) => (k.startsWith('lanes:') ? '{"board/cards":true}' : null) };
const { boardHtml } = await import('../public/board.js');

const card = (over) => ({ id: `issue-${over.number}`, name: 'One', column: 'building', epic: null, sessions: [], reviewers: [], securitySessions: [], otherPrs: [], waitsOn: [], reviewAnswers: [], outcomes: [], movedAt: Date.now(), ...over });
const report = { findings: [{ severity: 'minor', title: 'x' }] };
const html = (...cards) => boardHtml({ id: 'demo', epics: [], cards, columns: ['brief', 'building', 'review'].map((id) => ({ id, title: id === 'review' ? 'Your review' : id, hint: '' })) }, { project: 'demo', view: 'board' });
const mark = (kind, text) => new RegExp(`<span class="tag ${kind}">(<span aria-hidden="true">.</span> )?${text}</span>`);

test('a card on Board draws each status as its own kind', () => {
  const cases = [
    [{ brief: { status: 'approved' }, column: 'brief', turn: { who: 'architect', line: 'Writing the plan and the tickets' } }, 'turn', 'With the architect'],
    [{ brief: { status: 'draft' }, column: 'brief', turn: { who: 'you', line: '2 open questions' } }, 'waits', '2 open questions'],
    [{ brief: { status: 'draft' }, column: 'brief', turn: { who: null, unknown: true, line: 'x' } }, 'later', 'Not known who is on it'],
    [{ waitsOn: [{ key: 'A-2' }] }, 'later', 'Waits on A-2'],
    [{ fix: { status: 'sent' } }, 'making', 'Fix sent to the agent'],
    [{ fix: { status: 'asked' } }, 'making', 'Fix asked for'],
    [{ sessions: [{ lastActivityAt: Date.now() - 2 * 86_400_000 }] }, 'later', 'Agent last active 2 days ago'],
    [{ leftOpen: true }, 'later', 'PR merged, issue still open'],
    [{ column: 'review', reportCurrent: true, report }, 'waits', '1 finding'],
  ];
  for (const [over, kind, text] of cases) assert.match(html(card({ number: 1, ...over })), mark(kind, text), text);
});

test('the total of a lane is amber only for what is in Your review', () => {
  const out = html(card({ number: 1 }), card({ number: 2, column: 'review' }));
  assert.match(out, mark('waits', '1 your review'));
  assert.match(out, /<span>1 building<\/span>/);
});
