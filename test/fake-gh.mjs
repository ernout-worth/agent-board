// A stand-in for the GitHub CLI, for tests: invented answers, and a log of every call it got. Nothing goes to GitHub.
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Makes a folder with a `gh` in it. Put `bin` first on PATH. `isPrivate` is what the repository "says", `map` the error on the question for docs/map.md (a 404: there is none). `security` is the text of docs/security.md and `baselines` that of docs/security-baselines.md, each `{ error }` for a question that fails; without it there is none. `calls()` gives the arguments of every call. */
export async function fakeGh({ isPrivate, map = 'HTTP 404', issues = [], prs = [], head = '', security = null, baselines = null }) {
  const answerWith = (text) => {
    const failed = text === null ? 'HTTP 404' : text.error;
    return failed ? `console.error(${JSON.stringify(`gh: invented (${failed})`)}); process.exit(1);` : `console.log(${JSON.stringify(Buffer.from(text).toString('base64'))});`;
  };
  const bin = await mkdtemp(join(tmpdir(), 'fake-gh-'));
  const log = join(bin, 'calls.log');
  const page = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const answer = JSON.stringify({ data: { repository: { isPrivate, issues: { ...page, nodes: issues }, pullRequests: { ...page, nodes: prs } } } });
  await writeFile(join(bin, 'gh'), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');\nconst a = process.argv.slice(2);\nif (a[0] === 'issue' && a[1] === 'create') console.log('https://example.test/o/r/issues/7');\nelse if (a[0] === 'label') console.log('ok');\nelse if (a[1]?.endsWith('/contents/docs/map.md')) { console.error(${JSON.stringify(`gh: invented (${map})`)}); process.exit(1); }\nelse if (a[1]?.endsWith('/commits/HEAD')) ${head ? `console.log(${JSON.stringify(head)})` : 'process.exit(1)'};\nelse if (a[1]?.endsWith('/contents/docs/security.md')) { ${answerWith(security)} }\nelse if (a[1]?.endsWith('/contents/docs/security-baselines.md')) { ${answerWith(baselines)} }\nelse if (a[0] === 'api') console.log(${JSON.stringify(answer)});\nelse process.exit(1);\n`);
  await chmod(join(bin, 'gh'), 0o755);
  return {
    bin,
    path: `${bin}:${process.env.PATH}`,
    calls: async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)),
  };
}
