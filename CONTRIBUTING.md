# Contributing to diceglot

This page is for people who work on diceglot itself. To use it in a program, see the [README](README.md). It is not in the npm package.

## Development

It needs Node 22.18 or later (`.nvmrc`), which runs the TypeScript of the tests as it is. Install with `npm ci`.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests on the source, with `node --test`. |
| `npm run check`, `npm run lint` | Checks the types (of the package, the playground, the examples and the tests) and the code style. |
| `npm run build` | Writes `dist/`, what is published: the package as JavaScript and the type declarations in one file. It also updates `etc/diceglot.api.md`. |
| `npm run lint:package` | Checks the built package with `publint` and `attw`. Run it after `npm run build`. |
| `npm run test:coverage` | Runs the tests and checks the floors of coverage and of the number of tests. When you add tests, raise the number in `tests/floors.json` to the one it prints. |
| `npm run docs:api` | Builds the API reference with TypeDoc into `temp/api`. It fails on any warning. |
| `npm run playground:build -- site/next` | Builds the playground into `site/next`. Run it after `npm run build`: the page uses the built package. |
| `npm run playground:serve` | Serves `site/next` at `http://localhost:8080/`. |
| `npm run playground:smoke` | Checks the playground in a browser. Not part of the CI. |

Before a commit, run `npm run check && npm run lint && npm test`. Before a pull request, also run the whole of the CI: `npm ci && npm run check && npm run lint && npm run build && npm run lint:package && npm run docs:api && npm run test:coverage`. The CI runs the build with `CI=true`, which makes the API report and the TSDoc comments fail the build instead of only warning.

Commit messages follow Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, `build:`, `ci:` or `test:`, an optional scope (`feat(playground):`) and `!` for a change that breaks (`feat!:`). The rest is in plain English, in lower case.

Comments in the code are in plain English too: short sentences, common words, and the reason for the code more than what it does.

## The API report

`etc/diceglot.api.md` is the report of the public API. `npm run build` updates it, and it goes into the same commit as the change. The CI fails if it is out of date, or if an export has no TSDoc comment. A change to it in a pull request is a change of API, and has to follow [docs/versioning.md](docs/versioning.md), which says what a major, a minor and a patch version are. Every export has a `@category`, which the API reference uses for its menu.

## The parity net

The parity net keeps each notation doing what its reference does: the Dice Roller plugin (11.4.2) and the RPG Dice Roller library (5.5.4).

- `tests/parity-*.test.ts` compare the rolls with the files of `tests/fixtures/`: examples of the documentation, what the code of the plugin does, rolls recorded from the library (`scripts/record-rpg-dice-roller.mjs`), and rolls recorded from the engine that diceglot started from. The [README of the fixtures](tests/fixtures/README.md) explains each file.
- The files in `tests/frozen.json` are frozen. A change to one needs a justified parity fix, and the list changes in the same commit.
- Add a new test in a new file, never in a frozen one.
- If a recorded result and a page of the documentation disagree, the maintainer decides which one is right. Do not choose a side by yourself.

What the engine can do and no notation of the package writes, such as tables and inline rolls, is tested with two notations made for that, `tests/plain.ts` and `tests/signs.ts`.

## Notations in packages of their own

A notation of a product with an owner lives in a repository of its own and uses only what the package exports (D69). The [README](README.md#notations) lists them. The playground offers them, so they are development dependencies here, pinned to a commit in `package.json`, and built from their source with the engine of this repository. The package never depends on them.

A change in what `Build`, `ReadContext` or the tree do can break them. The CI runs their tests, from the `main` of each one, with the engine of the pull request. When a change is meant to break one, say so in the pull request, and change the package right after. To show a new version of one in the playground, change its commit in `package.json` and run `npm install`. The site has it after the merge, and needs no release (D114).

## Errors

Programs translate an error by its code, so every error has one ([S70](docs/safeguards.md#s70-every-error-of-the-engine-and-of-a-notation-has-a-code)). To add an error:

1. Look for a code that already says it, in [the guide of the errors](docs/guides/errors.md#the-codes).
2. If there is none, add one to `MessageVars` and to the texts of `src/messages.ts`. Name what is wrong, and not the notation. Its values are pieces of the formula, numbers or examples of formulas, and never words of English.
3. Add its line to the guide and to the changelog, and a test that asks for the code, not only for the text.
4. For a notation in another package, first see if other notations can have the same error. If they can, release it here first, and that package then asks for the new version of `diceglot`. If only that one can, the code goes in its package, with the name of the notation first ([how](docs/guides/writing-a-notation.md#a-code-of-your-own), D86).

The lint fails on an error that is only a text.

## Documentation

The documentation is Markdown in `docs/` and the `README.md`, written in English. The API reference is built from the comments of the code by TypeDoc, and `docs/` is built into the same site.

`tests/docs.test.ts` runs every code block and checks its types:

- a block marked `ts` or `js` runs, and the type checker reads the `ts` ones. Mark an incomplete one `ts no-run`; they should be rare;
- a line `expression; // → value` becomes an assertion;
- a block imports only from `'diceglot'`, or from `./my-notation.ts`, which is the notation of `examples/my-notation/`. Use it for what no notation of the package reads, such as a table or a function of the program;
- an example with a value uses a seed or `random.sequence`, so the value is always the same;
- from `docs/` and the README, a link to another file of the repository uses its absolute GitHub URL, and a link to a file of `docs/` is relative.

The notation pages and the cheat sheet have a "Try it" link for each formula, which opens the playground with it. The hash of the playground is `#v=1&f=<formula in base64url>&n=<notation>`.

## The playground and the examples

The playground (`playground/`) is TypeScript and esbuild with no dependency of its own. It rolls in a Web Worker with a time limit, and uses the built package. `npm run playground:smoke` opens it in a browser and checks it; it needs Playwright, which the project does not install, so see the top of `playground/smoke.mjs`.

The command line example rolls a formula with the built package: `node examples/cli/main.ts '4d6kh3' --seed 42`, after `npm run build`. See [examples/cli](examples/cli/README.md). The CI checks its exact output.

[examples/my-notation](examples/my-notation/README.md) is the notation that the guides use. `tests/examples.test.ts` runs its tests on the built package.

## Safeguards

Some decisions limit something on purpose, for security, stability, performance, memory, parity or compatibility: the number of dice, the size of a formula, the order of the random numbers, the shape of the package. Each one is a **safeguard**, with an id (`S19`), a reason, a measure, the place in the code and the test that protects it. They are all in [docs/safeguards.md](docs/safeguards.md), and the code has a `Safeguard S<n>` comment where each one applies. `tests/safeguards.test.ts` checks that the file, the comments and the tests agree.

**No safeguard leaves or loosens on the way to something else**: not to make a test pass, not to fit a size budget, not in a cleanup. Changing one is a change of its own, which names its id, measures again what its entry says to measure, and updates the entry and the CHANGELOG. A limit that a change finds or creates gets the next id.

When a safeguard, a frozen file, parity or compatibility holds back a better answer, the pull request adds an entry to [docs/compromises.md](docs/compromises.md). It says what we wanted, what stopped it, what we did and what would have to change, so it can be looked at again later.

## Releasing a version

Only the owner of the repository releases. The steps:

1. Open a pull request `chore: release <version>`. It runs `npm version <version> --no-git-tag-version`, which changes `package.json` and `package-lock.json`, and turns "Unreleased" of the CHANGELOG into `## <version>` with the date, leaving an empty "Unreleased" above it.
2. Merge it, with the CI green.
3. On GitHub, create a release for the tag `v<version>` (new, on `main`), with the CHANGELOG text. Mark it "Set as a pre-release" for a version with a `-`, such as `1.2.0-beta.1`. Do not mark a stable version.
4. Publishing the release runs the [Publish](https://github.com/paulosincos/diceglot/blob/main/.github/workflows/publish.yml) workflow. It checks that the tag is `v` plus the version of `package.json`, runs the whole of the CI and packs, and another job publishes that file to npm with trusted publishing (no token) and provenance (D111). A version with a `-` goes to the dist-tag `next`, and any other to `latest`.
5. The [Pages](https://github.com/paulosincos/diceglot/blob/main/.github/workflows/pages.yml) workflow runs after it: the root of the site has the engine of the newest stable version, `/next/` has the one of `main`, and `/api/` has the API reference.
6. Check the release: `npm view diceglot dist-tags`, the provenance, and a clean install.

From 2.0.0 on, nothing is unpublished: a version with a problem is fixed by the next one. The versions before it were removed once, on purpose (D72).
