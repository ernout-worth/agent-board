// The two periods of the numbers on Team (AB-127), in whole days of this computer.
process.env.TZ = 'Europe/Amsterdam';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { periodOf, periodsAt } from '../src/periods.mjs';

const at = (text) => new Date(text).getTime();

test('today and the 13 days before it, and the 14 days before those, from midnight to midnight', () => {
  const p = periodsAt(at('2026-05-28T15:30'));
  assert.deepEqual(p, { last: { from: at('2026-05-15T00:00'), to: at('2026-05-29T00:00') }, before: { from: at('2026-05-01T00:00'), to: at('2026-05-15T00:00') } });
  assert.equal(periodOf(at('2026-05-15T00:00'), p), 'last');
  assert.equal(periodOf(at('2026-05-14T23:59:59.999'), p), 'before');
  assert.equal(periodOf(at('2026-05-01T00:00'), p), 'before');
  assert.equal(periodOf(at('2026-04-30T23:59:59.999'), p), null);
  assert.equal(periodOf('2026-05-28T23:59:00+02:00', p), 'last');
  assert.equal(periodOf(at('2026-05-29T00:00'), p), null);
  assert.equal(periodOf(null, p), null);
});

test('a day of 23 or 25 hours is one day', () => {
  // Summer time began on 29 March 2026 and ended on 25 October 2026.
  const spring = periodsAt(at('2026-04-05T12:00'));
  assert.deepEqual([spring.last.from, spring.before.from], [at('2026-03-23T00:00'), at('2026-03-09T00:00')]);
  assert.equal((spring.last.to - spring.last.from) / 3_600_000, 14 * 24 - 1);
  const autumn = periodsAt(at('2026-11-01T00:30'));
  assert.deepEqual([autumn.last.from, autumn.last.to], [at('2026-10-19T00:00'), at('2026-11-02T00:00')]);
});
