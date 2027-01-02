// The board asking releases (AB-314), as the server does it: the look of each minute, the click on "Release now", the
// click on the switch and what the card gets. What it reads comes in from outside. Nothing here merges or rolls out.
//
// A `base` is what is known of a project: { releases, reports, prs, main, unread } as a reading holds them, `main` with
// its last merge. `ports`: `last(project)` gives the last reading as a base without asking GitHub, or null;
// `fresh(project, base)` reads once more just before an ask; `compare(project, from, to)` gives { status, shas, total }
// or null; `cards(project)` those of the board; `asked(project, name, ask)` hears of a new ask; `notes(project)`, when
// there is one, gives what the lead said, as `readReleaseNotes` does; `state(project, state)` keeps what `watch` and
// `status` read.
import { askRelease, clickSwitch, tendRelease, withNote } from './release-asks.mjs';
import { releaseEvents, warnStands } from './release-notes.mjs';
import { checksOf, dueMoment, dueWant, holdOf, newsOf, sinceCommit, standingOf } from './release-round.mjs';
import { reportingEnvironments, ticketsAlong } from './release-reports.mjs';
import { askedEnvironments, releasesOf } from './releases.mjs';
import { environmentsRead, nextMoment } from './release-switches.mjs';
import { Refused } from './requests.mjs';

const NOT_ASKED = {
  paused: 'The project is on pause, so nothing was asked.',
  off: 'Release by itself is off, so nothing was asked.',
  busy: 'One release at a time: nothing new was asked.',
  nothing: 'There is nothing new since the last release, so nothing was asked.',
  fails: 'The tests of the main branch fail, so nothing was asked.',
  running: 'The tests of the main branch are not done yet, so nothing was asked.',
};
/** How long the daily moment waits after the ask could not be written down, so GitHub is not asked every minute. */
export const AGAIN_AFTER = 10 * 60_000;
/** How often GitHub is asked about an ask the lead took and that has not begun: a release can begin hours later. */
const TAKEN_EVERY = 10 * 60_000;
const NOT_KNOWN = 'GitHub could not say enough, so nothing was asked. Try again in a moment.';

const environmentOf = (base, name) => base?.releases?.environments.find((e) => e.name === name);
const sameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

/** What `askRelease` reads of one environment, from a base. Without news, commit and tickets: those take a compare. */
export function factsOf(base, name, now) {
  const env = environmentOf(base, name);
  if (!env) return { environments: null, reports: false, unread: true };
  const reports = reportingEnvironments([env]).length > 0;
  // A failed question leaves no rows and no reports: that is not "nothing there".
  const unread = Boolean(base.unread || base.releases.error || (reports && base.reports?.error));
  return {
    environments: unread ? null : environmentsRead(base.releases),
    reports,
    takes: env.takes,
    deployments: reports && base.reports?.readAt ? base.reports.environments?.[name] : undefined,
    readAt: base.reports?.readAt ?? undefined,
    rows: unread ? undefined : env.rows,
    top: unread ? undefined : env.top,
    checks: checksOf(base.main, now),
    unread,
  };
}

/**
 * The base after the one question before an ask: `got` is what `readBeforeAsk` gave. With another document than the one
 * the question went by, who may and which paths is not known: then it holds until the board has read the new one.
 */
export function freshBase(repo, base, got, now) {
  const releases = releasesOf({ doc: base.releases.doc, repo, history: got.history });
  const prs = [...base.prs];
  // A pull request the lists don't have yet is still known from its commit.
  // One the list still has as open is merged since: what only the list knows of it stays.
  for (const pr of got.prs) {
    const i = prs.findIndex((p) => p.number === pr.number);
    if (i < 0) prs.push({ ...pr, state: 'MERGED' });
    else if (prs[i].state !== 'MERGED') prs[i] = { ...prs[i], ...pr, state: 'MERGED' };
  }
  const unread = got.doc?.text !== base.releases.doc.text;
  return { releases, reports: { ...base.reports, environments: got.deployments, readAt: now, error: null }, prs, main: got.main, unread };
}

/** What is asked for in the one question: the paths of the document, and the environments that report. */
export const questionOf = (base) => ({ paths: askedEnvironments(base.releases.doc.text), reporting: reportingEnvironments(base.releases.environments) });

export function createAsking({ switches, pauses, asks, ports, now = Date.now }) {
  const unwritten = new Map(); // project and environment -> { until: when the daily moment is tried again, words for the card }
  const notesOf = async (project) => (await ports.notes?.(project)) ?? { environments: {}, notice: null };
  const noteOn = (notes, name) => (Object.hasOwn(notes.environments, name) ? notes.environments[name] : {});

  /** The facts with what is new: since the last release, by one compare. */
  async function complete(project, base, name) {
    const facts = factsOf(base, name, now());
    const prs = base?.prs ?? [];
    const since = sinceCommit({ ...facts, prs, now: now() });
    const head = base?.releases?.head ?? null;
    let compare = null;
    if (since && head) compare = sameCommit(since, head) ? { status: 'identical', shas: [], total: 0 } : await ports.compare(project, since, head);
    const rows = base?.releases?.environments.flatMap((e) => e.rows) ?? [];
    const news = head ? newsOf({ since, compare, rows, prs }) : null;
    return { ...facts, news, commit: head, compare, since };
  }

  async function ticketsOf(project, base, name, compare, since) {
    if (!since || !compare) return null;
    const along = ticketsAlong(environmentOf(base, name), compare, { cards: await ports.cards(project), epics: [], prs: base.prs });
    return along.back ? [] : [...along.withLines, ...along.withoutLines].flatMap((g) => g.tickets).map(({ number, id, key, name: title }) => ({ number, id, key, name: title }));
  }

  const lookedFor = new Map(); // project and environment -> when a taken ask that has not begun was last looked up
  const said = new Map(); // project id -> what was last kept for `watch` and `status`

  /** Reads once more and asks. A reading that fails holds: what was known before settles nothing. */
  async function ask(project, base, name, by, want) {
    let read = base;
    try {
      read = await ports.fresh(project, base);
    } catch (e) {
      console.error(`The board could not read ${project.id} before asking a release:`, e.message);
      read = { ...base, unread: true };
    }
    const { compare, since, ...facts } = await complete(project, read, name);
    const tickets = facts.unread ? null : await ticketsOf(project, read, name, compare, since);
    const { note } = noteOn(await notesOf(project), name);
    let done;
    try {
      done = await askRelease({ pauses, switches, asks, id: project.id, environment: name, by, facts: { ...facts, tickets, note, want }, now: now() });
    } catch (e) {
      if (!e.code) throw e;
      console.error(`The board could not write down that a release of ${project.id} is asked:`, e.message);
      const words = `The board could not write it down (${e.code}), so nothing was asked.`;
      // A click hears it itself; on the card it would stand a second time.
      unwritten.set(`${project.id}/${name}`, { until: now() + AGAIN_AFTER, words: by === 'daily' ? words : undefined });
      return { held: 'unwritten', notice: words };
    }
    unwritten.delete(`${project.id}/${name}`);
    if (done.asked) ports.asked?.(project, name, done.asked);
    return done;
  }

  async function look(project) {
    const view = await switches.look(project.id);
    const kept = await asks.look(project.id);
    if (kept.notice) return;
    const notes = await notesOf(project);
    const names = new Set([
      ...Object.entries(view.environments).filter(([, e]) => e.on).map(([name]) => name),
      ...Object.entries(kept.environments).filter(([, e]) => e.ask && !e.ask.withdrawn).map(([name]) => name),
      // The lead’s own moment, also where the switch went off since: the lead hears that it was not taken.
      ...Object.keys(notes.environments).filter((name) => notes.environments[name].want && (Object.hasOwn(view.environments, name) || Object.hasOwn(kept.environments, name))),
    ]);
    if (!names.size) return;
    let base = await ports.last(project);
    if (!base?.releases?.doc?.text) return;
    for (const name of names) {
      if (!environmentOf(base, name)) continue;
      const pause = await pauses.look(project.id);
      const sw = view.environments[name] ?? { on: false };
      const one = (await asks.look(project.id)).environments[name];
      const waits = now() < (unwritten.get(`${project.id}/${name}`)?.until ?? 0);
      const due = sw.on && !pause.paused ? dueMoment({ at: sw.at, changedAt: sw.changedAt, pause, kept: one?.moment, now: now() }) : null;
      if (due) {
        if (!waits) await ask(project, base, name, 'daily');
        continue;
      }
      const { want, taken } = noteOn(notes, name);
      const wanted = dueWant({ want, kept: one?.wanted, sw, pause, now: now() });
      if (wanted) {
        if (sw.on) {
          if (!waits) await ask(project, base, name, 'lead', want);
        } else await asks.change(project.id, name, (mine) => ({ one: { ...mine, wanted: { moment: wanted.moment, result: 'held', why: 'off' } } }));
        continue;
      }
      let facts = factsOf(base, name, now());
      const { progress, going } = standingOf({ ...facts, ask: one?.ask, now: now() });
      const late = progress.stage === 'not-begun' && taken === one.ask.n && now() - (lookedFor.get(`${project.id}/${name}`) ?? 0) >= TAKEN_EVERY;
      if (!pause.paused && (progress.stage === 'asked' || going || late)) {
        if (late) lookedFor.set(`${project.id}/${name}`, now());
        // One question a minute while a release is on its way.
        try {
          base = await ports.fresh(project, base);
          facts = factsOf(base, name, now());
        } catch {
          // The next look tries again.
        }
      }
      await tendRelease({ asks, id: project.id, environment: name, sw, pause, facts, now: now() });
    }
  }

  /** What `watch` and `status` read, kept when it changed. */
  async function tell(project) {
    if (!ports.state) return;
    const view = await switches.look(project.id);
    const kept = await asks.look(project.id);
    const base = await ports.last(project);
    // Before anything is read there is nothing to say. A file of asks that can’t be read wakes nobody.
    if (!kept.notice && !base?.releases?.doc?.text) return;
    const notes = await notesOf(project);
    const names = new Set([...Object.entries(view.environments).filter(([, e]) => e.on).map(([name]) => name), ...Object.keys(kept.environments)]);
    const known = kept.notice ? [] : [...names].filter((name) => environmentOf(base, name)).map((name) => {
      const record = kept.environments[name];
      return { name, sw: view.environments[name] ?? { on: false }, ask: withNote(record?.ask, noteOn(notes, name).note), wanted: record?.wanted, facts: factsOf(base, name, now()) };
    });
    const state = {
      environments: known.map(({ name, sw, ask, facts }) => {
        const { open, going, stands } = standingOf({ ...facts, ask, now: now() });
        return { name, on: sw.on, ...(ask && { n: ask.n }), open, going: Boolean(going), stands };
      }),
      events: releaseEvents({ environments: known, notes: notes.environments, paused: (await pauses.look(project.id)).paused, now: now() }),
    };
    const text = JSON.stringify(state);
    if (said.get(project.id) === text || (!said.has(project.id) && !state.environments.length)) return;
    try {
      await ports.state(project, state);
      said.set(project.id, text);
    } catch (e) {
      if (!e.code) throw e;
      console.error(`The board could not keep what it says of the releases of ${project.id}:`, e.message);
    }
  }

  return {
    /** The look of each minute. It asks GitHub only when a moment is due or a release is on its way. */
    async round(project) {
      await look(project);
      await tell(project);
    },

    /** One click on "Release now": read again, and decided again. Gives the sentence for the page. */
    async releaseNow(project, body) {
      const { environment: name } = Object(body);
      const base = await ports.last(project);
      if (typeof name !== 'string' || !environmentOf(base, name) || !base.releases.doc?.text) throw new Refused('The board has not read this environment yet, so nothing was asked.');
      const done = await ask(project, base, name, 'you');
      if (done.asked) return `A release of ${name} is asked. The lead picks it up.`;
      throw new Refused(done.notice ?? NOT_ASKED[done.held] ?? NOT_KNOWN);
    },

    /** One click on "Release by itself", with what it means for an open ask. */
    async click(project, body) {
      const base = await ports.last(project);
      const { environment: name } = Object(body);
      const facts = typeof name === 'string' && environmentOf(base, name) ? factsOf(base, name, now()) : {};
      return clickSwitch({ switches, asks, id: project.id, request: body, environments: base && !base.unread ? environmentsRead(base.releases) : null, pause: await pauses.look(project.id), facts, now: now() });
    },

    /**
     * What `may-release` and a project’s own script ask (AB-315). It only reads. On pause the switch counts as off. An
     * ask the board can’t prove has `unproven`; with a file of asks that can’t be read there is none.
     */
    async answer(project, name) {
      const pause = await pauses.look(project.id);
      const view = await switches.look(project.id);
      const kept = await asks.look(project.id);
      const sw = Object.hasOwn(view.environments, name) ? view.environments[name] : null;
      const on = Boolean(!pause.paused && sw?.on);
      return { environment: name, on, since: on ? sw.since : null, ask: (Object.hasOwn(kept.environments, name) && kept.environments[name].ask) || null };
    },

    /**
     * The releases for the page, as `withSwitches` gave them: an environment with an ask or a switch that is on gets
     * `ask` for the block of its release, and with a switch on `byNow` for the words and the button under it.
     */
    async onPage(project, releases, base) {
      if (!releases?.environments.length) return releases;
      const kept = await asks.look(project.id);
      const pause = await pauses.look(project.id);
      const notes = await notesOf(project);
      const environments = [];
      for (const env of releases.environments) {
        const on = Boolean(env.auto?.on);
        const one = kept.environments[env.name];
        if (!on && !one?.ask) {
          environments.push(env);
          continue;
        }
        const { news, compare, since, ...facts } = await complete(project, base, env.name);
        const { note, warn } = noteOn(notes, env.name);
        const record = withNote(one?.ask, note);
        const standing = standingOf({ ...facts, ask: record, now: now() });
        const hold = facts.unread && !pause.paused ? 'news-unknown' : holdOf({ on, paused: pause.paused, standing, news, checks: facts.checks }, 'you');
        const failed = unwritten.get(`${project.id}/${env.name}`);
        environments.push({
          ...env,
          // Before anything is read nobody knows how far an ask is, nor whether the project reports.
          ...(base && { ask: { record, progress: standing.progress, reports: facts.reports } }),
          ...(on && {
            byNow: {
              hold,
              at: env.auto.at,
              next: pause.paused ? null : nextMoment(env.auto.at, new Date(now())).toISOString(),
              reports: facts.reports,
              checks: facts.checks,
              checksUrl: project.repo && releases.branch ? `https://github.com/${project.repo}/commits/${releases.branch}` : null,
              moment: one?.moment,
              stands: standing.stands,
              again: standing.again,
              noted: standing.noted,
              warn: warnStands(warn, { ...facts, now: now() }) ? warn.text : undefined,
              // The lead’s file holds nothing back, so this says so beside a button that works.
              unreadNotes: notes.notice ?? undefined,
              waits: env.auto.waits,
              notice: kept.notice,
              // Until the next try. The button stays: a click tries again.
              unwritten: now() < failed?.until ? failed.words : undefined,
            },
          }),
        });
      }
      return { ...releases, environments };
    },
  };
}
