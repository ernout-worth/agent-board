// The board runs without packages. Playwright is only for testing, pinned to one version.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { removeTempDir } from './temp-dir.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLAYWRIGHT = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"`](?:@playwright\/test|playwright(?:-core)?)(?:\/[^'"`]*)?['"`]/;

/** What is wrong with the packages of the project in `root`, one line each. */
async function problems(root) {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const found = Object.keys(dependencies).map((name) => `dependencies has ${name}`);
  for (const [name, version] of Object.entries(devDependencies)) if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) found.push(`${name} has no exact version: ${version}`);
  const inside = async (dir) => (await readdir(join(root, dir), { recursive: true })).filter((f) => /\.[cm]?js$/.test(f)).map((f) => join(dir, f));
  for (const file of ['server.mjs', 'team.mjs', ...(await inside('src')), ...(await inside('public'))]) {
    if (PLAYWRIGHT.test(await readFile(join(root, file), 'utf8'))) found.push(`${file} imports Playwright`);
  }
  return found;
}

/** An invented project with the given packages and files. */
async function project(t, pkg, files = {}) {
  const root = await mkdtemp(join(tmpdir(), 'board-deps-'));
  t.after(() => removeTempDir(root));
  const all = { 'package.json': JSON.stringify(pkg), 'server.mjs': '', 'team.mjs': '', 'src/a.mjs': '', 'public/a.js': '', ...files };
  for (const [name, text] of Object.entries(all)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  return root;
}

test('this project has no dependencies, exact versions and no Playwright in the board', async () => {
  assert.deepEqual(await problems(ROOT), []);
});

test('a version with ^ or ~ is found', async (t) => {
  for (const version of ['^1.2.3', '~1.2.3', 'latest', '1.x']) {
    assert.deepEqual(await problems(await project(t, { devDependencies: { tool: version } })), [`tool has no exact version: ${version}`]);
  }
  assert.deepEqual(await problems(await project(t, { devDependencies: { tool: '1.2.3' } })), []);
});

test('anything in dependencies is found', async (t) => {
  assert.deepEqual(await problems(await project(t, { dependencies: { tool: '1.2.3' } })), ['dependencies has tool']);
});

test('an import of Playwright in the board is found, in every form and every place', async (t) => {
  const forms = [
    "import { chromium } from 'playwright';",
    'import { test } from "@playwright/test";',
    "import 'playwright-core';",
    "const p = await import('playwright');",
    "export * from '@playwright/test';",
    "const p = require('playwright/test');",
  ];
  for (const form of forms) assert.deepEqual(await problems(await project(t, {}, { 'src/a.mjs': form })), [`${join('src', 'a.mjs')} imports Playwright`], form);
  for (const file of ['server.mjs', 'team.mjs', 'public/deep/b.js']) {
    assert.deepEqual(await problems(await project(t, {}, { [file]: forms[0] })), [`${join(file)} imports Playwright`], file);
  }
});
