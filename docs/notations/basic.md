# The basic notation

Dice and whole numbers, added and subtracted, such as `1d6+2`, and nothing else. A program picks it with `notation: basic`. It is for a program that wants simple formulas only, and for a player who has never written one: everything it reads is on this page.

It is not the notation of another program. It is the part that dice rollers have in common. A formula that is right here gives the same roll in Dice Roller, and in RPG Dice Roller too when it reads it: that one refuses a `D` in upper case, a `+` before the first term, `0d6` and `02d6`.

What all the notations share (limits, highlight, average, breakdown) is on the [notations page](index.md), and the [cheat sheet](../cheatsheet.md) puts the most used formulas side by side.

## In short, for players

| Formula | What it does | Try it |
| --- | --- | --- |
| `1d6+2` | rolls one 6-sided die and adds 2 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ2KzI&n=basic) |
| `d20` | rolls one d20: with no number before it, it is one die | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDIw&n=basic) |
| `2d6-1` | rolls two d6, adds them, and takes 1 away | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2LTE&n=basic) |
| `1d8 + 2d6 + 3` | adds dice of more than one kind, and a bonus | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ4ICsgMmQ2ICsgMw&n=basic) |
| `d100` | a number from 1 to 100 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDEwMA&n=basic) |

## What this notation does

- **Dice:** `2d6` is two dice of six faces. The number of dice can be left out, and the number of faces cannot. The `d` can be in upper case.
- **Numbers** are whole: `5`, and not `1.5`.
- **Calculations** are `+` and `-`, from left to right. The first term can have a sign too, as in `-1d4+10`.
- **Spaces** can go around a sign, and before and after the formula. They cannot go inside a die: `1 d6` is an error.
- **Highlight:** one critical die is enough.

```ts
import { basic, createEngine, random } from 'diceglot';

const engine = createEngine({ notation: basic, random: random.sequence([0.5, 0, 0.99]) });
engine.roll('1d6+2').text; // → '1d6+2 = [4]+2 = 6'
engine.roll('d4 + d8 - 1').text; // → 'd4 + d8 - 1 = [1] + [8] - 1 = 8'
```

## What it does not read

All of these are errors that say where the problem is:

| Written | What to do |
| --- | --- |
| `4d6kh3`, `3d6!`, `5d6>=4` | Modifiers and counts are in the [other notations](index.md). |
| `2*3`, `1d6/2`, `(1d6+1)` | There is no multiplication, division or parentheses. |
| `d%`, `4dF` | Write `d100`. There are no Fate dice. |
| `max(1d6, 1d8)`, `strength+1` | There are no functions and no names, not even the ones that the program adds. |
| `1d6 # attack` | There are no comments and no labels. |

An engine that has Dice Roller too can offer it for a formula that is an error here: see [`otherNotation`](../guides/errors.md).

```ts
import { basic, createEngine, obsidiandiceroller } from 'diceglot';

const engine = createEngine({ notation: [basic, obsidiandiceroller] });
const result = engine.tryRoll('4d6kh3');
result.ok ? null : result.error.text; // → '"k" does not fit at position 4.'
result.ok ? null : result.otherNotation; // → 'obsidiandiceroller'
```

## Grammar, for developers

```
formula  := [sign] term (sign term)*
term     := number | [number] 'd' number      at least one face
sign     := '+' | '-'
number   := digit digit*                      at most 1 000 000 000
```

Spaces can go before and after a sign, and at the two ends of the formula.
