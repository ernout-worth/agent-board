// The two agreements of a project in docs/conventions.md: the language it works in and what a module is. All invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { agreementsOf } from '../src/agreements.mjs';

const NOTHING = { language: null, modules: null };
const doc = (part) => `# How we work\n\n## This project\n\n${part}\n\n## Learned\n\n- Keep it small. (invented)\n`;

test('both lines are read, and one line leaves the other empty', () => {
  assert.deepEqual(agreementsOf(doc('- Language: English.\n- Modules: each folder in `shop/`, listed in `shop/README.md`.')), { language: 'English.', modules: 'each folder in `shop/`, listed in `shop/README.md`.' });
  assert.deepEqual(agreementsOf(doc('- Language: English.')), { language: 'English.', modules: null });
  assert.deepEqual(agreementsOf(doc('- Modules: the parts in the menu.')), { language: null, modules: 'the parts in the menu.' });
});

test('a label in bold or italic is read too', () => {
  assert.deepEqual(agreementsOf(doc('- **Language:** English.\n- _Modules_: the menu.')), { language: 'English.', modules: 'the menu.' });
});

test('None. is said as None., however it is written', () => {
  for (const none of ['None.', 'none', '`None.`', '`None`.', '**None.**']) assert.equal(agreementsOf(doc(`- Modules: ${none}`)).modules, 'None.', none);
  assert.equal(agreementsOf(doc('- Modules: none of the folders, only the menu.')).modules, 'none of the folders, only the menu.');
});

test('the untouched template says nothing, and a line that still has its <…> counts as nothing', async () => {
  const template = await readFile(new URL('../team/templates/conventions.md', import.meta.url), 'utf8');
  assert.match(template, /^## This project\r?\n\r?\n- Language: <.+>\r?\n- Modules: <.+>$/m);
  assert.deepEqual(agreementsOf(template), NOTHING);
  assert.deepEqual(agreementsOf(doc('- Language: English for code, <which for what>.\n- Modules:')), NOTHING);
  // What the project itself puts between <> in code, and a link, are not the template.
  assert.equal(agreementsOf(doc('- Modules: each folder `shop/<name>/`, see <https://example.com/list>.')).modules, 'each folder `shop/<name>/`, see <https://example.com/list>.');
});

test('a document without the part says nothing, also with the words elsewhere', () => {
  assert.deepEqual(agreementsOf('# How we work\n\n- Language: English.\n- Modules: None.\n'), NOTHING);
  assert.deepEqual(agreementsOf(doc('Nothing here.') + '- Language: English.\n'), NOTHING);
  assert.deepEqual(agreementsOf('## This project\n\n<!--\n- Language: English.\n-->\n'), NOTHING);
  assert.deepEqual(agreementsOf(null), NOTHING);
});

test('a document in another language: the heading and the two words are the same', () => {
  const dutch = '# Zo doen we het hier\r\n\r\nWat we leerden.\r\n\r\n## This project\r\n\r\n- Language: Nederlands voor documenten, Engels voor code.\r\n- Modules: elk onderdeel in het menu.\r\n';
  assert.deepEqual(agreementsOf(dutch), { language: 'Nederlands voor documenten, Engels voor code.', modules: 'elk onderdeel in het menu.' });
});
