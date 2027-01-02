# AGENTS.md

Rules for coding agents, and a short version of them for people. [CONTRIBUTING.md](CONTRIBUTING.md) has the whole guide: the commands, the tests, the documentation, the playground and the releases. Read it before the first change.

## Where things are

- `src/`: the engine, and the notations that stay in this package. Other notations are in packages of their own.
- `docs/`: the documentation, which goes to npm with the package. The code blocks in it are run by the tests.
- `docs/decisions.md` (`D<n>`) and `docs/safeguards.md` (`S<n>`): why things are as they are.
- `docs/compromises.md` (`C<n>`): the decisions that a limit held back, to look at again.
- `etc/diceglot.api.md`: the report of the public API, written by `npm run build`.
- `tests/fixtures/`: recorded results that each notation has to match. The files in `tests/frozen.json` do not change.

## Commands

Node 22.18 or later, and `npm ci`.

- Before a commit: `npm run check && npm run lint && npm test`.
- Before a pull request, also the rest of the CI: `npm run build && npm run lint:package && npm run docs:api && npm run test:coverage`.
- Some tests read `dist/`. After a change in `src/`, run `npm run build` before you trust them.
- Some tests have a ceiling of time. Run them with nothing heavy beside them, and run one that fails by time again before you change anything.

## Decisions and safeguards

- **Safeguards:** a decision that limits something for security, stability, performance, memory, parity or compatibility is a safeguard (D50). Each one is listed in `docs/safeguards.md` and marked with a `Safeguard S<n>` comment in the code. Never loosen or remove one on the way to something else, not even to make a test pass or to fit a budget. Changing one is a decision of its own that cites its id.
- **Decisions:** the ids are never reused. Changing a decision is a new one that names the old id.
- When a test of parity or a frozen file is in the way, the change is what is wrong, until a decision says otherwise.
- **Compromises:** when a frozen file, parity, a safeguard or compatibility limits a decision or stops a fix, add an entry to `docs/compromises.md` in the same pull request (D91). The one of a notation in another package goes in the docs of that package.

## The public API

- One word has one meaning in all of the API, and the name of an option says its effect.
- A choice is a named text, and never `boolean | 'something'`. What is left out means the most common value.
- Functions and modifiers are two separate registries, on purpose.
- An export needs a TSDoc comment with a `@category`. `docs/versioning.md` says what is a major, a minor and a patch version.
- The English text of an error can also be in the programs that use the package: [flex-dice-roller](https://github.com/paulosincos/flex-dice-roller) has a test that compares them. Say so in the pull request when one changes.

## Errors

- Every error has a code of its own (S70, D82): `new DiceError(message('code', { ... }))`, and never a text written in the code, in the engine, in a notation or in a function. This is also the rule of the packages of the notations.
- A new kind of error needs, in the same change: its entry in `MessageVars` and its text in `src/messages.ts`, its line in `docs/guides/errors.md`, a test, and the changelog.
- An error that only one notation of another package can have is a code of that package, with the name of the notation first, as in `'pool/tooFew'` (D86). One that many notations can have is added and released here first.
- A value of a message is a piece of the formula, a number or an example of a formula, never a word of English: a program could not translate it.

## Notations

- A notation of a product that belongs to a company lives in a repository and a package of its own, and uses only what this package exports (D69). Here it is named only in the README and in the playground, with its tests, and in a line of the changelog when one of these two changes: not in the decisions or the safeguards.
- A notation is written from public documentation, with examples of our own. Do not copy code or examples from a product, and do not record its results without permission.
- [Writing a notation](docs/guides/writing-a-notation.md) is the guide for everyone, and `examples/my-notation` is its example. Keep both working.
- A change in what the engine gives to a notation can break the packages: the CI runs their tests with the new engine, in the jobs `notations`. Look at them before the merge.

## Commits and releases

- Commits, pull requests, documentation and comments are in plain English: short sentences and common words. Commits follow Conventional Commits, as in `fix: read a sign before a group`.
- A change that people can notice has a line under `## Unreleased` in `CHANGELOG.md`.
- Only the maintainer merges, changes the version, or releases. Nothing from 2.0.0 on is unpublished.
- Never release a version only to update the site. After each merge, the root of the site has the playground and the notations of `main`, with the engine of the newest release (D114).
- This repository is public. Nothing private goes in it: names of people, paths of a computer, or conversations.
