# Notations

A **notation** is a way of writing a roll, such as `4d6kh3` ("roll four six-sided dice and keep the highest three"). This page helps you choose one and lists what every notation shares. You do not need to know how to program to read the pages about the notations: each one explains what a formula does, with an example and a "Try it" link that opens the [playground](https://paulosincos.github.io/diceglot/) with the formula ready to roll.

| Notation | Name | Good for |
| --- | --- | --- |
| [Dice Roller (Obsidian)](diceroller.md) | `'obsidiandiceroller'` | The formulas of the Obsidian plugin Dice Roller (version 11.4.2). It has saved formulas and digit dice (`1d66%`). |
| [RPG Dice Roller (JS)](rpgdiceroller.md) | `'rpgdiceroller'` | The formulas of the JavaScript library RPG Dice Roller (version 5.5.4), used by many bots and apps: groups, functions, penetrating dice, unique dice, a lowest and a highest value. |
| [Basic](basic.md) | `'basic'` | Simple rolls only, such as `1d6+2` and `(1d6+2)*2`: dice, whole numbers, `+`, `-`, `*`, `/` and parentheses. Anything else is an error. |

**Dice Roller and RPG Dice Roller are two projects**, with two notations. On this site, "Dice Roller" alone is always the Obsidian plugin.

There are more in **packages of their own**, such as the narrative dice of Genesys and Star Wars in [diceglot-narrative](https://github.com/paulosincos/diceglot-narrative): the [README](https://github.com/paulosincos/diceglot#notations) lists them. You can also [write your own](../guides/writing-a-notation.md).

Short on time? The [cheat sheet](../cheatsheet.md) has the most used formulas of each notation on one page, and the [glossary](../glossary.md) explains the words.

## Choosing a notation

A program that uses diceglot imports the notations it wants and gives them to the `notation` option, as in `createEngine({ notation: [rpgdiceroller, obsidiandiceroller] })`; the [configuration guide](../guides/configuration.md#notations) says how. The first one reads, and a call can ask for another by its name. With `'auto'` before them, diceglot asks each notation whether it knows the formula by its look, as dice with letters of their own do, and else the first one reads it. The ones of the package look alike, so `'auto'` never chooses between them.

If a formula is wrong in one notation but right in another, the error says so, and the program can offer to read it in the other one. A notation says whether it may be offered: Dice Roller may, and RPG Dice Roller and Basic may not.

A word on **extensions**: where a page says "extension", the feature is not in the plugin or the library the notation comes from, and diceglot adds it. An extension never changes what a formula that already works means there.

## What every notation shares

### Calculations

A notation says which signs it has, and how it writes the remainder and the power.

- **`/`** does not round: `7/2` is 3.5. To round, use a [function](../guides/what-the-engine-does.md#functions), where the notation has them.
- **The remainder** has the sign of the first number, unless the notation says that it is the one of the second. It accepts decimals.
- **Dividing by zero** is an error, even in the middle of a calculation.

### Names and labels

- **A name** is a saved formula or a number that the program gives through `resolve`. It is worth what the formula gives, including a list. Example: with `attack` saved as `1d20+5`, the formula `attack+2` rolls the d20 and adds 7.
- **An unknown name** is an error only when rolling. `check` does not check names, because only the program knows them.
- **A label**, `[text]` in RPG Dice Roller, is a comment that shows in the breakdown.
- **A label at the end of an argument** of a function or a group names the results of that argument, in a notation that says so: `each({1d20+5[Attack], 2d6+3[Damage]})` then shows `Attack: 25, Damage: 10`.
  - The name goes along with the result in the next calculations: `each({1d20[Attack], 2d6[Damage]})+2` still has both names.
  - In a calculation between two named results, the one on the left stays.
  - When the argument is opened into dice, the name is not repeated on each one: `each(2d6[Fire])` shows `2, 5`.
  - `max` and `min` return the chosen result with its name. A group that adds or counts loses the names.
  - A label outside an argument, even at the end of the formula, only shows in the breakdown.

### Highlight

Every result has a highlight: `max` (green), `min` (red), `mixed` (blue) or none. It tells a player "that was a critical success" or "that was a critical failure". In most notations, **one critical die is enough**; in Dice Roller, all of them have to be critical. Only the kept dice that go into that result count.

1. **Critical success:** the final value of the die is the highest face or, if it has `cs`, it meets one of the `cs`.
2. **Critical failure:** the final value is the lowest face or, if it has `cf`, it meets one of the `cf`.
3. Only successes give `max`; only failures give `min`; both, on the same die or on different dice, give `mixed`.
4. **A function can give a highlight of its own,** as `wild` and `hunger` do. It takes the place of the one of the dice, and a [note](../guides/errors.md#notes-of-an-outcome) says what happened.

- **`cs` replaces the default critical,** and `cf` the default failure. In `1d20cs=10`, the 20 is not critical, but the 1 is still a failure.
- **A Fate die** is only critical with `cs` or `cf`.
- **With `!!`**, the sum counts: `1d6!!` with 6 and 5 is 11 and is not critical.
- **Counts** also have a highlight, from their dice. In [Dice Roller](diceroller.md), they have none.
- **The dice of an [inline roll](../guides/what-the-engine-does.md#inline-rolls)** used as a value count for the result around it.
- **A function can set the highlight**, even "no highlight", as `wild` and `bonus` do. Then only the marks of the functions of that result count, and not the dice.

In a list, the whole result only has a highlight when all the items have the same one.

`1d20cs=10`: [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQyMGNzPTEw&n=rpgdiceroller)

### Average

With the `average` option, every die is worth the average of its faces: `1d6` is 3.5. `min` and `max` change the faces first: `1d6min5` is 31/6, the average of 5, 5, 5, 5, 5 and 6. Explosion, reroll, unique and `cs`/`cf` are ignored. A count of successes gives `noAverage`, and a table gives `averageTable`. There is no highlight and no critical failure. Where a whole number is needed, such as the count of the dice, the average is rounded.

**It is not always the average of many rolls.** Keep, drop and functions work with the average of each die. `2d20kh1` is 10.5, as one d20 is, and many rolls of it give about 13.8. `1d6!` is 3.5, and many rolls give 4.2.

[Dice Roller](diceroller.md) is different in two things: it adds the dice of a count of successes, and it cuts the count of the dice and does not round it.

```ts
import { configure, rpgdiceroller, rollTotal } from 'diceglot';

configure({ notation: rpgdiceroller });

rollTotal('1d6', { average: true }); // → 3.5
rollTotal('2d6+3', { average: true }); // → 10
```

### Breakdown

The breakdown is the text of the formula with each rolled part replaced by what came out. Spaces, signs, labels and free text stay as they were written.

| Part | How it shows |
| --- | --- |
| a die, with its modifiers | `[5, 2d, 6, 3]` |
| an inline roll, as a value | in parentheses, with the breakdown inside: `([3, 4])` |
| group modifiers | they disappear: `{[3d], [6!, 2]}` |
| the number of a name | the value |
| a saved formula | its breakdown; in parentheses if it is a calculation (`+ - * / % **` or a sign) and is not alone |
| a table | the drawn cell: the number, the breakdown of the formula (as a saved formula) or the text |
| an argument rolled many times | one roll at a time, separated by `; ` |
| dice that a function rolls by itself | `[...]` after the `)` |

The marks after a value, in the order they happen: `^` raised by `min`, `v` lowered by `max`, `r` rerolled, `!` exploded, `d` dropped, `*` success, `-` failure, `m` equal to another. A die that a function did not use in the result also gets `d`. A die used by many results only gets `d` if none of the kept ones uses it. When a group counts, the `*` and `-` marks inside it give way to the marks of the count outside. A face replaced by a reroll does not show.

In a group that compares **totals**, the `*` or `-` mark only shows when the element has a single kept die.

### Limits

A formula from a stranger could keep a computer busy, so every roll has limits. A program can lower them, and raise them up to a ceiling (see the [configuration guide](../guides/configuration.md) and the [safeguards](../safeguards.md)).

| Limit | Value | Error |
| --- | --- | --- |
| dice per formula, with explosions, rerolls and saved formulas. Each rolled argument, each table drawn and each saved formula used also count 1. In Dice Roller, a saved formula does not count, and its dice do. | 10,000 | `tooManyDice` |
| results in a list | 100 | `tooManyResults` |
| size of the formula | 1,000 characters | `tooLong` |
| expressions inside expressions, counting the signs | 100 | `tooDeep` |
| names inside names, and table cells that are formulas | 10 | `namesTooDeep`, or `selfRef` when one is inside itself |
| saved formulas used in a roll, and table cells that are formulas | 1,000 | `tooManyNames` |
| a written number | 1,000,000,000 | `tooLarge` |

A result that is not a finite number gives `notFinite`.

### Where the rules come from

The rules of the pages of the notations are checked by tests, against the documentation of the plugin and rolls recorded from the library: see the [test data](https://github.com/paulosincos/diceglot/blob/main/tests/fixtures/README.md).
