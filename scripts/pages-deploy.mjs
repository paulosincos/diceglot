// Puts the site on GitHub Pages, with a name of its own for each deploy (D115). `.github/workflows/pages.yml` runs it.
//
// GitHub Pages knows a deploy by a name. With a name that it had before, it answers "succeed" and changes nothing. The
// action `actions/deploy-pages` always gives the commit, and a release has the same commit as the merge of its version:
// the site of the release never went up. Here the name is the run of the workflow and its attempt.
//
// The API: https://docs.github.com/en/rest/pages/pages#create-a-github-pages-deployment
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

/** What Pages says when it gives up. Any other status is of a deploy that goes on. */
const FAILED = ['deployment_failed', 'deployment_content_failed', 'deployment_cancelled', 'deployment_lost'];
/** How many times each request is tried: the artifact can be missing for some seconds after its upload. */
const TRIES = 5;
const PAUSE_MS = 5_000;
const LIMIT_MS = 600_000;

/** What the workflow gives, by the name of the variable. */
const NEEDED = ['ARTIFACT_ID', 'GITHUB_TOKEN', 'GITHUB_API_URL', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN'];

/** Deploys the artifact, waits until the site has it, and gives the address of the site. `tools` is for the tests. */
export async function deploy(env, { fetch = globalThis.fetch, wait = sleep, now = Date.now, log = console.log } = {}) {
  const missing = NEEDED.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`These variables are missing: ${missing.join(', ')}.`);

  const ask = async (what, url, token, body) => {
    for (let attempt = 1; ; attempt++) {
      let problem;
      let again = true;
      try {
        const response = await fetch(url, {
          method: body ? 'POST' : 'GET',
          headers: { accept: 'application/json', authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          ...(body && { body: JSON.stringify(body) }),
        });
        const text = await response.text();
        if (response.ok) return text === '' ? {} : JSON.parse(text);
        problem = `${response.status} ${text.slice(0, 300)}`;
        again = response.status === 404 || response.status === 429 || response.status >= 500;
      } catch (error) {
        problem = String(error);
      }
      if (!again || attempt === TRIES) throw new Error(`${what} failed: ${problem}`);
      log(`${what}: ${problem}. Trying again.`);
      await wait(PAUSE_MS);
    }
  };

  const api = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/pages/deployments`;
  const name = `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  // It says to Pages which workflow asks.
  const { value } = await ask('The request of an identity', env.ACTIONS_ID_TOKEN_REQUEST_URL, env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
  const made = await ask('The deploy', api, env.GITHUB_TOKEN, { artifact_id: Number(env.ARTIFACT_ID), pages_build_version: name, oidc_token: value });
  const id = made.id ?? made.status_url?.split('/').pop() ?? name;
  log(`The deploy ${name} is made, with the id ${id}.`);

  const end = now() + LIMIT_MS;
  for (;;) {
    await wait(PAUSE_MS);
    const { status } = await ask('The question about the deploy', `${api}/${encodeURIComponent(id)}`, env.GITHUB_TOKEN);
    log(`Status: ${status}`);
    if (status === 'succeed') return made.page_url;
    if (FAILED.includes(status)) throw new Error(`Pages did not take the site: ${status}.`);
    if (now() >= end) {
      await ask('The cancel', `${api}/${encodeURIComponent(id)}/cancel`, env.GITHUB_TOKEN, {});
      throw new Error('The deploy took more than 10 minutes, and it was cancelled.');
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const address = await deploy(process.env);
  console.log(`The site is at ${address}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `page_url=${address}\n`);
}
