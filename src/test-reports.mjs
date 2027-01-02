// The report of the tester, data/<project>/tests/<n>.json, with its screenshots in data/<project>/tests/<n>/.
// Reads the disk to see which reports there are, and that a screenshot is there.
import { realpathSync, statSync } from 'node:fs';
import { readdir, mkdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { TEST_KINDS } from '../public/kinds.js';
import { looksSecret, secretWord } from './password-like.mjs';
import { readJsonDir, saveJson } from './store.mjs';

const WIDTHS = [1280, 390];
const PROOF = ['error', 'test', 'screenshot'];
// A date alone counts as midnight, so the board would take the report as older than a merge of that day.
const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
const CLOCK_SLACK = 5 * 60_000;
const PICTURE = /\.(png|jpe?g|webp)$/i;
const TRY_FIELDS = ['id', 'title', 'line', 'at', 'steps', 'see', 'account', 'data'];
const CHANGED_FIELDS = ['name', 'tickets', 'what'];
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/;
// A web address in a text: with a scheme, "www.", this computer, a number with dots or a name that ends like a domain.
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\blocalhost\b|\b\d{1,3}(\.\d{1,3}){3}\b|\b[a-z0-9-]+\.(com|net|org|io|nl|dev|app|eu|co|be|de|fr|uk|info|cloud|test)\b|\[[0-9a-f]*:[0-9a-f:]*\]/i;
const filled = (x) => typeof x === 'string' && x.trim() !== '';
const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/** What is wrong with the moment a report was made: 'form', 'future' or null. */
function momentProblem(text) {
  const at = MOMENT.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at)) return 'form';
  return at > Date.now() + CLOCK_SLACK ? 'future' : null;
}
/** The same, as the board says it of a report that is there already. */
const WRONG_MOMENT = { form: 'has a "createdAt" that is not a date and time with a time zone', future: 'has a "createdAt" in the future' };

/**
 * The test reports in data/<project>/tests/: `next` is the first number without a report or a screenshot folder,
 * `reports` are the whole reports, newest first, each with its number `n`, and `problems` says what could not be read.
 */
export async function readTests(dir) {
  const problems = [];
  const names = await readdir(dir).catch((e) => {
    if (e.code !== 'ENOENT') problems.push(`The test reports are not readable: ${e.message}`);
    return [];
  });
  const used = new Set(names.flatMap((name) => /^([1-9]\d*)(\.json)?$/.exec(name)?.[1] ?? []).map(Number));
  const found = await readJsonDir(dir, {
    match: /^[1-9]\d*\.json$/,
    // The folder itself has its line already.
    folderLine: () => null,
    // A wrong moment would put the report at the bottom or keep it on top, without a word (AB-326).
    check: (report) => (isObject(report) && filled(report.createdAt) ? (WRONG_MOMENT[momentProblem(report.createdAt)] ?? null) : 'has no "createdAt"'),
    line: (name, why) => `Test report ${name} is not readable: it ${why}`,
    unread: problems,
  });
  const reports = found.map(({ name, value }) => ({ ...value, n: Number.parseInt(name, 10), brief: value.brief ?? null, createdAt: value.createdAt }));
  let next = 1;
  while (used.has(next)) next++;
  const at = (r) => Date.parse(r.createdAt) || 0;
  return { next, reports: reports.sort((a, b) => at(b) - at(a) || b.n - a.n), problems: problems.filter(Boolean) };
}

const word = (x) => (filled(x) ? x : null);
const words = (x) => (Array.isArray(x) ? x.filter(filled) : []);
/** A list of a report, or null when it is in the wrong form: that is not the same as an empty one. */
const list = (x, ok) => (Array.isArray(x) && x.every(ok) ? x : null);
const count = (x) => (Number.isInteger(x) && x >= 0 ? x : null);

/** A finding as the page gets it. The screenshot is an address of the board, and only for a picture. */
function findingOfPage(f, base) {
  const evidence = isObject(f.evidence) ? f.evidence : {};
  const shot = word(evidence.screenshot);
  return {
    kind: word(f.kind), sure: f.sure === true, resolved: f.status === 'resolved', title: word(f.title), plain: word(f.plain), why: word(f.why),
    source: word(f.source), steps: words(f.steps), expected: word(f.expected), seen: word(f.seen), width: count(f.width),
    error: word(evidence.error), test: word(evidence.test),
    shot: shot && PICTURE.test(shot) ? `${base}/${shot.split(/[\\/]/).map(encodeURIComponent).join('/')}` : null,
    // There is one, and the board doesn't show it: the point says so.
    shotUnshown: Boolean(shot) && !PICTURE.test(shot),
  };
}

/**
 * What the screen Tests shows. The reports are files a session wrote, so a field in the wrong form is left out here and
 * the page can trust what it gets. `doc` is docs/testing.md as GitHub gave it (`there` null: GitHub did not say),
 * `unread` whether a report could not be read, so "no report" is not known then.
 */
export function testsOfPage({ project, tests, doc = null, there = null, error = null }) {
  const reports = (tests?.reports ?? []).map((r) => ({
    n: r.n, at: r.createdAt, brief: word(r.brief), asked: word(r.asked), commit: /^[0-9a-f]{7,40}$/i.test(r.commit) ? r.commit : null,
    model: word(r.model), browser: word(r.browser), summary: word(r.summary), note: word(r.note),
    runs: list(r.runs, isObject)?.map((x) => ({ command: word(x.command), passed: count(x.passed), failed: count(x.failed) })) ?? null,
    checked: list(r.checked, filled),
    findings: list(r.findings, isObject)?.map((f) => findingOfPage(f, `/tests/${encodeURIComponent(project.id)}/${r.n}`)) ?? null,
  }));
  return { reports, unread: Boolean(tests?.problems.length), repo: Boolean(project.repo), doc: project.repo ? doc : null, there: project.repo ? there : null, error: project.repo ? error : null };
}

/** Why the address is not one the tester may test, or null. */
function urlProblem(text, boardPort) {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname)) return '"url" must be on this computer: http://127.0.0.1:<port> or http://localhost:<port>';
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return port === Number(boardPort) ? `"url": port ${port} is the real board. Start the app with invented data on another port` : null;
}

/** Why the screenshot of a bug is not good, or null. The name is a path from `folder`, and stays inside it. */
function screenshotProblem(name, folder) {
  const outside = 'the screenshot must be a file inside the folder of the report, given from that folder, without ".."';
  if (/^([a-z]:|[\\/])/i.test(name) || name.split(/[\\/]/).includes('..')) return outside;
  try {
    const file = join(folder, name);
    if (!statSync(file).isFile()) throw new Error('no file');
    // A link could still lead out of the folder.
    return realpathSync(file).startsWith(realpathSync(folder) + sep) ? null : outside;
  } catch {
    return `the screenshot "${name}" is not in the folder of the report`;
  }
}

/**
 * The file of a screenshot for the board to send, as { root, path }, or null. Only a picture, and only from the folder of
 * that report: not with "..", not through a link in the folder, and not when the folder itself is a link.
 */
export function testShot(testsDir, n, name) {
  const folder = join(testsDir, String(n));
  if (!PICTURE.test(name) || screenshotProblem(name, folder)) return null;
  // A link with the name of a picture could point at another file inside the folder.
  if (!PICTURE.test(realpathSync(join(folder, name)))) return null;
  if (realpathSync(folder) !== join(realpathSync(testsDir), String(n))) return null;
  return { root: folder, path: name };
}

/** The filled in fields of a finding that have the wrong form: [field, what is wrong with it]. Left out or null is not filled in. */
function formProblems(f) {
  const bad = [];
  for (const k of ['source', 'expected', 'seen']) if (f[k] != null && !filled(f[k])) bad.push([k, `"${k}" must be a text`]);
  if (f.steps != null && !(Array.isArray(f.steps) && f.steps.every(filled))) bad.push(['steps', '"steps" must be a list of texts']);
  // Only a bug has evidence; on another kind of finding the field itself is the mistake.
  if (f.kind !== 'bug' || f.evidence == null) return bad;
  if (!isObject(f.evidence)) return [...bad, ['evidence', `"evidence" must be an object with ${PROOF.join(', ')}`]];
  for (const [k, value] of Object.entries(f.evidence)) {
    if (!PROOF.includes(k)) bad.push(['evidence', `"evidence" has no field "${k}": only ${PROOF.join(', ')}`]);
    else if (value != null && !filled(value)) bad.push(['evidence', `"evidence": "${k}" must be a text`]);
  }
  return bad;
}

/** The things to try of a report that have a name, whatever else is wrong with them. */
export const triesOf = (report) => (Array.isArray(report?.try) ? report.try.filter((t) => isObject(t) && typeof t.id === 'string' && ID.test(t.id)) : []);

/** The full name of a thing to try: <brief>/<id>, or main/<id> for the main routes. */
export const thingName = (brief, id) => `${brief ?? 'main'}/${id}`;

/** What is wrong with `try`: what the user can try after this report. */
function tryProblems(report, needsTry) {
  if (report.try == null) return needsTry && report.brief != null ? ['"try" is missing: a report about a brief has the list, empty if there is nothing on a screen ("note" says why)'] : [];
  if (!Array.isArray(report.try)) return ['"try" must be a list'];
  const p = report.try.length > 5 ? [`"try" has ${report.try.length} things; give at most five`] : [];
  const ids = new Set();
  report.try.forEach((thing, i) => {
    const where = `Thing ${i + 1} of "try": `;
    if (!isObject(thing)) return p.push(`Thing ${i + 1} of "try" is not an object`);
    for (const k of Object.keys(thing)) if (!TRY_FIELDS.includes(k)) p.push(`${where}it has no field "${k}": only ${TRY_FIELDS.join(', ')}`);
    if (typeof thing.id !== 'string' || !ID.test(thing.id) || thing.id.length > 60) p.push(`${where}"id" must be a short name in lower case with dashes`);
    else if (ids.has(thing.id)) p.push(`${where}the "id" "${thing.id}" is there twice`);
    else ids.add(thing.id);
    for (const k of ['title', 'line', 'see']) if (!filled(thing[k])) p.push(`${where}"${k}" is missing`);
    for (const k of ['account', 'data']) if (thing[k] != null && !filled(thing[k])) p.push(`${where}"${k}" must be a text or null`);
    // Only a path: the user opens it on the address of the place where they try.
    if (thing.at != null && !(typeof thing.at === 'string' && /^\/(?![\/\\])[^\s\\]*$/.test(thing.at) && !thing.at.includes('://'))) p.push(`${where}"at" must be a path such as /cart, or null`);
    const { steps } = thing;
    if (!Array.isArray(steps) || !steps.length || steps.length > 8 || !steps.every(filled)) p.push(`${where}"steps" must be a list of one to eight texts`);
    const texts = [thing.title, thing.line, thing.see, thing.account, thing.data, ...(Array.isArray(steps) ? steps : [])];
    if (texts.some((t) => typeof t === 'string' && ADDRESS.test(t))) p.push(`${where}a text has a web address: write the path in "at", and never a full address`);
    // A step may well speak of "the password: ...", so only what is to be ready is held to the names too.
    const secret = [thing.account, thing.data].some((t) => typeof t === 'string' && looksSecret(t)) || texts.some((t) => typeof t === 'string' && secretWord(t));
    if (secret) p.push(`${where}a text looks like it has a password in it: say what has to be ready in general words, and never a password`);
  });
  return p;
}

/** What is wrong with `changed`: things of earlier reports that look or work differently now. `earlier` are those reports;
    null when the caller did not read them, and then only the form of a name is checked. */
function changedProblems(report, earlier) {
  if (report.changed == null) return [];
  if (!Array.isArray(report.changed)) return ['"changed" must be a list'];
  const known = earlier && new Set(earlier.flatMap((r) => triesOf(r).map((t) => thingName(r.brief, t.id))));
  const named = (name) => (known ? known.has(name) : typeof name === 'string' && name.split('/').length === 2 && ID.test(name.split('/')[1]) && name.split('/')[0] !== '');
  const p = [];
  report.changed.forEach((change, i) => {
    const where = `Change ${i + 1} of "changed": `;
    if (!isObject(change)) return p.push(`Change ${i + 1} of "changed" is not an object`);
    for (const k of Object.keys(change)) if (!CHANGED_FIELDS.includes(k)) p.push(`${where}it has no field "${k}": only ${CHANGED_FIELDS.join(', ')}`);
    if (!named(change.name)) p.push(`${where}"name" must be the full name of a thing in an earlier report, such as <brief>/<id>`);
    if (!Array.isArray(change.tickets) || !change.tickets.length || !change.tickets.every((t) => typeof t === 'string' && TICKET.test(t))) p.push(`${where}"tickets" must list the keys of the tickets, such as D2XY-12`);
    if (!filled(change.what)) p.push(`${where}"what" is missing`);
    else if (ADDRESS.test(change.what)) p.push(`${where}a text has a web address: never a full address`);
  });
  return p;
}

const startOf = (folder) => join(folder, 'started.json');

/**
 * Notes that the tester of this report was told to write `try` (AB-262). `folder` is the report's own, which also keeps
 * its number taken. Without the note nothing asks for the list: a tester from before works by the old form.
 */
export async function saveStart(folder, { commit }) {
  await mkdir(folder, { recursive: true });
  await saveJson(startOf(folder), { commit, at: new Date().toISOString() });
}

/** Whether this report is of a tester that was told to write `try`: the note is there, for the commit it tested. */
export async function asksForTry(folder, report) {
  // A note that can't be read asks for nothing: a report is never refused on what the board does not know.
  const note = await readFile(startOf(folder), 'utf8').then(JSON.parse).catch(() => null);
  return Boolean(note) && note.commit === report?.commit;
}

/**
 * What is wrong with a test report, one line per mistake. `boardPort` is the port of the real board, `folder` holds the report's screenshots, `earlier` the other reports, if read.
 * `needsTry` asks for the list `try` in a report about a brief. Off unless the caller asks: a report that lies there can be
 * from before the list, and so can the one of a tester that is at work by the old form.
 */
export function testReportProblems(report, { boardPort = 4317, folder, earlier = null, needsTry = false }) {
  if (!isObject(report)) return ['The report is not a JSON object'];
  const p = [];
  const text = (o, k, where = '') => {
    if (!filled(o[k])) p.push(`${where}"${k}" is missing`);
  };

  // A project without screens only runs its tests: there is no address and no browser to name.
  const noScreens = report.url === null && report.browser === null;
  for (const k of ['model', 'summary', 'note']) text(report, k);
  if (!noScreens) text(report, 'browser');
  if (!/^[0-9a-f]{40}$/i.test(report.commit)) p.push('"commit" must be a full commit: 40 characters');
  const moment = momentProblem(report.createdAt);
  if (moment === 'form') p.push('"createdAt" must be a date and time with a time zone, such as 2026-12-16T10:00:00Z');
  else if (moment) p.push('"createdAt" is in the future: take it from the clock of this computer');
  const url = noScreens ? null : urlProblem(report.url, boardPort);
  if (url) p.push(url);

  for (const k of ['brief', 'asked']) if (report[k] != null && !filled(report[k])) p.push(`"${k}" must be a text or null`);
  if (report.brief != null && report.asked != null) p.push('The report has both "brief" and "asked": fill in one and set the other to null');
  if (report.brief == null && report.asked == null) p.push('The report needs "brief" or "asked": what was tested');

  p.push(...tryProblems(report, needsTry), ...changedProblems(report, earlier));

  if (!Array.isArray(report.runs)) p.push('"runs" must be a list, empty if no command was run');
  else {
    report.runs.forEach((r, i) => {
      if (!isObject(r)) return p.push(`Run ${i + 1} is not an object`);
      text(r, 'command', `Run ${i + 1}: `);
      for (const k of ['passed', 'failed']) if (!Number.isInteger(r[k]) || r[k] < 0) p.push(`Run ${i + 1}: "${k}" must be a whole number, 0 or more`);
    });
  }
  if (!Array.isArray(report.checked)) p.push('"checked" must be a list');
  else report.checked.forEach((line, i) => { if (!filled(line)) p.push(`"checked" line ${i + 1} must be a text`); });
  if (!Array.isArray(report.findings)) return [...p, '"findings" must be a list, empty if there are none'];

  const titles = new Set();
  report.findings.forEach((f, i) => {
    if (!isObject(f)) return p.push(`Finding ${i + 1} is not an object`);
    const where = `Finding ${i + 1}: `;
    for (const k of ['title', 'plain', 'why']) text(f, k, where);
    if (!Object.hasOwn(TEST_KINDS, f.kind)) p.push(`${where}"kind" must be one of ${Object.keys(TEST_KINDS).join(', ')}`);
    if (!['open', 'resolved'].includes(f.status)) p.push(`${where}"status" must be open or resolved`);
    if (filled(f.title)) {
      if (titles.has(f.title.trim())) p.push(`Two findings have the title "${f.title.trim()}". Give each its own`);
      titles.add(f.title.trim());
    }
    if (typeof f.plain === 'string' && f.plain.length > 300) p.push(`${where}"plain" is ${f.plain.length} characters; use at most 300`);
    if (/[`\n]/.test(f.plain ?? '')) p.push(`${where}"plain" must be one or two sentences without code: no backtick and no new line`);
    if (f.width != null && noScreens) p.push(`${where}"width" is not for a report without screens`);
    else if (f.width != null && !WIDTHS.includes(f.width)) p.push(`${where}"width" must be ${WIDTHS.join(' or ')}`);
    const bad = formProblems(f);
    for (const [, line] of bad) p.push(where + line);

    if (f.kind !== 'bug') {
      for (const k of ['sure', 'seenTwice', 'evidence']) if (f[k] != null) p.push(`${where}"${k}" is only for a bug`);
      return;
    }
    if (typeof f.sure !== 'boolean') p.push(`${where}"sure" must be true or false`);
    const evidence = isObject(f.evidence) ? f.evidence : {};
    if (filled(evidence.screenshot) && noScreens) p.push(`${where}a screenshot is not for a report without screens`);
    else if (filled(evidence.screenshot)) {
      if (f.width == null) p.push(`${where}"width" must be ${WIDTHS.join(' or ')}: a screenshot shows a layout at one width`);
      const shot = screenshotProblem(evidence.screenshot, folder);
      if (shot) p.push(where + shot);
      else if (!PICTURE.test(evidence.screenshot)) p.push(`${where}a screenshot must be a .png, .jpg, .jpeg or .webp picture: the board shows no other kind`);
    }
    if (f.sure !== true) return;
    // A field in the wrong form already has its line.
    const missing = (k, what) => {
      if (!bad.some(([field]) => field === k)) p.push(`${where}a sure bug needs "${k}": ${what}. Without it, set "sure" to false`);
    };
    if (!filled(f.source)) missing('source', 'what says how it should work');
    if (!Array.isArray(f.steps) || !f.steps.length || !f.steps.every(filled)) missing('steps', 'the steps from the start of the app');
    if (!filled(f.expected)) missing('expected', 'what should have happened');
    if (!filled(f.seen)) missing('seen', 'what happened');
    if (f.seenTwice !== true) missing('seenTwice', 'true, seen two times, each after a fresh start');
    if (!PROOF.some((k) => filled(evidence[k]))) missing('evidence', 'the error, the failing test or a screenshot');
  });
  return p;
}
