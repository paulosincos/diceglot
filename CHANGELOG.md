# Changelog

## Unreleased

- For who writes a function or a notation: `ctx.resolve(name)` says what a name is, a number or a saved formula, and rolls nothing. The `trace` of a call has the names that its function asked for, in `names` (D85), and an edit of the roll sees when one of them changed. The [guide](docs/guides/extending.md) explains it.
- For who writes a notation in another package: its errors can have codes of its own, such as `'pool/tooFew'`, with their types (D86). The [guide](docs/guides/writing-a-notation.md#a-code-of-your-own) says how.
- `message()` with a code that the package does not have, which the types already refuse, throws a `TypeError` that says so. Before, the error was an internal one.
- Fixed: when a roll is edited and only the notation of a saved formula changed, its dice are rolled again (S66, D117). Before, the same text in a notation where it is another die kept the old face, such as a 6 of a d6 on a d8.
- Fixed: when a roll is edited and the formula of a table cell changed, but not its text, its dice are rolled again (S66, D117). Before, a cell `Goblin` that went from `1d6` to `1d8` kept the face of the d6.
- Fixed: when a roll is edited and a name or a table now has an error, a function that catches it does not get the old die for another one (S66). Before, a d6 could become a d12 with the same number.
- Fixed: when a function catches the error of a saved formula that cannot be read, and nothing changed, an edit keeps the dice. Before, they were rolled again.
- Fixed: when a roll is edited and the rows of a table that is read more than once changed places, no die takes the face of another one (S66). Before, with the rows `1d6` and `1d8`, a 6 of a d6 could become an 8 of a d8. A function of a program that reads the same table in two arguments, out of order, has its dice rolled again now, even when nothing changed (C24).
- Fixed: when a function catches the error of an argument with dice, as in `own(x+1d20)` with an unknown `x`, an edit gives every old number to its own die (S66). Before, the dice after it could show a face that never fell.
- Fixed: when a table was an error in the first roll and has rows in the edit, the number of an old die does not pick the row (S66).
- Results and parts saved with 2.6.0 can still be edited. Their parts do not say the notation of a saved formula, nor the formula of a cell, so the first two corrections do not reach all of them (C22). 2.6.0 does not take the new parts that have a saved formula or a table.

## 2.6.0

2027-01-01

The code is the same as in 2.6.0-beta.1.

- Fixed: the limits of dice and of steps count all the work of a roll (S1, S19, D88). Before, the dice of an average, a die of digits that are all 0 (`d0%`), and the dice that each modifier or group goes over were not counted, so a short formula could take seconds and a lot of memory. Now it stops with `tooManyDice` or `tooManySteps`. No limit has another number, and what people write is far from them: 10 000 dice with 20 modifiers still roll. With about 40 modifiers, they do not. Every other formula gives the same result.
- Fixed: a list of parts and a result that come from JSON take time that grows with their size (S19). Before, a list of 2 MB, made by hand with many explosions, kept `roll` and `preview` busy for seconds, and so did a result made by hand in `edit`. The size of a list now counts its names, tables, terms and numbers of thrown dice too. The parts that `edit` gives cost what they did.
- Fixed: `edit` refuses a value that does not have the shape of a result with "edit takes the result of a roll.", however deep the mistake is. Before, some gave an error of JavaScript, such as "die.thrownIds is not iterable".
- Fixed: when a roll is edited and a number of the program changed, a part with dice of more than one type keeps its dice (S66, D87). Before, with another `str`, the dice of `(str+1d20+1d6)*1` were rolled again, while `preview` said that they were kept. They are still rolled again in a rare case, when nobody can tell which die had each random number. In a list that one call rolls, a part whose dice exploded or were thrown again keeps them too.
- Fixed: when a roll is edited and a number of the program changed, the face of a d6 is never a digit of a `d66%`, and a digit is never a d6 (S66). Before, this could happen in a part where the number chooses which of the two is rolled.
- Fixed: an exception thrown by the `map` of a function is a failure, `functionFailed`, as the one of `evaluate` is. Before, it came out of `tryRoll`. A `map` that is `async` gives `functionResult` (S9); before, its rejection could end the process. A `map` that gives something that is not a number gives `functionResult` too, and not `notFinite`.
- Fixed: a function that throws something that cannot be turned into text, or whose result throws when it is read, gives `functionFailed`. Before, a `TypeError` came out of `tryRoll`.
- Fixed: a function that changes the `value` or the `kept` of a die it received gives `functionResult` (S59, D90), and a text in its result has at most `limits.output` characters (S20, D90).
- Fixed: a notation that uses another copy of diceglot gives a `TypeError` that says so at the first wrong formula. Before, its `DiceError` came out of `tryRoll` with nothing that said why.
- Fixed: in a list of parts, the symbols of the dice and the numbers of the thrown dice are checked, so two dice never get the same number.
- Fixed: a function with the name `__proto__` can be added.
- Fixed: the parts that `edit` gives always roll the first result again, in every notation (D93). Before, the parts of `10 + -7 // 2`, in a notation where `//` rounds down, gave another total, and so did a notation that writes the signs or the notes of a sum in its own way. When a formula cannot be cut, it is one part.
- Fixed: in a list of parts, one that takes no sign beside it, such as the `7d10>>8` of another package, is read in parentheses. Before, a new part beside it was an error.
- Fixed: the parts of dice of symbols have a space between them, in the roll and in its `formula`. Before, `1s` and `b` were put together as `1sb`, which is one die of another kind. An error in one of them says its part, with the code `part`. **For who writes a notation with `hasSum: false`:** it has to take a space between two parts.
- Fixed: the part that `edit` gives for dice of symbols does not have the comment of the formula.
- Fixed: `preview` shows the dice that a function throws by itself, such as the ones of `bonus(2)`. Before, it showed none, with `unknown: false`.
- Fixed: `preview` says `unknown: true` for `repeat(1d2, 1d6)`, where a die says how many dice there are. Before, it tried the part twice, and two tries that agreed by chance were enough.
- Fixed: when a `repeat(1d4, 2d6)` is edited, each time keeps its dice. Before, only the first one did, and the others were rolled again.
- Fixed: when a part is twice in a list, its dice are used once (S66, D95). The first one has them, and the other one is rolled. Before, both had the same faces, with `reused: true` in the two.
- Fixed: `limits: { dice: undefined }` in an upper layer leaves the limit of the layer below in the `config` of the engine too. Before, the engine had the limit and its `config` did not, so `configure(before, { mode: 'replace' })` could take a limit away.
- Fixed: a config that was only `notation: 'auto'` can be put back. Before, it was a `TypeError`.
- Fixed: a key that an object of the config inherits, as in `Object.create(base)`, counts in `limits` too, and a typo in one is a `TypeError`.
- Fixed: `with` and `configure` read an `add` object again, so a function that was put in it after the last time is in the new engine. Before, it was in the `config` and not in the formulas.
- For who writes a notation: `read` can give `notes`, messages for the person about a formula that still rolls, and they are in `outcome.notes`. `notesOfComment(text, end)` makes the one of a free text with a piece of a roll in it, with the new code `notRolled` (D96). The [guide](docs/guides/writing-a-notation.md) has the two.
- Fixed: the error of `1d20 5` does not suggest Dice Roller any more, which reads it as one die of 205 faces.
- Fixed: an average counts `min` and `max`, so it is never a number that the roll cannot give (D97). `1d6min5` gives 5.17, and before it gave 3.5.
- Fixed: in a notation that ignores the count of successes in an average, a group with a count adds its dice too. Before, it counted the averages.
- When a character does not fit and another one works in its place, the error says it, with the new code `useInstead`: `2d6×2` says to write `*`, and `1D20` to write `d` (S71, D104). These errors were `unexpected`.
- A chain of more than 10 saved formulas gives the new code `namesTooDeep`, and not `selfRef`, which said that a name was inside itself (S4, D103).
- Fixed: in RPG Dice Roller, `()` is no longer a `)` with no `(`, `02d6` is wrong at the zero, and `1d+2` and `(1d)` say that the die needs its faces.
- For who writes a notation: `takesFunctions: true` lets the formulas of a notation with functions of its own call the ones of the program too (D102).
- For who writes a notation: a typo in `rules`, a symbol that no die shows, a node with a missing field or an argument with no position is a `TypeError` that names it (S26, S68, D101). `build` refuses the steps that a group ignored, such as `explode` and `clamp`.
- For who writes a modifier: `dice.average` says that the roll is an average, so a modifier that counts can fail with `noAverage`.
- Fixed: a `DiceError` thrown by `resolve`, `table`, `pick`, `symbolName`, the random source or a loader is thrown by `tryRoll`, as any other exception of them (S14, D98). Before, it was a failure, and it blamed a formula that had no mistake. To make the formula fail, return `{ error }`.
- Fixed: the text of a list of results with symbols has a `;` between the results, and a `-` for one that is empty: `2 Success, 1 Threat; -; 1 Failure`. Before, nobody could tell where a result ended.
- Fixed: a number is rounded the same way with and without a sign: `-1/8` is `-0.13`, as `1/8` is `0.13`.
- Fixed: in RPG Dice Roller, `1.7%0.1` is 0, and not a little less than 0.
- Fixed: `isName('F')` is `false`. Dice Roller reads `F` as a Fate die, so a formula could never use that name.
- Fixed: a function that gives more than `limits.results` results fails with `tooManyResults`. Before, it was `functionResult`.
- Fixed: a wrong `average`, `resolve`, `table`, `symbolName` or `random`, and a function with no `args`, or with no `map` or `evaluate`, is a `TypeError` when the config is made. Before, it was an error in the middle of a roll, or nothing: `average: 'false'` turned the average on. `null` is still taken as none.
- Fixed: a function that is `undefined` in `functions.add` is not set, as any other key. Before, `{ add: { floor: undefined } }` took `floor` out.
- Fixed: `random.sequence` and `random.record` refuse a source that is not one when they are called.
- Fixed: in a list of parts, a first part with two signs, such as `--1d6`, gives the error `part`, as the other ones.
- Fixed: when a loader aborts the roll in its own call, the other ones of its group are not called.
- For who writes a notation: `build` refuses explosions, rerolls and unique on dice of digits and of stunts (S68, D99). A die with no faces is always `noFaces`, and before it could roll a 1.
- Docs: the [average](docs/notations/index.md#average) says what it ignores, and when it is not the average of many rolls. The guide of [extensions](docs/guides/extending.md#functions-and-modifiers-in-an-average) says what a function that throws dice does in one.
- Docs: [Editing a roll](docs/guides/editing-a-roll.md) says what a die that is `out` does to the rest of its part, that a number of `thrownIds` is of one edit, and what a person can change in a list of parts.
- Docs: the examples of [names and tables](docs/guides/names-and-tables.md) use a `Map`. With a plain object, a formula with the name `constructor` made `tryRoll` throw. **If your `resolve` or your `table` looks a name up in a plain object, change it.**
- A modifier of a program can mark a die as a success or a failure, with `dice.mark(piece, 'success')` (D105). The breakdown and `outcome.dice` show it, as they do for a count.
- New message codes for the notations of other packages: `modifierDice`, for a modifier that is not for these dice, and the note `neverMatches`, for a condition that no face meets (D105).
- For who writes a notation: `read` can give `closed: true`, for a formula that takes nothing beside it without parentheses, such as a comparison (D106). In a list of parts, the engine puts it in parentheses. Without it, a new `1d4` beside `1d20 + 4 >= 14` went in the target, and the total was wrong with no error.
- The package has the example notation, `examples/my-notation/my-notation.ts`, which the guides use (D107). It reads what a modifier of the program takes, a number or a condition.
- The examples in the comments of the API work as they are (D108).
- The documentation says what was missing or wrong: the number after `r` in Dice Roller is how many times, and not a face; a target on a group of RPG Dice Roller compares the total; the texts of a result are as the person typed them, so they are never HTML; a letter of a name has no accent; and the Stunt dice.
- The playground: editing a roll of 10 000 dice does not stop the page for seconds any more; an example leaves your names and tables, or gives them back; the result is above the examples, so it is on the screen of a phone; the keyboard stays on Roll after a roll; a link that waits takes the old result away; the line under the formula uses the limits of the screen; the button says when a roll is slow; and a wrong option is said in plain words.
- The command line example writes a long `--json` one result at a time, ends quietly when its reader stops, and says how to write a seed below zero.
- `package.json` has `engines`, with Node 22 or later, so npm warns who has an older one (D112). The lowest Node is the same as before.

## 2.5.2

2026-12-31

- Fixed, only for a notation that reads a whole sum as one call of a function: a list of parts can be rolled, previewed, checked and edited again. Before, `{ text: '1d4' }` beside the part that `edit` gave for a `1d6` threw "A part reads in another way in the formula than alone. This is a defect of diceglot." Now the first parts that did not change keep their dice, and the rest is rolled (S66). The [guide](docs/guides/editing-a-roll.md#when-one-call-rolls-the-whole-sum) has the rules. Nothing changes for the notations of this package.

## 2.5.1

2026-12-31

- Fixed: when a roll is edited, a number of the program that changed does not give a face to a die of another type (S66). Before, when `n` went from 6 to 20, a `1d(n)`, or a function that throws a die of `n` faces, turned the 6 of the d6 into a 19 of a d20 with `reused: true`. Now the d20 is a new throw. The dice of a `(n)d6` still stay.
- Fixed: when a saved formula or a table changed, a die beside it in the same part, as in `attack*1d6`, is a new throw with `reused: false`, and `rollDice` is asked for it. Before, the engine rolled it and said that it was an old one.
- Fixed: when a saved formula is now a number, the dice it had go to no other die of the part (S66). Before, when `attack` went from `2d6` to 3, the `1d6` of `attack*1d6` got a face of the `2d6` with `reused: true`. Now it is a new throw.
- Fixed: when a roll is edited and a number of the program changed, an old die keeps its number in `thrownIds`, and the numbers are the same with `rollDice` and without it. Before, the old dice of that part got new numbers. The [guide](docs/guides/editing-a-roll.md#names-tables-and-calculated-dice) says which number a die has when the faces are now on other dice.
- Fixed: in the parts that `edit` gives, a die of a saved formula with a list of faces has its own type, `d[1,3,5]`, and not the one of a `d5`.

## 2.5.0

2026-12-31

- Fixed: in RPG Dice Roller, `s`, `sa` and `sd` after a group did nothing. Now `{4d6}sd` shows the dice in order, as `4d6sd` does. Only the breakdown changes. The expressions of a group stay in the order they were written.
- Fixed, only for a notation of your own or of another package: the steps of a group act in the order of the list, as the steps of dice do. Before, every `keep` came first, then every `drop`, and then the modifiers of the program, so dropping the highest and then keeping the highest gave 0 (D83). No formula of the notations of this package changes.
- For who writes a notation: the steps `explode` and `reroll` have `among`, as `keep` and `drop` do. With `'kept'`, a die that is already out does not explode and is not rolled again. When it is left out, they act on all the dice, as before (D84). The [guide](docs/guides/writing-a-notation.md) says when to use it.

## 2.4.0

2026-12-31

- New message codes, for errors of notations in other packages that were only an English text, so a program can translate them: `afterCalculation`, `onlyNumber`, `neverEnds`, `writtenNumber`, `timesRange`, `comparisonLast`, `twoResults`, `onlyDiceBefore`, `diceAtLeast` and `diceExactly`. The [guide of the errors](docs/guides/errors.md#the-codes) has each one.
- Only for who works on the package: every error has a code of its own, and the lint fails on one that is only a text (S70, D82).

## 2.3.0

2026-12-31

- **`basic`:** a third notation in the package, for simple rolls only: the usual arithmetic with dice in it, such as `1d6+2`, `1d8 + 2d6 - 1` and `(1d6+2)*2`. A division is not rounded. Anything else is an error that says where. [Its page](docs/notations/basic.md) has all of it, and the playground and the command line example have it too.
- `hunger(4d10, 2d10)` is a test of Vampire, fifth edition, with normal dice and Hunger dice, and a third argument is the difficulty. It counts the pairs of 10, and says when the test is a critical, a messy critical or a bestial failure. The [functions](docs/guides/what-the-engine-does.md#vampire-with-hunger) explain it, and the playground has an example.
- For who writes a function: `arg.number()` rolls an argument and gives its only number, as `value`, and the whole result with its dice, as `item`. A list or a text in its place fails the formula (D81). The [guide](docs/guides/extending.md#a-function-that-rolls-evaluate) has an example.
- For who writes a function: a `RolledDie` has `counted`, true for a die of a count, as in `4d10>=6`, and false for a die of a sum.
- Fixed: `wild` did not see a critical failure when the number of trait dice was even, as in an attack with two dice. The wild die shows a 1, and so do more than half of all the dice, **the wild die included**: with two trait dice, a 1 on one of them and on the wild die is enough. The totals do not change. The [guide](docs/guides/what-the-engine-does.md#savage-worlds-with-wild) has a table.
- Fixed: `wild` with more dice than the limit of results says so (`tooManyResults`), and not that the function is wrong.
- Fixed, only for a notation of your own: with `sorts: 'dice'`, the 1 of an explosion could count as a natural 1 in `wild`; and with `negativeCount: 'subtract'`, `each` and `wild` lost the sign of the dice that are subtracted.
- The README and the playground have the notations of two Discord bots, each one from a package of its own: [diceglot-avrae](https://github.com/paulosincos/diceglot-avrae) and [diceglot-rollem](https://github.com/paulosincos/diceglot-rollem). Nothing changes in the package.
- Only for who works on the package: the playground has a looser ceiling of size, 300 kB, and its build fails when a file is in it twice (S38, D80).
- New message codes: `onlyD10`, `criticalSuccess`, `messyCritical` and `bestialFailure`.
- The documentation was read again from start to end. It talks of the tables of your program, and not of notes, and it says that Dice Roller does not count the use of a saved formula as a die (S1), and which error codes come only from other packages.
- Only for who works on the package: the tests of S24 count the work of a roll, and not its milliseconds, so they give the same answer on any computer.

## 2.2.3

2026-12-26

- Nothing changes in the package. This version was made to test how it is published.

## 2.2.2

2026-12-26

- Nothing changes in the code. Some sentences of the docs are written in other words.
- The recorded answers of the parity tests name their source in another way, and none of the answers changed (S11).

## 2.2.1

2026-12-26

- Nothing changes in the package. This version was made to test how it is published.

## 2.2.0

2026-12-25

- The parser of the Dice Roller notation, the steps of the dice (explosions, rerolls and `u`) and some small helpers were written again. Every formula rolls as before.
- The English texts of 21 errors were written again, and say what to do more often. The codes and their values are the same. The recorded answers of the parity tests have the new texts, and nothing else in them changed (S11).
- The license has one notice, and the credits name Dice Rolls as the inspiration.

## 2.1.1

2026-12-25

- The README and the playground have the notation of Foundry VTT, from a package of its own: [diceglot-fvtt](https://github.com/paulosincos/diceglot-fvtt). Nothing changes in the package.

## 2.1.0

2026-12-24

- **`bonus(n)` and `penalty(n)`:** a d100 with bonus or penalty dice, as in Call of Cthulhu, for a notation that has functions. The tens that were not used show as dropped.
- **`ctx.throwDice`:** a function can throw dice of its own together, with any number on their faces, and drop some of them. A die thrown with a list of faces has them in `DieTrace.faces`.

A program that has its own `bonus` or `penalty` in `functions.add` keeps it: yours goes over the one of the package.

## 2.0.0

2026-12-22

The first stable version of diceglot: a dice engine that reads many notations and rolls them with one evaluator. It has no dependencies, it is an ES module with its TypeScript types, and it runs in Node, in a browser and in a Worker.

The versions before this one were removed (D72). From here on, the package follows [semantic versioning](docs/versioning.md): no breaking change before the next major version.

### Notations

- **You import the notations you want**, and a program has only the ones it uses (D68). This package has `obsidiandiceroller`, the notation of Dice Roller, the Obsidian plugin (11.4.2), and `rpgdiceroller`, the one of RPG Dice Roller, the JavaScript library (5.5.4). Others are in packages of their own, and the [README](README.md#notations) says where.
- **You can write your own** (D67, D70, D71). A notation is a name and a function that reads a text and makes a tree with `build`. The engine does the rest: the roll, the result, the limits, the saved formulas and the edits. See [the guide](docs/guides/writing-a-notation.md), which goes from the first line to the package on npm, and the [example](https://github.com/paulosincos/diceglot/tree/main/examples/my-notation) with its tests.
- `'auto'` finds the notation of a formula by its look, and an error can say which other notation reads the formula.

### Features

- **Rolling.** `roll` throws a `DiceError` on a wrong formula, `tryRoll` gives `{ ok }` instead, `rollTotal` always gives a number, and `check` reads a formula without rolling it. `rollAsync` loads saved formulas and tables that arrive late.
- **Results.** A total (or a list of totals), a line of text, the dice with their faces, every random number used, and a tree (`trace`) that says how each part was worked out, in plain JSON. Each result says which roll and which thrown dice it comes from (`rollId`, `thrownIds`).
- **Editing a roll** (D61). `edit` gives a result as a list of parts. Change it and roll it again: the dice that fell stay, and only what is missing is rolled. `preview` says what happens to each die before that. See [Editing a roll](docs/guides/editing-a-roll.md).
- **Dice from outside** (D59). With `rollDice`, an interface rolls 3D dice, or a person types the faces, and the engine does the rest. See [the guide](docs/guides/dice-from-outside.md).
- **Configuration.** Layers (package, global, engine, call), `configure`, and `createEngine` for an engine of its own. Limits for formulas of people you do not trust, each with a ceiling.
- **Random numbers.** `Math.random` by default, Web Crypto with `random.crypto()`, sources with a seed, a saved state and `fork`, and fixed sequences for tests.
- **Names, tables, functions and modifiers** of your own.
- **Errors.** Every failure has a code, its values and an English text, so a program can write its own.
- **Tree-shaking.** A program that imports only a helper does not get the engine in its bundle.

### Site and documentation

- A [playground](https://paulosincos.github.io/diceglot/): write a formula, pick a notation, and see the result from the total down to each die. A roll can be edited, and shared with a link.
- The [API reference](https://paulosincos.github.io/diceglot/api/), the getting started page, the guides and the page of each notation.
- [docs/safeguards.md](docs/safeguards.md) lists every limit and why it is there, and [docs/decisions.md](docs/decisions.md) records the choices of design.
