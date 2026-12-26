# Versioning

diceglot follows [semantic versioning](https://semver.org). This page says what that means for this package, so you can tell what an upgrade may change.

## What the public API is

The public API is everything `diceglot` exports (`src/index.ts`): the functions, the classes, the constants and the types, and what their comments say they do. `etc/diceglot.api.md` is the report of it, and the build keeps it up to date.

These are not public:

- the tree of a formula, for a program that only rolls. For who writes a notation, `Build`, the types of the nodes and `ReadContext` are public;
- every file under `dist/` other than `index.js` and `index.d.ts`;
- anything marked as internal.

## Major

A major version may:

- remove or rename an export or a field;
- change the shape of a result;
- make a valid formula fail, or give a formula that failed a meaning;
- make a formula roll something else;
- make the same random numbers give another result. The order and the number of draws are part of the contract;
- raise the lowest Node version.

## Minor

A minor version may add:

- an export, an option, a function, a modifier, a notation or a notation feature;
- a field in what the package gives (`Outcome`, `DieTrace`, `DieRequest`);
- a `MessageCode`;
- a new `kind` in a union of the result (`TraceNode`, `ItemValue`, `DieTrace.origin`);
- for who writes a notation: a field that can be left out in `Notation` or in what `build` takes, a function of `build`, a method of `TextReader`, and a new `type` of `FormulaNode`, `Step` or `Faces`.

To stay safe when a minor adds something:

- a test compares the fields it is about, and not a whole result;
- a `switch` over a `kind`, or over the `type` of a node, needs a `default` branch;
- a `Record<MessageCode, string>` stops compiling when a code is added. A program that wants no surprise uses `Partial<Record<MessageCode, string>>` and falls back to `message.text`;
- the name of a notation (`outcome.notation`) is any text, because a notation can come from another package: write what to show for one that you do not know.

## What is not a contract

The wording of `text`, `breakdown` and of the message texts may change in a minor version. Programs should read `total`, `totals`, `value`, `dice` and `trace`, which are a contract, and show `text` to people.

## Patch

A patch fixes a bug. That includes a **parity fix**: a change that makes a notation do what its reference does (Dice Roller 11.4.2 or RPG Dice Roller 5.5.4), even when the result of a formula changes. The CHANGELOG says so plainly.

## Seeds

The same seed and the same major version give the same result, except after a parity fix. `rollId` is not part of it: it is the id of one roll, and the engine makes another for each.

For the sources with a seed (`random.seeded`), the algorithms `xoshiro128**`, `sfc32` and `mulberry32`, the hash that turns a seed into a state (`cyrb128`, over the UTF-16 code units of the text; a number is its decimal text) and the calculation of a number from two 32-bit outputs (53 bits) are part of the contract (S13). Their numbers, their `getState()` and their `fork()` do not change within a major version. A new algorithm is a minor version.

## Pre-releases

A version with a `-` (such as `1.2.0-beta.1`) goes to the npm dist-tag `next`, never to `latest`, and anything may change between pre-releases.

## Deprecation

An export is marked `@deprecated` in at least one minor version before a major version removes it.
