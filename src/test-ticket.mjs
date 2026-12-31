// From a point of a test to a ticket (AB-72): what the lead gets to write, and the one command that puts it on GitHub.
// Nothing else writes such an issue, and it goes through `checkTicketText` first.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { keyOf } from './board.mjs';
import { checkTicketText } from './post-check.mjs';
import { saveJson } from './store.mjs';
import { isGitHubTrouble } from './team.mjs';
import { readTestPoints } from './test-points.mjs';
import { readTests, testsOfPage } from './test-reports.mjs';

export const KEYS_UNKNOWN = 'The command can’t check the keys of another project now, so nothing is posted. Try again.';
const NOT_ASKED = 'No point with that number waits for a ticket. Take the number from `watch` or `status`.';

const dirOf = (root, id) => join(root, 'data', id, 'test-points');

/** The points the lead writes a ticket of, as { waiting: [{ n, record }], problems }. */
export async function waitingTestTickets(root, id) {
  const { files, problems } = await readTestPoints(dirOf(root, id));
  return { waiting: files.filter((f) => f.record.status === 'asked').sort((a, b) => a.n - b.n), problems };
}

const command = (project, n) => `node team.mjs post-test-ticket ${project.id} ${n} <ticketfile>`;

/** What the lead does with one such point. `finding` is the point in its report, or nothing when the report can't be read. */
export function testTicketInstructions({ project, n, record, finding, boardDir }) {
  return {
    kind: 'test-ticket',
    project: project.id,
    n,
    point: { kind: record.kind, title: record.title, plain: finding?.plain ?? null, steps: finding?.steps ?? [], expected: finding?.expected ?? null, actual: finding?.seen ?? null, source: finding?.source ?? null, width: finding?.width ?? null },
    report: `${boardDir}/data/${project.id}/tests/${record.report}.json`,
    message: `The user clicked "Make ticket" on a point from a test: "${record.title}". Write one ticket for it from team/templates/ticket.md, with its steps under "## Click through" and "# <KEY> · <name>" as the first line, with the next free key. No screenshot, no path on this computer, no name of a person or of another project. Save it outside every repository and post it with the command of \`after\`.`,
    after: command(project, n),
  };
}

/** The requests for `watch`, each with its point out of the report. `lines` gets what can't be read. */
export async function testTicketRequests(root, project, lines, boardDir) {
  const { waiting, problems } = await waitingTestTickets(root, project.id);
  lines.push(...problems);
  if (!waiting.length) return [];
  const reports = testsOfPage({ project, tests: await readTests(join(root, 'data', project.id, 'tests')) }).reports;
  return waiting.map(({ n, record }) => {
    const finding = reports.find((r) => r.n === record.report)?.findings?.find((f) => f.title?.trim() === record.title);
    return testTicketInstructions({ project, n, record, finding, boardDir });
  });
}

/** One line per such point for `status`. */
export const testTicketRows = async (root, project) => (await waitingTestTickets(root, project.id)).waiting.map(({ n, record }) => `"${record.title}": ${command(project, n)}`);

/**
 * The projects, each with `keys`: the prefixes of the keys its issues have. From the reading the board keeps on this
 * computer (`last`); only for a project without one, GitHub is asked once (`read`). Throws when that fails.
 */
export async function withKeys(projects, { last, read }) {
  if (!Array.isArray(projects)) return projects;
  return Promise.all(projects.map(async (p) => {
    if (!p?.repo) return p;
    let issues = (await last(p))?.data?.issues;
    if (!issues) {
      try {
        ({ issues } = await read(p.repo, p.account));
      } catch (e) {
        if (!isGitHubTrouble(e)) throw e;
        throw new Error(KEYS_UNKNOWN);
      }
    }
    return { ...p, keys: [...new Set(issues.map((i) => keyOf(i)?.split('-')[0]).filter(Boolean))] };
  }));
}

/**
 * `post-test-ticket`: the text of `file` as one issue for point `n`, or an Error with one line for each reason why not.
 * `post(project, { projects, text, kind })` makes the issue. Gives { number, title, url }.
 */
export async function postTestTicket({ root, project, projects, n, file, last, read, post }) {
  const dir = dirOf(root, project.id);
  const record = (await readTestPoints(dir)).files.find((f) => String(f.n) === String(n))?.record;
  const reasons = record?.status === 'asked' ? [] : [NOT_ASKED];
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    throw new Error([...reasons, `The ticket file can’t be read (${e.code ?? e.message}).`].join('\n'));
  }
  const keyed = await withKeys(projects, { last, read });
  const own = Array.isArray(keyed) ? keyed.find((p) => p?.id === project.id) : project;
  reasons.push(...checkTicketText(text, own, keyed).refused);
  if (reasons.length) throw new Error(reasons.join('\n'));
  const made = await post(own, { projects: keyed, text, kind: record.kind });
  const posted = { ...record, status: 'posted', issue: made.number, url: made.url, postedAt: new Date().toISOString() };
  try {
    await saveJson(join(dir, `${Number(n)}.json`), posted);
  } catch (e) {
    throw new Error(`The issue is made: ${made.url}. Don’t post it again. The point could not be marked (${e.code ?? e.message}).`);
  }
  return made;
}
