// The invented releases of the demo shop: a document with three invented environments, an invented history of the default branch, and the tickets and pull requests in it.
// One build holds more than a hundred pull requests, to see that it stays readable. Every name, path and commit here is made up.
import { createHash } from 'node:crypto';
import { afterAsking, reportCompares, reportingEnvironments } from '../src/release-reports.mjs';
import { attachCompares, comparesNeeded, pairKey, releasesOf } from '../src/releases.mjs';
import { titleOf } from '../src/docs.mjs';

export const RELEASES = '# Releases of the demo shop\n\n## Environments\n- `speeltuin`: where we try things out\n  - path: `omgevingen/speeltuin/`\n  - kind: sandbox\n  - address: https://speeltuin.example.com\n  - reports: deployments\n  - takes: 30 minutes\n- `proefdraai`: the dress rehearsal\n  - path: `omgevingen/proefdraai/`\n  - kind: test\n  - reports: deployments\n- `winkel`: what the customers order from\n  - path: `omgevingen/winkel/`\n  - kind: production\n\n## When we roll out\nAfter the user says so, on a working day.\n\n## Who rolls out\nThe lead, with the user.\n\n## How GitHub sees it\nA merge under the path of an environment is a change. A pull request that puts a new build in the folder says `Built from: <commit>`.\n\n## When it fails\nSay so in the chat; the user decides.\n';
export const NONE = '# Releases of the greenhouse\n\n## Environments\nNone.\n\n## When we roll out\nNothing is rolled out.\n';
export const releaseDoc = (text, repo) => ({ path: 'docs/releases.md', url: `https://github.com/${repo}/blob/main/docs/releases.md`, title: titleOf(text, 'releases.md'), text, branch: 'main' });

const SUBJECTS = ['gift card', 'return form', 'refund note', 'wish list', 'order export', 'invoice', 'coupon code', 'delivery date', 'cart', 'search box', 'product photo', 'price tag', 'size guide', 'review stars', 'stock label', 'packing slip'];
const VERBS = ['Show the', 'Check the', 'Fix the', 'Add a', 'Rename the', 'Speed up the'];
/** Modules of the demo's map, one for each invented ticket. */
const PARTS = ['Shop', 'Catalogue', 'Cart', 'Checkout', 'Accounts', 'Mail'];
const EPICS = [{ number: 90, name: 'Returns and gifts' }, { number: 91, name: 'Order tools' }];

/**
 * { releases, issues, prs }: what GitHub would give for the demo shop's releases (`releases` as `readReleases` gives it, before the board joins the tickets), and the invented issues and pull requests in it.
 * `repo`, `hours(n)` (n hours ago), `issue` and `pull` are the demo's own.
 */
export function demoReleasesData({ repo, hours, issue, pull }) {
  const history = []; // the default branch, oldest first: { sha }
  const prs = [];
  const issues = [];
  const commit = () => {
    const sha = createHash('sha1').update(`demo-commit-${history.length}`).digest('hex');
    history.push({ sha });
    return sha;
  };
  const built = (sha) => `Puts a new build in the folder.\n\nBuilt from: ${sha.slice(0, 7)}`;
  /** A merged pull request: its merge commit joins the history. */
  const merged = (number, title, { at, closes = [], body = '' }) => {
    const sha = commit();
    prs.push(pull(number, title, { state: 'MERGED', mergedAt: hours(at), closes, body, mergeCommit: { oid: sha }, branch: `feature/pr-${number}` }));
    return sha;
  };
  /** A closed ticket. `lines` are its lines to click through, or none: an older ticket has no such heading. */
  const ticket = (number, title, { lines = null, part = PARTS[number % PARTS.length] } = {}) => {
    const body = `**Depends on:** #1\n**Part:** ${part}\n\n## Done when\n\n- [ ] It works.\n${lines ? `\n## Click through\n${lines}\n` : ''}\n## Not in this ticket\n- Anything else.\n`;
    issues.push(issue(number, `DEMO-${number} · ${title}`, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: hours(6), body }));
  };
  const click = (subject, i) => `- Open the ${subject} page and look at what is on it.${i % 2 ? '\n- Try the same on a small phone.' : ''}`;

  // Before the first build the demo knows.
  const typo = commit();
  merged(40, 'Set the shop name', { at: 120 });
  commit();
  // Build 3 of speeltuin, and what came after it: one big build of 48 tickets in two epics.
  const b3 = commit();
  merged(55, 'Build 3: faster order list', { at: 30, body: built(b3) });
  const tickets = Array.from({ length: 48 }, (_, i) => {
    const subject = SUBJECTS[i % SUBJECTS.length];
    const number = 101 + i;
    return { number, subject, title: `${VERBS[i % VERBS.length]} ${subject}${i >= SUBJECTS.length ? ` (${Math.floor(i / SUBJECTS.length) + 1})` : ''}`, epic: EPICS[i < 26 ? 0 : 1], lines: i % 8 < 5 ? click(subject, i) : null, prs: 2 + (i % 3 === 0 ? 1 : 0) };
  });
  for (const t of tickets) ticket(t.number, t.title, t);
  for (const e of EPICS) issues.push(issue(e.number, `DEMO · ${e.name}`, { labels: ['epic'], body: `## Tickets\n\n${tickets.filter((t) => t.epic === e).map((t) => `- [ ] #${t.number}`).join('\n')}\n` }));
  let n = 200;
  let k = 0;
  const step = () => 29 - k++ * 0.18;
  for (let pass = 0; pass < 3; pass++) {
    for (const t of tickets) {
      if (pass >= t.prs) continue;
      merged(n, `DEMO-${t.number} · ${t.title} (part ${pass + 1})`, { at: step(), closes: [t.number] });
      n += 1;
      // A pull request that closes no ticket, and a commit that has no pull request, now and then.
      if (n % 14 === 0) merged(n++, ['Update the shop dependencies', 'Tidy the build script', 'Fix a typo in the footer', 'Bump the image sizes'][n % 4], { at: step() });
      if (n % 11 === 0) commit();
    }
  }
  // Where the invented tester walked through the shop: DEMO-170 and the fourth build come after it.
  const walked = history.at(-1).sha;
  // The ticket made for the sure bug of that test, still open.
  issues.push(issue(178, 'DEMO-178 · Offer no delivery on a Monday that is a holiday', { body: '**Depends on:** #1\n**Part:** Checkout\n' }));
  ticket(170, 'Switch the shop banner off', { lines: '- Open the shop page: the banner is gone.\n- Open it on a small phone: the same.' });
  merged(58, 'DEMO-170 · Turn the shop banner off', { at: 7, closes: [170] });
  const b4 = commit();
  // Build 4 is made in two steps: the same commit twice. A change under the path in between.
  merged(60, 'Build 4, first step: the images', { at: 3, body: built(b4) });
  ticket(171, 'Raise the order limit', { lines: '- Order 51 things: the shop takes the order.' });
  merged(59, 'DEMO-171 · Raise the order limit', { at: 2, closes: [171] });
  merged(61, 'Build 4: new return form', { at: 1, body: built(b4) });
  // Merged after the build, and in no build yet.
  ticket(172, 'Print the return label', { lines: '- Open a return: the label is on the page.' });
  ticket(173, 'Rename the cart button');
  merged(62, 'DEMO-172 · Print the return label', { at: 0.9, closes: [172] });
  merged(63, 'DEMO-173 · Rename the cart button', { at: 0.8, closes: [173] });
  merged(64, 'Update the shop dependencies', { at: 0.7 });
  commit();
  // The dress rehearsal: two builds after the first, and then one that went back to the second.
  const b1 = commit();
  merged(86, 'Build 1: the first version', { at: 29, body: built(b1) });
  ticket(174, 'Show the sign-in link', { lines: '- Ask for a link: it arrives within a minute.' });
  ticket(175, 'Remember the shop language');
  merged(80, 'DEMO-174 · Show the sign-in link', { at: 28, closes: [174] });
  merged(81, 'DEMO-175 · Remember the shop language', { at: 27, closes: [175] });
  const b2 = commit();
  merged(54, 'Build 2: sign in with a link', { at: 26, body: built(b2) });
  ticket(176, 'Show the delivery date', { lines: '- Open an order: the delivery date is on it.' });
  ticket(177, 'Mark an order as paid');
  merged(83, 'DEMO-176 · Show the delivery date', { at: 20, closes: [176] });
  merged(84, 'DEMO-177 · Mark an order as paid', { at: 19, closes: [177] });
  merged(85, 'Tidy the order list', { at: 18 });
  const b5 = commit();
  merged(65, 'Build 5: delivery dates', { at: 10, body: built(b5) });
  // Build 6 goes back to what build 2 was made from.
  merged(66, 'Build 6: back to before the delivery dates', { at: 2, body: built(b2) });
  merged(87, 'Tidy the footer', { at: 0.5 });

  const node = (sha, headline) => {
    const pr = prs.find((p) => p.mergeCommit.oid === sha);
    const at = pr?.mergedAt ?? hours(50);
    return {
      oid: sha,
      committedDate: at,
      messageHeadline: pr?.title ?? headline,
      associatedPullRequests: { nodes: pr ? [{ number: pr.number, title: pr.title, url: pr.url, body: pr.body, state: 'MERGED', mergedAt: at, mergeCommit: pr.mergeCommit }] : [] },
    };
  };
  const at = (number) => prs.find((p) => p.number === number).mergeCommit.oid;
  const rel = releasesOf({
    doc: releaseDoc(RELEASES, repo),
    repo,
    history: {
      name: 'main',
      target: {
        oid: history.at(-1).sha,
        e0: { pageInfo: { hasNextPage: false }, nodes: [61, 59, 60, 58, 55].map((x) => node(at(x))).concat(node(typo, 'Fix a typo in the settings')) },
        e1: { pageInfo: { hasNextPage: false }, nodes: [66, 65, 54, 86, 40].map((x) => node(at(x))) },
        e2: { pageInfo: { hasNextPage: false }, nodes: [54, 86].map((x) => node(at(x))) },
      },
    },
  });

  // What GitHub would answer to a compare of two commits of this history.
  const index = (short) => history.findIndex((c) => c.sha.startsWith(short.toLowerCase()));
  const compare = (from, to) => {
    const [a, b] = [index(from), index(to)];
    if (b < 0) return null;
    // A commit that is not on the default branch.
    if (a < 0) return { status: 'diverged', shas: [], total: 0 };
    if (a === b) return { status: 'identical', shas: [], total: 0 };
    return b > a ? { status: 'ahead', shas: history.slice(a + 1, b + 1).map((c) => c.sha), total: b - a } : { status: 'behind', shas: [], total: 0 };
  };
  const got = new Map();
  for (let need = comparesNeeded(rel, got); need.length; need = comparesNeeded(rel, got)) for (const [from, to] of need) got.set(pairKey(from, to), compare(from, to));
  // What the invented shop reported of its releases: to the sandbox the merges of builds 3 and 4, both done (AB-312),
  // and to the dress rehearsal one that was done and then one that failed (AB-314).
  const deployment = (databaseId, environment, commitOid, said) => {
    const words = said.map(([state, time]) => ({ state, description: null, createdAt: time, logUrl: `https://ci.example.com/releases/${databaseId}` }));
    return { databaseId, createdAt: words[0].createdAt, commitOid, description: null, environment, statuses: { nodes: words.toReversed() }, latestStatus: words.at(-1) };
  };
  const reported = (id, environment, number, begun, ended, state = 'SUCCESS') => deployment(id, environment, at(number), [['IN_PROGRESS', hours(begun)], [state, hours(ended)]]);
  const first = { speeltuin: [reported(1, 'speeltuin', 55, 29.6, 29.5), reported(2, 'speeltuin', 61, 0.95, 0.9)], proefdraai: [reported(3, 'proefdraai', 54, 25.6, 25.5), reported(4, 'proefdraai', 66, 1.9, 1.8, 'FAILURE')] };
  // What was asked while the demo runs (AB-314): it begins after ten seconds and is done fifteen seconds later, so
  // that the page, which reads every fifteen seconds or so, shows it going on.
  const asked = [];
  const reportsNow = () => {
    const now = Date.now();
    const environments = Object.fromEntries(Object.entries(first).map(([name, list]) => [name, [...list]]));
    asked.forEach(({ name, commit, time }, i) => {
      const said = [['IN_PROGRESS', 10_000], ['SUCCESS', 25_000]].filter(([, after]) => now >= time + after).map(([state, after]) => [state, new Date(time + after).toISOString()]);
      if (said.length) environments[name]?.push(deployment(100 + i, name, commit, said));
    });
    const known = afterAsking(null, Object.keys(environments), { environments }, now);
    const compares = Object.fromEntries(reportCompares(known, reportingEnvironments(rel.environments), prs).map(([name, from, to]) => [name, { pair: pairKey(from, to), result: compare(from, to) }]));
    return { ...known, compares };
  };
  const hear = (name, ask) => asked.push({ name, commit: ask.commit, time: Date.now() });
  return { releases: attachCompares(rel, got), reportsNow, asked: hear, issues, prs, compare, tested: { walked, third: b3 } };
}
