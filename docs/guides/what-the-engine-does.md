# What the engine does

A notation says how a roll is **written**. This page says what the engine **does** with what was written: the order of the steps on the dice, groups, lists of results, the functions, tables, inline rolls and symbols. It is the same for every notation, those of the package and [your own](writing-a-notation.md), but a notation writes only what it wants: its page says which of these it has.

The examples of this page are read by the [example notation](https://github.com/paulosincos/diceglot/tree/main/examples/my-notation) when none of the package writes them. It has names, tables and functions, and `myNotation` stands for any notation that has them.

## Steps on the dice

The dice of a term are thrown first, with their explosions and rerolls. What comes after acts on the dice that are there, one step after the other, in the order the notation gives:

| Step | What it does |
| --- | --- |
| explode | A die on the target stays, and one more is thrown. It can be a die of its own, be added to the same die, or lose 1. |
| reroll | A die on the target is thrown again. The face it had does not count. |
| unique | A die with a value that is already there is thrown again. |
| clamp | A die below the lowest value, or above the highest, becomes that value. |
| keep, drop | The highest or the lowest dice stay, or leave. |
| a modifier of the program | Whatever [it does](extending.md#modifiers). |
| count | The result is the number of dice that meet a target, less the failures. |
| match | Dice with the same value are marked, or counted. |
| sort | The order of the dice in the breakdown. |

- **Keeping more dice than there are** keeps all of them, and dropping more than there are drops all.
- **A die that left is not in the total**, but it is in the breakdown and in the result, marked.
- **A target can be a calculation, or have dice of its own.** The notation says when it is rolled: once for the term, or again for each die.
- **A die of the program, of a function or of a saved formula counts in the same [limits](configuration.md#limits)** as the ones that are written.

## Groups

A group joins expressions, to keep, drop or count them. With no step, it adds. The steps act one after the other, as they do on dice, and a count comes last.

- **With many expressions**, the steps act on the total of each one.
- **With one expression that has dice**, they act on its dice, and the calculation around them is done again with the ones that stayed. For a count, the notation says if it looks at each die or at the total of the expression (`counts`).
- **A group inside a group** of one expression is one piece, worth its total.
- **With an expression that gives a list**, they act on each result of the list.
- **To sort** changes only the breakdown: the dice of each expression go in order, and the expressions stay where they were written.
- **To count over a calculation**, the engine does it for each die, as if it were the only one. It needs one term of dice: with two, the error is `groupShape`.

```ts
import { createEngine, random, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: rpgdiceroller });
engine.roll('{2d6, 1d8}kh1', { random: random.sequence([0.5, 0.9, 0.1]) }).breakdown; // → '{[4, 6], [1d]}'
```

## Lists of results

An expression can give many results: a list. It stays open for the rest of the formula, and what comes after is done to each one.

```ts
import { createEngine, random } from 'diceglot';
import { myNotation } from './my-notation.ts';

const engine = createEngine({ notation: myNotation, random: random.seeded(1) });
engine.roll('repeat(3, 1d6) + 2').totals; // → [8, 3, 5]
engine.roll('max(repeat(3, 1d6)) + 2').total; // → 8
```

1. **A list and a number:** the calculation is done to each result.
2. **A die that is written once is rolled once.** In `repeat(3, 1d6)+1d4`, the same `1d4` is added to the three. For one each, write `repeat(3, 1d6+1d4)`.
3. **Two lists** of the same size are combined pair by pair. Of different sizes, the error is `listSizes`.
4. **A group, `max` and `min`** make one result of a list.
5. **There is no list inside a list**, and a list of one result is a number.
6. **Where only a number fits**, such as the count of the dice, a list is the error `listHere`.

## Functions

These functions are in the configuration, for a notation that has no functions of its own. The [configuration](configuration.md#how-a-layer-goes-over-another) can take them out, and add [others](extending.md#functions).

| Function | What it gives |
| --- | --- |
| `floor(x)`, `ceil(x)`, `round(x)`, `abs(x)` | Each result, rounded or without its sign. `round(2.5)` is 3, and `round(-2.5)` is -2. |
| `max(x, ...)`, `min(x, ...)` | The highest or the lowest result of all the arguments. On a tie, the first. |
| `repeat(n, x)` | `x`, rolled again `n` times: a list. |
| `each(x)` | The parts of `x`: a list. |
| `wild(trait, wild)` | A test of Savage Worlds. |
| `bonus(n)`, `penalty(n)` | A d100 with `n` bonus or penalty dice, as in Call of Cthulhu. |
| `hunger(normal, hunger, difficulty)` | A test of Vampire, fifth edition. The difficulty can be left out. |

### The parts that each opens

`each` is the opposite of a group: it opens one expression into many results.

| The argument | Its parts |
| --- | --- |
| a list | its results |
| a group of many expressions, with no count | each expression that was kept |
| dice, alone or in a group, with no bonus | each die that was kept. A die and the extra ones of its explosion are one part. In a notation that subtracts dice, as in `(1-3)d6`, their parts are below zero. |
| a value with no dice of its own | the value |
| dice with a bonus, `each(3d6+2)` | the error `notParts`: write `each(3d6)+2` |

### Savage Worlds with wild

`wild(3d8, 1d6)`, with dice that explode, is an attack of three dice and a wild die.

- Each die of the first argument is an attack, and the second is a single die (`oneWildDie`). Of all of them, the lowest leaves, and there is one result for each attack.
- A bonus goes outside: `wild(1d8, 1d6)+2`.

It is a **critical failure** when the two are true:

1. the wild die shows a natural 1;
2. more than half of **all the dice**, the wild die included, show a natural 1. Exactly half is not enough.

| Dice of the first argument | All the dice | A 1 is needed on |
| --- | --- | --- |
| 1 | 2 | the wild die and the other one |
| 2 | 3 | the wild die and 1 more |
| 3 | 4 | the wild die and 2 more |
| 4 | 5 | the wild die and 2 more |

- With a 1 and a 5 on the `2d8` of `wild(2d8, 1d6)`, and a 1 on the wild die, two of three dice show a 1: it is a critical failure. With a 1 on the two d8 and a 4 on the wild die, it is not.
- A natural 1 is the face of the die as it was rolled. The extra dice of an explosion are not in the count.
- The whole test fails: all the results have the highlight `min`, and the roll has the note `criticalFailure`. The totals are the same.
- An average is never a critical failure.

### Call of Cthulhu with bonus and penalty

`bonus(1)` rolls a d100 with one more die for the tens, and `penalty(2)` with two more. `n` goes from 1 to 10.

- Each die of the tens makes a total with the die of the units, and 00 with 0 is 100. `bonus` takes the lowest total, and `penalty` the highest. On a tie, the first.
- The tens that were not used show as dropped: `bonus(1)[70d, 40, 3]` is 43.
- The highlight is the one of a `1d100`: `max` for 100 and `min` for 1.
- With `average`, it is the real average: 34 for `bonus(1)`, and 67 for `penalty(1)`.

### Vampire with hunger

`hunger(4d10>=6, 2d10>=6)` is a test with four normal dice and two Hunger dice, and `hunger(4d10>=6, 2d10>=6, 3)` is the same with a difficulty of 3.

- It takes only d10 (`onlyD10`), and each die of 6 or more is a success. `hunger(4d10, 2d10)` gives the same result, and the `>=6` marks the successes in the breakdown.
- **Each pair of 10**, of any of the dice, is worth 4 successes and not 2, and is a critical. The roll has the note `criticalSuccess` and the highlight `max`, or the note `messyCritical` and the highlight `mixed` when one of the 10 of the roll is on a Hunger die.
- **A failure with a 1 on a Hunger die** has the note `bestialFailure` and the highlight `min`. It fails with fewer successes than the difficulty. With no difficulty, only a roll with no success is known to fail.
- One of the two can have no dice: `hunger(5d10, 0d10)`. A bonus goes outside: `hunger(4d10, 2d10)+1`. Inside it is the error `notParts`, also in a group or in a function, as in `hunger(max(4d10+1, 0), 2d10)`. After a target it can also be inside, where it is one more success for the difficulty: `hunger(4d10>=6+1, 2d10>=6, 3)`.
- There is no average (`noAverage`), as for any count of successes.

## Tables

A table draws a row of a table that the [program has](names-and-tables.md), and is worth what is in the cell. The engine looks at the text of the cell, in this order:

1. **A number** is that number. One with more than 9 digits before the point, or with a unit (`5 gp`), is a text.
2. **A formula that the program gives with the cell**, in `formula`, is rolled, with its own notation.
3. **A formula of the notation that asked for the table** is rolled, when the whole cell reads as one, it has a die, a table or a function, and its names are known. `2d6+3` is a formula. `Sword` and `2d6 goblins` are not.
4. **Anything else is a text.** It is a result alone or in a list, and in a calculation it is the error `notNumber`.

Drawing the row takes one random number, and counts as a die. A formula in a cell counts as a saved formula in the limits, and an error in it comes as `tableCell`, with the name of the table. With `average`, a table is the error `averageTable`.

## Inline rolls

An inline roll is an expression that is rolled on its own, inside another one, and is worth its total. It can be a value, the count of the dice, their faces or a target.

- **Its dice are not pieces of what is around it:** a group with an inline roll compares its total, and does not see its dice.
- **In the breakdown**, as a value, it is in parentheses, with its own breakdown inside. As a count, as faces or as a target, only its effect shows.
- **Its dice color the result**, when it is a value.

## Dice of symbols

A die can show symbols and not numbers. The notation gives the faces, and says which symbols cancel out, which count as another, and which give the highlight. The engine throws the dice, counts the symbols, and gives a `tally` ([Results](results.md#value-breakdown-highlight-and-notes)).

- The highlight is about what was rolled, before the symbols cancel.
- There is no average (`averageSymbols`), and a tally is no number for a calculation (`notNumber`).

## See also

- [What every notation shares](../notations/index.md#what-every-notation-shares): names, labels, highlight, average, breakdown and limits.
- [Write a notation](writing-a-notation.md), to give the engine a writing of your own.
- [Results](results.md), for what a roll gives back.
