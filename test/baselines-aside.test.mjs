import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import './no-github.mjs';
import { asideFile, putAside, readAside } from '../src/baselines-aside.mjs';
import { Refused } from '../src/requests.mjs';
import { removeTempDir } from './temp-dir.mjs';

const TEXT = '## [Alpha](https://example.test/a), version 1\nCompared: 2026-08-28, by the security specialist.\n\n- A1 [Item](https://example.test/1): covered. Risk 1.\n\n## [Beta](https://example.test/b), version 1\nCompared: 2026-12-12, by the security specialist.\n\n- B1 [Item](https://example.test/2): covered. Risk 1.\n';
const NOW = new Date('2027-01-01T12:00:00Z');
const click = (root, over = {}, data = {}) => putAside({ root, project: { id: 'shop' }, body: { version: 'b1' }, securityRole: true, load: async () => ({ data: { isPrivate: true, baselines: { text: TEXT, version: 'b1' }, ...data } }), now: NOW, ...over });
const folder = async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'aside-'));
  t.after(() => removeTempDir(root));
  return root;
};

test('put aside is kept with its day and the latest comparison, and is there after a restart', async (t) => {
  const root = await folder(t);
  assert.equal(await readAside(root, 'shop'), null);
  assert.deepEqual(await click(root), { message: 'Put aside.' });
  assert.deepEqual(await readAside(root, 'shop'), { at: NOW.toISOString(), compared: '2026-12-12' });
});

test('a broken file puts nothing aside and says why', async (t) => {
  const root = await folder(t);
  await mkdir(dirname(asideFile(root, 'shop')), { recursive: true });
  for (const text of ['{', '{"at":"yesterday","compared":"2026-12-12"}', '{"at":"2027-01-01T12:00:00Z"}', 'null']) {
    await writeFile(asideFile(root, 'shop'), text);
    const unread = [];
    assert.equal(await readAside(root, 'shop', unread), null, text);
    assert.match(unread[0], /is not put aside/);
  }
});

test('without the specialist, for a public repository or another comparison nothing is put aside', async (t) => {
  const root = await folder(t);
  for (const [over, data, words] of [
    [{ securityRole: false }, {}, /specialist is not on/],
    [{}, { isPrivate: false }, /private repository/],
    [{}, { isPrivate: null }, /private repository/],
    [{ body: { version: 'b0' } }, {}, /changed since you opened it/],
    [{}, { baselines: null }, /changed since you opened it/],
    [{ load: async () => ({ error: 'GitHub could not be read.' }) }, {}, /GitHub could not be read/],
    [{}, { baselines: { version: 'b1', text: '# Security baselines\n\nNone.\n' } }, /no baseline in it was compared/],
  ]) await assert.rejects(click(root, over, data), (e) => e instanceof Refused && words.test(e.message), `${words}`);
  assert.equal(await readAside(root, 'shop'), null);
});
