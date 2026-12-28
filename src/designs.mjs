// The designs of a project. One folder with sketches is one design. Everything here is read from this computer.
//
// `places` says where to look: `own` is data/<project>/designs/, where every folder is a design; `configured` is the folder
// in config.json, or null, where the sketches directly in it are one design and every folder under it is one too.
// A sketch is untrusted text, and so is its folder: links to folders are not followed, and no file is served from outside
// the folder of its design.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { keysInTitle } from './board.mjs';
import { isFor, roleOf } from './session-titles.mjs';

/** What a path that is not there looks like. Every other error is a real one. */
const GONE = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'ELOOP']);
const unlessGone = (value) => (e) => {
  if (GONE.has(e.code)) return value;
  throw e;
};

/** Throws every error but the one for a folder or file the board may not read. */
const unlessDenied = (e) => {
  if (e.code !== 'EACCES' && e.code !== 'EPERM') throw e;
};

/** What `reading` gives. May the board not read it, then `otherwise`, and `notices` names the folder; the others go on. */
const allowed = (reading, dir, otherwise, notices) =>
  reading.catch((e) => {
    unlessDenied(e);
    notices.push(`The sketches in ${dir} can’t be read (${e.code}).`);
    return otherwise;
  });

/** A backslash or a control character in a name has no place in an address. */
const addressable = (name) => !/[\\\x00-\x1f]/.test(name);

/** The file behind `path`, with every link resolved, when it lies inside `dir`; otherwise null. */
async function within(dir, path) {
  const [base, file] = await Promise.all([realpath(dir), realpath(path)]).catch(unlessGone([]));
  return file?.startsWith(base.endsWith(sep) ? base : base + sep) ? { base, file } : null;
}

const entries = (dir) => readdir(dir, { withFileTypes: true }).catch(unlessGone([]));

/** The folders directly in `dir`. A link is not one: it can point anywhere. */
const foldersIn = async (dir) => (await entries(dir)).filter((e) => e.isDirectory() && !e.name.startsWith('.') && addressable(e.name)).map((e) => join(dir, e.name)).sort();

/** The sketches directly in `dir`, or the files of another kind. A link counts only when the file it points at lies in `dir` too. */
async function sketchesIn(dir, kind = /\.html$/) {
  const found = await Promise.all(
    (await entries(dir))
      .filter((e) => kind.test(e.name) && !e.name.startsWith('._') && addressable(e.name))
      .map(async (e) => {
        if (e.isFile()) return e.name;
        if (!e.isSymbolicLink()) return null;
        const inside = await within(dir, join(dir, e.name));
        return inside && (await stat(inside.file)).isFile() ? e.name : null;
      }),
  );
  return found.filter(Boolean);
}

/**
 * The folders that hold a design: `[{ id, dir, flat, sketches }]`. The id is the name of the folder; a second folder with the
 * same name gets `-2`. `flat` marks the folder in config.json itself, whose sketches keep their address without the id.
 * One folder that is reached both ways is one design.
 */
async function designFolders({ own, configured }, notices = []) {
  const under = (dir) => allowed(foldersIn(dir), dir, [], notices);
  const realOf = (dir) => allowed(realpath(dir).catch(unlessGone(null)), dir, null, notices);
  const listed = [...(await under(own)), ...(configured ? [configured, ...(await under(configured))] : [])];
  const flatDir = configured && (await realOf(configured));
  const seen = new Set();
  const ids = new Set();
  const folders = [];
  for (const dir of listed) {
    const real = await realOf(dir);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    const sketches = await allowed(sketchesIn(dir), dir, [], notices);
    if (!sketches.length) continue;
    const name = basename(resolve(dir));
    let id = name;
    for (let n = 2; ids.has(id); n++) id = `${name}-${n}`;
    ids.add(id);
    folders.push({ id, dir, flat: real === flatDir, sketches });
  }
  return folders;
}

const record = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const words = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const size = (v, otherwise) => (Number.isFinite(v) && v > 0 ? v : otherwise);
const place = (v) => (Number.isFinite(v) ? v : 0);

/** canvas.json of a folder. None, or one that can’t be read, gives nothing; the latter is said in `notices`. */
async function readCanvas({ id, dir }, notices) {
  try {
    const inside = await within(dir, join(dir, 'canvas.json'));
    return inside ? record(JSON.parse(await readFile(inside.file, 'utf8'))) : {};
  } catch (e) {
    if (!(e instanceof SyntaxError) && e.code !== 'EISDIR') unlessDenied(e);
    notices.push(`canvas.json of the design ${id} can’t be read: ${e.message}`);
    return {};
  }
}

/** The sketches with titles, sizes and places from canvas.json, in the order of their places. `key` is what follows the project in the address. */
function screensOf({ id, flat, sketches }, canvas) {
  const boards = record(canvas.boards);
  return sketches
    .map((file) => {
      const b = record(Object.hasOwn(boards, file) ? boards[file] : null);
      return { key: flat ? file : `${id}/${file}`, file, title: words(b.title) ?? file.replace(/(\.dc)?\.html$/, ''), w: size(b.w, 1440), h: size(b.h, 900), x: place(b.x), y: place(b.y) };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x || a.file.localeCompare(b.file));
}

/** The names a proposal usually has; with several text files one of these is it, otherwise the first by name. */
const PROPOSAL = /^(proposal|voorstel)\./i;

/**
 * The text file of a design, or null. It is asked for apart from the sketches, so one that can't be read never hides the design.
 */
async function proposalIn(dir, notices) {
  const found = await allowed(sketchesIn(dir, /\.(md|txt)$/i), dir, [], notices);
  return found.sort((a, b) => PROPOSAL.test(b) - PROPOSAL.test(a) || a.localeCompare(b))[0] ?? null;
}

/** When one of these files of the design was changed last, or null. A file whose time can't be read is passed over. */
async function changedAt({ dir, sketches }) {
  const times = await Promise.all(sketches.map((file) => stat(join(dir, file)).then((s) => s.mtimeMs, (e) => (GONE.has(e.code) || unlessDenied(e), 0))));
  const last = Math.max(0, ...times);
  return last ? new Date(last).toISOString() : null;
}

/**
 * Says which designs a designer works on: a session of the team that is not archived is called "Design: <the brief, the design or the ticket>".
 */
export function withDesigner(designs, briefs, sessions) {
  const at = sessions.filter((s) => !s.isArchived && roleOf(s).job === 'design');
  return designs.map((d) => {
    const names = [d.id, d.title, briefs.find((b) => b.slug === d.brief?.toLowerCase())?.name].filter(Boolean).map((n) => n.toLowerCase());
    return { ...d, designer: at.some((s) => names.some((n) => isFor(s, 'design', n)) || keysInTitle(roleOf(s).about.name).has(d.id.toUpperCase())) };
  });
}

/**
 * The designs of a project: `{ designs: [{ id, title, brief, replaces, screens, proposal, proposalChangedAt, changedAt }], notices }`. The folder in config.json
 * comes first, then the others by name. `briefs` are the project's briefs: a folder with the name of one belongs to it,
 * unless its canvas.json names another.
 */
export async function readDesigns(places, briefs = []) {
  const notices = [];
  const folders = (await designFolders(places, notices)).sort((a, b) => b.flat - a.flat || a.id.localeCompare(b.id));
  const designs = await Promise.all(
    folders.map(async (folder) => {
      const canvas = await readCanvas(folder, notices);
      const about = record(canvas.design);
      const name = basename(resolve(folder.dir));
      const proposal = await proposalIn(folder.dir, notices);
      return {
        id: folder.id,
        title: words(about.title) ?? name,
        brief: words(about.brief) ?? briefs.find((b) => b.slug === name.toLowerCase())?.slug ?? null,
        replaces: words(about.replaces),
        screens: screensOf(folder, canvas),
        proposal,
        proposalChangedAt: proposal && (await changedAt({ dir: folder.dir, sketches: [proposal] })),
        changedAt: await changedAt(folder),
      };
    }),
  );
  // One folder can be met twice on the way, so each thing is said once.
  return { designs, notices: [...new Set(notices)] };
}

/**
 * The file a sketch's address asks for, as `{ root, path }` with every link resolved, or null. `path` is what follows the
 * project in the address: `<design>/<file>`, or a path in the folder of config.json, as it was before designs had folders
 * of their own. Nothing with `..`, and nothing outside the folder of the design.
 */
export async function designFile(places, path) {
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || !addressable(p))) return null;
  const own = parts.length > 1 && (await designFolders(places)).find((f) => f.id === parts[0]);
  const dir = own ? own.dir : places.configured;
  if (!dir) return null;
  // A file the board may not read is not served; the tab's notice names its folder.
  const inside = await within(dir, join(dir, ...(own ? parts.slice(1) : parts))).catch((e) => (unlessDenied(e), null));
  return inside && { root: inside.base, path: inside.file.slice(inside.base.length + (inside.base.endsWith(sep) ? 0 : 1)) };
}
