// How much work may go on in the same code at once (AB-91): which files a ticket touches, the limit, what counts as running
// and when a conflict waits its turn. The board does not keep to it yet. Every ticket, file and pull request here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conflictOnly, holdTurns, pointsNow, TURN_LINE } from '../src/auto-fix.mjs';
import { conflictTurns, isRunning, sharedFiles, startsLater, startText, touchesOf, TURN_WAITS, waitLines } from '../src/side-by-side.mjs';

const line = (...files) => `**Touches:** ${files.map((f) => `\`${f}\``).join(', ')}`;
const a = 'src/a.mjs';
const b = 'src/b.mjs';
const c = 'src/c.mjs';
const d = 'src/d.mjs';

/** A card as the board has it: `number` is the ticket's, `files` what its "Touches" line names. */
const card = (number, column, files, more = {}) => ({ id: String(number), number, key: `AB-${number}`, column, body: files ? line(...files) : 'Nothing said.', waitsOn: [], unblocks: [], pr: null, ...more });
const pr = (number, files = [], more = {}) => ({ number, state: 'OPEN', headSha: 'new', files, filesComplete: true, filesMoved: false, ...more });
const goes = { on: true, blocks: [] };
const waitsForYou = { on: true, blocks: [{ id: 'verdict' }] };

/** The keys each waiting ticket waits for, by its number. */
const later = (cards) => Object.fromEntries([...startsLater(cards)].map(([id, hold]) => [id, hold.waits.map((w) => w.key).join(' ')]));

test('the files are those on the line "Touches:", each between backticks', () => {
  const body = '**Sensitive:** no\n**Touches:** `src/a.mjs`, `./team/`, `README.md`, `mayBegin`, `takeTurn()`, `card.autoMerge`, `config.json`, `GET /api/auto`, `run(a/b)`\n\nSee `src/other.mjs`.';
  assert.deepEqual(touchesOf(body), ['src/a.mjs', 'team/', 'README.md', 'config.json']);
  // The line wins over a paragraph.
  assert.deepEqual(touchesOf('Touches `src/old.mjs`.\n\nTouches: `src/a.mjs`'), ['src/a.mjs']);
});

test('without the line, the paragraph that starts with "Raakt" or "Touches" names them', () => {
  assert.deepEqual(touchesOf('Intro with `src/no.mjs`.\n\nRaakt `src/a.mjs`\nen `src/b.mjs`.\n\nMore about `src/no.mjs`.'), [a, b]);
  assert.deepEqual(touchesOf('## Where\r\n\r\nTouches `src/a.mjs`.'), [a]);
  assert.deepEqual(touchesOf('The change touches `src/a.mjs`.'), []);
  assert.deepEqual(touchesOf('Nothing here.'), []);
  assert.deepEqual(touchesOf(null), []);
  // What stands in a comment or a piece of code is not what the ticket says.
  assert.deepEqual(touchesOf('<!--\nTouches: `src/a.mjs`\n-->\n```\nTouches: `src/b.mjs`\n```'), []);
});

test('a folder shares what lies in it, and two lists share each file once', () => {
  assert.deepEqual(sharedFiles(['src/', 'test/x.mjs'], [a, b, 'test/']), [a, b, 'test/x.mjs']);
  assert.deepEqual(sharedFiles(['src/'], ['src/deep/']), ['src/deep/']);
  assert.deepEqual(sharedFiles([a], ['src/a']), []);
});

test('two shared code files with one piece of work may start, three has to wait', () => {
  for (const column of ['building', 'prereview']) {
    assert.deepEqual(later([card(1, column, [a, b, c]), card(2, 'ready', [a, b])]), {}, column);
    assert.deepEqual(later([card(1, column, [a, b, c]), card(2, 'ready', [a, b, c])]), { 2: 'AB-1' }, column);
  }
  const held = startsLater([card(1, 'building', [a, b, c]), card(2, 'ready', [a, b, c])]).get('2');
  assert.equal(startText(held), 'Starts after AB-1');
  assert.deepEqual(waitLines(held), ['Shares src/a.mjs, src/b.mjs, src/c.mjs with AB-1.']);
});

test('one shared file with two pieces of work may start, with three of them has to wait', () => {
  const running = [card(1, 'building', [a]), card(2, 'prereview', [b]), card(3, 'review', [c], { autoMerge: goes })];
  assert.deepEqual(later([running[0], running[2], card(9, 'ready', [a, b, c])]), {});
  assert.deepEqual(later([...running, card(9, 'ready', [a, b, c])]), { 9: 'AB-1 AB-2 AB-3' });
});

test('files ending in .md never count', () => {
  const docs = ['README.md', 'GUIDE.md', 'docs/map.md'];
  assert.deepEqual(later([card(1, 'building', [a, ...docs]), card(2, 'ready', [b, ...docs])]), {});
  // Text only may always start, also next to work the board can't tell about.
  assert.deepEqual(later([card(1, 'building', null), card(2, 'ready', docs)]), {});
});

test('a card that waits for you and a merged pull request hold nothing up', () => {
  const files = [a, b, c];
  const next = card(9, 'ready', files);
  for (const running of [
    card(1, 'review', files, { pr: pr(5), autoMerge: waitsForYou }),
    card(1, 'review', files, { pr: pr(5), autoMerge: { on: false, blocks: [] } }),
    card(1, 'building', files, { pr: pr(5, [], { state: 'MERGED' }) }),
    card(1, 'done', files),
    card(1, 'brief', files),
  ]) {
    assert.deepEqual(later([running, next]), {}, running.column);
  }
  assert.equal(isRunning(card(1, 'review', files, { pr: pr(5), autoMerge: goes })), true);
  assert.deepEqual(later([card(1, 'review', files, { pr: pr(5), autoMerge: goes }), next]), { 9: 'AB-1' });
});

test('work that waits on a ticket never holds that ticket up, also through another', () => {
  const files = [a, b, c];
  const needs = (number) => ({ waitsOn: [{ number }] });
  const ready = card(9, 'ready', files);
  assert.deepEqual(later([ready, card(1, 'prereview', files, needs(9))]), {});
  assert.deepEqual(later([ready, card(1, 'prereview', files, needs(2)), card(2, 'ready', [d], needs(9))]), {});
  assert.deepEqual(later([ready, card(1, 'prereview', files, needs(8))]), { 9: 'AB-1' });
});

test('a file that is only in the pull request counts', () => {
  const running = card(1, 'building', [a], { pr: pr(5, [b, c]) });
  assert.deepEqual(later([running, card(2, 'ready', [a, b, c])]), { 2: 'AB-1' });
});

test('a ticket without files starts only when nothing runs, and nothing starts next to it', () => {
  assert.deepEqual(later([card(1, 'ready', null)]), {});
  const held = startsLater([card(1, 'building', [a]), card(2, 'ready', null)]).get('2');
  assert.equal(startText(held), 'The ticket doesn’t say which files it touches.');
  assert.deepEqual(waitLines(held), []);
  const next = startsLater([card(1, 'building', null), card(2, 'ready', [d])]).get('2');
  assert.equal(startText(next), 'Starts after AB-1');
  assert.deepEqual(waitLines(next), ['The board can’t tell which files AB-1 touches.']);
  // The first that may start is running for the next one, also when it names no files.
  assert.deepEqual(later([card(1, 'ready', null), card(2, 'ready', [d])]), { 2: 'AB-1' });
});

test('a pull request the board can’t see all paths of is one it can’t tell about', () => {
  for (const more of [{ filesComplete: false }, { filesMoved: true }]) {
    assert.deepEqual(later([card(1, 'building', [a], { pr: pr(5, [a], more) }), card(2, 'ready', [d])]), { 2: 'AB-1' });
  }
});

test('the tickets of one pull request are one piece of work, and one without a ticket goes by its files', () => {
  const bundle = [card(1, 'prereview', [a], { pr: pr(5, [a]) }), card(2, 'prereview', [b], { pr: pr(5, [a]) }), card(3, 'building', [c])];
  assert.deepEqual(later([...bundle, card(9, 'ready', [a, b, c])]), {});
  const loose = { id: 'pr-7', number: null, key: null, column: 'prereview', body: '', waitsOn: [], pr: pr(7, [a, b, c]) };
  assert.deepEqual(later([loose, card(9, 'ready', [a, b, c])]), { 9: 'PR #7' });
});

test('of three that share one file with each other all may start, a fourth waits; of two that share three, one', () => {
  const three = [card(1, 'ready', [a, b]), card(2, 'ready', [a, c]), card(3, 'ready', [b, c])];
  assert.deepEqual(later(three), {});
  assert.deepEqual(later([...three, card(4, 'ready', [a, b, c])]), { 4: 'AB-1 AB-2 AB-3' });
  assert.deepEqual(later([card(2, 'ready', [a, b, c]), card(1, 'ready', [a, b, c])]), { 2: 'AB-1' });
});

test('the tickets are looked at in order: priority, then what frees most, then the number', () => {
  const same = [a, b, c];
  const frees = { unblocks: [{ id: '7' }] };
  const blocked = card(7, 'ready', [d], { waitsOn: [{ number: 3 }] });
  assert.deepEqual(Object.keys(later([card(1, 'ready', same), card(3, 'ready', same, frees), blocked])), ['1']);
  // A ticket that is done is freed by nobody.
  assert.deepEqual(Object.keys(later([card(1, 'ready', same), card(3, 'ready', same, frees), card(7, 'done', [d])])), ['3']);
  assert.deepEqual(Object.keys(later([card(1, 'ready', same, frees), card(3, 'ready', same, { priority: 'Epic first' }), blocked])), ['1']);
  // One that waits on another ticket can't start anyway: it is not looked at.
  assert.deepEqual(later([card(1, 'building', same), card(7, 'ready', same, { waitsOn: [{ number: 3 }] })]), {});
});

/* ---------- a conflict waits its turn ---------- */

const NOW = Date.parse('2026-03-01T12:00:00Z');
const ago = (ms) => NOW - ms;
const finding = (severity) => ({ severity, title: severity, advice: { do: 'now' } });
/** A card that auto-fix sends back for a conflict: in Building, and in `send`. */
const conflicted = (number, more = {}) => card(number, 'building', [a], { goesBack: true, reportCurrent: true, pr: pr(number, [a], { mergeable: 'CONFLICTING' }), ...more });
const sendOf = (...list) => new Map(list.map((x) => [x.pr.number, { send: null, points: { alone: true } }]));
const turnsOf = (cards, more = {}) => {
  const send = more.send ?? sendOf(...cards.filter((x) => x.goesBack));
  return Object.fromEntries(conflictTurns(cards, { blocksOf: () => [{ id: 'conflict' }, { id: 'goes-back' }], now: NOW, ...more, send }));
};

test('a conflict waits as long as another pull request can be merged by itself', () => {
  const ready = card(2, 'review', [d], { pr: pr(2), autoMerge: goes });
  assert.deepEqual(turnsOf([conflicted(1), ready]), { 1: { why: 'merge', for: 'AB-2' } });
  assert.deepEqual(turnsOf([conflicted(1), { ...ready, autoMerge: waitsForYou }]), {});
});

test('a conflict waits for a pull request in Pre-review in the same code, at most two hours, and not for Building', () => {
  const reviewed = card(2, 'prereview', [a], { pr: pr(2, [a]) });
  const since = { 1: ago(TURN_WAITS - 1) };
  assert.deepEqual(turnsOf([conflicted(1), reviewed], { since }), { 1: { why: 'review', for: 'AB-2' } });
  assert.deepEqual(turnsOf([conflicted(1), reviewed], { since: { 1: ago(TURN_WAITS) } }), {});
  assert.deepEqual(turnsOf([conflicted(1), reviewed]), {}, 'not known since when: it does not wait for this');
  assert.deepEqual(turnsOf([conflicted(1), { ...reviewed, column: 'building' }], { since }), {});
  assert.deepEqual(turnsOf([conflicted(1), card(2, 'prereview', [d], { pr: pr(2, [d]) })], { since }), {}, 'other code');
  assert.deepEqual(turnsOf([conflicted(1), card(2, 'prereview', null, { pr: pr(2, [], { filesComplete: false }) })], { since }), { 1: { why: 'review', for: 'AB-2' } });
  assert.deepEqual(turnsOf([conflicted(1), { ...reviewed, waitsOn: [{ number: 1 }] }], { since }), {}, 'it waits on this one');
});

test('of two conflicts in the same code one goes first: what merges by itself afterwards, then the lowest number', () => {
  const two = [conflicted(2), conflicted(1)];
  const since = { 1: ago(0), 2: ago(0) };
  assert.deepEqual(turnsOf(two, { since }), { 2: { why: 'order', for: 'AB-1' } });
  const blocksOf = (x) => (x.number === 1 ? [{ id: 'conflict' }, { id: 'sensitive' }] : [{ id: 'conflict' }, { id: 'goes-back' }]);
  assert.deepEqual(turnsOf(two, { blocksOf }), { 1: { why: 'order', for: 'AB-2' } });
});

test('one request for a conflict at a time, until a report on a newer commit, at most two hours', () => {
  const asked = (more = {}) => ({ 2: [{ headSha: 'old', requestedAt: new Date(ago(TURN_WAITS - 1)).toISOString(), request: { conflict: { base: 'main' }, findings: [] }, ...more }] });
  const other = card(2, 'building', [d], { reportCurrent: false, pr: pr(2, [d]) });
  const held = { 1: { why: 'request', for: 'AB-2' } };
  assert.deepEqual(turnsOf([conflicted(1), other], { attempts: asked() }), held);
  assert.deepEqual(turnsOf([conflicted(1), { ...other, reportCurrent: true, pr: pr(2, [d], { headSha: 'old' }) }], { attempts: asked() }), held, 'no new commit');
  assert.deepEqual(turnsOf([conflicted(1), { ...other, reportCurrent: true }], { attempts: asked() }), {}, 'reviewed again');
  assert.deepEqual(turnsOf([conflicted(1), other], { attempts: asked({ requestedAt: new Date(ago(TURN_WAITS)).toISOString() }) }), {});
  assert.deepEqual(turnsOf([conflicted(1), other], { attempts: asked({ withdrawn: 'x' }) }), {});
  assert.deepEqual(turnsOf([conflicted(1), other], { attempts: asked({ request: { conflict: { base: 'main' }, findings: [finding('important')] } }) }), {});
  assert.deepEqual(turnsOf([conflicted(1), { ...other, pr: pr(2, [d], { state: 'MERGED' }) }], { attempts: asked() }), {});
});

test('only a conflict that goes back waits: not one with an important finding, and not one that is asked already', () => {
  const ready = card(2, 'review', [d], { pr: pr(2), autoMerge: goes });
  const one = conflicted(1);
  assert.deepEqual(turnsOf([one, ready], { send: new Map([[1, { send: null, points: { alone: false } }]]) }), {});
  assert.deepEqual(turnsOf([one, ready], { send: new Map([[1, { send: { n: 1 }, points: { alone: true } }]]) }), {});
  assert.deepEqual(turnsOf([{ ...one, goesBack: false }, ready], { send: sendOf(one) }), {}, 'the board can’t ask now');
});

test('a conflict without an important finding is one of its own, with the minor findings to fix now', () => {
  const report = (findings) => ({ headSha: 'new', findings });
  const points = (findings, mergeable = 'CONFLICTING') => pointsNow({ pr: pr(5, [], { mergeable, baseRefName: 'main' }), report: report(findings) });
  assert.deepEqual([points([finding('minor')]).alone, points([finding('minor')]).findings], [true, [0]]);
  assert.equal(points([finding('important')]).alone, false);
  assert.equal(points([finding('minor')], 'MERGEABLE').alone, false);
  assert.equal(conflictOnly({ conflict: { base: 'main' }, findings: [finding('minor')] }), true);
  assert.equal(conflictOnly({ conflict: { base: 'main' }, securityFindings: [finding('important')] }), false);
  assert.equal(conflictOnly({ findings: [] }), false);
});

test('a conflict that waits its turn stays in Building, says for what, and no request is made', () => {
  const cards = [conflicted(1, { turn: { who: 'coder', line: 'goes back to the coder', since: 'then' } }), conflicted(3)];
  const send = sendOf(...cards);
  holdTurns(cards, send, new Map([[1, { why: 'order', for: 'AB-3' }]]));
  assert.deepEqual([...send.keys()], [3]);
  assert.deepEqual([cards[0].column, cards[0].goesBack, cards[0].conflictWaits], ['building', undefined, { why: 'order', for: 'AB-3' }]);
  assert.deepEqual(cards[0].turn, { who: null, line: `${TURN_LINE}, after AB-3`, since: 'then' });
  assert.equal(cards[1].goesBack, true);
});
