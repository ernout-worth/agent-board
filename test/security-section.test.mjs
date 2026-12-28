// "Security report" in a ticket's panel: it says "still to come" only where a report will come. Invented tickets only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { securitySection } from '../public/report-view.js';

const show = (card, roleOn) => securitySection({ securityReport: null, securityCurrent: false, securitySessions: [], sensitive: false, ...card }, () => 'now', (m) => m, () => '', roleOn);

test('a sensitive ticket where the security role is on is told a report is still to come', () => {
  assert.match(show({ sensitive: true }, true), /still to come/);
});

test('no security role, or a ticket that is not sensitive: nothing is said about a report', () => {
  assert.equal(show({ sensitive: true }, false), '');
  assert.equal(show({ sensitive: true }), '');
  assert.equal(show({ sensitive: false }, true), '');
});

test('a report that exists is shown, whatever the role says now', () => {
  const html = show({ securityReport: { summary: 'Fine.', findings: [], model: 'm', createdAt: 1 }, securityCurrent: true }, false);
  assert.match(html, /Fine\./);
  assert.doesNotMatch(html, /still to come/);
});

test('a security report that can’t be read is said as that, and never as still to come', () => {
  for (const [sensitive, roleOn] of [[true, true], [false, true], [true, false], [false, false]]) {
    const html = show({ securityUnreadable: true, sensitive }, roleOn);
    assert.match(html, /The security report is there but can’t be read\./);
    assert.doesNotMatch(html, /still to come/);
  }
});
