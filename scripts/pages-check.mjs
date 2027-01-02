// Checks that the site has what was just deployed (D116). `.github/workflows/pages.yml` runs it after the deploy.
//
//   node scripts/pages-check.mjs <address of the site> <build>
//
// GitHub Pages can answer "success" and go on with the site of before: it does so for a run of the event `release`, when
// its commit had a deploy already. So the build writes its own name in `build.txt`, and this asks the site for it.
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const TRIES = 30;
const PAUSE_MS = 10_000;

/** Waits until `build.txt` of the site is this build. `tools` is for the tests. */
export async function check(site, build, { fetch = globalThis.fetch, wait = sleep } = {}) {
  let last = '';
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    if (attempt > 1) await wait(PAUSE_MS);
    try {
      // The query is new each time, because GitHub Pages lets an address be kept for 10 minutes.
      const response = await fetch(new URL(`build.txt?x=${build}-${attempt}`, site.endsWith('/') ? site : `${site}/`), { cache: 'no-store' });
      last = response.ok ? (await response.text()).trim() : `an answer ${response.status}`;
    } catch (error) {
      last = String(error);
    }
    if (last === build) return;
  }
  throw new Error(`The site is not the one of this build, ${build}, after ${(TRIES * PAUSE_MS) / 60_000} minutes. It has: ${last.slice(0, 200)}. Run the workflow Pages by hand, on main.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [site, build] = process.argv.slice(2);
  if (!site || !build) {
    console.error('Use: node scripts/pages-check.mjs <address of the site> <build>');
    process.exit(2);
  }
  await check(site, build);
  console.log(`${site} has the build ${build}.`);
}
