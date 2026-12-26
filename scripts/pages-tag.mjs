// Chooses the version that the root of the GitHub Pages site shows: the newest stable tag that has the
// playground, or, when there is none, the newest pre-release that has it. The workflow `pages.yml`
// runs it and builds the root from the tag it prints (nothing is printed when there is no such tag).
//
//   node scripts/pages-tag.mjs
//
// The order is the one of semver (a pre-release comes before its release), whatever the order of the list.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** The file that tells that a tag has the playground. */
export const PLAYGROUND_FILE = 'playground/build.mjs';

/** `v1.2.3` or `v1.2.3-beta.1` as numbers and pre-release parts, or `null` for any other tag. */
export function parseTag(tag) {
  const m = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(tag);
  return m ? { numbers: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : null } : null;
}

/** Semver order: negative when `a` is older than `b`. A version with a pre-release is older than the same one without. */
export function compareTags(a, b) {
  for (let i = 0; i < 3; i++) if (a.numbers[i] !== b.numbers[i]) return a.numbers[i] - b.numbers[i];
  if (!a.pre || !b.pre) return a.pre ? -1 : b.pre ? 1 : 0;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const [x, y] = [a.pre[i], b.pre[i]];
    if (x === y) continue;
    const [xn, yn] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (xn && yn) return Number(x) - Number(y);
    // A number is older than a text.
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return a.pre.length - b.pre.length;
}

/**
 * The tag for the root of the site, or `null`. `tags` is the list of tags of the repository, in any order;
 * `hasPlayground(tag)` says if that tag has the playground.
 */
export function pickTag(tags, hasPlayground) {
  const found = tags
    .map((tag) => ({ tag, parsed: parseTag(tag) }))
    .filter((entry) => entry.parsed !== null && hasPlayground(entry.tag))
    .sort((a, b) => compareTags(b.parsed, a.parsed));
  const stable = found.find((entry) => entry.parsed.pre === null);
  return (stable ?? found[0])?.tag ?? null;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean);
  const has = (tag) => {
    try {
      git('cat-file', '-e', `${tag}:${PLAYGROUND_FILE}`);
      return true;
    } catch {
      return false;
    }
  };
  const tag = pickTag(tags, has);
  if (tag) console.log(tag);
}
