// "Security report" in a ticket's panel: it says "still to come" only where a report will come. Invented tickets only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { securitySection } from '../public/report-view.js';

const show = (card) => securitySection({ securityReport: null, securityCurrent: false, securitySessions: [], ...card }, () => 'now', (m) => m, () => '');

// Whether a security review belongs to the ticket is `securityBelongs` (src/board.mjs); test/security-wait.test.mjs has its table.
test('a ticket with a security review and no report is told a report is still to come', () => {
  assert.match(show({ securityReview: true }), /still to come/);
});

test('without a security review nothing is said about a report', () => {
  assert.equal(show({}), '');
});

test('a report that exists is shown, whatever the role says now', () => {
  const html = show({ securityReport: { summary: 'Fine.', findings: [], model: 'm', createdAt: 1 }, securityCurrent: true });
  assert.match(html, /Fine\./);
  assert.doesNotMatch(html, /still to come/);
});

test('a security report that can’t be read is said as that, and never as still to come', () => {
  for (const securityReview of [true, false]) {
    const html = show({ securityUnreadable: true, securityReview });
    assert.match(html, /The security report is there but can’t be read\./);
    assert.doesNotMatch(html, /still to come/);
  }
});
