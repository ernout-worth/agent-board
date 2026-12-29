// The window for projects: add one, connect a repository, start a new one, or take one off the board.
import { esc } from './markdown.js';
import { $, href, keeps, load, navigate, state, textOfFile } from './shared.js';

const setup = { data: null, chosen: null, connect: null, fresh: null, busy: false, error: null, removing: null, find: '' };
// The window of the projects, while you are in it: what you fill in there is only in its fields.
keeps(() => Boolean($('setup')?.open));

const folderName = (dir) => dir.split('/').at(-1);

/** With more repositories found than this, a field above the list filters them. */
const FILTER_ABOVE = 15;
/** The found clones with what is typed in the name of the folder or of the repository, each with its place in the whole list. */
function matching() {
  const typed = setup.find.trim().toLowerCase();
  return setup.data.clones.map((c, i) => [c, i]).filter(([c]) => [folderName(c.dir), c.repo].some((name) => name.toLowerCase().includes(typed)));
}
function leftText() {
  const [left, all] = [matching().length, setup.data.clones.length];
  if (!setup.find.trim()) return `${all} repositories found.`;
  return `${left} of ${all} left.${left ? '' : ' Try another part of the name, or choose “Another folder…”.'}`;
}
function foundRows() {
  const count = {};
  for (const c of setup.data.clones) count[c.repo] = (count[c.repo] ?? 0) + 1;
  const off = setup.busy ? ' disabled' : '';
  return matching()
    .map(([c, i]) => `<li><div><strong>${esc(folderName(c.dir))}</strong><span class="muted">${esc(c.repo)}${count[c.repo] > 1 ? `, in ${esc(c.dir)}` : ''}</span></div><button type="button" data-choose="${i}" aria-label="Add ${esc(c.repo)}${count[c.repo] > 1 ? ` in ${esc(c.dir)}` : ''}"${off}>Add</button></li>`)
    .join('');
}
function foundHtml() {
  const where = '<p class="muted">Looked in your user folder and its Documents/GitHub, and next to the board and your projects, one level deep. A folder that can’t be read is skipped. For any other place, choose “Another folder…”.</p>';
  if (!setup.data.clones.length) return `${where}<p class="muted">No other GitHub repositories found.</p>`;
  const field = setup.data.clones.length > FILTER_ABOVE
    ? `<div class="field"><label for="find-clone">Find by folder or repository name</label><input id="find-clone" type="search" value="${esc(setup.find)}" autocomplete="off" spellcheck="false" aria-controls="found-list"></div><p class="muted" id="find-left" role="status">${esc(leftText())}</p>`
    : '';
  return `${where}${field}<ul class="plain list" id="found-list">${foundRows()}</ul>`;
}
function setupHtml() {
  const { data, chosen, connect, fresh, busy, error, removing } = setup;
  const off = busy ? ' disabled' : '';
  const head = `<header class="panel-head"><h2 id="setup-title" tabindex="-1">${fresh ? 'Start a new project' : connect ? `Connect a repository to ${esc(connect.name)}` : chosen ? 'Add a project' : 'Projects'}</h2><button type="button" class="quiet" data-close${off}>Close</button></header>`;
  const alert = error ? `<p class="notice" role="alert">${esc(error)}</p>` : '';
  if (fresh) {
    return `${head}<form id="new-form"><section>
      <p>Everything here is optional. Click <strong>Start project</strong> and you get a line with a code for Claude desktop. The lead then starts at the beginning, or with what you fill in here.</p>
      <div class="field"><label for="new-name">Name (optional)</label><input id="new-name" type="text" maxlength="40" autocomplete="off" value="${esc(fresh.name ?? '')}"${off}></div>
      <div class="field"><label for="new-what">What should it be, and for whom? (optional)</label><textarea id="new-what" rows="6" maxlength="8000" aria-describedby="new-what-hint"${off}>${esc(fresh.what ?? '')}</textarea><p class="muted" id="new-what-hint">In your own words. A few sentences are enough.</p></div>
      <div class="field"><label for="new-file">Already wrote something? (optional)</label><input id="new-file" type="file" accept=".md,.markdown,.txt" aria-describedby="new-file-hint"${off}><p class="muted" id="new-file-hint">${fresh.file ? `<strong>${esc(fresh.file.name)}</strong> is chosen. ` : ''}A plan, an idea or a rough sketch in words, as .txt or .md. It becomes the start of your brief, and the file itself stays with the project.</p></div>
      <div class="field"><label for="new-must">What is non-negotiable? (optional)</label><textarea id="new-must" rows="3" maxlength="4000" aria-describedby="new-must-hint"${off}>${esc(fresh.must ?? '')}</textarea><p class="muted" id="new-must-hint">One thing per line. What must always be true, whatever else changes.</p></div>
      <div class="field"><label for="new-not">What is it not? (optional)</label><textarea id="new-not" rows="3" maxlength="4000" aria-describedby="new-not-hint"${off}>${esc(fresh.not ?? '')}</textarea><p class="muted" id="new-not-hint">One thing per line. This keeps the project small.</p></div>
      ${alert}<p class="actions"><button type="submit" id="new-now"${off}>${busy ? 'Starting…' : 'Start project'}</button><button type="button" class="quiet" data-back${off}>Back</button></p></section></form>`;
  }
  if (!data) return `${head}<section>${alert || '<p class="muted">Looking for repositories on this computer…</p>'}</section>`;
  if (chosen) {
    const c = chosen;
    const field = (id, label, hint, input) => `<div class="field"><label for="${id}">${label}</label>${input}${hint ? `<p class="muted" id="${id}-hint">${hint}</p>` : ''}</div>`;
    const text = (id, value, extra = '') => `<input id="${id}" type="text" value="${esc(value ?? '')}" autocomplete="off" spellcheck="false"${extra}${off}>`;
    return `${head}<form id="add-form"><section>
      ${c.repo ? `<p><strong>${esc(c.repo)}</strong><br><span class="muted">${esc(c.dir)}</span></p>` : field('add-dir', 'Folder', 'The full path of a folder with a clone of a GitHub repository.', text('add-dir', c.dir, ' required aria-describedby="add-dir-hint" placeholder="C:/Users/you/my-project"'))}
      ${connect ? '' : field('add-name', 'Name on the board', c.repo ? '' : 'Leave empty to use the name of the repository.', text('add-name', c.name, ` maxlength="40"${c.repo ? ' required' : ''}`))}
      ${field('add-designs', 'Folder with designs (optional)', c.repo ? 'Inside the project, with HTML files. Leave empty if there are none.' : 'Inside the project, with HTML files. If you leave it empty, the board looks for one.', text('add-designs', c.designs, ' aria-describedby="add-designs-hint"'))}
      ${data.accounts.length ? field('add-account', 'GitHub account', 'Reads the project, and merges when you approve a PR.', `<select id="add-account" aria-describedby="add-account-hint"${off}>${c.repo ? '' : '<option value="">Choose for me</option>'}${data.accounts.map((a) => `<option${a === c.account ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>`) : ''}
      ${alert}<p class="actions"><button type="submit" id="add-now"${off}>${busy ? 'Reading GitHub…' : connect ? 'Connect' : 'Add project'}</button><button type="button" class="quiet" data-back${off}>Back</button></p></section></form>`;
  }
  return `${head}${alert}
    ${connect ? '' : `<section><h3>New</h3><p><button type="button" data-new${off}>Start a new project</button></p></section>
    <section><h3>On the board</h3><ul class="plain list">${data.projects
      .map((p) => `<li><div><strong>${esc(p.name)}</strong><span class="muted">${esc(p.repo ?? 'No repository yet')}${p.code ? ` · <code>/team ${esc(p.code)}</code>` : ''}</span></div>${
        removing === p.id
          ? `<p class="actions"><button type="button" id="remove-now" data-remove="${esc(p.id)}"${off}>Remove ${esc(p.name)}</button><button type="button" class="quiet" data-keep${off}>Keep</button></p>`
          : `<button type="button" class="quiet" id="ask-${esc(p.id)}" data-ask="${esc(p.id)}" aria-label="Remove ${esc(p.name)}"${off}>Remove</button>`
      }</li>`)
      .join('')}</ul>${removing ? '<p class="muted">Only the board changes. The folder, GitHub, and the project’s briefs and reports stay.</p>' : ''}</section>`}
    <section><h3>Found on this computer</h3>${foundHtml()}
    <p><button type="button" class="quiet" data-choose="other"${off}>Another folder…</button></p></section>`;
}

function renderSetup(focus) {
  $('setup').innerHTML = setupHtml();
  $(focus ?? 'setup-title')?.focus();
}

export async function openSetup({ connect = null } = {}) {
  Object.assign(setup, { data: null, chosen: null, connect, fresh: null, busy: false, error: null, removing: null, find: '' });
  if (!$('setup').open) $('setup').showModal();
  renderSetup();
  try {
    const res = await fetch('/api/setup');
    if (!res.ok) throw new Error(await res.text());
    setup.data = await res.json();
  } catch (e) {
    setup.error = e instanceof TypeError ? 'The board’s server is not running.' : e.message;
  }
  renderSetup();
}

async function changeProjects(action, body) {
  Object.assign(setup, { busy: true, error: null });
  renderSetup();
  try {
    const res = await fetch(`/api/setup/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    const done = await res.json();
    $('said').textContent = done.message;
    state.projects = await fetch('/api/projects').then((r) => r.json());
    if (action !== 'remove') {
      $('setup').close();
      const to = href({ project: done.id, view: 'home' });
      if (location.hash === to) await load();
      else location.hash = to;
    } else {
      navigate();
      await openSetup();
    }
  } catch (e) {
    Object.assign(setup, { busy: false, error: e instanceof TypeError ? 'The board’s server did not answer.' : e.message });
    renderSetup(setup.fresh ? 'new-now' : setup.chosen ? 'add-now' : undefined);
  }
}

$('manage').addEventListener('click', () => openSetup());
$('setup').addEventListener('cancel', (e) => setup.busy && e.preventDefault());
$('setup').addEventListener('click', (e) => {
  if (setup.busy) return;
  if (e.target === $('setup') || e.target.closest('[data-close]')) return $('setup').close();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.remove) return changeProjects('remove', { id: b.dataset.remove });
  setup.error = null;
  if ('new' in b.dataset) {
    setup.fresh = {};
    renderSetup('new-name');
  } else if (b.dataset.choose) {
    setup.chosen = b.dataset.choose === 'other' ? { dir: '' } : { ...setup.data.clones[Number(b.dataset.choose)] };
    renderSetup(!setup.chosen.repo ? 'add-dir' : setup.connect ? 'add-designs' : 'add-name');
  } else if ('back' in b.dataset) {
    setup.chosen = null;
    setup.fresh = null;
    renderSetup();
  } else if (b.dataset.ask) {
    setup.removing = b.dataset.ask;
    renderSetup('remove-now');
  } else if ('keep' in b.dataset) {
    const id = setup.removing;
    setup.removing = null;
    renderSetup(`ask-${id}`);
  }
});
// Only the list and its count are drawn again, so the field keeps the focus and what you typed.
$('setup').addEventListener('input', (e) => {
  if (e.target.id !== 'find-clone') return;
  setup.find = e.target.value;
  $('found-list').innerHTML = foundRows();
  $('find-left').textContent = leftText();
});
$('setup').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (setup.fresh) {
    const chosen = $('new-file').files[0];
    // Drawing the form again empties the file field, so a file that was read is kept here.
    const file = chosen ? { name: chosen.name, text: await textOfFile(chosen) } : setup.fresh.file;
    setup.fresh = { name: $('new-name').value, what: $('new-what').value, must: $('new-must').value, not: $('new-not').value, file };
    return changeProjects('new', setup.fresh);
  }
  const c = setup.chosen;
  const body = { connect: setup.connect?.id, dir: $('add-dir')?.value ?? c.dir, name: $('add-name')?.value, designs: $('add-designs').value, account: $('add-account')?.value ?? '' };
  Object.assign(c, body);
  // Nothing filled in for a typed folder means: let the board look.
  if (!c.repo && !body.designs.trim()) delete body.designs;
  changeProjects('add', body);
});
