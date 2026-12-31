// Writes down what the board sees, in data/<project>/numbers/, and keeps one clock that reads the projects when no page is
// open. After a round the tokens of the sessions are counted (src/tokens.mjs). Only the server makes a recorder, so the demo
// and team.mjs write nothing. It only reads GitHub.
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readFixes } from './fixes.mjs';
import { saveJson } from './store.mjs';
import { dirOf } from './project.mjs';
import { createTokenCounter } from './tokens.mjs';
import { closeTimes, updateTimes } from './ticket-times.mjs';

/** Every project is read once in this time, by a page or else by the clock. */
export const EVERY = 10 * 60_000;
/** A look within this time of the last one belongs to the same stretch of looking. */
const STRETCH = 30 * 60_000;

/** The JSON of a file, undefined when there is none, null when it is there and is not what `ok` expects. */
async function readOwn(file, ok) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? undefined : null;
  }
  try {
    const value = JSON.parse(text);
    return ok(value) ? value : null;
  } catch {
    return null;
  }
}
const isTicketFile = (v) => Array.isArray(v?.turns) && Array.isArray(v.conflicts) && v.turns.every((l) => l?.at && l.column);
const isLooked = (v) => Number.isFinite(Date.parse(v?.began)) && Array.isArray(v.stretches);

/**
 * What was written down of these cards of project `id`, for the page (AB-130): { turns: { <card id>: lines }, began }. A card
 * without a file, or with one that can't be read, has none; `began` is since when the board keeps times, or null. For the
 * conflicts (AB-128) also `conflicts` per card id, `unread` (the card ids whose file can't be read) and `looked`: since when
 * and in which stretches the board looked, undefined when it never did and null when that can't be read.
 */
export async function readTurns(root, id, cardIds) {
  const dir = join(root, 'data', id, 'numbers');
  const [looked, ...files] = await Promise.all([readOwn(join(dir, 'looked.json'), isLooked), ...cardIds.map((card) => readOwn(join(dir, 'tickets', `${card}.json`), isTicketFile))]);
  const read = (key) => Object.fromEntries(cardIds.flatMap((card, i) => (files[i] ? [[card, files[i][key]]] : [])));
  return { turns: read('turns'), began: looked?.began ?? null, conflicts: read('conflicts'), unread: cardIds.filter((_, i) => files[i] === null), looked };
}

/**
 * `root` is the board's folder. `projects()` gives the projects now, and `read(project)` reads one as for an open page,
 * which ends in `look`. `tokens` counts the tokens of the sessions. `now`, `every`, `setTimer` and `clearTimer` are there for the tests.
 */
export function createRecorder({ root, projects, read, every = EVERY, now = Date.now, setTimer = setInterval, clearTimer = clearInterval, log = console.error, tokens = createTokenCounter({ root, now, log }) }) {
  const lastLook = new Map(); // project id -> when it was last written down
  const lastTry = new Map(); // project id -> when the clock last tried
  const newest = new Map(); // project id -> when the newest reading that was written down started
  const queue = new Map(); // project id -> the look that is running
  const said = new Map(); // project id -> the notices of the last reading that was written down
  let timer = null;
  let running = false;
  let counting = null; // the count that is going on
  let counted = -Infinity; // when the last one began

  async function write(project, { cards, issues = [], prs = [] }) {
    const at = now();
    const dir = join(root, 'data', project.id, 'numbers');
    const tickets = join(dir, 'tickets');
    await mkdir(tickets, { recursive: true });
    const notices = [];
    const broken = (path) => notices.push(`The times in data/${project.id}/numbers/${path} can’t be read. The board adds nothing to that file and leaves it as it is.`);
    const looked = await readOwn(join(dir, 'looked.json'), isLooked);
    if (looked === null) broken('looked.json');
    const began = looked ? Date.parse(looked.began) : at;
    const known = new Set((await readdir(tickets)).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)));
    const byNumber = new Map(issues.map((i) => [i.number, i]));
    const fixes = await readFixes(root, project.id);

    const save = async (id, change) => {
      const path = join(tickets, `${id}.json`);
      const file = known.has(id) ? await readOwn(path, isTicketFile) : undefined;
      if (file === null) return broken(`tickets/${id}.json`);
      const next = change(file ?? null);
      if (next) await saveJson(path, next);
    };

    for (const card of cards) {
      if (card.id.startsWith('brief-')) continue;
      let reportAt = null;
      if (card.pr) {
        const writtenAt = (name) => stat(join(root, 'data', project.id, 'reviews', name)).then((s) => Math.round(s.mtimeMs), (e) => {
          // No report yet. Anything else is shown.
          if (e.code === 'ENOENT') return null;
          throw e;
        });
        reportAt = await writtenAt(`${card.pr.number}.json`);
        // A report that is there but could not be read says nothing about the column, so nothing is written for this ticket.
        if (reportAt != null && !card.report) continue;
        // With a security review (D59b) the ticket reaches Your review with the later of the two reports.
        if (card.securityReview && reportAt != null) {
          const security = await writtenAt(`${card.pr.number}-security.json`);
          reportAt = security == null ? null : Math.max(reportAt, security);
        }
      }
      await save(card.id, (file) => updateTimes(file, card, { now: at, began, issue: byNumber.get(card.number), prs, reportAt, fix: card.pr ? fixes[card.pr.number] : null }));
    }

    // A pull request without an issue leaves the board when it is closed; its file still gets its end.
    const onBoard = new Set(cards.map((c) => c.id));
    for (const pr of prs.filter((p) => p.state !== 'OPEN' && known.has(`pr-${p.number}`) && !onBoard.has(`pr-${p.number}`))) {
      await save(`pr-${pr.number}`, (file) => file && closeTimes(file, pr, at));
    }

    if (looked !== null) {
      const stretches = looked?.stretches ?? [];
      const last = stretches.at(-1);
      const since = last ? at - Date.parse(last.until) : Infinity;
      // Within a minute there is nothing to add: an open page reads every few seconds.
      if (!(since >= 0 && since < 60_000)) {
        const time = new Date(at).toISOString();
        const next = since <= STRETCH ? [...stretches.slice(0, -1), { ...last, until: time }] : [...stretches, { from: time, until: time }];
        await saveJson(join(dir, 'looked.json'), { began: new Date(began).toISOString(), stretches: next });
      }
    }
    lastLook.set(project.id, at);
    return notices;
  }

  /**
   * Writes down one reading of GitHub that went well. `startedAt` is when it began: an older reading that ends later than a
   * newer one is left out. Gives the lines for the project's notices; it never throws.
   */
  function look(project, { startedAt = now(), ...data }) {
    const run = (queue.get(project.id) ?? Promise.resolve()).then(async () => {
      // A broken file is still broken for the page that asked with the older reading.
      if (startedAt < (newest.get(project.id) ?? 0)) return said.get(project.id) ?? [];
      newest.set(project.id, startedAt);
      try {
        const notices = await write(project, data);
        said.set(project.id, notices);
        return notices;
      } catch (e) {
        log(e);
        return [`The board could not write down the times of this project: ${e.message}`];
      }
    });
    queue.set(project.id, run);
    return run;
  }

  /** Counts tokens at most once in `every`. Nobody waits for it: the first time it can take a while. */
  function count(list) {
    if (counting || now() - counted < every) return;
    counted = now();
    counting = tokens.count(list.map((p) => ({ id: p.id, dir: dirOf(p, root) })))
      // Never its message: these files hold conversations.
      .catch((e) => log(`The tokens could not be counted (${e.code ?? e.name}).`))
      .finally(() => (counting = null));
  }

  /** Reads every project that nobody read in the last `every`. One round at a time, and one that fails does not stop the others. */
  async function round() {
    if (running) return;
    running = true;
    try {
      const list = await projects();
      for (const project of list) {
        if (!project.repo) continue;
        const seen = Math.max(lastLook.get(project.id) ?? -Infinity, lastTry.get(project.id) ?? -Infinity);
        if (now() - seen < every) continue;
        lastTry.set(project.id, now());
        try {
          await read(project);
        } catch (e) {
          log(`The clock could not read the project ${project.id}:`, e);
        }
      }
      count(list);
    } catch (e) {
      log(e);
    } finally {
      running = false;
    }
  }

  return {
    look,
    round,
    /** The count that is going on, or null. */
    counting: () => counting,
    // It looks more often than it reads, so a project is never much longer than `every` without a reading.
    start: () => (timer ??= setTimer(round, Math.ceil(every / 10))),
    stop: () => {
      if (timer != null) clearTimer(timer);
      timer = null;
      tokens.stop();
    },
  };
}
