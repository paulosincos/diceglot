/** `scripts/pages-check.mjs`: a deploy that GitHub Pages calls a success has to be on the site (D116). */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error The script is JavaScript without types.
import { check } from '../scripts/pages-check.mjs';

/** Runs the check on a site that gives these answers, in order, and the last one from there on. */
async function run(answers: (string | number | Error)[], site = 'https://a.test/b/'): Promise<{ asked: string[]; waited: number; error?: string }> {
  const asked: string[] = [];
  let waited = 0;
  const tools = {
    fetch: (url: URL) => {
      const answer = answers[Math.min(asked.push(url.href), answers.length) - 1];
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve(typeof answer === 'number' ? new Response('', { status: answer }) : new Response(answer));
    },
    wait: (ms: number) => { waited += ms; return Promise.resolve(); },
  };
  try {
    await (check as (site: string, build: string, tools: unknown) => Promise<void>)(site, '12-1', tools);
    return { asked, waited };
  } catch (error) {
    return { asked, waited, error: String(error) };
  }
}

test('the check waits until the site has the build, and asks for a new address each time', async () => {
  const { asked, error } = await run(['11-1', 404, new Error('the network'), '12-1\n']);
  assert.equal(error, undefined);
  assert.deepEqual(asked, [1, 2, 3, 4].map((n) => `https://a.test/b/build.txt?x=12-1-${n}`));
  assert.deepEqual((await run(['12-1'], 'https://a.test/b')).asked, ['https://a.test/b/build.txt?x=12-1-1'], 'an address with no / at the end');
});

test('a site that stays on another build is an error that says what to do', async () => {
  const { asked, waited, error } = await run(['11-1']);
  assert.match(error ?? '', /not the one of this build, 12-1, after 5 minutes\. It has: 11-1\. Run the workflow Pages by hand, on main\./);
  assert.deepEqual([asked.length, waited], [30, 290_000]);
  assert.match((await run([404])).error ?? '', /It has: an answer 404\./);
});

test('without the address and the build, the check says how to use it', () => {
  const { status, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/pages-check.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.deepEqual([status, stderr.trim()], [2, 'Use: node scripts/pages-check.mjs <address of the site> <build>']);
});

test('the site of a release is built from main, after npm has it, and every deploy is checked', () => {
  const read = (file: string): string => readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8').replace(/^\s*#.*\n/gm, '');
  const workflow = read('pages.yml');
  // GitHub Pages ignores a deploy of the event `release` when the merge of the version had one.
  assert.match(workflow, /^on:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_run:\n {4}workflows: \[Publish\]\n {4}types: \[completed\]\n {2}workflow_dispatch:\n/m);
  assert.match(read('publish.yml'), /^name: Publish$/m);
  assert.match(workflow, /^ {2}build:\n {4}if: github\.event_name != 'workflow_run' \|\| github\.event\.workflow_run\.conclusion == 'success'$/m);
  // The name that the build writes is the one that the check looks for.
  assert.match(workflow, /BUILD: \$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(workflow, /echo "\$BUILD" > site\/build\.txt\n\s+echo "build=\$BUILD" >> "\$GITHUB_OUTPUT"/);
  assert.match(workflow, /run: node scripts\/pages-check\.mjs "\$SITE" "\$BUILD"\n\s+env:\n\s+SITE: .*page_url.*\n\s+BUILD: \$\{\{ needs\.build\.outputs\.build \}\}/);
});
