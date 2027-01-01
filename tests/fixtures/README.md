# Test data for the notations

- **Do not change an expected result to make a test pass.** The parity files say what each notation has to give.
- The files are frozen: `tests/frozen.json` has the hash of each one ([S11](../../docs/safeguards.md)).
- In `dice`, each entry is a die: `[faces, value, value, ...]`, with the natural faces in the order they are drawn. `"F"` is the Fate die. For the face `v` of a die of `n` faces, the random number is `(v - 0.5) / n`; for Fate, `(v + 1.5) / 3`.

## Parity with the Dice Roller notation

[parity-diceroller-source.json](parity-diceroller-source.json) is the true reference: what Dice Roller 11.4.2 (commit `58b3857`) does, checked in its documentation and in its code. The parity rule is in [the Dice Roller page](../../docs/notations/diceroller.md#the-parity-rule): its documentation is the rule; where it is silent, the code; a clear defect is not copied.

| List | Content | The test checks |
| --- | --- | --- |
| `documented` | the examples of the documentation, with dice chosen by us | the total and the breakdown, and the notes, when there are any |
| `observed` | what its code gives where the documentation is silent. | the same |
| `differences` | where we keep the documentation and not the code. `diceRoller` is only informative, and `reason` says why | the same, with our result |

In `dice`, `[[3,5], 4]` is a die with faces from 3 to 5 that shows 4, and `names` feeds `resolve`.

The three files below are **not parity with Dice Roller**. They prove that nothing changed since the results were recorded, and a formula was only recorded again when parity with Dice Roller 11.4.2 asked for another result.

[parity-diceroller.json](parity-diceroller.json) has the results of Dice Rolls 0.3.0, the project that the idea of diceglot came from (see the [credits](../../README.md#credits-and-license)).

| Field | Meaning |
| --- | --- |
| `names` | what `resolve` gives |
| `cases[].runs` | one roll per seed: `value`, `breakdown`, `highlight` and `notes`, when there are any |
| `cases[].average` | the result with `average: true`, when there is one, with seed 1 |
| `errors` | formulas that the Dice Roller notation refuses, with the message in English. The seed is 1. |

The draw of each seed is the function `seeded` of [parity-diceroller.test.ts](../parity-diceroller.test.ts), which reads this file and the next one.

[parity-diceroller-more.json](parity-diceroller-more.json) has the same format, and was generated with the Dice Roller notation as it was on 2026-12-15, with seeds 1, 2 and 3 and, for the average, seed 1. It covers each modifier, the pairs of modifiers, each condition, each kind of die, calculated counts, names, infinite results (today they are errors) and the limits.

[obsidiandiceroller/recorded.json](obsidiandiceroller/recorded.json) has 2,000 random formulas, recorded from the engine that diceglot started from. `names` is what `resolve` gives, and each of `rolls` is `[formula, seed, draws, total, breakdown, highlight, ...notes]`, or `[formula, seed, code]` for an error. The last digits of a power change with the version of Node, so the total of a formula with `^` is compared within 1 part in 10¹². Every other one is exact.

## Parity with RPG Dice Roller

[rpgdiceroller/recorded.json](rpgdiceroller/recorded.json) is what the library gives, recorded by [record-rpg-dice-roller.mjs](../../scripts/record-rpg-dice-roller.mjs), which says how to run it. The formulas are ours, written by hand or random. Do not edit the file: change the script and record again.

[rpgdiceroller/recorded-more.json](rpgdiceroller/recorded-more.json) is recorded by the same script, and has only `cases`. In the first file, the first random number of a roll is always low. In this one, the numbers go over the whole range (D109).

| List | Content | The test checks |
| --- | --- | --- |
| `cases` | `[formula, seed, draws, total]`: the seed of the random numbers, how many the library took and its total, rounded to 2 decimals | the same total and the same number of draws |
| `refused` | formulas that the library refuses | that they are errors |
| `differences` | where we chose another result. `library` is a total or the name of its error; `here` is our total, the code of our error, or `null` when it is enough that we read it; `why` is the reason | the same, with our result |

