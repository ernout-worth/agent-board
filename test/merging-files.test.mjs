// The list of files that decide about merging (AB-333): a change to one waits for the user, and the list stays right.
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { autoMergeBlocks } from '../src/actions.mjs';
import { buildBoard } from '../src/board.mjs';
import { isMergingFile, MERGING_FILES, MERGING_REASONS, NOT_ON_THE_LIST, ONLY_THESE_NAMES } from '../src/merging-files.mjs';
import { issue, pull as boardPull } from './demo.mjs';
import './no-github.mjs';

// ticket.js and shared.js listen on the page when they load; only that much of a page is needed.
globalThis.document = { addEventListener() {}, getElementById: () => ({ addEventListener() {} }), querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { state } = await import('../public/shared.js');
const { ticketHtml } = await import('../public/ticket.js');

const MINE = 'It changes the rules for merging. That always waits for you.';
const pull = (files) => ({ number: 5, state: 'OPEN', headSha: 'a'.repeat(40), url: 'https://example.test/5', body: '', checks: [], closes: [], files, filesComplete: true });
const rules = (files, over = {}) => {
  const card = { number: 1, key: 'T-1', column: 'review', pr: pull(files) };
  return autoMergeBlocks(card, { own: true, position: 'ordinary', rulesSeen: [], ...over }).find((b) => b.id === 'rules');
};

/** One file of each group on the list, and for a name that is the start of test files, one of those. */
const GROUPS = [
  'src/merging-files.mjs', 'src/actions.mjs', 'src/merge-facts.mjs', 'src/merge-by-itself.mjs', 'src/board.mjs', 'public/review.js', 'src/release-round.mjs',
  'src/post-check.mjs', 'team/roles/reviewer.md', 'team/settings.json', 'package-lock.json', '.npmrc', 'test/no-github.mjs',
  'test/auto-merge-run.test.mjs', 'test/release-switch-server.test.mjs',
];

test('a pull request with a file of each group on the list waits, and its reason names that file', () => {
  for (const file of GROUPS) {
    const held = rules(['public/style.css', file]);
    assert.equal(held?.text, MINE, file);
    assert.deepEqual(held.files, [file]);
  }
  // Also written as GitHub may give it.
  assert.deepEqual(rules(['./Team/Rules.md']).files, ['Team/Rules.md']);
});

test('a screen, a style, a document or a file that nearly every ticket changes is not held for the rules for merging', () => {
  assert.equal(rules(['public/ticket.js', 'public/style.css', 'docs/map/AB-1.md', 'README.md', 'src/project.mjs', 'server.mjs', 'team.mjs', 'src/team.mjs', 'public/decision.js', 'src/priority.mjs', 'test/priority.test.mjs', 'src/merge-order.mjs', 'src/local.mjs', 'src/actions.mjs.orig']), undefined);
  // The list is that of the board's own folder.
  assert.equal(rules(['src/actions.mjs'], { own: false }), undefined);
});

test('a reason that the ticket gives itself names no file', () => {
  const card = { number: 1, column: 'review', body: '**Sensitive:** yes, the rules for merging', pr: pull(['public/style.css']) };
  const held = autoMergeBlocks(card, { own: true, position: 'ordinary', rulesSeen: [] }).find((b) => b.id === 'rules');
  assert.deepEqual(held, { id: 'rules', text: MINE });
});

test('the panel names the files after the sentence about the rules for merging', () => {
  const blocks = [{ id: 'rules', text: MINE, files: ['src/actions.mjs', 'src/<i>.mjs'] }, { id: 'paused', text: 'On pause.' }];
  const headSha = 'a'.repeat(40);
  const board = buildBoard({ repo: 'example/demo', issues: [issue(1, 'A-1 · Invented')], prs: [boardPull(5, 'A-1 · Invented', { closes: [1], headSha })], sessions: [], reports: { 5: { headSha, summary: 'Invented.', findings: [], wouldMerge: true } } });
  const card = { ...board.cards[0], autoMerge: { on: true, position: 'ordinary', blocks } };
  const data = { id: 'demo', repo: 'example/demo', ...board, briefs: [], chats: [], choices: [], requests: [], plans: [], problems: [] };
  // The form under the sentence reads the project from here.
  state.data = data;
  const panel = ticketHtml(card, data, { project: 'demo', view: 'board', item: card.id });
  assert.ok(panel.includes(`<li>${MINE} <code>src/actions.mjs</code>, <code>src/&lt;i&gt;.mjs</code></li><li>On pause.</li>`), panel);
});

test('every name on the list is a file that is there, or the start of a test file that is', async () => {
  const tests = (await readdir(new URL('.', import.meta.url))).map((name) => `test/${name}`);
  // A name that is taken off the list says nothing by itself, so those that were on it before AB-333 are named here.
  for (const file of ['actions', 'auto', 'found-reports', 'own-record', 'writers', 'release-asking', 'release-asks', 'release-round', 'release-switches']) assert.ok(MERGING_FILES.includes(`src/${file}.mjs`), file);
  for (const name of MERGING_FILES) {
    assert.ok(MERGING_REASONS[name].trim(), name);
    if (/\.[a-z]+$/.test(name)) await access(new URL(`../${name}`, import.meta.url));
    else assert.ok(name.startsWith('test/') && tests.some((file) => file.startsWith(name) && file.endsWith('.test.mjs')), name);
  }
});

test('from a file that is off the list for its words, only those words are taken', async () => {
  for (const [off, names] of Object.entries(ONLY_THESE_NAMES)) {
    assert.ok(NOT_ON_THE_LIST[off], off);
    let seen = 0;
    for (const file of MERGING_FILES.filter((name) => /^(src|public)\//.test(name))) {
      const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
      const named = [...source.matchAll(/^(?:import|export)\s*\{([^}]*)\}\s*from\s*['"](\.\.?\/[^'"]+)['"]/gm)].filter(([, , from]) => new URL(from, `file:///${file}`).pathname.slice(1) === off);
      // Also an import in another form, such as `* as`, would take more than the words.
      const every = [...source.matchAll(/(?:\bfrom|\bimport\s*\(|^import)\s*['"](\.\.?\/[^'"]+)['"]/gm)].filter(([, from]) => new URL(from, `file:///${file}`).pathname.slice(1) === off);
      assert.equal(every.length, named.length, `${file} takes ${off} in another way than by name`);
      for (const [, list] of named) {
        for (const name of list.split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(names.includes(name), `${file} takes ${name} from ${off}: move it to a file on the list`);
        seen++;
      }
    }
    assert.ok(seen, `nothing on the list takes anything from ${off}`);
  }
});

test('every file that a file on the list uses from src/ and public/ is on the list, or on the second list with why not', async () => {
  const used = new Set();
  for (const file of MERGING_FILES.filter((name) => /^(src|public)\//.test(name))) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const [, name] of source.matchAll(/(?:\bfrom|\bimport\s*\(|^import)\s*['"](\.\.?\/[^'"]+)['"]/gm)) used.add(new URL(name, `file:///${file}`).pathname.slice(1));
  }
  assert.ok(used.has('src/auto-fix.mjs') && used.has('public/review.js'), 'the imports are found');
  for (const file of used) assert.ok(isMergingFile(file) || NOT_ON_THE_LIST[file]?.trim(), `${file} is used to decide about merging: put it in src/merging-files.mjs`);
  for (const file of Object.keys(NOT_ON_THE_LIST)) {
    await access(new URL(`../${file}`, import.meta.url));
    assert.ok(used.has(file) && !isMergingFile(file), `${file} does not belong on the second list`);
  }
});

test('merging on GitHub is called in two places only: the step without a click, and the button', async () => {
  const root = new URL('../', import.meta.url);
  const files = ['server.mjs', 'team.mjs', ...(await readdir(new URL('src/', root))).filter((name) => name.endsWith('.mjs')).map((name) => `src/${name}`)];
  const names = {};
  const asks = [];
  for (const file of files) {
    // Without the lines that are comment, which may name them. Line by line: a text such as 'answers/*' opens no comment.
    const code = (await readFile(new URL(file, root), 'utf8')).replace(/^\s*(?:\/\/|\/\*|\*).*$/gm, '');
    const count = code.match(/\bmergePr\b/g)?.length;
    if (count) names[file] = count;
    if (/['"]pr['"],\s*['"]merge['"]|mergePullRequest|enablePullRequestAutoMerge|\/merge['"`]/.test(code)) asks.push(file);
    if (file !== 'src/github.mjs') assert.ok(!/\bmergeArgs\b/.test(code), `${file} builds the command to merge itself`);
  }
  // One that is defined, and two files that each import it and call it once.
  assert.deepEqual(names, { 'server.mjs': 2, 'src/github.mjs': 1, 'src/merge-by-itself.mjs': 2 });
  assert.deepEqual(asks, ['src/github.mjs']);
});
