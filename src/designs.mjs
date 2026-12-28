// The designs of a project. One folder with sketches is one design. Everything here is read from this computer.
//
// `places` says where to look: `own` is data/<project>/designs/, where every folder is a design; `configured` is the folder
// in config.json, or null, where the sketches directly in it are one design and every folder under it is one too.
// A sketch is untrusted text, and so is its folder: links to folders are not followed, and no file is served from outside
// the folder of its design.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';

/** What a path that is not there looks like. Every other error is a real one. */
const GONE = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'ELOOP']);
const unlessGone = (value) => (e) => {
  if (GONE.has(e.code)) return value;
  throw e;
};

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

/** The sketches directly in `dir`. A link counts only when the file it points at lies in `dir` too. */
async function sketchesIn(dir) {
  const found = await Promise.all(
    (await entries(dir))
      .filter((e) => e.name.endsWith('.html') && addressable(e.name))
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
async function designFolders({ own, configured }) {
  const listed = [...(await foldersIn(own)), ...(configured ? [configured, ...(await foldersIn(configured))] : [])];
  const flatDir = configured && (await realpath(configured).catch(unlessGone(null)));
  const seen = new Set();
  const ids = new Set();
  const folders = [];
  for (const dir of listed) {
    const real = await realpath(dir).catch(unlessGone(null));
    if (!real || seen.has(real)) continue;
    seen.add(real);
    const sketches = await sketchesIn(dir);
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

/** canvas.json of a folder. None, or a broken one, gives nothing; a broken one is said in `notices`. */
async function readCanvas({ id, dir }, notices) {
  const inside = await within(dir, join(dir, 'canvas.json'));
  if (!inside) return {};
  try {
    return record(JSON.parse(await readFile(inside.file, 'utf8')));
  } catch (e) {
    if (!(e instanceof SyntaxError) && e.code !== 'EISDIR') throw e;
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

/**
 * The designs of a project: `{ designs: [{ id, title, brief, replaces, screens }], notices }`. The folder in config.json
 * comes first, then the others by name. `briefs` are the project's briefs: a folder with the name of one belongs to it,
 * unless its canvas.json names another.
 */
export async function readDesigns(places, briefs = []) {
  const notices = [];
  const folders = (await designFolders(places)).sort((a, b) => b.flat - a.flat || a.id.localeCompare(b.id));
  const designs = await Promise.all(
    folders.map(async (folder) => {
      const canvas = await readCanvas(folder, notices);
      const about = record(canvas.design);
      const name = basename(resolve(folder.dir));
      return {
        id: folder.id,
        title: words(about.title) ?? name,
        brief: words(about.brief) ?? briefs.find((b) => b.slug === name.toLowerCase())?.slug ?? null,
        replaces: words(about.replaces),
        screens: screensOf(folder, canvas),
      };
    }),
  );
  return { designs, notices };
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
  const inside = await within(dir, join(dir, ...(own ? parts.slice(1) : parts)));
  return inside && { root: inside.base, path: inside.file.slice(inside.base.length + (inside.base.endsWith(sep) ? 0 : 1)) };
}
