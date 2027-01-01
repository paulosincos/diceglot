/** `scripts/pages-deploy.mjs`: each deploy of the site has a name of its own (D115). GitHub is a function of the test here. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
// @ts-expect-error The script is JavaScript without types.
import { deploy } from '../scripts/pages-deploy.mjs';

interface Asked { method: string; url: string; token: string; body?: Record<string, unknown> }
type Answer = { status?: number; body?: unknown } | Error;

const ENV = {
  ARTIFACT_ID: '77', GITHUB_TOKEN: 'the-token', GITHUB_API_URL: 'https://api.test', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '2',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.test/?x=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'the-request-token',
};
const PAGES = 'https://api.test/repos/a/b/pages/deployments';
const IDENTITY = { body: { value: 'the-identity' } };
const MADE = { body: { id: '123-2', page_url: 'https://a.test/b/' } };
const status = (name: string): Answer => ({ body: { status: name } });

/** Runs a deploy where GitHub gives these answers, in order. Time goes on only in the pauses. */
async function run(answers: Answer[], env: Record<string, string> = ENV): Promise<{ asked: Asked[]; log: string[]; result: unknown }> {
  const [asked, log, left]: [Asked[], string[], Answer[]] = [[], [], [...answers]];
  let clock = 0;
  const tools = {
    fetch: (url: string, { method, headers, body }: { method: string; headers: Record<string, string>; body?: string }) => {
      asked.push({ method, url, token: headers.authorization, ...(body !== undefined && { body: JSON.parse(body) as Record<string, unknown> }) });
      const answer = left.length > 1 ? left.shift()! : left[0];
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve(new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 }));
    },
    wait: (ms: number) => { clock += ms; return Promise.resolve(); },
    now: () => clock,
    log: (line: string) => log.push(line),
  };
  const result = await (deploy as (env: unknown, tools: unknown) => Promise<unknown>)(env, tools).catch((error: unknown) => error);
  return { asked, log, result };
}

test('the name of a deploy is the run and its attempt, and it waits until the site is there', async () => {
  const { asked, log, result } = await run([IDENTITY, MADE, status('deployment_queued'), status('succeed')]);
  assert.equal(result, 'https://a.test/b/');
  assert.deepEqual(asked, [
    { method: 'GET', url: 'https://id.test/?x=1', token: 'Bearer the-request-token' },
    { method: 'POST', url: PAGES, token: 'Bearer the-token', body: { artifact_id: 77, pages_build_version: '123-2', oidc_token: 'the-identity' } },
    { method: 'GET', url: `${PAGES}/123-2`, token: 'Bearer the-token' },
    { method: 'GET', url: `${PAGES}/123-2`, token: 'Bearer the-token' },
  ]);
  // The same run, tried again, is another deploy.
  const again = await run([IDENTITY, MADE, status('succeed')], { ...ENV, GITHUB_RUN_ATTEMPT: '3' });
  assert.equal(again.asked[1].body?.pages_build_version, '123-3');
  assert.doesNotMatch(log.join('\n'), /the-token|the-identity|the-request-token/, 'no secret is in the log');
});

test('the id of a deploy can come only in the address of its status', async () => {
  const { asked } = await run([IDENTITY, { body: { status_url: `${PAGES}/other-id`, page_url: 'x' } }, status('succeed')]);
  assert.equal(asked[2].url, `${PAGES}/other-id`);
});

test('an artifact that is not there yet, and a problem of the network, are tried again', async () => {
  const { asked, result } = await run([IDENTITY, { status: 404 }, new Error('the network'), { status: 503 }, MADE, status('succeed')]);
  assert.equal(result, 'https://a.test/b/');
  assert.equal(asked.filter(({ method }) => method === 'POST').length, 4);
  const never = await run([IDENTITY, { status: 404, body: { message: 'no artifact' } }]);
  assert.match(String(never.result), /The deploy failed: 404 .*no artifact/);
  assert.equal(never.asked.length, 6);
});

test('what GitHub refuses is not tried again, and a deploy that failed is an error', async () => {
  const refused = await run([IDENTITY, { status: 400, body: { message: 'a bad name' } }]);
  assert.match(String(refused.result), /The deploy failed: 400 .*a bad name/);
  assert.equal(refused.asked.length, 2);
  for (const name of ['deployment_failed', 'deployment_content_failed', 'deployment_cancelled', 'deployment_lost']) {
    assert.match(String((await run([IDENTITY, MADE, status(name)])).result), new RegExp(`Pages did not take the site: ${name}`));
  }
  const { asked, result } = await run([], { ...ENV, ARTIFACT_ID: '' });
  assert.match(String(result), /variables are missing: ARTIFACT_ID\./);
  assert.equal(asked.length, 0);
});

test('a deploy that never ends is cancelled after ten minutes', async () => {
  const { asked, result } = await run([IDENTITY, MADE, status('deployment_in_progress')]);
  assert.match(String(result), /more than 10 minutes/);
  assert.deepEqual([asked.at(-1)?.method, asked.at(-1)?.url], ['POST', `${PAGES}/123-2/cancel`]);
  assert.equal(asked.length, 2 + 120 + 1);
});

test('the workflow of the site deploys with the script, for every commit', () => {
  const workflow = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8').replace(/^\s*#.*$/gm, '');
  assert.match(workflow, /run: node scripts\/pages-deploy\.mjs\n/);
  assert.doesNotMatch(workflow, /actions\/deploy-pages/, 'it names a deploy by its commit');
  assert.doesNotMatch(workflow, /^ +if: "?github\.event/m, 'no commit is left out');
  // Each variable that the workflow has to give is there.
  assert.match(workflow, /ARTIFACT_ID: \$\{\{ needs\.build\.outputs\.artifact \}\}/);
  assert.match(workflow, /artifact: \$\{\{ steps\.upload\.outputs\.artifact_id \}\}/);
  assert.match(workflow, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
});
