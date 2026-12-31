// The check on the text of a ticket before it goes to GitHub (AB-72). Every project, name and address here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTicketText, REASONS } from '../src/post-check.mjs';

const OWN = { id: 'lemon-shop', name: 'Lemon Shop', code: 'L2MN', repo: 'acme-co/lemon-shop', dir: '/srv/work/lemon-shop' };
const OTHER = { id: 'harbour-desk', name: 'Harbour Desk', code: 'H7QP', repo: 'blue-owl/quay-app', dir: 'D:/work/quay-app', keys: ['HD'] };
const PLANNER = { id: 'planner', name: 'Planner', code: 'P4RS', repo: 'blue-owl/planner' };
const ALL = [OWN, OTHER, PLANNER];

const ticket = (line = 'Nothing more.') => `# LS-12 · Offer no delivery on a holiday\n\nA customer picks only a day on which someone delivers.\n\n## What to build\n- ${line}\n\n## Click through\n- Open the cart: the holiday is not offered.\n`;
const refused = (text, project = OWN, projects = ALL) => checkTicketText(text, project, projects).refused;
/** Every one of these lines in a ticket is refused, with a line about that kind and nothing of the text in it. */
const each = (kind, lines) => {
  for (const line of lines) {
    const got = refused(ticket(line));
    assert.ok(got.some((r) => r.includes(kind)), `${JSON.stringify(line)} gives ${JSON.stringify(got)}`);
    for (const r of got) assert.doesNotMatch(r, /harbour|quay|blue-owl|H7QP|HD-|jo@|\/srv|example/i, line);
  }
};
const passes = (lines, project = OWN, projects = ALL) => {
  for (const line of lines) assert.deepEqual(refused(ticket(line), project, projects), [], JSON.stringify(line));
};

test('a good ticket passes, and comes back as a title and a body apart', () => {
  const got = checkTicketText(`\uFEFF${ticket().replace(/\n/g, '\r\n')}`, OWN, ALL);
  assert.deepEqual(got.refused, []);
  assert.equal(got.title, 'LS-12 · Offer no delivery on a holiday');
  assert.ok(got.body.startsWith('A customer picks') && got.body.endsWith('is not offered.'));
  assert.doesNotMatch(got.body, /^# |\r/m);
});

test('a ticket without the first line or without "Click through" is refused, and gives no title or body', () => {
  for (const text of [ticket().replace('# LS-12 · ', '# '), ticket().replace('# LS-12', '## LS-12'), `A line before.\n${ticket()}`, ticket().replace(' · ', ' - ')]) {
    assert.deepEqual(checkTicketText(text, OWN, ALL), { refused: ['The first line is not “# <KEY> · <name>”.'], title: null, body: null });
  }
  for (const text of [ticket().replace('## Click through', '## Steps'), ticket().replace('- Open the cart: the holiday is not offered.', ''), ticket().replace('## Click through', '```\n## Click through\n```')]) {
    assert.deepEqual(refused(text), ['There is no “## Click through” with lines under it.']);
  }
});

test('the name of another project is found however it is written', () => {
  each('its name', ['Harbour Desk', 'HARBOUR DESK', 'harbour_desk', 'harbourDesk', 'as in Harbour\ndesk', 'Harbour&nbsp;Desk', 'Harbour%20Desk', 'Har\u00ADbour De\u200Bsk', 'Ha**rbou**r Desk', 'Har<!-- -->bour Desk', 'Härbour Desk', 'Ｈａｒｂｏｕｒ Ｄｅｓｋ', 'the MyHarbourDeskClient class', '[the desk](https://harbour-desk.example.com)', '&#72;arbour Desk']);
  each('its id', ['see harbour-desk']);
  // A name written as one word is also found written apart.
  const joined = { id: 'tg', name: 'TideGauge', code: 'T3GG' };
  assert.match(refused(ticket('the tide gauge'), OWN, [OWN, joined]).join(), /its name/);
});

test('the repository, code, folder and ticket keys of another project are found', () => {
  each('its repository', ['blue-owl/quay-app', 'https://github.com/Blue-Owl/Quay-App/issues/4', 'git@github.com:blue-owl/quay-app.git', 'blue-owl\\/quay-app', 'blue-owl%2Fquay-app']);
  each('the name of its repository', ['the quay-app way', 'Quay App']);
  each('its code', ['run /team H7QP', 'h7qp']);
  each('its folder', ['in D:\\work\\quay-app', 'D:/work/quay-app/src']);
  each('a key of another project', ['like H7QP-4', 'HD-12', 'hd-12', 'the branch fix/hd-12-desk', 'feature_hd-12', '(HD-12)', 'HD–12', 'HD\\-12', 'H7**QP**-4']);
});

test('a short key prefix inside an ordinary word is not a key, and a longer word is not the name', () => {
  // A key is a word of its own, a dash and digits.
  passes(['Read it as ahd-8 or SHD-1 text.', 'xh7qp-3, HD 12, HD - 12, HD_12 and HD-twelve.', 'The harbour is closed.', 'Two planners and a preplanner.', 'Add H7QPX to the list.', 'Save it as UTF-8.']);
  const utf = { id: 'utf', name: 'Unit Test Farm', code: 'U5TF', keys: ['UTF'] };
  assert.match(refused(ticket('Save it as UTF-8.'), OWN, [OWN, utf]).join(), /a key of another project \(line 6\)/);
  // A prefix this project uses itself never counts, also when another one uses it too.
  const same = { ...OWN, keys: ['LS', 'hd'] };
  passes(['After HD-12 and LS-3.'], same, [same, OTHER]);
  // A line break written as a number does not move the line numbers.
  assert.match(refused(ticket('a&#10;b HD-2'))[0], /\(line 6\)/);
  // This project's own name, id, repository and keys are its own, also where another name is inside it.
  const inner = { id: 'lemon', name: 'Lemon', code: 'Z9ZZ', repo: 'blue-owl/lemon' };
  passes(['Lemon Shop, lemon-shop, acme-co/lemon-shop, L2MN-3 and LS-12.'], OWN, [...ALL, inner]);
  assert.match(refused(ticket('A lemon, without the shop.'), OWN, [...ALL, inner])[0], /its name/);
});

test('a name that is also an ordinary word is refused until this project says it may use the word', () => {
  assert.deepEqual(refused(ticket('Open the planner.')).map((r) => r.replace(/ \(line \d+\)/, '')), [
    'It names another project of the board: its name.',
    'It names another project of the board: its id.',
    'It names another project of the board: the name of its repository.',
  ]);
  const own = { ...OWN, mayMention: ['Planner'] };
  passes(['Open the planner.'], own, [own, OTHER, PLANNER]);
  // Only the ordinary word: the repository and the keys of that project stay refused.
  assert.match(refused(ticket('See blue-owl/planner.'), own, [own, OTHER, PLANNER])[0], /its repository/);
  assert.match(refused(ticket('See P4RS-2.'), own, [own, OTHER, PLANNER]).join(), /a key of another project/);
});

test('a path on this computer is refused however it is written', () => {
  each('a path on this computer', ['/Users/jo/notes.txt', '`/Users/jo`', 'file:///tmp/a', 'FILE://x', '~/notes', '~jo/notes', 'C:\\work\\a', 'c:/work', '\\Users\\jo', 'data/shop/tests/1.json', '`data\\shop`', './x/data/y', '&#47;Users/jo', '%2FUsers%2Fjo', '/home/jo/a', '/Volumes/disk', '/users/jo/Desktop/a', '$HOME/a', '${HOME}/a', '%APPDATA%\\x']);
  passes(['GET /api/users/1 and /users/new.', 'See https://example.com/a and metadata/x.', 'About ~5 minutes, or a/b.', 'The data is read. Grade: B/C.', 'A ratio of 1:/2 is odd.'.replace('1:/2', '1 : 2')]);
});

test('an image is refused, as markdown, as HTML and as a link to a picture', () => {
  each('an image', ['![the cart](cart)', '![cart][c]', '![cart]', '<img src=x>', '< IMG src="x">', '<picture>', '<svg></svg>', 'data:image/png;base64,AAAA', '[shot](shots/cart.PNG)', 'https://example.com/a/b.jpeg?x=1', '[c]: cart.webp', 'https://github.com/user-attachments/assets/1', '&#33;[cart](cart)', '<a href="cart.gif">the cart</a>', '[shot](<my cart.png>)']);
  passes(['Keep `![a, b].includes(x)` as it is.', 'The file logo.png is replaced.', 'An exclamation! [Read more](https://example.com/more).']);
});

test('an e-mail address is refused, also with a plus, over two lines or written out', () => {
  each('an e-mail address', ['jo@example.com', 'jo+test@mail.example.co.uk', 'jo@\nexample.com', 'jo\n@example.com', 'jo@example.\ncom', 'jo [at] example [dot] com', 'jo(at)example.com', 'jo&#64;example.com', 'jo%40example.com', 'mailto:jo@example.com', 'josé@exämple.com']);
  passes(['Use @types/node and lodash@4.17.21.', 'Look at example.com.', 'Clone git@github.com:acme-co/lemon-shop.git first.', 'actions/checkout@v4']);
});

test('the lines say on which line, and each kind has a line of its own', () => {
  const got = refused(ticket('Harbour Desk, H7QP, /Users/jo, ![x](y) and jo@example.com'));
  assert.deepEqual(got, [
    'It names another project of the board: its name (line 6).',
    'It names another project of the board: its id (line 6).',
    'It names another project of the board: its code (line 6).',
    'It has a path on this computer (line 6).',
    'It has an image (line 6).',
    'It has an e-mail address (line 6).',
  ]);
  assert.equal(REASONS.length, 6);
});

test('without a list of projects that can be read, the text is refused', () => {
  for (const projects of [undefined, null, 'all', [], [null], [{ name: 'No id' }], [OWN, { id: 'x', name: 5 }], [OTHER, PLANNER]]) {
    assert.deepEqual(checkTicketText(ticket(), OWN, projects), { refused: ['The list of projects can’t be read, so the text can’t be checked.'], title: null, body: null }, JSON.stringify(projects));
  }
  assert.equal(refused(ticket(), null, ALL).length, 1);
  assert.equal(refused(ticket(), { id: 'not-on-the-board' }).length, 1);
  assert.deepEqual(refused('  '), ['There is no text.']);
});
