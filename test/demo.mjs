// Invented data that fills every column. Used by `npm run demo` and by the tests.
// The demo moves one ticket every 20 seconds, to show cards changing column (AGENT_BOARD_DEMO_STILL=1 stops that).
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { fixRequest, reviewAnswerRequest } from '../src/actions.mjs';
import { choiceFrom } from '../src/choices.mjs';
import { releasesOf } from '../src/releases.mjs';
import { ticketsOfPoints } from '../src/test-points.mjs';
import { markedText, shortOf } from '../src/short.mjs';
import { PROTOTYPE_PORT } from './demo-prototype.mjs';
import { NONE, demoReleasesData, releaseDoc } from './demo-releases.mjs';
import { extraReview } from '../src/extra-review.mjs';
import { groupsOf, readBaselines, readDocs, statusKind, statusOf, summaryOf, titleOf } from '../src/docs.mjs';
import { parseBaselines } from '../public/baselines.js';
import { localDay, termDue } from '../public/baselines-again.js';
import { summaryOf as baselinesAt, trendsOf } from '../src/baseline-history.mjs';

import { ideaTitle } from '../src/ideas.mjs';
import { titleOf as sessionTitle } from '../src/session-titles.mjs';
import { playStage } from '../src/pause.mjs';
import { demoLooked, demoPlans, demoTeamData, demoTeamTests, demoTokens, demoTurns } from './demo-team.mjs';

const REPO = 'example/demo';
const now = Date.now();
const hours = (n) => new Date(now - n * 3600e3).toISOString();
const sha = (c) => c.repeat(40);

/** The invented account the demo's board reads with: what it opened is the user's own work. */
const OWNER = 'demo-owner';

export function issue(number, title, over = {}) {
  return {
    number, title, url: `https://github.com/${REPO}/issues/${number}`, state: 'OPEN', stateReason: null,
    body: '', createdAt: hours(50), updatedAt: hours(5), closedAt: null, labels: ['build'], author: OWNER, ...over,
  };
}
const HOURS = {
  path: 'content/contact.md', status: 'modified',
  patch: '@@ -3,4 +3,4 @@\n ## Opening hours\n-Monday to Friday: 9:00 to 17:00\n-Saturday: closed\n+Monday to Friday: 8:30 to 17:30\n+Saturday: 10:00 to 13:00\n Closed on public holidays.',
};
const TYPO = { path: 'content/delivery.md', status: 'modified', patch: '@@ -1 +1 @@\n-We deliver on weekdys.\n+We deliver on weekdays.' };
export function pull(number, title, over = {}) {
  return {
    number, title, url: `https://github.com/${REPO}/pull/${number}`, state: 'OPEN', isDraft: false, body: '',
    createdAt: hours(4), updatedAt: hours(2), mergedAt: null, additions: 120, deletions: 14, changedFiles: 6, files: ['src/demo.ts'], filesComplete: true, filesMoved: false, restComplete: true, closesElsewhere: false, intoMain: true, mergeQueue: false,
    baseRefName: 'main', mergeable: 'MERGEABLE', author: OWNER, fromFork: false, headOwner: OWNER, branch: `feature/pr-${number}`, headSha: sha('a'), closes: [], checks: [{ name: 'build', result: 'SUCCESS', url: null }], ...over,
  };
}
export function session(id, title, over = {}) {
  return {
    id: `local_${id}`, title, branch: null, model: 'claude-sonnet-5-5', effort: 'medium', isArchived: false,
    createdAt: now - 7200e3, lastActivityAt: now - 240e3, link: `claude://claude.ai/epitaxy/local_${id}`, ...over,
  };
}

const MAP = '# When someone orders\n1. **Order.** A customer orders in the shop.\n2. **Pack.** The order goes to the warehouse.\n\n# When a customer sends something back\n3. **Announce.** The customer says what comes back.\n4. **Receive.** The warehouse says it arrived.\n\n# When shop staff change a price\n5. **Change.** The new price shows in the catalogue.\n\n# When the stock runs out\n6. **Sold out.** The product can no longer be picked.\n\n# Parts\n\n## Customer\nBuys things.\n- place: left, outside\n\n## Shop staff\nKeep the prices and the stock.\n- place: left, outside\n- to Catalogue: prices and stock [5]\n\n## Shop\nShows the products and takes the order.\n- place: middle, module\n- from Customer: order [1]\n- to Warehouse: what to pack [2]\n- stories: DEMO\n\n## Catalogue\nKeeps the products.\n- place: in Shop, module\n- runs: Web server\n- to Cart: the price and the stock [6]\n\n## Cart\nHolds what a customer picked.\n- place: in Shop, module\n- runs: The phone of the customer\n- to Checkout: what was picked [1]\n\n## Checkout\nTakes the order and the payment.\n- place: in Shop, module\n- runs: web server\n- does: Takes a cart to a paid order\n- never: Store a card number\n- to Accounts: who ordered\n- to Payment provider: the amount [1]\n- from Payment provider: paid or not\n- to Orders and stock: the order\n- from Shop: how to deliver\n- from Catalogue: the price\n- to Mail: the receipt [2]\n\n## Accounts\nSigns a customer in.\n- place: in Shop, module\n- runs: Web server\n\n## Mail\nSends the mails.\n- place: in Shop, module\n- runs: Mail server\n\n## Orders and stock\nWhat the shop keeps: orders, customers, prices and stock.\n- technical: `db`\n- place: in Shop\n- runs: Database server\n\n## Warehouse\nPacks the order.\n- place: right, outside\n- to Shop: what came back [4]\n\n## Payment provider\nTakes the payment on its own page.\n- place: right, outside\n\n# Decisions\n- [0001](adr/0001-use-email-for-sign-in.md) Shop: Do I need an account to order? No. An email address is enough.\n- 0004 Warehouse: Can an order still change once it is packed? No. A packed order is final.\n\n# Open questions\n- Shop: How long may a customer send something back?\n  - Recommendation: 30 days.\n  - 14 days, what the law asks.\n- Warehouse: How does it say that something is sold out? [gap]\n  1. It shows “sold out” on the page.\n  2. It sends the buyer an e-mail.\n- Customer: May someone order without giving a phone number?\n  - Recommendation: Yes, the number is optional.\n  - No, the courier needs it.\n- Checkout: Which countries do we send to?\n- Mail: Do we send a mail when an order is late?\n';
// An answer that is on its way, so the row under "Waiting for you" counts two of the three questions with options.
const ASKED_BEFORE = { n: 1, kind: 'answer', tab: 'specs', path: 'docs/map.md', question: 'Customer: May someone order without giving a phone number?', title: 'May someone order without giving a phone number?', choice: 'Yes, the number is optional.', advised: true, own: '', text: 'Yes, the number is optional.', issue: 199, status: 'taken' };

// An answer that goes along with a ticket that is still to be started.
const ALONG = { n: 4, kind: 'answer', tab: 'specs', path: 'docs/map.md', question: 'Mail: Do we send a mail when an order is late?', title: 'Do we send a mail when an order is late?', choice: null, advised: false, own: 'Yes, one short mail.', text: 'Yes, one short mail.', issue: 196, status: 'taken', ticket: 7 };

/** The demo makes a pull request for a request by itself, except where the team has to do real work first. */
const followed = (r) => r.kind !== 'ticket' && r.kind !== 'check';

// An invented threat model for the demo shop: nine attacks, with a measure in every state.
const SECURITY = [
  '# Security of the demo shop',
  '',
  'Updated: 2026-12-09, by the security specialist.',
  '',
  '## How security works',
  '- Login: by an email address and a one-time link. The shop keeps no passwords for customers.',
  '- Rights: the warehouse only reads orders.',
  '',
  '## Risks and what we do about them',
  'Threat model: updated 2026-12-09, because the plan “Gift wrapping” brought a new kind of sensitive data: the text a customer writes on the card',
  'Looked at as a whole: 2026-12-01',
  '',
  '### Risk 1: A customer pays less than the price',
  '- Who: any customer',
  '- Wants: an order for less money',
  '- Part: Checkout, Cart',
  '- Chance: high. The price travels through the customer\'s own browser, so anyone can try to send another one.',
  '- Impact: medium. Money lost per order, and no data of other people.',
  '- Estimated: 2026-12-09',
  '- Measure: The server calculates every amount again at payment. [built, seen 2026-12-09] Proof: [ADR-0003](adr/0003-prices-in-cents.md), the test "a changed price is refused"',
  '- Measure: A discount code is checked on the server, once per order. [ticket #1] Proof: #1',
  '- Measure: A test that tries to change the price in the page. [ticket #3] Proof: #3',
  '',
  '### Risk 2: A customer reads the orders of someone else',
  '- Who: a customer who is logged in',
  '- Wants: names, addresses and orders of other customers',
  '- Part: Accounts',
  '- Chance: medium. The number of an order is in the address of its page.',
  '- Impact: high. Names and addresses of other people.',
  '- Estimated: 2026-12-09',
  '- Measure: Every order is looked up by the signed-in customer. [built, seen 2026-12-09] Proof: the order lookup',
  '- Measure: Order numbers cannot be guessed. [built, seen 2026-12-09] Proof: the order number generator',
  '',
  '### Risk 3: Card data leaks from the shop',
  '- Who: someone who gets into the server of the shop',
  '- Wants: card numbers to use or sell',
  '- Part: Checkout',
  '- Chance: low. The shop never receives a card number.',
  '- Impact: high. Money of customers.',
  '- Estimated: 2026-12-09',
  '- Measure: The payment provider takes the card on its own page. [built, seen 2026-12-09] Proof: the checkout',
  '- Measure: No log keeps what the payment provider sends back. [built, seen 2026-12-09] Proof: the logging setup',
  '',
  '### Risk 4: A stranger logs in to the shop admin as a member of staff',
  '- Who: someone with a leaked or guessed password',
  '- Wants: to change prices and read every order',
  '- Part: Shop',
  '- Chance: high. Staff log in with a password only, and the shop admin opens from anywhere.',
  '- Impact: high. One account changes every price and reads every order and address.',
  '- Estimated: 2026-12-09',
  '- Measure: Every member of shop staff logs in with a second step.',
  '- Measure: The shop admin opens only from the address of the shop.',
  '',
  '### Risk 5: Someone orders more than there is in stock',
  '- Who: a buyer who orders many at once, by hand or with a program',
  '- Wants: stock the shop cannot deliver',
  '- Part: Cart, Catalogue',
  '- Chance: medium. Nothing stops the same order twice in a second.',
  '- Impact: medium. Orders that must be cancelled.',
  '- Estimated: 2026-12-09',
  '- Measure: The stock is lowered in the same step as the order. [built, seen 2026-12-09] Proof: the order step',
  '- Measure: The cart takes no more than there is. [built, seen 2026-12-09] Proof: the cart',
  '- Measure: A limit on how many one order can hold. [ticket #2] Proof: #2',
  '',
  '### Risk 6: Text typed in a search or form field is run as a command',
  '- Who: any visitor',
  '- Wants: to read or change data in the shop',
  '- Part: Catalogue',
  '- Chance: low. The shop asks its database with fixed questions.',
  '- Impact: high. Every record of the shop.',
  '- Estimated: 2026-12-09',
  '- Measure: Questions to the database never hold typed text. [built, seen 2026-12-09] Proof: the database layer',
  '- Measure: Typed text is shown as text. [built, seen 2026-12-09] Proof: the page templates',
  '- Measure: A test tries the usual tricks. [built, seen 2026-12-09] Proof: the test "a typed command stays text"',
  '',
  '### Risk 7: Order mail goes to someone who is not the customer',
  '- Who: someone who knows the mail address of a customer',
  '- Wants: that customer\'s order mails and the links in them',
  '- Part: Whole product',
  '- Chance: medium. An address is typed once and never checked.',
  '- Impact: high. The links in a mail open the order.',
  '- Estimated: 2026-12-09',
  '- Measure: A new address is confirmed by mail first. [built, seen 2026-12-09] Proof: the sign-up step',
  '- Measure: A link in a mail stops working after a week. [ticket #193] Proof: #193',
  '',
  '### Risk 8: A gift text is used to send abuse',
  '- Who: a customer',
  '- Wants: to send someone abuse or a link in the name of the shop',
  '- Part: Checkout',
  '- Chance: low. Few people order a gift for a stranger.',
  '- Impact: medium. The shop looks bad.',
  '- Estimated: 2026-12-09',
  '- Measure: A gift text is short and holds no link. [built, seen 2026-12-09] Proof: the gift form',
  '',
  '### Risk 9: A member of staff sees more than the role allows',
  '- Who: someone of shop staff',
  '- Wants: to see or change what is only for the owner',
  '- Part: Shop, Accounts, Mail',
  '- Chance: low. There are two roles and both are small.',
  '- Impact: medium. Takings and addresses of customers.',
  '- Estimated: 2026-12-09',
  '- Measure: Every page of the shop admin asks for the role. [built, seen 2026-12-09] Proof: the admin pages',
  '- Measure: Only the owner sends mail to all customers. [built, seen 2026-12-09] Proof: the mail page',
  '- Measure: A test signs in as staff and tries every page. [built, seen 2026-12-09] Proof: the test "staff sees only its own pages"',
  '',
  '## Sensitive data',
  '- Email addresses and delivery addresses of customers.',
  '- Order history.',
  '',
  '## Open',
  '- How long do we keep the orders of a customer who left?',
  '- May the warehouse see the text on a gift card?',
  '',
].join('\n');

// A long baseline that does not exist: 168 invented items in four groups, with every outcome. In each group its subjects, what every
// subject asks, and the outcome of each item by its letter in LONG_OUTCOMES.
const LONG_GROUPS = [
  ['Agreements', ['suppliers', 'the payment service', 'the delivery service', 'returned parcels', 'gift cards', 'old orders', 'the phone line', 'the newsletter', 'photos of products', 'discount codes', 'the shop calendar', 'borrowed laptops', 'lost keys', 'visitors', 'new shops', 'closing a shop', 'temporary staff', 'the cleaning service', 'spare parts', 'printed labels', 'complaints', 'reviews by customers', 'the yearly count', 'insurance', 'the emergency plan', 'the lawyer', 'translations', 'the paper archive'],
    [(x) => `Written agreements about ${x}`, (x) => `Someone who answers for ${x}`, (x) => `A yearly look at ${x}`],
    'gceeecwepceecneepcenecwepcdeecneepceecwepcneecepneecdeepceecwenpceeencepneeecpceenwd'],
  ['People', ['a first day', 'a last day', 'the till', 'strange letters', 'passwords', 'the phone', 'a break-in', 'a broken parcel'],
    [(x) => `A short lesson about ${x}`, (x) => `A card on the wall about ${x}`], 'eeepeeneecneeeee'],
  ['Shops and warehouse', ['the front door', 'the back door', 'the safe', 'the windows', 'the stock room', 'the alarm', 'the cameras', 'the lights', 'the loading dock', 'the bins', 'the meter cupboard'],
    [(x) => `A lock or a watch on ${x}`, (x) => `A monthly walk past ${x}`], 'eedeeneedeeneedeeneede'],
  ['The webshop', ['signing in', 'the shop admin', 'paying', 'the basket', 'customer addresses', 'orders', 'gift cards', 'the search box', 'e-mails to customers', 'the stock numbers', 'copies of the data', 'the log', 'updates', 'the test shop', 'secret keys', 'photos', 'prices', 'returns', 'the delivery calendar', 'the app of the courier', 'reports', 'the settings', 'old accounts'],
    [(x) => `Only the right people reach ${x}`, (x) => `A warning when something is wrong with ${x}`], 'pgcncpcncpcncdcpcnpcncgcnpcncpcncecdcncpccnpcn'],
];
const LONG_NAME = 'Shop Security Baseline';
// A day this many months after today: what is not meant to be past stays ahead, whenever the demo is run.
const ahead = (months) => termDue(localDay(Date.now()), months);
const LONG_OUTCOMES = {
  g: () => 'gap', p: () => 'partly', n: () => 'not looked at', d: () => 'does not apply. The shop has none.',
  c: (i) => `covered. ${['Risk 2', '`src/orders.mjs`, `test/orders.test.mjs`', 'ADR-0005', 'Risk 3, `src/basket.mjs`'][i % 4]}${i % 9 ? '' : '. Check again: every 36 months, people come and go.'}`,
  e: (i) => `arranged elsewhere. ${[`Handbook of the shop owners. Until: ${ahead(3)}.`, `Handbook of the shop owners. Until: ${ahead(3)}.`, `Contract with the hosting party. Until: ${ahead(7)}.`, `Agreement with the landlord. Checked: 2026-11-30. Check again: every 36 months, it has no end date.`][i % 4]}`,
  w: () => 'covered. `src/admin.mjs`. Checked: 2026-11-30.',
};
const longBaseline = () => [
  `## [${LONG_NAME}](https://example.org/shop-security-baseline), version 1.0`,
  'Compared: 2026-08-28, by the security specialist.',
  ...LONG_GROUPS.flatMap(([group, subjects, asks, outcomes], g) => ['', `### ${group}`, ...subjects.flatMap((x, i) => asks.map((ask, j) => {
    const n = i * asks.length + j;
    const code = `${g + 5}.${String(i + 1).padStart(2, '0')}.${String(j + 1).padStart(2, '0')}`;
    return `- ${code} [${ask(x)}](https://example.org/shop-security-baseline/${code}): ${LONG_OUTCOMES[outcomes[n]](n)}`;
  }))]),
  '',
];

// The edition before, that a newer one took the place of.
const OLDER_TOP_10 = [
  ['Broken Access Control', 'covered. Risk 2'], ['Cryptographic Failures', 'covered. Risk 3'], ['Injection', 'covered. Risk 6'], ['Insecure Design', 'partly. Risk 1'],
  ['Security Misconfiguration', 'gap'], ['Vulnerable and Outdated Components', 'not looked at'], ['Identification and Authentication Failures', 'gap. Risk 4'],
  ['Software and Data Integrity Failures', 'covered. ADR-0005'], ['Security Logging and Monitoring Failures', 'partly'], ['Server-Side Request Forgery (SSRF)', 'does not apply. The shop fetches no address that a visitor gives.'],
].map(([name, said], i) => {
  const code = `A${String(i + 1).padStart(2, '0')}`;
  return `- ${code} [${name}](https://owasp.org/Top10/${code}_2021-${name.replace(/[()]/g, '').replace(/[ -]/g, '_')}/): ${said}`;
});

// An invented comparison of the demo shop with its baselines: every outcome and every state a baseline can have.
const BASELINES = [
  '# Security baselines of the demo shop',
  '',
  'Compared: 2026-12-12, by the security specialist.',
  '',
  '## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025',
  'Replaces: edition 2021.',
  '- A01 [Broken Access Control](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/): covered. Risk 2. Check again: every 120 months, rights are added with every feature.',
  '- A02 [Security Misconfiguration](https://top10.owasp.org/2025/A02_2025-Security_Misconfiguration/): partly. ADR-0006',
  '- A03 [Software Supply Chain Failures](https://top10.owasp.org/2025/A03_2025-Software_Supply_Chain_Failures/): not looked at',
  '  <!-- Question: Who decides that a new package may be used in the shop? Why: The code lists the packages and says nothing about who chose them. -->',
  '- A04 [Cryptographic Failures](https://top10.owasp.org/2025/A04_2025-Cryptographic_Failures/): covered. Risk 3',
  '- A05 [Injection](https://top10.owasp.org/2025/A05_2025-Injection/): covered. Risk 6',
  '- A06 [Insecure Design](https://top10.owasp.org/2025/A06_2025-Insecure_Design/): partly. Risk 1, ticket #3',
  '- A07 [Authentication Failures](https://top10.owasp.org/2025/A07_2025-Authentication_Failures/): gap. Risk 4',
  '- A08 [Software or Data Integrity Failures](https://top10.owasp.org/2025/A08_2025-Software_or_Data_Integrity_Failures/): covered. ADR-0005',
  '- A09 [Security Logging and Alerting Failures](https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/): gap',
  '- A10 [Mishandling of Exceptional Conditions](https://top10.owasp.org/2025/A10_2025-Mishandling_of_Exceptional_Conditions/): partly. Risk 5, ticket #2',
  '',
  '## [OWASP API Security Top 10](https://api-security.owasp.org/editions/2023/en/0x11-t10/), edition 2023',
  'Compared: 2026-09-01, by the security specialist.',
  '- API1 [Broken Object Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/): covered. Risk 2. Check again: every 3 months, addresses are added often.',
  '- API2 [Broken Authentication](https://api-security.owasp.org/editions/2023/en/0xa2-broken-authentication/): gap. Risk 4. Check again: every 3 months, addresses are added often.',
  '- API3 [Broken Object Property Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/): covered. Risk 1',
  '- API4 [Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/): gap. Ticket #2. Check again: every 3 months, addresses are added often.',
  '- API5 [Broken Function Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa5-broken-function-level-authorization/): partly. Risk 9',
  '- API6 [Unrestricted Access to Sensitive Business Flows](https://api-security.owasp.org/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/): partly. Risk 5. Check again: every 3 months, addresses are added often.',
  '- API7 [Server Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/): does not apply. The shop fetches no address that a visitor gives.',
  '- API8 [Security Misconfiguration](https://api-security.owasp.org/editions/2023/en/0xa8-security-misconfiguration/): partly. ADR-0006, ticket #52. Check again: every 3 months, addresses are added often.',
  '- API9 [Improper Inventory Management](https://api-security.owasp.org/editions/2023/en/0xa9-improper-inventory-management/): not looked at',
  '- API10 [Unsafe Consumption of APIs](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/): covered. Risk 3',
  '',
  '## [OWASP Top 10 for LLM Applications](https://genai.owasp.org/top-10-for-llm-applications-2026/), edition 2026',
  'Not compared: the shop works with no AI model, so this list does not fit.',
  '',
  '## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0',
  '- V1 [Encoding and Sanitization](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x10-V1-Encoding-and-Sanitization.md): covered',
  '- V2 [Validation and Business Logic](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x11-V2-Validation-and-Business-Logic.md): partly. Checked: 2026-09-01. Check again: every 3 months, forms change often.',
  '- V3 [Web Frontend Security](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md): covered',
  '- V4 [API and Web Service](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x13-V4-API-and-Web-Service.md): covered',
  '- V5 [File Handling](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x14-V5-File-Handling.md): does not apply. Nobody uploads a file.',
  '- V6 [Authentication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md): gap. Risk 4',
  '  <!-- Question: Do shop staff share one login at the till? Why: The code knows accounts, not who sits behind one. -->',
  '- V7 [Session Management](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md): partly. Ticket #7',
  '  <!-- Question: Does a till lock itself when a cashier walks away? Why: That is set on the computer itself, not in this code. -->',
  '- V8 [Authorization](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md): covered',
  '- V9 [Self-contained Tokens](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x18-V9-Self-contained-Tokens.md): does not apply. The shop uses none.',
  '- V10 [OAuth and OIDC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x19-V10-OAuth-and-OIDC.md): does not apply. Nobody signs in through another service.',
  '- V11 [Cryptography](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x20-V11-Cryptography.md): covered',
  '- V12 [Secure Communication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x21-V12-Secure-Communication.md): covered',
  '- V13 [Configuration](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x22-V13-Configuration.md): not looked at',
  '  <!-- Question: Who can change the settings of the live shop? Why: No file here says who has access to them. -->',
  '- V14 [Data Protection](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x23-V14-Data-Protection.md): covered',
  '- V15 [Secure Coding and Architecture](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x24-V15-Secure-Coding-and-Architecture.md): not looked at',
  '  <!-- Question: Does someone else read every change before it goes live? Why: The repository does not require it. -->',
  '  <!-- Answered by the user, 2026-12-18: “Yes, a second person reads it, also for a small fix.” -->',
  '- V16 [Security Logging and Error Handling](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md): gap. Ticket #999',
  '  <!-- Question: How long are the logs of the shop kept? Why: The code writes them and deletes nothing. -->',
  '  <!-- Answered by the user, 2026-12-18. The answer is not in this file. -->',
  '- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. The shop has no calls.',
  '',
  ...longBaseline(),
  '## [Parcel Safety List](https://example.org/parcel-safety), version 1.1',
  'Not compared yet.',
  '',
  '## [OWASP Top 10](https://owasp.org/Top10/), edition 2021',
  'Compared: 2026-10-03, by the security specialist.',
  ...OLDER_TOP_10,
  '',
  '## [Till Checklist](https://example.org/till-checklist), version 2',
  'No longer used since: 2026-11-02.',
  'Compared: 2026-05-04, by the security specialist.',
  '- T1.1 [The till locks by itself](https://example.org/till-checklist/T1.1): covered. Risk 2',
  '- T1.2 [Every cashier has a code](https://example.org/till-checklist/T1.2): gap',
  '- T2.1 [The till has no internet](https://example.org/till-checklist/T2.1): partly',
  '',
  '## Gaps',
  `- Shop staff log in with a password only. Items: OWASP Top 10 2025 A07, API2, V6. Follow-up: Risk 4`,
  '- Nothing limits how often someone can try to sign in. Items: API4. Follow-up: ticket #2',
  `- Nobody is warned when signing in or paying fails many times in a row. Items: OWASP Top 10 2025 A09, V16, ${LONG_NAME} 8.01.02. Follow-up: no risk yet`,
  '- There is no agreement on how fast a supplier must report a leak. Items: 5.01.01. Follow-up: the organisation.',
  '- Anyone in the office can open the log. Items: 8.12.01. Follow-up: no risk yet',
  '',
].join('\n');

// The versions of that file before this one (AB-308), newest first, with only what differs from now. The long list has gone
// every way there is, over two comparisons before; OWASP ASVS was compared again and nothing changed; the API list was
// compared once; and in the OWASP Top 10 of before one item could not be read.
/** The items of a list with what the file said then: for each { was, said, n }, the first `n` not taken yet that are `was` now. */
function saidThen(lines, changes) {
  const out = [...lines];
  const taken = new Set();
  for (const { was, said, n } of changes) {
    let left = n;
    for (const [i, line] of out.entries()) {
      if (!left || taken.has(i) || !line.startsWith('- ') || !line.includes(`): ${was}`)) continue;
      out[i] = `${line.slice(0, line.indexOf('): ') + 3)}${said}`;
      taken.add(i);
      left -= 1;
    }
  }
  return out;
}
/** The part of the file under this heading, compared on `date`. */
const listOn = (heading, date) => {
  const lines = BASELINES.split('\n');
  const from = lines.findIndex((l) => l.startsWith(heading));
  const to = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  return [lines[from], `Compared: ${date}, by the security specialist.`, ...lines.slice(from + 1, to).filter((l) => !l.startsWith('Compared'))];
};
const longThen = (date, changes) => saidThen(listOn(`## [${LONG_NAME}]`, date), changes);
// The long list at the two comparisons before this one, each said as it differs from the one after it.
const LONG_IN_MAY = longThen('2026-05-04', [
  { was: 'covered', said: 'gap', n: 2 }, { was: 'partly', said: 'gap', n: 2 }, { was: 'covered', said: 'partly', n: 3 },
  { was: 'gap', said: 'covered. Risk 2', n: 1 }, { was: 'partly', said: 'covered. Risk 2', n: 1 },
  { was: 'gap', said: 'not looked at', n: 1 }, { was: 'partly', said: 'not looked at', n: 4 }, { was: 'covered', said: 'not looked at', n: 6 },
  { was: 'arranged elsewhere', said: 'covered. Risk 3', n: 6 }, { was: 'does not apply', said: 'covered. Risk 3', n: 1 },
]);
const LONG_IN_JANUARY = saidThen([LONG_IN_MAY[0], 'Compared: 2026-01-12, by the security specialist.', ...LONG_IN_MAY.slice(2)], [
  { was: 'covered', said: 'gap', n: 4 }, { was: 'partly', said: 'gap', n: 2 }, { was: 'covered', said: 'not looked at', n: 5 }, { was: 'gap', said: 'covered. Risk 2', n: 1 },
]);
const BEFORE_BASELINES = [
  [
    ...saidThen(listOn('## [OWASP Top 10](https://top10', '2026-11-02'), [{ was: 'partly. ADR-0006', said: 'gap', n: 1 }, { was: 'not looked at', said: 'covered. Risk 1', n: 1 }, { was: 'gap. Risk 4', said: 'partly. Risk 4', n: 1 }, { was: 'covered. Risk 6', said: 'fine', n: 1 }]),
    ...listOn('## [OWASP ASVS]', '2026-10-03'),
    ...LONG_IN_MAY,
  ],
  LONG_IN_JANUARY,
].map((lines) => ({ lists: baselinesAt(parseBaselines(lines.join('\n'))) }));

const shopBaselines = () => {
  const doc = readBaselines({ defaultBranchRef: { name: 'main' }, baselines: { oid: createHash('sha1').update(BASELINES).digest('hex'), byteSize: BASELINES.length, isBinary: false, isTruncated: false, text: BASELINES } }, REPO);
  return { ...doc, trends: { version: doc.version, lists: trendsOf(parseBaselines(BASELINES), BEFORE_BASELINES) } };
};

// A file in the form of before the threat model, for the second project: one line per risk.
const OLD_SECURITY = [
  '# Security of the demo greenhouse',
  '',
  '## How security works',
  '- Login: none. The planner runs on one computer.',
  '',
  '## Risks and what we do about them',
  '- Someone opens the vents from outside. Against it: the climate computer listens on the home network only.',
  '- A sensor sends a wrong temperature and the plants get too warm. Against it: two sensors must agree before a vent closes.',
  '- The watering list is lost. Against it: a copy every night.',
  '',
  '## Sensitive data',
  '- The times someone is at home.',
  '',
  '## Open',
  '- Who may change the watering times?',
  '',
].join('\n');

// Two requests on documents of the demo that stay as they are: one the team has taken, and one whose pull request waits.
const ON_DOCS = [
  { n: 2, kind: 'change', tab: 'design', path: 'docs/design/colour.md', title: 'Colour', text: 'Also say what a chart does.', issue: 198, status: 'taken' },
  { n: 3, kind: 'change', tab: 'adr', path: 'docs/adr/0005-one-delivery-calendar.md', title: 'Delivery days come from one calendar', text: 'Count Saturday as a working day.', issue: 197, pr: 430, status: 'pr' },
];

// Items of a baseline that were asked to be checked again already.
const CHECK_BEFORE = { n: 5, kind: 'check', tab: 'security', path: 'docs/security-baselines.md', baseline: 'OWASP ASVS', edition: '5.0.0', codes: ['V2'], items: [{ code: 'V2', name: 'Validation and Business Logic' }], title: 'OWASP ASVS, version 5.0.0: V2', text: 'Check again: V2 Validation and Business Logic', issue: 195, status: 'new' };

/** A small invented screenshot: a day picker drawn in blocks, as a PNG. */
function demoShot() {
  const [width, height] = [320, 180];
  const rows = Buffer.alloc((width * 3 + 1) * height);
  const inside = (x, y, left, top, w, h) => x >= left && x < left + w && y >= top && y < top + h;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = inside(x, y, 0, 0, width, 28) ? [23, 50, 77] : inside(x, y, 24, 56, 272, 26) ? [251, 224, 220] : inside(x, y, 24, 92, 272, 26) || inside(x, y, 24, 128, 272, 26) ? [218, 227, 234] : [255, 255, 255];
      rows.set(colour, y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** Two invented test reports of the shop, newest first. */
const testReports = ({ walked, third }) => [
  {
    n: 2, brief: null, asked: 'Walk through ordering with a delivery day.', createdAt: hours(5), commit: walked, model: 'Sonnet', browser: 'Chrome',
    summary: 'Ordering with a delivery day works. One day is offered that should not be: a holiday that falls on a Monday.',
    note: 'Paying: the test page of the payment service was not there, so the tester stopped at the button “Pay”.',
    runs: [{ command: 'npm test', passed: 212, failed: 0 }, { command: 'npm run e2e', passed: 9, failed: 1 }],
    checked: ['A customer picks a delivery day from the next five working days.', 'The day stands on the confirmation and on the order page.'],
    findings: [
      { kind: 'question', status: 'open', title: 'Should a customer see why a day is missing?', plain: 'The brief does not say whether a skipped holiday gets a word of explanation.', why: 'Only you know what the shop wants.' },
      { kind: 'improvement', status: 'open', title: 'The day picker could name the weekday', plain: 'The list shows a date without its weekday.', why: 'A customer has to look up which day that is.' },
      { kind: 'bug', sure: false, status: 'open', title: 'The gift text stood twice in a mail', plain: 'In one of three orders the confirmation mail showed the gift text two times.', why: 'Seen once, so it may be the invented data.' },
      {
        kind: 'bug', sure: true, status: 'open', title: 'A holiday on a Monday can still be picked', plain: 'On a Monday that is a holiday, the list still offers that day.', why: 'The shop promises a day on which nobody delivers.',
        source: 'The steps to click through of DEMO-1.', steps: ['Start the shop with the invented data.', 'Set the date to the Friday before the holiday.', 'Put something in the cart and go to checkout.'],
        expected: 'The holiday is not offered.', seen: 'The holiday is the first day on the list.', width: 1280, evidence: { screenshot: 'day-picker.png' },
      },
    ],
  },
  { n: 1, brief: 'returns', asked: null, createdAt: hours(29), commit: third, model: 'Sonnet', browser: 'Chrome', summary: 'Returning an order works, but the reason a customer types is not kept.', note: 'Nothing was left out.', runs: [{ command: 'npm test', passed: 188, failed: 0 }], checked: ['A customer asks to return an order.'], findings: [{
    kind: 'bug', sure: true, status: 'open', title: 'The reason for a return is lost', plain: 'What a customer types as the reason does not stand on the order afterwards.', why: 'The shop cannot see why something came back.',
    source: 'The brief: the shop sees why an order was returned.', steps: ['Start the shop with the invented data.', 'Open an order and ask to return it.', 'Type a reason and send it.', 'Open the order again.'],
    expected: 'The reason stands on the order.', seen: 'The order says only that it is returned.', width: 390, evidence: { error: 'The request leaves without the field "reason".' },
  }, {
    kind: 'bug', sure: true, status: 'open', title: 'The return button stays after sending', plain: 'After a return is sent, the button to return the order is still there.', why: 'A customer may send the same return twice.',
    source: 'The brief: an order is returned once.', steps: ['Start the shop with the invented data.', 'Return an order.', 'Open the order again.'], expected: 'The button is gone.', seen: 'The button is still there.', width: 390,
  }] },
  // A branch that was tested and never merged: its code is in no build.
  { n: 3, brief: null, asked: 'Try the new search on its branch.', createdAt: hours(48), commit: sha('d'), model: 'Sonnet', browser: 'Chrome', summary: 'Searching works.', note: 'Nothing was left out.', runs: [{ command: 'npm test', passed: 190, failed: 0 }], checked: ['A search finds a product by name.'], findings: [] },
];

const TESTING_DOC = '# Testing\n\nThe tester walks through the shop on this computer, with invented data.\n\n## Start\n`npm run start:demo` opens the shop on a port of its own.\n\n## Screens\nThe shop and the cart, at 1280 and 390 wide.\n\n## Never\nNo real data and no production.\n';

// The invented releases of the demo shop, in test/demo-releases.mjs: its tickets and pull requests are part of the demo's issues and pull requests below.
const startedAt = new Date().toISOString();
const shop = () => (shopReleases ??= demoReleasesData({ repo: REPO, hours, issue, pull }));
let shopReleases;

const RAW_DOCS = [
  { id: 'adr', name: 'ADR', readme: '# Decisions\n\n## Accounts\n- [Use the email address to sign in](0001-use-email-for-sign-in.md)\n- [Customers sign in with a password](0004-password-sign-in.md)\n- [Mail goes out through one service](0006-one-mail-service.md)\n\n## Orders\n| Decision | Status |\n|---|---|\n| [Orders are never deleted](0002-orders-are-never-deleted.md) | Proposed |\n| [Delivery days come from one calendar](0005-one-delivery-calendar.md) | - |\n| [Gone](0099-missing.md) | - |\n', docs: [
    ['0001-use-email-for-sign-in.md', '# ADR-0001 · Use the email address to sign in\n\nStatus: Accepted\nPart: Accounts\n\n## In short\nA customer signs in with an email address. There is no separate user name to remember.\n\n## Decision\nA customer signs in with an email address. No separate user name.\n\n## Why\nPeople forget user names. See [the shop docs](../api.md).', 'Accepted'],
    ['0002-orders-are-never-deleted.md', '# ADR-0002 · Orders are never deleted\n\n**Status:** Proposed\n**Part:** Checkout, Cart\n\n## In short\nAn order is never deleted. A cancelled order stays visible, marked as cancelled.\n\n## Decision\nAn order is marked cancelled; its row stays.', 'Proposed'],
    ['0003-prices-in-cents.md', '# ADR-0003 · Prices are whole cents\n\nStatus: Accepted\nPart: Whole product\n\n## In short\nEvery amount is in whole cents. Only the screen shows euros with a comma.\n\n## Details\nA price is stored as a whole number of cents, so that a total never has a rounding error.', 'Accepted'],
    ['0004-password-sign-in.md', '# ADR-0004 · Customers sign in with a password\n\nStatus: Superseded by ADR-0001\n\nA customer chooses a password when they first order.', 'Superseded by ADR-0001'],
    ['0005-one-delivery-calendar.md', '# ADR-0005 · Delivery days come from one calendar\n\nStatus: Accepted\nPart: Checkout\n\nThe shop offers the next five working days, minus the holidays the shop staff keep.', 'Accepted'],
    ['0006-one-mail-service.md', '# ADR-0006 · Mail goes out through one service\n\nPart: Post office\n\nEvery mail to a customer is sent by the mail service, never by the shop itself.', null],
  ] },
  { id: 'design', name: 'Design system', readme: '# Design\n\n## Actions\n- [Buttons](buttons.md)\n\n## Look\n- [Colour](colour.md)\n', docs: [
    ['buttons.md', '# Buttons\n\nStatus: Accepted\nPart: Checkout, Cart\n\n## In short\nOne main button per screen. Its text says what happens next.\n\n## Details\nOne main button per screen. Its text says what happens next.\n\n- Never grey out a button without saying why.', null],
    ['colour.md', '# Colour\n\nPart: Whole product\n\nColour is never the only way to tell things apart.', null],
    ['spacing.md', '# Spacing\n\nSpace comes in steps of **eight pixels**, so that a screen has a rhythm.', null],
  ] },
  { id: 'security', name: 'Security', single: true, file: 'docs/security.md', docs: [
    ['security.md', SECURITY, null],
  ] },
];

/** Which documents of the demo had their short version checked: 'step' against what they say now, 'check' against something older. */
const CHECKED_SHORT = { 'docs/adr/0001-use-email-for-sign-in.md': 'step', 'docs/adr/0002-orders-are-never-deleted.md': 'check', 'docs/adr/0003-prices-in-cents.md': 'step', 'docs/design/buttons.md': 'step' };
const stamped = (path, text) => {
  if (!CHECKED_SHORT[path]) return text;
  const marked = markedText(text, '2026-12-14');
  return CHECKED_SHORT[path] === 'step' ? marked : marked.replace(/· [0-9a-f]+/, '· 000000000000');
};

/** The documents of the demo shop. `changes` maps a path to new text, or to null for a document that is gone. */
function docsOf(changes = {}) {
  return RAW_DOCS.map(({ readme, file, ...t }) => {
    const dir = t.id === 'adr' ? 'docs/adr/' : 'docs/design/';
    const docs = t.docs.flatMap(([name, text]) => {
      const path = file ?? `${dir}${name}`;
      const now = path in changes ? changes[path] : stamped(path, text);
      return now == null ? [] : [{ name, path, version: createHash('sha1').update(now).digest('hex'), title: titleOf(now, name), status: statusOf(now), statusKind: statusKind(statusOf(now)), summary: summaryOf(now), short: shortOf(now), text: now, url: `https://github.com/${REPO}/blob/main/${path}` }];
    });
    return { single: false, ...t, docs, groups: groupsOf(readme, docs.map((x) => x.name)) };
  });
}


// The open questions of the demo brief, as the lead writes them.
const RETURNS = [
  '- **How long may a customer send something back?** Counted from the day it arrives.\n  - Advies: 30 days.\n    - Most shops do this, see [the guide](https://example.com/returns).\n  - 14 days, as the law asks.',
  '- Who pays for sending it back? Advies: the customer, unless the shop made a mistake.',
];

/**
 * Older reviews of invented pull requests, so Home can show a kind that comes back (test, duplicate, bug)
 * and one that stayed away (convention). One entry: pull request -> the kinds of its findings, and which of them are in the security report.
 * Their numbers belong to them alone: no ticket, pull request, report or idea of the demo has one of them. They are lower than those of the demo's
 * own reviewed pull requests (421 and up), so the list on Home, which goes by number, is in order of date too. It shows 20, so there are few enough
 * that all of them fit.
 */
const OLDER = {
  401: ['convention', 'test'], 402: ['convention'], 403: ['convention', 'convention'], 404: ['convention', 'security'], 405: ['bug', 'docs'], 406: ['docs'], 407: ['docs'],
  408: ['bug'], 409: ['duplicate'], 410: ['test', 'duplicate'], 411: ['bug', null], 412: ['duplicate', 'security'], 413: ['test'], 414: ['test', 'duplicate'],
};
const SECURITY_OF = { 404: ['security'], 412: ['security'] };
function olderReports() {
  const report = (pr, kinds) => ({
    pr, headSha: sha('e'), model: 'claude-opus-5-5', createdAt: hours((415 - pr) * 20), wouldMerge: true, summary: `Demo report of an invented pull request ${pr}.`, checked: ['The diff against the ticket'],
    findings: kinds.map((kind, i) => ({ severity: 'minor', ...(kind ? { kind } : {}), title: `Invented finding ${i + 1}`, plain: 'Invented for the demo.', why: 'Only for the demo.', file: 'src/demo.ts', line: i + 1, comment: 'Invented.', status: i ? 'open' : 'fixed' })),
  });
  const reviews = Object.fromEntries(Object.entries(OLDER).map(([pr, kinds]) => [pr, report(Number(pr), kinds.filter((k) => k !== 'security'))]));
  const security = Object.fromEntries(Object.entries(SECURITY_OF).map(([pr, kinds]) => [pr, report(Number(pr), kinds)]));
  return { reviews, security };
}

// A ticket the user asked a fix for, after answering the reviewer's question: the ticket is the agent's again.
// It has an earlier pull request that was closed. The ticket after it was dropped.
const addressPull = () => pull(422, 'DEMO-51 · Address book', { closes: [51], branch: 'feature/demo-51-addresses', headSha: sha('9') });
const FIX_REPORT = () => ({
  pr: 422, headSha: sha('9'), model: 'claude-opus-5-5', createdAt: hours(3), wouldMerge: false, summary: 'Demo report. The address book works; one choice is yours.', checked: ['The diff against the ticket'],
  findings: [{
    severity: 'question', kind: 'choice', title: 'How many addresses may a customer keep?', plain: 'The ticket does not say. Now there is no limit.', why: 'The list needs an end.', file: 'src/addresses.ts', line: 7, comment: 'How many addresses may a customer keep?',
    options: [{ text: 'Ten', then: 'The coder adds the limit.', asks: 'fix', advice: true }, { text: 'No limit', then: 'Nothing changes.', asks: 'nothing', advice: false }], status: 'open',
  }, { severity: 'minor', kind: 'bug', title: 'An empty postcode is saved', plain: 'The form takes an address without a postcode.', why: 'A parcel cannot be sent to it.', file: 'src/addresses.ts', line: 30, comment: 'Ask for the postcode.', status: 'open' }],
});
const givenBefore = () => {
  const report = FIX_REPORT();
  return reviewAnswerRequest({ pr: addressPull(), report, headSha: report.headSha, question: report.findings[0].title, choice: 'Ten', answers: [] });
};

// Auto-fix (D90). With it off every ticket here waits in "Your review". With it on: 181 stays, as the board sent it back
// twice already, and 182 stays, as only minor findings are left after its round for them. Of the reviews further down,
// 429 (important findings and an open question) and 428 (minor findings to fix now) go back, and 423 (minor to leave) stays.
const AUTO = [
  { n: 181, pr: 434, name: 'Reorder a past order', sha: '1', part: 'Shop' },
  { n: 182, pr: 435, name: 'Print a packing slip', sha: '2', part: 'Warehouse' },
];
const autoFinding = (severity, title, now, more = {}) => ({ severity, kind: 'bug', title, plain: 'Invented for the demo.', ifLeft: 'Invented for the demo.', why: 'Only for the demo.', advice: { do: now ? 'now' : 'leave', because: 'Invented for the demo.' }, file: 'src/demo.ts', line: 3, comment: 'Invented.', status: 'open', ...more });
const AUTO_FINDINGS = {
  434: [autoFinding('important', 'A cancelled product is ordered again', true)],
  435: [autoFinding('minor', 'The slip has no page number', true)],
};
// A fix that changed only the text of its pull request (AB-290): no new commit, and the reviewer looked again. So it is in
// "Your review" with the request done. It changes .github/, so auto-merge leaves it alone.
const REWORDED = { n: 195, pr: 441, name: 'Say what a voucher does', sha: '9', part: 'Shop' };
const reworded = (status, createdAt) => ({
  pr: REWORDED.pr, headSha: sha(REWORDED.sha), model: 'claude-opus-5-5', createdAt, wouldMerge: status === 'resolved', part: REWORDED.part,
  about: ['The text about a voucher says how long it is good.', 'This belongs to the part Shop.'], verdictLine: status === 'resolved' ? 'It does what the ticket asks.' : 'The text of the pull request says too little.',
  summary: 'Demo report of a text about a voucher.', conventions: 'Read docs/conventions.md: nothing in it applied to this change.', checked: ['The diff against the ticket'],
  findings: [autoFinding('important', 'The pull request does not say what was tested', true, { kind: 'docs', file: undefined, line: undefined, status })],
});
const rewordedPull = () => pull(REWORDED.pr, `DEMO-${REWORDED.n} · ${REWORDED.name}`, { closes: [REWORDED.n], branch: `feature/demo-${REWORDED.n}`, headSha: sha(REWORDED.sha), files: ['.github/pull_request_template.md'] });
const autoIssues = () => [
  ...[...AUTO, ...MERGE, REWORDED].map((t) => issue(t.n, `DEMO-${t.n} · ${t.name}`, { body: t.sensitive ? `**Sensitive:** yes, ${t.sensitive}` : '**Sensitive:** no' })),
  issue(184, 'DEMO-184 · Number the pages of the packing slip', { body: '**Sensitive:** no' }),
];
// Auto-merge (D76). With it on: 436 may merge by itself, 437 is held by its open question and 438 by the checks it changes. 439 changes
// a dependency, so with the security role on it waits in Pre-review for the security report. Of the others, 434 is held by an
// important finding and 423 because its ticket is sensitive.
const MERGE = [
  { n: 185, pr: 436, name: 'Show the price per kilo', sha: '3', part: 'Shop', findings: () => [autoFinding('minor', 'The rounding stands in two places', false)] },
  { n: 186, pr: 437, name: 'Remember the last basket', sha: '4', part: 'Shop', findings: () => [{
    severity: 'question', kind: 'choice', title: 'How long is a basket kept?', plain: 'The ticket does not say. It is a week now.', why: 'The code needs one number.', file: 'src/basket.ts', line: 5, comment: 'How long is a basket kept?', status: 'open',
    options: [{ text: 'A week, as it is now', then: 'Nothing changes in this pull request.', asks: 'nothing', advice: true }, { text: 'A month', then: 'The coder changes the number.', asks: 'fix', advice: false }],
  }] },
  { n: 187, pr: 438, name: 'Run the tests on every push', sha: '5', part: 'Shop', files: ['.github/workflows/test.yml'], findings: () => [] },
  // Its check still runs, so it is in Your review and not asked of you (AB-275): e2e/checks-first.e2e.mjs reads it.
  { n: 189, pr: 440, name: 'Send a receipt again', sha: '7', part: 'Shop', checks: () => [{ name: 'build', result: 'IN_PROGRESS', url: null, since: new Date(Date.now() - 8 * 60_000).toISOString() }], findings: () => [] },
  // Sensitive and otherwise clean: "Almost all tickets" lets it go, "Ordinary tickets" holds it (AB-258).
  { n: 197, pr: 442, name: 'Stay signed in for a week', sha: 'c', part: 'Shop', sensitive: 'it changes how a customer signs in', findings: () => [] },
  { n: 188, pr: 439, name: 'Draw the stock as a chart', sha: '6', part: 'Warehouse', files: ['src/stock-chart.ts', 'package.json', 'package-lock.json'], findings: () => [] },
];
const mergeReports = () => Object.fromEntries(MERGE.map((t) => [t.pr, {
  pr: t.pr, headSha: sha(t.sha), model: 'claude-opus-5-5', createdAt: hours(0.4), wouldMerge: true, part: t.part,
  about: [`Invented work of the demo: ${t.name.toLowerCase()}.`, `This belongs to the part ${t.part}.`], verdictLine: 'It does what the ticket asks.',
  summary: `Demo report of ${t.name.toLowerCase()}.`, conventions: 'Read docs/conventions.md: nothing in it applied to this change.', checked: ['The diff against the ticket'], findings: t.findings(),
}]));
/** The security specialist looked at the sensitive ones, and found nothing. */
const mergeSecurity = () => Object.fromEntries(MERGE.filter((t) => t.sensitive).map((t) => [t.pr, {
  pr: t.pr, headSha: sha(t.sha), model: 'claude-opus-5-5', createdAt: hours(0.3), summary: `Demo security report of ${t.name.toLowerCase()}.`, checked: ['Who stays signed in'], findings: [],
}]));
/** As `node team.mjs own-ticket` saves it. */
const demoOwnTickets = () => ({ 435: [{ pr: 435, headSha: sha('2'), ticket: 184, titles: ['The slip has no page number'], at: hours(0.2) }] });
const autoPulls = () => [...AUTO, ...MERGE].map((t) => pull(t.pr, `DEMO-${t.n} · ${t.name}`, { closes: [t.n], branch: `feature/demo-${t.n}`, headSha: sha(t.sha), ...(t.files && { files: t.files }), ...(t.checks && { checks: t.checks() }) }));
const autoReports = () => Object.fromEntries(AUTO.map((t) => [t.pr, {
  pr: t.pr, headSha: sha(t.sha), model: 'claude-opus-5-5', createdAt: hours(0.5), wouldMerge: !AUTO_FINDINGS[t.pr].some((f) => f.severity === 'important'), part: t.part,
  about: [`Invented work of the demo: ${t.name.toLowerCase()}.`, `This belongs to the part ${t.part}.`], verdictLine: 'It does what the ticket asks, but for what is listed.',
  summary: `Demo report of ${t.name.toLowerCase()}.`, conventions: 'Read docs/conventions.md: nothing in it applied to this change.', checked: ['The diff against the ticket'], findings: AUTO_FINDINGS[t.pr],
}]));
/** What the board asked before, as `src/auto.mjs` saves it. `ago` in hours. */
const attemptOf = (pr, n, ago, minorOnly, title) => {
  const headSha = ['a', 'b'][n - 1].repeat(40);
  const requestedAt = hours(ago);
  return { pr, n, of: 2, headSha, requestedAt, minorOnly, request: { pr, headSha, requestedAt, status: 'sent', by: 'board', attempt: n, of: 2, findings: [{ title }], answers: [] } };
};
const demoAttempts = () => ({
  434: [attemptOf(434, 1, 30, false, 'A cancelled product is ordered again'), attemptOf(434, 2, 20, false, 'A cancelled product is ordered again')],
  435: [attemptOf(435, 1, 8, true, 'The slip has no address')],
});

// Invented designs, held here: the demo writes and reads no design folder. The shop has three, one of them for a brief;
// the small project has one flat folder, so its sketches have no design in their address.
const page = (title, ...lines) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;padding:24px;font:16px system-ui;background:#fff;color:#222"><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}</body>`;
const sketch = (folder, file, title, x, w = 390, h = 760) => ({ key: folder ? `${folder}/${file}` : file, file, title, w, h, x, y: 0 });
const design = (id, title, screens, brief = null, more = {}) => ({ id, title, brief, replaces: null, screens, proposal: null, changedAt: hours(2), ...more });
const DESIGNS = [
  design('account', 'Account', [sketch('account', 'sign-in.html', 'Sign in on a phone', 0)], null, { changedAt: hours(90) }),
  design('checkout', 'Checkout', [sketch('checkout', 'checkout.html', 'Checkout on a phone', 0), sketch('checkout', 'paid.html', 'Paid', 1)], 'ordering', { replaces: 'checkout-first', changedAt: hours(30) }),
  design('returns', 'Returns', [sketch('returns', 'form.html', 'The return form', 0), sketch('returns', 'label.html', 'The label to print', 1), sketch('returns', 'sent.html', 'Sent: what happens next', 2)], 'returns', { designer: true, proposal: 'proposal.md' }),
  // Replaced by the Checkout above, and one whose brief has only finished tickets: both stand under "Earlier".
  design('checkout-first', 'Checkout, first version', [sketch('checkout-first', 'one-page.html', 'Everything on one page', 0)], null, { changedAt: hours(900) }),
  design('skeleton', 'The first screens', [sketch('skeleton', 'start.html', 'An empty shop', 0)], 'skeleton', { changedAt: hours(1200) }),
];
const SMALL_DESIGNS = [design('sketches', 'sketches', [sketch(null, 'beds.html', 'The beds', 0, 1100, 800), sketch(null, 'watering.html', 'Watering', 1, 1100, 800)])];
const DESIGN_FILES = {
  demo: {
    'account/sign-in.html': page('Sign in', 'Invented screen of the demo shop.', 'Your e-mail address'),
    'checkout/checkout.html': page('Checkout on a phone', 'Invented screen of the demo shop.', 'Total: 24.00', 'Pay now'),
    'checkout/paid.html': page('Paid', 'Invented screen of the demo shop.', 'Thank you. Your order is on its way.'),
    'returns/form.html': page('Return an order', 'Invented screen of the demo shop.', 'What do you send back?'),
    'returns/label.html': page('Your label', 'Invented screen of the demo shop.', 'Print it and put it on the parcel.'),
    'returns/sent.html': page('Sent', 'Invented screen of the demo shop.', 'We tell you when it arrives.'),
    'returns/proposal.md': '# Returns\n\nAn invented proposal of the demo shop.\n\n- A customer chooses what goes back.\n- The shop gives a label.\n',
    'checkout-first/one-page.html': page('Checkout, first version', 'Invented screen of the demo shop.', 'Everything on one page'),
    'skeleton/start.html': page('An empty shop', 'Invented screen of the demo shop.', 'Nothing for sale yet.'),
  },
  greenhouse: {
    'beds.html': page('The beds', 'Invented screen of the demo greenhouse.', 'Tomatoes, basil, lettuce'),
    'watering.html': page('Watering', 'Invented screen of the demo greenhouse.', 'Water the plants at eight.'),
  },
};

const CLOSED = { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(20) };

const SHOP = { id: 'demo', name: 'Demo', code: 'D3M0', repo: REPO, dir: '.', designs: null, prototype: 'prototype', roles: ['security'], rolesOff: ['tester'] };

// The answers of the user about what the shop has set up (AB-213): one not needed and one agreed. Week Planner has one for later,
// the other projects have none.
const SHOP_ANSWERS = { tester: { answer: 'no' }, modules: { answer: 'yes' } };

// The tab Prototype (AB-112), all invented: three epics with twelve stories in every state, one story that is no longer
// in the prototype and one that the architect saw in the product. The other projects of the demo have no prototype.
const protoStory = (id, title, part, more = {}) => ({
  id, title, part, gone: false,
  does: [`You can ${title[0].toLowerCase()}${title.slice(1)}.`, 'The screen says at once what happened.'],
  where: `Shop → ${title}`,
  files: [`prototype/${id.toLowerCase()}.html`],
  product: { state: 'none', tickets: [], where: '', note: '' },
  ...more,
});
const DEMO_STORIES = {
  commit: '4c81d0e'.padEnd(40, '0'),
  createdAt: '2026-12-21T09:00:00Z',
  model: 'invented',
  start: {
    steps: [
      { text: 'Start it. It runs until you stop it with Ctrl+C.', command: 'node test/demo-prototype.mjs' },
      { text: 'Look at the two invented things the shop sells.', command: null },
    ],
    port: PROTOTYPE_PORT,
    note: '',
  },
  epics: [
    { name: 'Ordering', about: 'From a full cart to a paid order.', stories: [
      protoStory('P1', 'Put a product in the cart', 'Cart', { changes: [{ in: 2, kind: 'prototype', was: ['A click puts one of it in the cart.'], now: ['You say how many, and then put them in the cart.', 'The cart counts them at once.'] }] }),
      protoStory('P2', 'Pay for the cart', 'Checkout'),
      protoStory('P3', 'See the orders you placed', 'Checkout', { product: { state: 'part', tickets: [], where: '', note: 'The list shows no date and no total.' } }),
      protoStory('P4', 'Search in your orders', 'Checkout', { changes: [{ in: 2, kind: 'text', was: ['You can search on a number.'], now: ['You can search on a number or a name.'] }] }),
      protoStory('P5', 'Get a mail about a new order', 'Mail'),
    ] },
    { name: 'Gift wrapping', about: 'Ordering something as a gift.', stories: [
      protoStory('P6', 'Wrap one thing as a gift', 'Checkout'),
      protoStory('P7', 'Write a text for the card', 'Checkout'),
      protoStory('P8', 'Send a gift to someone else', 'Checkout'),
      protoStory('P9', 'Keep the price off the packing slip', 'Checkout'),
      protoStory('P13', 'Pay for wrapping with points', 'Checkout', { gone: true }),
    ] },
    { name: 'Catalogue', about: 'What the shop sells.', stories: [
      protoStory('P10', 'Browse the products', 'Catalogue', { product: { state: 'all', tickets: [], where: 'The page Products', note: '' } }),
      protoStory('P11', 'Filter the products', 'Catalogue'),
      protoStory('P12', 'See that a product is sold out', 'Catalogue'),
    ] },
  ],
  shared: [],
  quiet: [],
  note: 'The mail to the customer: the prototype shows it, and doesn’t send it.',
};
// Changed since the stories (AB-117), invented: two stories are touched and one file is new. The demo starts no Git.
const DEMO_COMPARED = {
  compared: true,
  branch: 'main',
  from: { commit: DEMO_STORIES.commit, at: DEMO_STORIES.createdAt },
  to: { commit: '9e27b40'.padEnd(40, '0'), at: '2026-12-30T14:00:00Z' },
  changed: ['prototype/p2.html', 'prototype/p6.html', 'prototype/evening.html'],
  dirty: false,
};
const demoPrototype = () => ({ folder: 'prototype', dir: '~/agent-board', there: true, read: { n: 2, note: null, stories: DEMO_STORIES }, since: { P13: '2026-12-14T09:00:00Z' }, days: { 2: DEMO_STORIES.createdAt }, compared: DEMO_COMPARED });

/** What a project has on this computer when there is nothing. */
const nothingLocal = () => ({ sessions: [], chats: [], found: true, reports: {}, problems: [], briefs: [], fixes: {}, answers: {}, approvals: {}, plans: [], security: {}, requests: [], reviewAnswers: {}, choices: [] });

const greenhouseDocs = () =>
  readDocs({ defaultBranchRef: { name: 'main' }, security: { oid: createHash('sha1').update(OLD_SECURITY).digest('hex'), byteSize: OLD_SECURITY.length, isBinary: false, isTruncated: false, text: OLD_SECURITY } }, 'example/greenhouse');

// Two epics for the compact board (AB-147): one with names that are long, and one with many tickets.
const LONG_NAMES = [
  'Open the roof vents by themselves when it is warmer inside than the plants of the season can stand',
  'Warn when the temperature_sensor_of_the_north_side_behind_the_water_barrel says nothing for an hour',
  'Keep a list of what was sown where, so next spring nobody has to guess which row held the leeks',
];
const MANY = ['Label', 'Weigh', 'Photograph', 'Count', 'Map'].flatMap((verb) => ['the tomato beds', 'the herb shelf', 'the seed trays', 'the water barrels', 'the compost heap'].map((what) => `${verb} ${what}`));
function greenhouseEpics() {
  const ticket = (number, name, over = {}) => ({ ...issue(number, `GH-${number} · ${name}`, { url: `https://github.com/example/greenhouse/issues/${number}`, ...over }), labels: ['build', 'status:ready'] });
  const epicOf = (number, name, numbers) => ({ ...issue(number, `GH · ${name}`, { url: `https://github.com/example/greenhouse/issues/${number}`, body: `## Tickets\n\n${numbers.map((n) => `- [ ] #${n}`).join('\n')}` }), labels: ['epic'] });
  const long = LONG_NAMES.map((name, i) => ticket(11 + i, name, i === 2 ? { body: '**Depends on:** #11' } : {}));
  const many = MANY.map((name, i) => ticket(21 + i, name, i < 6 ? { state: 'CLOSED', closedAt: hours(i < 2 ? 20 : 90) } : {}));
  return [...long, ...many, epicOf(10, 'Everything the two greenhouses behind the shed do by themselves, the whole season long', long.map((t) => t.number)), epicOf(20, 'Stocktaking', many.map((t) => t.number))];
}

/**
 * A second invented project, with nothing that waits for the user, so the overview has a block and a quiet project.
 * AGENT_BOARD_DEMO_PROJECTS=1 leaves it out, to see the board with one project.
 */
function quietProject() {
  return {
    project: { id: 'greenhouse', name: 'Greenhouse', code: 'GR33', repo: 'example/greenhouse', dir: '.', designs: null, roles: ['security'] },
    github: () => ({
      readme: null, map: null, docs: greenhouseDocs(), viewer: OWNER, isPrivate: true, external: {}, releases: releasesOf({ doc: releaseDoc(NONE, 'example/greenhouse'), repo: 'example/greenhouse' }),
      issues: [{ ...issue(1, 'GH-1 · Water the plants', { url: 'https://github.com/example/greenhouse/issues/1' }), labels: ['build', 'status:ready'] }, { ...issue(2, 'GH-2 · Count the seeds', { url: 'https://github.com/example/greenhouse/issues/2' }), state: 'CLOSED', closedAt: hours(30) }, ...greenhouseEpics()],
      prs: [],
    }),
    local: () => ({ ...nothingLocal(), notices: ['The outcomes of the plan “watering” could not be read: the file is not valid JSON.'] }),
  };
}

const BAKERY_TEXT = [
  '# Security baselines of the demo bakery', '', 'Compared: 2026-09-01, by the security specialist.', '',
  '## [OWASP Top 10](https://owasp.org/Top10/), edition 2025',
  '- A01 [Broken Access Control](https://owasp.org/Top10/): not looked at',
  '  <!-- Question: Who may change the prices in the order system? Why: The code has one account and does not say who holds it. -->', '',
].join('\n');

/**
 * An invented project whose repository became public after the board read it (AB-349): a click on "Send" finds that out, and
 * nothing is sent.
 */
function publicNowProject() {
  const baselines = () => readBaselines({ defaultBranchRef: { name: 'main' }, baselines: { oid: createHash('sha1').update(BAKERY_TEXT).digest('hex'), byteSize: BAKERY_TEXT.length, isBinary: false, isTruncated: false, text: BAKERY_TEXT } }, 'example/bakery');
  return {
    project: { id: 'bakery', name: 'Bakery', code: 'B4KE', repo: 'example/bakery', dir: '.', designs: null, roles: ['security'] },
    publicNow: true,
    github: () => ({ readme: null, map: null, docs: greenhouseDocs(), baselines: baselines(), viewer: OWNER, isPrivate: true, external: {}, releases: null, issues: [], prs: [] }),
    local: () => nothingLocal(),
  };
}

/** A third invented project that cannot be read: GitHub does not answer for it, so the overview must not say that nothing waits. */
function brokenProject() {
  return {
    project: { id: 'orchard', name: 'Orchard', code: '0RCH', repo: 'example/orchard', dir: '.', designs: null, roles: [] },
    github: () => { throw new Error('GitHub did not answer for example/orchard.'); },
    local: nothingLocal,
  };
}

/** What the tester saw of the library: its repository is not private, so Input holds only this. */
const libraryTests = () => ({
  next: 2,
  problems: [],
  reports: [{
    n: 1, brief: null, asked: 'Lend a book and take it back.', createdAt: new Date(Date.now() - 4 * 3600e3).toISOString(), commit: 'e'.repeat(40), model: 'Sonnet', browser: 'Chrome',
    summary: 'Lending a book works. A book that came back still counts as lent.', note: 'Printing was not tried.', runs: [{ command: 'npm test', passed: 41, failed: 0 }], checked: ['A neighbour can borrow a book.'],
    findings: [{
      kind: 'bug', sure: true, status: 'open', title: 'A returned book stays lent', plain: 'After a book is brought back, the list still says it is away.', why: 'Nobody can borrow it again.',
      source: 'The brief: a book that is back can be borrowed.', steps: ['Start the library with the invented data.', 'Lend a book and take it back.', 'Open the list of books.'],
      expected: 'The book is free.', seen: 'It still says lent.', seenTwice: true, width: 1280, evidence: { test: 'a returned book is free: failed' },
    }, { kind: 'improvement', status: 'open', title: 'The list of books has no order', plain: 'The books stand in the order they were added.', why: 'A neighbour has to read the whole list.' }],
  }],
});

/**
 * A fourth invented project, new: it has no tickets yet, so its Home shows the steps. GitHub does not give its map.
 * One brief is approved and has a note; in the other the user answered the question and approved, and the lead has not handled that yet.
 */
function libraryProject() {
  const brief = (slug, name, status, body, files = []) => ({ slug, name, status, epic: null, body, files, path: `data/library/briefs/${slug}.md`, updatedAt: hours(6) });
  const WHO = '**Who may borrow a book twice in a row?**';
  return {
    project: { id: 'library', name: 'Library', code: 'L1BR', repo: 'example/library', dir: '.', designs: null, roles: [] },
    github: () => ({ readme: null, map: null, mapUnread: 'Couldn’t read docs/map.md on GitHub: gh: Forbidden (HTTP 403)', docs: [], isPrivate: false, external: {}, releases: null, issues: [], prs: [] }),
    local: () => ({
      ...nothingLocal(),
      tests: libraryTests(),
      briefs: [
        brief('library', 'Library', 'approved', '## Why\n\nNeighbours lend each other books.\n\n## What it is\n\n- A list of books to borrow.\n', [{ name: 'lending.txt', size: 40, updatedAt: hours(6) }]),
        brief('loans', 'Loans', 'draft', `## What it is\n\n- A loan lasts three weeks.\n\n## Open questions\n\n- ${WHO} Advies: anyone, when nobody waits.`),
      ],
      answers: { loans: [{ question: `${WHO} Advies: anyone, when nobody waits.`, choice: 'Anyone, when nobody waits', own: '', at: hours(2), status: 'new' }] },
      approvals: { loans: { at: hours(1), status: 'new' } },
    }),
    file: (slug, name) => (slug === 'library' && name === 'lending.txt' ? 'Ask, borrow, bring back.' : null),
  };
}

/** What GitHub says after a merge in the demo: the pull request is merged and the issue it closes is closed. */
function afterMerges(gh, mergedPrs) {
  const now = new Date().toISOString();
  const done = gh.prs.filter((p) => mergedPrs.has(p.number));
  const closed = new Set(done.flatMap((p) => p.closes));
  return {
    ...gh,
    issues: gh.issues.map((i) => (closed.has(i.number) ? { ...i, state: 'CLOSED', closedAt: now } : i)),
    prs: gh.prs.map((p) => (done.includes(p) ? { ...p, state: 'MERGED', mergedAt: now } : p)),
  };
}

/** A fifth invented project, quiet too: its map names no modules, so Specs shows the parts as the map has them, here in two groups. */
function plannerProject() {
  const part = (name, about, ...lines) => `## ${name}\n${about}\n${lines.map((l) => `- ${l}\n`).join('')}`;
  const inside = (group, names) => names.map((name) => part(name, `Looks after ${name.toLowerCase()}.`, `place: in ${group}`));
  // Two parts with parts inside them and more than nine boxes, so the first view draws groups.
  const map = ['# When a week is planned\n1. **Pick.** Someone picks the meals.\n2. **List.** The planner makes the shopping list.\n\n# Parts\n',
    part('Cook', 'Plans the meals.', 'place: left, outside', 'to Week: the meals [1]'),
    part('Week', 'Keeps the week.', 'place: middle'), ...inside('Week', ['Days', 'Meals', 'Recipes', 'Guests', 'Reminders']),
    part('Shopping', 'Makes the list.', 'place: middle', 'to Shop: the list [2]'), ...inside('Shopping', ['List', 'Prices', 'Cupboard', 'Orders', 'Receipts']),
    part('Shop', 'Sells the food.', 'place: right, outside')].join('\n');
  return {
    project: { id: 'planner', name: 'Week Planner', code: 'W33K', repo: 'example/planner', dir: '.', designs: null, roles: [], rolesOff: ['tester'] },
    github: () => ({
      readme: { path: 'README.md', url: 'https://github.com/example/planner/blob/main/README.md', body: '# Week Planner\n\nAn invented planner for the meals of a week.\n' },
      map: { url: 'https://github.com/example/planner/blob/main/docs/map.md', text: map, version: 'p1' }, docs: [], isPrivate: false, external: {}, releases: null, issues: [], prs: [],
    }),
    local: nothingLocal,
  };
}

/** A sixth invented project with many finished tickets, for "The last 14 days" on Team (AB-127). */
function lanternProject() {
  const repo = 'example/lantern';
  const data = () => demoTeamData({ repo, issue, pull });
  return {
    project: { id: 'lantern', name: 'Lantern Shop', code: 'L4NT', repo, dir: '.', designs: null, roles: [] },
    github: () => {
      const { issues, prs } = data();
      return { readme: null, map: null, docs: [], viewer: OWNER, isPrivate: true, external: {}, releases: null, issues, prs };
    },
    local: () => {
      const { reports, security } = data();
      return { ...nothingLocal(), ...demoPlans(), reports, security, tests: demoTeamTests({ commit: sha('e') }) };
    },
    rounds: () => data().byPr,
  };
}

/** A seventh, where only the tester reports bugs: its repository is public, so Team does not compare them (AB-337). */
/** Real users work with it (AB-259). */
const KIOSK_RELEASES = '# Releases of the kiosk\n\n## Environments\n- `counter`: the screen at the counter\n  - path: `counter/`\n  - kind: production\n  - live: yes\n';

function kioskProject() {
  const repo = 'example/kiosk';
  const data = () => demoTeamData({ repo, issue, pull });
  return {
    project: { id: 'kiosk', name: 'Kiosk', code: 'K10S', repo, dir: '.', designs: null, roles: [] },
    github: () => {
      const { issues, prs } = data();
      return { readme: null, map: null, docs: [], isPrivate: false, external: {}, releases: releasesOf({ doc: releaseDoc(KIOSK_RELEASES, repo), repo }), issues, prs };
    },
    local: () => {
      const { reports, security } = data();
      return { ...nothingLocal(), reports, security, tests: demoTeamTests({ commit: sha('e') }) };
    },
  };
}

/** At the start one point has its ticket and one is with the lead (AB-72). */
const demoPoints = () => [
  { report: 2, title: 'A holiday on a Monday can still be picked', kind: 'bug', status: 'posted', issue: 178, url: `https://github.com/${SHOP.repo}/issues/178`, at: hours(4) },
  { report: 1, title: 'The return button stays after sending', kind: 'bug', status: 'asked', at: hours(1) },
];

export function demoProject() {
  const prototypeChosen = { asks: [], leftOut: {} };
  const droppedPoints = new Map([[SHOP.id, demoPoints()]]);
  const started = Date.now();
  const daysBefore = (days) => new Date(started - days * 86_400_000).toISOString();
  const quiet = quietProject();
  const broken = brokenProject();
  const library = libraryProject();
  const planner = plannerProject();
  const lantern = lanternProject();
  const kiosk = kioskProject();
  const bakery = publicNowProject();
  const mergedPrs = new Set();
  const given = []; // answers to the open questions of the brief
  let approvedAt = null; // when the user approved the brief
  const picked = new Map(); // choice number -> the answer given on the page
  // Which epic goes first (AB-209), by project. AGENT_BOARD_DEMO_PRIORITY names another one, 941 for one that is finished.
  const first = new Map([[SHOP.id, { epic: Number(process.env.AGENT_BOARD_DEMO_PRIORITY ?? 191), at: daysBefore(1) }]]);
  const changed = {}; // report number -> what a click changed
  const ticketAt = {}; // report number -> when it became a ticket
  const typed = []; // ideas typed on the page: { number, text, stars, at }
  const reviewGiven = { 422: [givenBefore()] }; // answers to the questions of review reports, by pull request. Memory only: the demo writes nothing to disk.
  const setupAnswers = { [SHOP.id]: { ...SHOP_ANSWERS }, [planner.project.id]: { modules: { answer: 'later' } } };
  const attempts = demoAttempts(); // of auto-fix, by pull request. Memory only, like the requests.
  const merges = {}; // of auto-merge, by pull request
  // For a test through the screens that waits for the board to merge: AGENT_BOARD_DEMO_PACE=20 runs the checks of the main
  // branch and the board's own round twenty times as fast.
  const pace = Number(process.env.AGENT_BOARD_DEMO_PACE) || 1;
  // Older merges by the board that are only on "Extra review": sensitive, large, both, and one ordinary that stays off it.
  const before = (pr, days, ticket) => ({ pr, at: daysBefore(days), doneAt: daysBefore(days), result: 'merged', position: 'all', securityReport: ticket.sensitive, specialist: true, tickets: [ticket] });
  const was = (number, name, sensitiveWhy, largeWhy = null) => ({ number, key: `DEMO-${number}`, name, sensitive: Boolean(sensitiveWhy), large: Boolean(largeWhy), sensitiveWhy, largeWhy });
  const mergedBefore = {
    28: [before(28, 1, was(1, 'Project skeleton', 'The first sign-in and its secrets.'))],
    14: [before(14, 2, was(301, 'Show your past orders', 'It shows customer data.', 'It touches 17 files of code.'))],
    12: [before(12, 3, was(302, 'Put the order screens in one folder', null, 'It touches 23 files of code.'))],
    11: [before(11, 4, was(303, 'A colour on the order button', null))],
    9: [before(9, 5, was(304, 'Create an account', 'It changes how a customer signs in.'))],
  };
  const reviewTicks = new Map([['9-304', { at: daysBefore(4) }]]); // memory only, like the rest
  const unreviewed = { 449: { pr: 449, headSha: sha('3'), why: 'Only the year changes.', at: new Date(started - 6 * 3600e3).toISOString() } }; // the merges without a review
  // The checks of the main branch: they pass, until the board merged something by itself. Those of that merge run for 20 seconds, then one
  // fails, and after a minute it passes again, so the next ticket can be tried (AB-258).
  const main = () => {
    const last = Object.values(merges).flat().at(-1);
    const age = last ? Date.now() - Date.parse(last.doneAt) : Infinity;
    const result = age < 20_000 / pace ? 'IN_PROGRESS' : age < 60_000 / pace ? 'FAILURE' : 'SUCCESS';
    // Passing again, it is a run of now: the demo gives every merged pull request the time of this reading (`afterMerges`).
    const at = !last ? hours(4) : age < 60_000 / pace ? last.doneAt : new Date().toISOString();
    const usual = ['build', 'tests'].map((name) => ({ name, source: 'Demo/push' }));
    return { name: 'main', at, last: at, complete: true, came: true, usual, checks: usual.map((c) => ({ ...c, url: null, result: c.name === 'build' && last ? 'SUCCESS' : result })) };
  };
  const built = (n) => ticketAt[n] && Date.now() - ticketAt[n] > 20_000;
  const decided = (i) => ({ ...i, ...(changed[i.number] ?? {}), ...(built(i.number) ? { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: new Date(ticketAt[i.number] + 20_000).toISOString() } : {}) });
  // Requests to change a decision live in memory. After 20 seconds the demo plays the lead and opens a pull request for one;
  // after another 20 seconds it is merged, and the document is as asked.
  const asked = [];
  const baselineAnswered = {};
  const asides = {};
  const age = (r) => Date.now() - Date.parse(r.at);
  const DATE = () => new Date().toISOString().slice(0, 10);
  const edit = (r, text) => {
    if (r.kind === 'delete') return null;
    // The team writes the short version above the first heading, and runs `node team.mjs short`.
    if (r.kind === 'short') return markedText(text.replace(/\n## |$/, (at) => `\n## In short\n${titleOf(text).replace(/^.*· /, '')}.\n${at}`), DATE());
    if (r.kind === 'withdraw') return text.replace(/^(\*{0,2}Status\*{0,2}:\*{0,2}\s*).*$/im, '$1Withdrawn').replace(/^(# .+\n)/m, `$1\nWithdrawn on ${DATE()}: ${r.text}\n`);
    return `${text}\n\n## Changed\n${r.text}`;
  };
  const applied = () => {
    const changes = {};
    for (const r of asked.filter((x) => age(x) >= 40_000 && x.kind !== 'ticket')) {
      // A decision in the specs that links to an ADR changes that ADR in the same pull request.
      const [tab, path] = r.tab === 'specs' ? ['adr', r.linked] : [r.tab, r.path];
      if (!path) continue;
      const was = RAW_DOCS.find((t) => t.id === tab).docs.map(([name, text]) => [`${tab === 'adr' ? 'docs/adr/' : 'docs/design/'}${name}`, text]).find(([p]) => p === path);
      changes[path] = edit(r, changes[path] ?? stamped(path, was[1]));
    }
    return changes;
  };
  // The map after the merged requests on its decisions: a change is written into the line, a withdrawn decision goes under # Withdrawn with the reason.
  const mapText = () => {
    let text = MAP;
    const gone = [];
    const answered = [];
    for (const r of asked.filter((x) => x.tab === 'specs' && age(x) >= 40_000)) {
      const flat = r.text.replace(/\s+/g, ' ');
      if (r.kind === 'answer') {
        // The question and its options leave "Open questions"; the question and the answer stand under the decisions, with the next free number.
        const start = text.indexOf(`- ${r.question}\n`);
        const end = start < 0 ? -1 : text.slice(start + 2).search(/\n(?=- |#|$)/);
        if (start >= 0) text = text.slice(0, start) + text.slice(end < 0 ? text.length : start + 2 + end + 1);
        const [part, ...q] = r.question.replace(/\s*\[[\w-]+\]$/, '').split(': ');
        answered.push(`- ${String(5 + answered.length).padStart(4, '0')} ${part}: ${q.join(': ')} ${flat}`);
      } else if (r.kind === 'change') text = text.replace(r.line, () => `${r.line} Changed: ${flat}`);
      else {
        text = text.replace(`${r.line}\n`, () => '');
        gone.push(`${r.line} Ingetrokken op ${DATE()}: ${flat}`);
      }
    }
    if (answered.length) text = text.replace('\n# Open questions', () => `\n${answered.join('\n')}\n\n# Open questions`).replace(/\n\n\n/g, '\n\n');
    return gone.length ? text.replace('\n# Open questions', () => `\n# Withdrawn\n${gone.map((l) => `${l}\n`).join('')}\n# Open questions`) : text;
  };
  // AGENT_BOARD_DEMO_STILL=1 keeps every card where it is, for the tests through the screens.
  const moved = () => process.env.AGENT_BOARD_DEMO_STILL !== '1' && Math.floor((Date.now() - started) / 20_000) % 2 === 1;
  /** The sessions of a project as `teamSessionsOf` in src/local.mjs gives them. */
  const demoTeam = (id, pause) => {
    const minutes = (n) => Date.now() - n * 60e3;
    const agent = (s, over = {}) => ({ id: s.id, title: s.title, link: s.link, isArchived: false, lastActivityAt: s.lastActivityAt, chat: false, startedSessions: false, turnOpenAt: null, writtenAt: null, lastTurn: 'completed', waiting: false, ...over });
    // In a turn that takes long already: only its transcript was written a short while ago.
    const works = (n) => ({ turnOpenAt: minutes(40), writtenAt: minutes(n), lastActivityAt: minutes(40), lastTurn: null });
    const at = pause.paused ? pause.stands?.at?.map((s) => s.id) ?? [] : null;
    const ifAtWork = (s, n) => (!at || at.includes(s.id) ? works(n) : {});
    if (id === SHOP.id) {
      const over = {
        local_demo2: (s) => ifAtWork(s, 4), local_demo5: (s) => ifAtWork(s, 2), local_review430: (s) => ifAtWork(s, 0),
        local_demo18: () => ({ lastActivityAt: minutes(50) }), 'local_design-gift': () => ({ lastActivityAt: minutes(125), lastTurn: null }),
      };
      const footer = session('footer', 'Try a new footer');
      return [
        // The chat that waits on Home is the lead's.
        ...demo.chats().map((c, i) => agent(c, { chat: true, startedSessions: i === 0, waiting: true, lastTurn: 'blocked' })),
        ...demo.sessions().map((s) => agent(s, over[s.id]?.(s))),
        agent(footer, { chat: true, ...ifAtWork(footer, 3) }),
      ];
    }
    const old = (name, title, hoursAgo) => agent(session(name, title), { lastActivityAt: minutes(hoursAgo * 60) });
    if (id === quiet.project.id) {
      const [plants, seeds] = [session('plants', 'GH-1 · Water the plants'), session('seeds', 'GH-2 · Count the seeds')];
      return [agent(plants, ifAtWork(plants, 1)), agent(seeds, at ? ifAtWork(seeds, 1) : {})];
    }
    if (id === library.project.id) return [old('plan-library', sessionTitle('plan', 'Library'), 3)];
    return id === planner.project.id ? [old('map-planner', sessionTitle('map', 'Week Planner'), 26)] : [];
  };
  const demoQueue = (paused) => {
    const at = (n) => new Date(Date.now() - n * 60e3).toISOString();
    const run = (name, project, ticket, session, over) => ({ name: `${name}.json`, project, ticket, session, light: false, same: name, ...over });
    const runs = [
      run('one', SHOP.id, 'DEMO-5', 'local_demo5', { state: 'goes', askedAt: at(9), since: at(6) }),
      run('two', quiet.project.id, 'GH-2', 'local_seeds', { state: 'waits', askedAt: at(5) }),
      run('three', SHOP.id, 'DEMO-18', 'local_demo18', { state: 'waits', askedAt: at(4) }),
    ];
    return { runs: runs.filter((r) => r.project !== paused), unread: [], names: { [SHOP.id]: SHOP.name, [quiet.project.id]: quiet.project.name }, max: 1 };
  };
  const demo = {
    project: SHOP,
    quiet,
    // The projects of the demo besides the shop: the one where nothing waits, the one that cannot be read, the new one and the one whose map names no modules.
    other: (id) => [quiet, broken, library, planner, lantern, kiosk, bakery].find((p) => p.project.id === id),
    // The demo has no folders of reviewers, so it says here which reports the board took itself (D77): those of a session that is still there.
    // The reviewer of 435 is not: with auto-merge on that one says so.
    prove: (cards) => {
      for (const card of cards) {
        if (card.report && card.reviewers?.length) card.reportProof = {};
        if (card.securityReport && card.securitySessions?.length) card.securityProof = {};
      }
    },
    // The review rounds the board keeps on disk; only the project with many finished tickets has some.
    rounds: (id) => (id === lantern.project.id ? lantern.rounds() : {}),
    // Only there the tokens are counted (AB-129).
    tokens: (id) => (id === lantern.project.id ? demoTokens() : { counted: { sessions: [], unreadable: [], counting: false, at: Date.now() }, sessions: [] }),
    // And only there the board wrote down when its tickets changed column (AB-130).
    turns: (id, cards) => (id === lantern.project.id ? demoTurns(cards) : { turns: {}, began: null, ...(id === SHOP.id && { looked: demoLooked() }) }),
    // The demo shop first, then the others.
    projects: process.env.AGENT_BOARD_DEMO_PROJECTS === '1' ? [SHOP] : [SHOP, quiet.project, broken.project, library.project, planner.project, lantern.project, kiosk.project, bakery.project],
    fixes: {
      422: fixRequest({ pr: addressPull(), report: FIX_REPORT(), picked: [1], note: '', answers: [givenBefore()], now: new Date(now - 2 * 3600e3) }),
      [REWORDED.pr]: { ...fixRequest({ pr: rewordedPull(), report: reworded('open', hours(3)), picked: [0], note: '', now: new Date(now - 2 * 3600e3) }), status: 'sent', sentAt: hours(1.5) },
    },
    // Invented states for the signs in the tabs (AB-221): at the start Week Planner is on pause and Greenhouse has
    // auto-fix on, and at the shop and Greenhouse someone is at work.
    paused: [planner.project.id],
    switchedOn: { [quiet.project.id]: 'fix' },
    // Of Greenhouse the user said it isn't live yet (AB-259). Kiosk is live by its document, and of the others the board isn't sure.
    notLive: [quiet.project.id],
    // "Release by itself" (AB-313): the two test environments of the shop start with it on. One of them failed last (AB-314).
    releasesByItself: ['speeltuin', 'proefdraai'],
    // What was asked before the demo started, and what the lead said of it (AB-315): the failed one of proefdraai with the
    // lead's reason, and a warning on speeltuin.
    releasesAsked: { proefdraai: { by: 'daily', at: hours(2.2), after: 3 } },
    releaseNotes: (id) => ({
      notice: null,
      environments: id !== SHOP.id ? {} : {
        proefdraai: { taken: 1, note: { n: 1, text: 'The database step ran out of time. I am looking at it.', at: hours(1.5) } },
        speeltuin: { warn: { text: 'The invented orders are emptied.', at: startedAt } },
      },
    }),
    // The sessions for the tab Team (AB-123): agents in all three states, one without a role and one without work. In Library
    // and Week Planner nobody is at work. On pause only those are at work whom the line under the tabs names.
    // With them the queue of the heavy test runs (AB-303): one that goes on and two that wait, over two projects. A
    // project on pause has none.
    teamOf: (id, pause) => {
      const testQueue = demoQueue(pause?.paused ? id : null);
      return { teamSessions: demoTeam(id, pause), testRuns: testQueue.runs.filter((r) => r.project === id), testQueue };
    },
    // Pause and play (AB-237): invented agents that finish one after the other, 20 and 40 seconds after Pause, at the shop
    // and Greenhouse; at the other projects nobody is at work. After Play (AB-267) the line is on its way for 20 seconds,
    // then says the lead is busy where agents work, until 40 seconds, then what to paste. The demo plays the lead 70 seconds
    // after Play. Each step is longer than the page takes to read again.
    withTeam(id, pause) {
      if (!pause.paused) {
        const ago = Date.now() - Date.parse(pause.changedAt);
        const waits = Boolean(pause.changedAt) && ago < 70_000;
        const lead = [SHOP.id, quiet.project.id].includes(id) && ago < 40_000 ? [{ lead: true, state: 'work' }] : [];
        return { ...pause, playWaits: waits, ...(waits && { playStage: playStage(pause.changedAt, { found: true, inTurn: lead }, Date.now(), 20_000) }), notes: [], unread: [] };
      }
      const still = process.env.AGENT_BOARD_DEMO_STILL === '1';
      const agents = id === SHOP.id ? [['demo2', 'DEMO-2 · Sign-in page'], ['demo5', 'DEMO-5: Search in orders']] : id === quiet.project.id ? [['plants', 'GH-1 · Water the plants'], ['seeds', 'GH-2 · Count the seeds']] : [];
      const at = agents.map(([name, title]) => ({ id: `local_${name}`, title, link: `claude://claude.ai/epitaxy/local_${name}` })).filter((_, i) => still || Date.now() - Date.parse(pause.since) < 20_000 * (i + 1));
      return { ...pause, stands: at.length ? { kind: 'work', at } : { kind: 'still' }, notes: [], unread: [] };
    },
    prototype: (id) => (id === SHOP.id ? demoPrototype() : null),
    // What was chosen and left out on the tab Prototype: in memory, gone after a restart. The server checks the click
    // against the view first, and gives `askStories` and `leaveStory` only what may be done.
    prototypeChoices: () => prototypeChosen,
    askStories: (stories, now = new Date()) => {
      const ask = { n: prototypeChosen.asks.length + 1, stories, status: 'new', free: [], at: now.toISOString() };
      prototypeChosen.asks.push(ask);
      return ask;
    },
    askUpdate: (now = new Date()) => {
      prototypeChosen.asks.push({ n: prototypeChosen.asks.length + 1, kind: 'update', stories: [], free: [], status: 'new', at: now.toISOString() });
    },
    leaveStory: (story, out, now = new Date()) => {
      if (out) prototypeChosen.leftOut[story] = now.toISOString();
      else delete prototypeChosen.leftOut[story];
    },
    designs: (id) => (id === SHOP.id ? DESIGNS : id === quiet.project.id ? SMALL_DESIGNS : []),
    // The other projects of the demo have no report.
    tests: () => ({ next: 4, reports: testReports(shop().tested).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), problems: [] }),
    // What was done with a point from a test, per project: in memory, gone after a restart.
    testPoints: (id) => droppedPoints.get(id) ?? [],
    savePoint: (id, record) => droppedPoints.set(id, [...(droppedPoints.get(id) ?? []), record]),
    // Which ticket was made for a point, and what GitHub would say about two commits.
    links: () => ticketsOfPoints(droppedPoints.get(SHOP.id)),
    compare: (from, to) => shop().compare(from, to),
    // A release that was asked (AB-314): the invented shop takes it up.
    asked: (name, ask) => shop().asked(name, ask),
    testShot: (id, n, name) => (id === SHOP.id && n === 2 && name === 'day-picker.png' ? demoShot() : null),
    designFile: (id, path) => (Object.hasOwn(DESIGN_FILES, id) && Object.hasOwn(DESIGN_FILES[id], path) ? DESIGN_FILES[id][path] : null),
    briefFile: (id, slug, name) => (id === library.project.id ? library.file(slug, name) : null),
    attempts: (id) => (id === SHOP.id ? attempts : {}),
    attempt: (a) => (attempts[a.pr] ??= []).push(a),
    ownTickets: (id) => (id === SHOP.id ? demoOwnTickets() : {}),
    withdrawAttempt: (pr, headSha) => Object.assign(attempts[pr]?.findLast((a) => a.headSha === headSha) ?? {}, { withdrawn: new Date().toISOString() }),
    reviewAnswers: () => reviewGiven,
    // Never read from data/: the demo has its own answers about what is set up.
    setup: (id) => ({ answers: setupAnswers[id] ?? {}, broken: {} }),
    // A button on Home, in memory: `null` takes the answer away.
    answerSetup(id, point, answer) {
      const { [point]: _, ...rest } = setupAnswers[id] ?? {};
      setupAnswers[id] = answer ? { ...rest, [point]: { answer } } : rest;
    },
    // Three pull requests the lead advises to merge later, as `node team.mjs wait` writes it: after another one, after a step
    // of the user and after a ticket that has no pull request yet.
    // An order of merging, as `node team.mjs order` writes it (AB-278): DEMO-13 goes before DEMO-12.
    mergeOrder: () => ({ orders: [{ prs: [427, 426], reason: 'Both change the receipt, and the smaller one goes first.', at: new Date(started).toISOString() }], broken: false }),
    waits: () => ({
      424: { pr: 424, on: 423, ticket: 'DEMO-3', reason: 'Both change the order page. Merging this first gives DEMO-3 a conflict.', at: new Date(started).toISOString() },
      445: { pr: 445, step: true, reason: 'First build the new version of the app.', at: new Date(started - 24 * 3600e3).toISOString() },
      446: { pr: 446, issue: 193, ticket: 'DEMO-193', reason: 'The monthly letter has to be there first.', at: new Date(started - 24 * 3600e3).toISOString() },
    }),
    reviewAnswer: (a) => (reviewGiven[a.pr] ??= []).push(a),
    request: (r) => asked.push(r),
    // "Put aside" on the advice to compare again (AB-311), in memory too.
    baselinesAside: (id) => asides[id] ?? null,
    putBaselinesAside: (id, kept) => {
      asides[id] = kept;
    },
    // The user's answers to the questions about a baseline (AB-348), in memory: kept while the demo runs.
    baselineAnswers(id) {
      const list = (baselineAnswered[id] ??= []);
      const at = (n) => list.findIndex((r) => r.n === n);
      return {
        read: () => structuredClone(list),
        replace: (n, record) => void (list[at(n)] = { ...record, n }),
        add: (n, record) => void list.push({ ...record, n }),
        drop: (n) => void list.splice(at(n), 1),
      };
    },
    // The demo project is private, so a request gets an invented issue number, in memory. Nothing goes to GitHub.
    requestIssue: () => ({ number: 600 + asked.length }),
    requests: () => [...[ASKED_BEFORE, ...ON_DOCS, ALONG, CHECK_BEFORE].map((r) => ({ ...r, at: new Date(started - 2 * 3600e3).toISOString() })), ...asked.map((r) => ({ ...r, ...(age(r) >= 20_000 && followed(r) ? { status: 'pr', pr: 700 + r.n } : {}) }))],
    merge: (number) => mergedPrs.add(number),
    // A pull request nobody reviewed (AB-346): the list of the project, the word of the lead, the change and the record.
    conventions: () => '# Conventions\n\n## This project\n\nNo review for: `content/`\n',
    noReviewWords: () => ({ 447: [{ pr: 447, headSha: sha('6'), why: 'Only the opening hours change: two lines of text on the contact page.', at: new Date(started - 3600e3).toISOString() }], 448: [{ pr: 448, headSha: sha('7'), why: 'One word was spelled wrong.', at: new Date(started - 7200e3).toISOString() }] }),
    change: (number) => ({ 447: [HOURS], 448: [TYPO] })[number] ?? null,
    noReviewMerged: () => unreviewed,
    unreviewedMerged: (record) => {
      unreviewed[record.pr] = { ...record, at: new Date().toISOString() };
    },
    // What auto-merge did (AB-77), in memory too: it always works here.
    merges: (id) => ({ merges: id === SHOP.id ? merges : {} }),
    pace,
    // "Extra review" on Tests (AB-261): what the board merged before this demo started, and what it merges now.
    extraReview: (id) => ({ ...extraReview(id === SHOP.id ? { merges: { ...mergedBefore, ...merges }, ticks: reviewTicks } : {}), notices: [] }),
    tick: (id, name, ticked) => void reviewTicks.set(name, { at: ticked ? new Date().toISOString() : null }),
    mergeByItself: (m) => {
      merges[m.pr] = [{ ...m, result: 'merged', doneAt: m.at }];
      return Boolean(mergedPrs.add(m.pr));
    },
    order: [],
    // A typed idea lives in memory and starts under No epic. After 20 seconds the demo plays the lead and sorts it under the epic of the demo.
    addIdea(text, kind = 'idea', part = '', stars = 0) {
      typed.push({ number: 500 + typed.length, text, kind, part, stars, at: Date.now() });
      return 'Added. The demo keeps nothing: it is gone when the demo stops.';
    },
    stars(number, stars) {
      const i = this.github().issues.find((x) => x.number === number);
      changed[number] = { ...changed[number], labels: [...i.labels.filter((l) => !l.startsWith('stars:')), ...(stars ? [`stars:${stars}`] : [])] };
    },
    // Same issue: the label status:ticket and IDEA-<number> in the title. It stays in Ready.
    ideaTicket(number) {
      const i = this.github().issues.find((x) => x.number === number);
      changed[number] = { title: `IDEA-${number} · ${i.title}`, labels: [...i.labels, 'status:ticket'] };
    },
    decide(number, action, reason) {
      const i = this.github().issues.find((x) => x.number === number);
      if (action === 'ticket') {
        // Same issue, in the same repository. Twenty seconds later the demo closes it as built, so the report ends up in Done.
        changed[number] = { title: /^[A-Z][A-Z0-9]*-\d+\s*[·:–-]/.test(i.title) ? i.title : `FB-${number} · ${i.title}`, labels: [...i.labels.filter((l) => !l.startsWith('status:')), 'status:ticket'] };
        ticketAt[number] = Date.now();
        return;
      }
      changed[number] = action === 'accept'
        ? { labels: [...i.labels, 'status:accepted'] }
        : { labels: [...i.labels.filter((l) => !l.startsWith('status:')), 'status:rejected'], state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: new Date().toISOString(), reason };
    },
    // What the board saw change (AB-154). Invented, and nothing is written. In the other projects of the demo nothing did.
    changes: (id) => (id !== 'demo' ? { since: daysBefore(60), docs: {}, decisions: {} } : {
      since: daysBefore(60),
      docs: { 'docs/adr/0006-one-mail-service.md': { kind: 'new', at: daysBefore(6) }, 'docs/adr/0004-password-sign-in.md': { kind: 'changed', at: daysBefore(3) }, 'docs/design/buttons.md': { kind: 'changed', at: daysBefore(9) } },
      decisions: { '0004': { kind: 'changed', at: daysBefore(3) } },
    }),
    github: () => afterMerges({
      main: main(),
      readme: { path: 'README.md', url: `https://github.com/${REPO}/blob/main/README.md`, body: '# Demo shop\n\nAn invented web shop, to show how the board works.\n\n| Part | What it does |\n|---|---|\n| `web` | The shop itself |\n| `api` | Orders and accounts, see [the docs](docs/api.md) |\n\n## The story\n\nSam orders two loaves on Friday evening. On Saturday morning the box is at the door, with a note that says what is in it.\n' },
      map: { url: `https://github.com/${REPO}/blob/main/docs/map.md`, text: mapText(), version: createHash('sha1').update(mapText()).digest('hex') },
      docs: docsOf(applied()),
      baselines: shopBaselines(),
      releases: shop().releases,
      releaseReports: shop().reportsNow(),
      testingDoc: true,
      viewer: OWNER,
      testing: { path: 'docs/testing.md', url: `https://github.com/${REPO}/blob/main/docs/testing.md`, text: TESTING_DOC },
      isPrivate: true,
      external: {},
      issues: [
        issue(1, 'DEMO-1 · Project skeleton', { ...CLOSED, body: 'The shop starts and you can sign in to it.\n\n**Prototype:** P1\n**Sensitive:** yes, the first sign-in and its secrets' }),
        issue(2, 'DEMO-2 · Sign-in page', { body: '**Depends on:** #1\n**Part:** Accounts\n**Sensitive:** yes, sign-in and passwords\n\n## Done when\n\n- [ ] A user can sign in.\n- [ ] A wrong password says what to do next.' }),
        issue(3, 'DEMO-3 · Order overview', { body: '**Prototype:** P3, P4\n**Depends on:** #1\n**Part:** Checkout, Cart\n**Sensitive:** yes, shows other people’s orders' }),
        issue(4, 'DEMO-4 · Export orders to CSV', { body: '**Depends on:** #3\n**Part:** Whole product' }),
        issue(5, 'DEMO-5 · Search in orders', { body: '**Depends on:** #1' }),
        issue(6, 'DEMO-6 · Email notifications', { labels: ['brief'], body: 'What it is: one email per new order.\n\nWhat it is not: a template editor.' }),
        issue(11, 'DEMO-11 · Product photos', { body: '## Done when\n\n- [ ] A product shows its photos.' }),
        issue(12, 'DEMO-12 · Gift cards', { body: '**Depends on:** #3, #5\n**Part:** Chekout\n\n## Done when\n\n- [ ] A customer can buy a gift card.' }),
        issue(50, 'DEMO-13 · Order receipts', { ...CLOSED, body: '**Prototype:** P6, P7\nClosed by hand, before its pull request was merged.' }), // issue closed, pull request still open
        issue(7, 'DEMO-7 · Audit log', { body: '**Depends on:** #2, #3' }),
        // Two small tickets built together: one pull request closes both.
        issue(23, 'DEMO-14 · Sort the orders by date', { body: '**Depends on:** #1\n**Sensitive:** no\n\n## Done when\n\n- [ ] The newest order is at the top.' }),
        issue(24, 'DEMO-15 · Show the order date', { body: '**Depends on:** #23\n**Sensitive:** no\n\n## Done when\n\n- [ ] Every order shows its date.' }),
        // A bundle that is only planned (the plan says so), and one a coder is building now.
        issue(71, 'DEMO-16 · Sort the products by name', { body: '**Sensitive:** no\n**Part:** Catalogue' }),
        issue(72, 'DEMO-17 · Filter the products', { body: '**Prototype:** P8, P11\n**Sensitive:** no\n**Part:** Catalogue, Cart, Checkout, Mail' }),
        issue(73, 'DEMO-18 · Keep the stock per product', { body: '**Sensitive:** no' }),
        issue(74, 'DEMO-19 · Say when a product is sold out', { body: '**Sensitive:** no\n**Large:** yes, it touches 23 files of code' }),
        issue(9, 'Checkout button is cut off on a small phone', { labels: ['feedback', 'kind:bug', 'level:high', 'env:web'], body: '**Part:** Checkout\n**Page:** Checkout\n\n**What happened**\n\nThe pay button is half hidden on a small phone.\n\n- Reported by user u-4821\n- Steps: add something to the cart, open checkout.', createdAt: hours(30) }),
        issue(10, 'Search should remember my last query', { labels: ['feedback', 'kind:idea', 'level:low', 'env:web'], body: 'I search for the same thing every day. Could it remember it?\n\nReported by user u-1177.', createdAt: hours(28) }),
        issue(13, 'Order list is slow after 100 orders', { labels: ['stars:3', 'feedback', 'kind:bug', 'level:medium', 'env:api', 'status:accepted'], body: '**Part:** Shop\n**Page:** Orders\n\nThe list takes several seconds.\n\nReported by user u-3050.', createdAt: hours(40) }),
        issue(14, 'FB-14 · Dark mode', { labels: ['stars:2', 'feedback', 'kind:idea', 'level:low', 'env:web', 'status:ticket'], body: 'Please add a dark mode.\n\nReported by user u-2209.', createdAt: hours(45) }),
        issue(15, 'Wrong total on the invoice', { labels: ['stars:3', 'feedback', 'kind:bug', 'level:high', 'env:api'], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(10), body: 'The invoice total ignored the discount.\n\nReported by user u-9001.', createdAt: hours(60) }),
        issue(16, 'Add a mascot', { labels: ['feedback', 'kind:idea', 'level:low', 'env:web', 'status:rejected'], state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: hours(12), body: 'A mascot would be fun.\n\nReported by user u-5512.', createdAt: hours(55) }),
        issue(17, 'Show the order status in the app', { labels: ['stars:2', 'feedback', 'kind:idea', 'level:medium', 'env:web', 'status:accepted'], body: 'I want to see where my order is.\n\nReported by user u-7310.', createdAt: hours(35) }),
        // Ideas: one under the demo's epic, two without one, one that points at a ticket (not an epic), one closed.
        issue(18, 'Let a customer save a wish list', { labels: ['stars:3', 'idea', 'epic:8'], body: '**Part:** Cart\n\nA list of things to buy later.', createdAt: hours(26) }),
        issue(19, 'Gift wrapping at checkout', { labels: ['stars:2', 'idea'], body: '**Part:** Checkout\n\nOffer paper and a card.', createdAt: hours(25) }),
        issue(20, 'A weekly summary email', { labels: ['stars:1', 'idea'], body: 'One email on Monday.', createdAt: hours(24) }),
        issue(21, 'Show delivery times per country', { labels: ['idea', 'epic:3'], body: 'Not an epic, so no epic.', createdAt: hours(23) }),
        issue(22, 'Print the order on paper', { labels: ['idea'], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(8), body: 'Done long ago.', createdAt: hours(70) }),
        // So that Input has every kind in every group: what you added as feedback or as a bug, and more that is done or rejected.
        issue(44, 'The thank-you page reads too formally', { labels: ['stars:1', 'idea', 'kind:feedback'], body: '**Part:** Checkout\n\nSay it the way the rest of the shop does.', createdAt: hours(22) }),
        issue(45, 'The price is missing in the receipt mail', { labels: ['idea', 'kind:bug'], body: '**Part:** Mail\n\nOnly the total is in it.', createdAt: hours(21) }),
        issue(46, 'The new cart is much clearer', { labels: ['feedback', 'env:web'], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(14), body: 'Nothing to change, only a thank you.', createdAt: hours(52) }),
        issue(47, 'Prices flicker while the page loads', { labels: ['feedback', 'kind:bug', 'env:web', 'status:rejected'], state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: hours(13), body: 'Could not be seen again.', createdAt: hours(58) }),
        issue(48, 'Play a sound at checkout', { labels: ['idea'], state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: hours(11), body: 'Not for a shop.', createdAt: hours(65) }),
        issue(51, 'DEMO-51 · Address book', { body: 'A customer keeps the addresses they send to.' }),
        // Sensitive, and only the reviewer has reported: it waits in Pre-review for the security report (D59b).
        issue(53, 'DEMO-53 · Change your email address', { body: '**Sensitive:** yes, sign-in and customer data\n**Large:** yes, it touches 17 files of code\n**Part:** Accounts\n\n## Done when\n\n- [ ] A customer can change their email address.' }),
        issue(52, 'DEMO-52 · Orders by fax', { state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: hours(15), body: 'Nobody has a fax.' }),
        // Finished, and better merged later for something that is no pull request (AB-279).
        issue(82, 'DEMO-82 · Delivery notes in the app', { body: '**Sensitive:** no' }),
        issue(88, 'DEMO-88 · Mail the monthly figures', { body: '**Sensitive:** no' }),
        // A change of two lines of text that goes without a review (AB-346).
        issue(92, 'DEMO-92 · Opening hours on the contact page', { body: '**Sensitive:** no' }),
        issue(89, 'DEMO-89 · A typo on the delivery page', { body: '**Sensitive:** no' }),
        // Merged without a review some hours ago, so the record of it has an example.
        issue(93, 'DEMO-93 · The year in the footer', { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(6), body: '**Sensitive:** no' }),
        ...autoIssues(),
        issue(190, 'DEMO · The skeleton', { labels: ['epic'], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(200), body: '## Done\n\n- [ ] #1' }),
        // Finished some days ago, so Done has tickets to fold under "older".
        ...['Price list', 'Stock count', 'Shop opening hours', 'Contact page'].map((name, i) => issue(31 + i, `DEMO-${31 + i} · ${name}`, { ...CLOSED, closedAt: hours(24 * (3 + i * 2)) })),
        issue(8, 'DEMO · First release', { labels: ['epic'], body: '## Basics\n\n- [ ] #1\n- [ ] #2\n- [ ] #3\n\n## Extras\n\n- [ ] #4\n- [ ] #5\n- [ ] #7\n- [ ] #23\n- [ ] #24\n\n## Finished\n\n- [ ] #31\n- [ ] #32\n- [ ] #33\n- [ ] #34' }),
        // An epic whose tickets are not listed yet, so its brief has no numbers.
        issue(194, 'DEMO · Opening hours', { labels: ['epic'], body: 'The tickets follow.' }),
        // Finished days ago, so Board leaves it out until you ask for it (AB-339).
        issue(941, 'DEMO · Invoices', { labels: ['epic'], body: '## Basics\n\n- [ ] #942\n- [ ] #943' }),
        ...['Invoice as PDF', 'Number the invoices'].map((name, i) => issue(942 + i, `DEMO-${942 + i} · ${name}`, { ...CLOSED, closedAt: hours(24 * (4 + i)) })),
        // A small epic that is under way with nothing to review, for the line "Now" of its brief.
        issue(191, 'DEMO · Newsletter', { labels: ['epic'], body: '## Basics\n\n- [ ] #192\n- [ ] #193' }),
        issue(192, 'DEMO-192 · The sign-up form', { state: 'CLOSED', closedAt: hours(50) }),
        issue(193, 'DEMO-193 · The monthly letter', { labels: ['build', 'status:ready'], body: '**Depends on:** #5' }),
      ].map(decided).concat(issue(871, 'Please add a shopping list I can share', { author: 'invented-visitor', labels: [], createdAt: hours(30) }), shop().issues, typed.map((t) => decided(issue(t.number, ideaTitle(t.text), { labels: ['idea', ...(t.kind === 'idea' ? [] : [`kind:${t.kind}`]), ...(t.stars ? [`stars:${t.stars}`] : []), ...(Date.now() - t.at > 20_000 ? ['epic:8'] : [])], body: t.part ? `**Part:** ${t.part}\n\n${t.text}` : t.text, createdAt: new Date(t.at).toISOString() })))),
      prs: [
        pull(429, 'DEMO-2 · Sign-in page', { closes: [2], branch: 'feature/demo-2-sign-in' }),
        ...(moved() ? [pull(30, 'DEMO-5 · Search in orders', { closes: [5], branch: 'feature/demo-5-search', checks: [{ name: 'build', result: 'IN_PROGRESS', url: null }] })] : []),
        pull(430, 'Board request 3 · Delivery days come from one calendar', { branch: 'docs/request-3' }),
        // Two more in Pre-review, so each line about a reviewer is there: at work, stopped without a report, and with one that is not right.
        pull(431, 'Shorter subjects for the mail', { branch: 'feature/mail-subjects' }),
        pull(432, 'Round prices the same way everywhere', { branch: 'feature/round-prices' }),
        ...asked.filter((r) => age(r) >= 20_000 && followed(r)).map((r) => pull(700 + r.n, `Board request ${r.n} · ${r.title}`, { branch: `docs/request-${r.n}`, ...(age(r) >= 40_000 ? { state: 'MERGED', mergedAt: new Date().toISOString() } : {}) })),
        pull(423, 'DEMO-3 · Order overview', { closes: [3], branch: 'feature/demo-3-orders', headSha: sha('b') }),
        pull(424, 'DEMO-4 · Export orders to CSV', { closes: [4], branch: 'feature/demo-4-export', headSha: sha('c'), checks: [{ name: 'build', result: 'IN_PROGRESS', url: null, since: new Date(Date.now() - 20 * 60_000).toISOString() }], mergeable: 'CONFLICTING' }), // its checks still run and main moved on: it can't be merged, and the conflict is a point to fix
        pull(25, 'DEMO-11 · Product photos', { closes: [], state: 'MERGED', mergedAt: hours(3), branch: 'feature/demo-11-photos' }), // merged, but it did not say Closes: the issue is still open
        pull(426, 'DEMO-12 · Gift cards', { branch: 'feature/demo-12-gift-cards', headSha: sha('d') }), // open, found by the key in its title: merging leaves the issue open
        pull(427, 'DEMO-13 · Order receipts', { closes: [50], branch: 'feature/demo-13-receipts', headSha: sha('f') }),
        addressPull(),
        pull(433, 'DEMO-53 · Change your email address', { closes: [53], branch: 'feature/demo-53-email', headSha: sha('e') }),
        pull(428, 'DEMO-14, DEMO-15 · Orders by date', { closes: [23, 24], branch: 'feature/demo-14-demo-15-order-dates', headSha: sha('8') }),
        ...autoPulls(),
        pull(445, 'DEMO-82 · Delivery notes in the app', { closes: [82], branch: 'feature/demo-82-delivery-notes', headSha: sha('4') }),
        pull(446, 'DEMO-88 · Mail the monthly figures', { closes: [88], branch: 'feature/demo-88-figures', headSha: sha('5') }),
        pull(447, 'DEMO-92 · Opening hours on the contact page', { closes: [92], branch: 'feature/demo-92-hours', headSha: sha('6'), files: [HOURS.path], changedFiles: 1, additions: 2, deletions: 2, filesWithoutLines: false }),
        pull(449, 'DEMO-93 · The year in the footer', { closes: [93], state: 'MERGED', mergedAt: hours(6), branch: 'feature/demo-93-footer', headSha: sha('3'), files: ['content/footer.md'], changedFiles: 1, additions: 1, deletions: 1 }),
        pull(448, 'DEMO-89 · A typo on the delivery page', { closes: [89], branch: 'feature/demo-89-typo', headSha: sha('7'), files: [TYPO.path], changedFiles: 1, additions: 1, deletions: 1, filesWithoutLines: false }),
        rewordedPull(),
        pull(421, 'DEMO-51 · Address book, first try', { closes: [51], state: 'CLOSED', branch: 'feature/demo-51-first-try' }),
        ...shop().prs,
        pull(28, 'DEMO-1 · Project skeleton', { closes: [1], state: 'MERGED', mergedAt: hours(20), branch: 'feature/demo-1' }),
        pull(872, 'Fix a typo on the checkout page', { author: 'another-visitor', fromFork: true, headOwner: 'another-visitor', branch: 'patch-1', createdAt: hours(7) }),
      ],
    }, mergedPrs),
    // Answers live in memory. After 20 seconds the demo plays the lead: the question leaves "Open questions" and the choice goes under "What it is".
    answers() {
      const done = (a) => Date.now() - Date.parse(a.at) > 20_000;
      return { returns: given.map((a) => ({ ...a, status: done(a) ? 'done' : 'new' })) };
    },
    answer: (slug, a) => given.push(a),
    // The demo lead sets the brief to approved 20 seconds after the click.
    approvals: () => (approvedAt ? { returns: { at: new Date(approvedAt).toISOString(), status: Date.now() - approvedAt > 20_000 ? 'done' : 'new' } } : {}),
    approve: (slug, a) => { approvedAt = Date.parse(a.at); },
    briefs: () => {
      const gone = given.filter((a) => Date.now() - Date.parse(a.at) > 20_000);
      const left = RETURNS.filter((q) => !gone.some((a) => a.question === q.split('\n')[0].slice(2)));
      const decided = gone.map((a) => `- ${a.choice ?? a.own}`);
      const body = `## What it is\n\n${decided.length ? decided.join('\n') : '- Customers can send something back.'}\n\n## What it is not\n\n- A refund system.\n\n## Open questions\n\n${left.join('\n')}\n\n## For the architect\n\n- Can the warehouse report a return before the customer does?`;
      // Two more briefs that are with the team: the designer draws for one, the architect plans the other.
      const other = (slug, name, status, what) => ({ slug, name, status, epic: null, body: `## What it is\n\n- ${what}\n`, path: `data/demo/briefs/${slug}.md`, updatedAt: hours(3) });
      const done = (slug, name, epic, text) => ({ slug, name, status: 'approved', epic, body: `## What it is\n\n- ${text}`, path: `data/demo/briefs/${slug}.md`, updatedAt: hours(40) });
      return [
        { slug: 'returns', name: 'Returns', status: approvedAt && Date.now() - approvedAt > 20_000 ? 'approved' : 'draft', epic: null, body, path: 'data/demo/briefs/returns.md', updatedAt: hours(3) },
        other('gift-wrapping', 'Gift wrapping', 'draft', 'A customer can have an order wrapped.'),
        other('stock-alerts', 'Stock alerts', 'approved', 'A customer hears when a product is back.'),
        // Two briefs whose tickets exist, so their designs show them: one under way, one finished.
        done('ordering', 'Ordering', 8, 'A customer pays in the Shop.'),
        done('skeleton', 'Skeleton', 190, 'An empty Shop that runs.'),
        // The other shapes of the line "Now": both at once, ready for approval, under way, and finished.
        { slug: 'payments', name: 'Payments', status: 'draft', epic: 8, body: '## What it is\n\n- A customer pays by bank.\n\n## Open questions\n\n- Should a customer be able to pay later? Advies: no, not in the first release.', path: 'data/demo/briefs/payments.md', updatedAt: hours(30) },
        other('gift-cards', 'Gift cards', 'draft', 'A customer can give an amount to spend in the Shop.'),
        // The lead forgot its line "Epic:": the board finds its epic by the tickets of its plan (AB-198).
        done('newsletter', 'Newsletter', null, 'Customers get a letter once a month.'),
        done('opening-hours', 'Opening hours', 194, 'A customer sees when the Shop delivers.'),
        done('catalogue', 'Catalogue', 90, 'Every product has its own page.'),
      ];
    },
    // Invented chats that wait for the user. AGENT_BOARD_DEMO_CHATS says how many (default 1), to look at Home with none or many.
    chats: () => Array.from({ length: Number(process.env.AGENT_BOARD_DEMO_CHATS ?? 1) || 0 }, (_, i) => ({
      id: `local_chat${i + 1}`, title: i ? `Demo chat ${i + 1}` : 'Planning the next release with the lead', link: `claude://claude.ai/epitaxy/local_chat${i + 1}`,
      lastActivityAt: now - (25 + i * 7) * 60e3,
      line: i ? `Which of the two layouts should ${i + 1} use?` : 'Which payment provider should the shop start with: the cheaper one or the one with a Dutch bank?',
    })),
    // Three invented choices of the lead, as `node team.mjs ask` keeps them (AGENT_BOARD_DEMO_CHOICES=0 for none). The first was asked in the invented waiting chat,
    // so that chat has no row of its own. The third is answered and the lead has not handled it yet, so it is under "With the lead".
    answerChoice: (n, a) => picked.set(n, a),
    priority: (id) => first.get(id) ?? null,
    setPriority: (id, epic) => (epic === null ? first.delete(id) : first.set(id, { epic, at: new Date().toISOString() })),
    choices: () => (process.env.AGENT_BOARD_DEMO_CHOICES === '0' ? [] : [
      { n: 1, at: new Date(now - 25 * 60e3).toISOString(), chat: 'local_chat1', text: '- **Which payment provider should the shop start with?** Both work with the checkout we have.\n  - Advies: The one with a Dutch bank\n    - Customers know it and trust it.\n  - The cheaper one\n    - Lower fee per payment.' },
      { n: 2, at: new Date(now - 4 * 3600e3).toISOString(), chat: null, text: '- **May DEMO-9 start now?** It shares one file with DEMO-5, which is still in review.\n  - Advies: Yes, start it\n  - Wait until DEMO-5 is merged\n  - Not this week\n    - Leave it in Ready.' },
      { n: 3, at: new Date(now - 5 * 3600e3).toISOString(), chat: null, text: '- **Which day for the weekly demo?** It takes half an hour.\n  - Advies: Friday\n  - Monday', answer: { n: 1, choice: 'Friday', own: '', at: new Date(now - 10 * 60e3).toISOString(), status: 'new' } },
    ].map(({ text, ...c }) => {
      const made = choiceFrom(text, { chat: c.chat, now: new Date(c.at) });
      const answer = picked.get(c.n) ?? (c.answer && { ...c.answer, question: made.item });
      return { ...made, ...c, ...(answer ? { answer } : {}) };
    })),
    sessions: () => [
      session('demo2', 'DEMO-2 · Sign-in page', { branch: 'feature/demo-2-sign-in' }),
      session('review11', 'Review of PR #429', { branch: 'feature/demo-2-sign-in', model: 'claude-opus-5-5', effort: 'high' }),
      session('security11', 'Security review of PR #429', { branch: 'feature/demo-2-sign-in', model: 'claude-opus-5-5', effort: 'high' }),
      ...[430, 431, 432].map((n) => session(`review${n}`, `Review of PR #${n}`, { model: 'claude-opus-5-5', effort: 'high' })),
      // These reviewers are done: their last turn has ended.
      session('security423', 'Security review of PR #423', { model: 'claude-opus-5-5', effort: 'high', work: { turnEdgeAt: now - 240e3, userAt: now - 3600e3 } }),
      ...MERGE.filter((t) => t.sensitive).map((t) => session(`security${t.pr}`, `Security review of PR #${t.pr}`, { model: 'claude-opus-5-5', effort: 'high', work: { turnEdgeAt: now - 240e3, userAt: now - 3600e3 } })),
      ...[423, 434, ...MERGE.map((t) => t.pr)].map((n) => session(`review${n}`, `Review of PR #${n}`, { model: 'claude-opus-5-5', effort: 'high', work: { turnEdgeAt: now - 240e3, userAt: now - 3600e3 } })),
      session('demo5', 'DEMO-5: Search in orders', { branch: 'feature/demo-5-search' }),
      session('demo18', 'DEMO-18, DEMO-19 · Stock of products', { branch: 'feature/demo-18-demo-19-stock' }),
      session('design-gift', 'Design: Gift wrapping', { model: 'claude-opus-5-5' }),
      session('plan-stock', 'Plan: Stock alerts', { model: 'claude-opus-5-5' }),
    ],
    // Plans: one with a security report, as the architect and the security specialist leave them.
    plans: () => [{ slug: 'returns', body: '# Plan: Returns\n\nThree tickets: the form, the label, the refund.\n\n## Bundles\n\n- DEMO-16, DEMO-17: both change the list of products.', tickets: 3, keys: ['DEMO-16', 'DEMO-17', 'DEMO-18'], security: '## Security: Returns\n\nDemo report. The refund step needs a check on who may start it.\n\n- A customer may only return their own order.',
      outcomes: [
        { pr: 429, report: 'review', title: 'The error message tells whether an email address exists', outcome: 'here', note: 'Left as it is in this pull request; the message is the same on every page.', ticket: null },
        { pr: 429, report: 'review', title: 'The e-mail check is written twice', outcome: 'broad', note: 'One check for every page that asks for an e-mail address.', ticket: 'DEMO-5' },
        { pr: 429, report: 'review', title: 'Nothing tests the new message', outcome: 'learn', note: 'An agreement: break the code once on purpose and see the test fail.', ticket: null },
        { pr: 429, report: 'security', title: 'The sign-in link stays valid after it is used', outcome: 'broad', note: 'Every link in an e-mail works once.', ticket: 'lookback-one-time-links' },
      ],
      lookback: '# Look-back: Returns\n\n## In short\nDemo look-back. The reviews of this plan found one point that only mattered here, two that matter everywhere and one the team learned from.\n\n## What comes back\n- Tests that would not fail: twice.\n\n## Proposals\n- Wide ticket: one e-mail check for every page.\n- Agreement: break the code once on purpose.', lookbackAt: null }, { slug: 'newsletter', body: '# Plan: Newsletter\n\nTwo tickets: the sign-up form and the letter.', tickets: 2, keys: ['DEMO-192', 'DEMO-193'], security: null, lookback: null, lookbackAt: null, outcomes: [] }],
    // Where the reviewers are, and which reports the board took from their folders: as src/found-reports.mjs finds them.
    atReview: () => ({
      430: { review: { state: 'working', since: now - 4 * 60e3 } },
      431: { review: { state: 'stopped', why: null } },
      432: { review: { state: 'stopped', why: 'it is about an older commit' } },
    }),
    fromReviewer: () => ({ 429: true }),
    fromSpecialist: () => ({ 429: true }),
    security: () => ({
      ...olderReports().security,
      ...mergeSecurity(),
      // The reviewer would merge this one; security still has an important point open.
      427: {
        pr: 427, headSha: sha('f'), model: 'claude-opus-5-5', createdAt: hours(1), summary: 'Demo security report. A receipt can be opened by someone else.',
        checked: ['Who can open a receipt'],
        findings: [{ severity: 'important', kind: 'security', title: 'A receipt can be opened without signing in', plain: 'The link in the e-mail shows the receipt to anyone who has it.', ifLeft: 'A forwarded e-mail shows a stranger what a customer bought.', advice: { do: 'now', because: 'It shows customer data to strangers.' }, why: 'Receipts hold personal data.', file: 'src/receipts.ts', line: 21, comment: 'Ask the customer to sign in.', status: 'open' }],
      },
      423: { pr: 423, headSha: sha('b'), model: 'claude-opus-5-5', createdAt: hours(1), summary: 'Demo security report. A customer only sees their own orders.', checked: ['Who can open an order'], findings: [] },
      429: {
        pr: 429, headSha: sha('a'), model: 'claude-opus-5-5', createdAt: hours(1), summary: 'Demo security report. Sign-in works, but nothing limits wrong guesses.',
        checked: ['How the password is stored'],
        findings: [
          { severity: 'minor', kind: 'security', title: 'No limit on wrong passwords', plain: 'Someone can try passwords as fast as they like. A customer notices nothing.', ifLeft: 'A weak password can be guessed, and that account is open to a stranger.', advice: { do: 'now', because: 'A limit is little work, and guessing is a common attack.' }, why: 'It makes guessing easy.', file: 'src/sign-in.ts', line: 17, comment: 'Slow down after five wrong tries.', status: 'open' },
          { severity: 'important', kind: 'security', title: 'The sign-in link stays valid after it is used', plain: 'A sign-in link from an old e-mail still signs someone in.', ifLeft: 'Whoever gets hold of an old e-mail can get into that customer\u2019s account.', advice: { do: 'now', because: 'It lets a stranger into an account.' }, why: 'Whoever finds the e-mail can use the link again.', file: 'src/sign-in.ts', line: 58, comment: 'Let a link work once.', status: 'open' },
        ],
      },
    }),
    reports: () => ({
      ...olderReports().reviews,
      422: FIX_REPORT(),
      428: {
        pr: 428, headSha: sha('8'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: true, part: 'Shop', about: ['The list of orders now shows the newest order first, with its date.', 'This belongs to the shop, which shows the products and takes the order.'], verdictLine: 'Both tickets do what they ask.', summary: 'Demo report of two tickets built together.', conventions: 'Read docs/conventions.md: nothing in it applied to this change.',
        checked: ['Every "Done when" line of both tickets'], findings: [
          { severity: 'minor', kind: 'bug', title: 'The date has no year', plain: 'An order of last year reads like one of this week.', ifLeft: 'Someone can take an old order for a new one.', advice: { do: 'now', because: 'It is one line.' }, why: 'A date without a year is ambiguous.', file: 'src/orders.ts', line: 31, comment: 'Show the year.', status: 'open' },
          { severity: 'minor', kind: 'test', title: 'No test for two orders on one day', plain: 'You notice nothing now.', ifLeft: 'A later change can swap them without anyone seeing it.', advice: { do: 'leave', because: 'Either order is fine today.' }, why: 'Nothing guards the order.', file: 'test/orders.test.ts', line: 1, comment: 'Add a test.', status: 'open' },
        ],
      },
      429: {
        pr: 429, headSha: sha('a'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: false, part: 'Shop', about: ['A customer with an account can now sign in to the shop.', 'This belongs to the shop, which shows the products and takes the order.', 'Ordering with only an e-mail address stays as it was.'], verdictLine: 'One important point: the error message tells whether an e-mail address has an account.', summary: 'Demo report. The page works, one message leaks information.', conventions: 'Read docs/conventions.md: the two agreements about tests applied and were kept.',
        checked: ['The diff against the ticket'],
        findings: [
          { severity: 'question', kind: 'choice', title: 'How long does a sign-in link work?', plain: 'The ticket does not say.', why: 'A customer may open the mail later.', file: 'src/demo.ts', line: 9, comment: 'How long does a sign-in link work?', status: 'open', options: [
            { text: '15 minutes', then: 'The coder sets the time in this pull request.', asks: 'fix', advice: true },
            { text: 'One day, as it is now', then: 'Nothing changes in this pull request.', asks: 'nothing', advice: false },
          ] }, {
          severity: 'important', kind: 'bug', title: 'The error message tells whether an email address exists', plain: 'Someone who tries to sign in reads a different message for an unknown address than for a wrong password.',
          ifLeft: 'Anyone can try addresses and learn which of your customers have an account.', advice: { do: 'now', because: 'It gives away something about your customers, and it is little work.' },
          why: 'Anyone can use this to find out who has an account.', file: 'src/sign-in.ts', line: 42, code: "if (!user) return 'Unknown address';",
          comment: 'Use the same message for an unknown address and a wrong password.', status: 'open',
        }, {
          severity: 'minor', kind: 'duplicate', title: 'The e-mail check is written twice', plain: 'The shop checks an address in two places. Both give the same answer today, so you notice nothing.',
          ifLeft: 'Nothing breaks now. If the rule for an address changes later, one place can be forgotten.', advice: { do: 'leave', because: 'It only matters when the rule changes.' },
          why: 'A fix in one copy is forgotten in the other.', file: 'src/sign-up.ts', line: 9, comment: 'Use the check that already exists in src/sign-in.ts.', status: 'open',
        }, {
          severity: 'minor', kind: 'test', title: 'Nothing tests the new message', plain: 'You notice nothing now: the message is right, but no check guards it.',
          ifLeft: 'A later change can bring the old message back without anyone seeing it.', advice: { do: 'now', because: 'It is a few lines, and it guards something you care about.' },
          why: 'The leak could come back unnoticed.', file: 'src/sign-in.ts', line: 44, comment: 'Add a test for an unknown address and for a wrong password.', status: 'open',
        }],
      },
      // Would merge, with an open question and three answers: one asks nothing, one a change, one work for later.
      423: {
        pr: 423, headSha: sha('b'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: true, part: 'Shop', about: ['A customer can now see their earlier orders in one overview, cancelled ones included.', 'This belongs to the shop, which shows the products and takes the order.'], verdictLine: 'The overview works; how long a cancelled order stays in it is your choice.', summary: 'Demo report. The overview does what the ticket says; one choice is yours.',
        checked: ['The diff against the ticket'],
        findings: [{
          severity: 'question', kind: 'choice', title: 'How long should a cancelled order stay in the overview?',
          plain: 'The ticket does not say. Customers see cancelled orders for 30 days now, and the shop owner may want it different.',
          why: 'The code needs one number.', file: 'src/orders.ts', line: 12, code: 'const KEEP_DAYS = 30;', comment: 'How long should a cancelled order stay visible?',
          options: [
            { text: '30 days, as it is now', then: 'Nothing changes in this pull request.', asks: 'nothing', advice: true },
            { text: '90 days', then: 'The coder changes the number in this pull request.', asks: 'fix', advice: false },
            { text: 'Let the shop owner set it', then: 'A new ticket is made for a setting; this pull request stays as it is.', asks: 'later', advice: false },
          ], status: 'open',
        }, {
          severity: 'minor', kind: 'docs', title: 'A comment still says 14 days', plain: 'A note for whoever works on the shop still names the old number of days. You notice nothing.', why: 'The next reader trusts the comment.',
          ifLeft: 'Nothing happens in the shop. Someone who works on it later can be misled.', advice: { do: 'leave', because: 'The shop does the right thing as it is.' },
          file: 'src/orders.ts', line: 10, comment: 'Update the comment to match the number.', status: 'open',
        }],
      },
      // A report in the old form: no verdict and no answers to choose from.
      424: {
        pr: 424, headSha: sha('c'), model: 'claude-opus-5-5', createdAt: hours(1), summary: 'Demo report in the old form. The export works.',
        checked: ['The diff against the ticket'],
        findings: [{ severity: 'minor', title: 'The file name has no date', plain: 'Every export is called orders.csv, so a new one replaces the old.', why: 'People lose an earlier export.', file: 'src/export.ts', line: 8, comment: 'Add the date to the file name.', status: 'open' }, { severity: 'question', kind: 'choice', title: 'Should an export keep its old file name?', plain: 'The ticket does not say. A question in the old form has no answers to choose from, so it keeps its tick box.', why: 'Only for the demo.', file: 'src/export.ts', line: 3, comment: 'Invented.', status: 'open' }],
      },
      433: { pr: 433, headSha: sha('e'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: true, part: 'Shop', about: ['A customer can now change the email address they sign in with.', 'This belongs to the shop, which shows the products and takes the order.'], verdictLine: 'The change works as the ticket says.', summary: 'Demo report. The address changes after a confirmation.', checked: ['The diff against the ticket'], findings: [] },
      427: { pr: 427, headSha: sha('f'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: true, summary: 'Demo report. Receipts are sent as the ticket says.', checked: ['The diff against the ticket'], findings: [] },
      445: { pr: 445, headSha: sha('4'), model: 'claude-opus-5-5', createdAt: hours(0.1), wouldMerge: true, summary: 'Demo report. The notes show in the app.', checked: ['The diff against the ticket'], findings: [] },
      446: { pr: 446, headSha: sha('5'), model: 'claude-opus-5-5', createdAt: hours(0.1), wouldMerge: true, summary: 'Demo report. The figures are mailed on the first.', checked: ['The diff against the ticket'], findings: [] },
      // An open PR that doesn't say Closes: the card, the panel and the question before a merge warn.
      ...autoReports(),
      [REWORDED.pr]: reworded('resolved', hours(0.4)),
      ...mergeReports(),
      426: {
        pr: 426, headSha: sha('d'), model: 'claude-opus-5-5', createdAt: hours(1), wouldMerge: false, part: 'Shop', about: ['A customer can now buy a gift card and pay an order with it.', 'This belongs to the shop, which shows the products and takes the order.'], verdictLine: 'One important point: a gift card can be used twice.', summary: 'Demo report. Gift cards work, but one can be spent twice.', checked: ['The diff against the ticket'],
        findings: [{ severity: 'important', kind: 'bug', title: 'A gift card can be used twice', plain: 'A customer can pay two orders with the same card.', ifLeft: 'The shop gives away what was paid for once.', advice: { do: 'now', because: 'It costs money every time.' }, why: 'The balance is read before it is lowered.', file: 'src/gift-cards.ts', line: 31, code: 'if (card.balance >= total) pay(order);', comment: 'Lower the balance in the same step that reads it.', status: 'open' }, { severity: 'minor', kind: 'bug', title: 'The amount shows without cents', plain: 'A card of 25 euros and 50 cents reads as 25.5.', ifLeft: 'Customers may wonder whether it is a mistake.', advice: { do: 'now', because: 'It is one line.' }, why: 'Money is read with two decimals.', file: 'src/gift-cards.ts', line: 12, comment: 'Show two decimals.', status: 'open' }, { severity: 'minor', kind: 'test', title: 'No test for an empty card', plain: 'You notice nothing now.', ifLeft: 'A later change can let an empty card pay.', advice: { do: 'leave', because: 'The check is simple today.' }, why: 'Nothing guards the check.', file: 'test/gift-cards.test.ts', line: 1, comment: 'Add a test for a card with nothing on it.', status: 'open' }, { severity: 'minor', kind: 'docs', title: 'The help page does not name gift cards', plain: 'A customer finds no explanation.', ifLeft: 'Some customers will ask by e-mail.', advice: { do: 'leave', because: 'The page is rewritten next month.' }, why: 'Help should follow the shop.', file: 'docs/help.md', line: 4, comment: 'Add a line about gift cards.', status: 'open' }, { severity: 'minor', kind: 'convention', title: 'Two words for the same card', plain: 'The page said voucher and gift card.', why: 'Two names confuse.', file: 'src/gift-cards.ts', line: 5, comment: 'Say gift card.', status: 'resolved' }],
      },
    }),
  };
  return demo;
}
