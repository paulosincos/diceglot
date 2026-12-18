# Changelog

## Unreleased

Fixes:

- A formula of the Dice Roller notation longer than 1000 characters, or with more than 100 levels of expressions, made `check` and `roll` throw a `RangeError` instead of giving a failure. It is now `tooLong` or `tooDeep`, as in the Roll20 notation, which was hit too: it asks the Dice Roller notation whether to suggest it.
- A roll uses saved formulas, and table cells that are formulas, at most 1000 times, in every notation. A new message, `tooManyNames`, says so. Saved formulas that use each other many times could take seconds, or much more, in the Dice Roller notation, where they do not count as dice.
- A `random` that returns a number outside 0 up to, but not including, 1 now throws a `RangeError`, even when a function or a table catches it. Before, it could give a face that does not exist.

A program that has a text for each `MessageCode` needs one for `tooManyNames`.

Documentation: the README describes every export: `rollFormula`, `readFormula`, `reviewFormula`, `isName`, `formatNumber`, `textMessage` and `DiceError`.

Development: strict type checks; esbuild 0.28, TypeScript 5.9 and ESLint 10; `.nvmrc` with the lowest Node that runs the tests (22.18), which CI now uses; CI runs once per pull request.

## 0.1.1

No change in the code. The first version published by the GitHub workflow, with its provenance.

## 0.1.0

First release. The dice engine of [Flex Dice Roller](https://github.com/paulosincos/flex-dice-roller), now a package of its own:

- `check` and `roll` for the Roll20 notation, the Dice Roller notation and narrative dice (Genesys and Star Wars).
- Registries for functions and modifiers, names, tables inside a formula, and typed errors.
