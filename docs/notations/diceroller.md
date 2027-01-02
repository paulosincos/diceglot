# The Dice Roller notation

This is the notation of the Obsidian plugin [Dice Roller](https://github.com/javalent/dice-roller), version 11.4.2. A program picks it with `notation: obsidiandiceroller`. It is not [RPG Dice Roller](rpgdiceroller.md), a JavaScript library with a notation of its own. It has no groups, functions, tables, inline rolls or free text. Spaces and `{}` are ignored.

You do not need to program to read the first part of this page. The part about [parity](#the-parity-rule) and the [grammar](#grammar-for-developers) are for developers. What all the notations share (limits, highlight, average, breakdown) is on the [notations page](index.md), and the [cheat sheet](../cheatsheet.md) has a table for this notation.

## In short, for players

| Formula | What it does | Try it |
| --- | --- | --- |
| `2d6+3` | rolls two 6-sided dice and adds 3 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2KzM&n=obsidiandiceroller) |
| `4d6kh3` | rolls four d6 and keeps the three highest | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2a2gz&n=obsidiandiceroller) |
| `3d6!` | the highest face gives one more die | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IQ&n=obsidiandiceroller) |
| `3d6r` | rerolls a 1, once | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2cg&n=obsidiandiceroller) |
| `3d6r=2` | rerolls a 2; `3d6r<3` rerolls a 1 and a 2 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2cj0y&n=obsidiandiceroller) |
| `5d6>4` | counts the dice that show more than 4 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NWQ2PjQ&n=obsidiandiceroller) |
| `4dF` | four Fate dice | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGRG&n=obsidiandiceroller) |
| `d6`, `3d` | the count or the faces can be left out: one die, or 100 faces by default | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q&n=obsidiandiceroller) |
| `1dS` | the three d6 of the AGE games: see [the Stunt dice](#the-stunt-dice) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWRT&n=obsidiandiceroller) |
| `1d66%` | a "digit die": one d6 for the tens and one for the units, from 11 to 66 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ2NiU&n=obsidiandiceroller) |

## What this notation does

- **Count and faces left out:** `d6` is one die and `3d` has 100 faces. A program can change them with `notation: obsidiandiceroller.with({ count, faces })`, each a whole number from 1 to 1 000 000 000; anything else throws a `RangeError`, and nothing means 1 die and 100 faces. `%` is always 100, `F` alone uses `count`, and they also count in the target (`3d6>1d`) and in a saved formula.
- **Spaces are ignored in any place, between two numbers too:** `1d20 5` is `1d205`, one die of 205 faces. If you forgot a `+`, no error says so.
- **`{` and `}` are ignored** in any place, and they are not a group. The breakdown has the dice in the place of the whole term, from its first character to its last modifier, so a `}` before a modifier leaves with it: `{4d6}kh3` shows `{[3, 5, 1d, 6]`. It is so in the recorded results, which do not change ([S11](../safeguards.md)).
- **A lone `F`** is `1dF`, when no letter, digit or `_` follows it. `Foo` and `F1` are names.
- **A rolled target** (`5d6>1d6`) is drawn again for each die that is checked, from left to right, with all the conditions in the written order. In `!` and `r`, it is drawn at each check. With the count written, the target can leave out the faces (`3d6>1d`, with 100 faces) or choose them (`3d6>1d[1,3]`). A target that is a number draws nothing.
- **A single die in the term:** `k`, `kh`, `kl`, `dl` and `dh` do not act. `1d20dl1` gives the value of the die. The extra dice of explosions and the dice already dropped count: `1d6!dl1` with 6 and 2 has two dice and drops the 2.
- **A repeated modifier:** `!`, `!!`, `r`, `u` and `s` exist once per die. The last one replaces the previous one and stays in the place of the first, with only its own conditions: `1d6!3!1` explodes once. `!` and `!!` are different kinds. `k`, `kh`, `kl`, `dl` and `dh` work in the written order.
- **The `i`** (no limit, up to 100 times) also works before another modifier: `4d6rikh3`. `4d6rix` is still an error.
- **A parenthesis with a dice term** accepts modifiers after it, as the term does: `(4d6)kh3` and `(4d6!)kh3` are worth `4d6kh3` and `4d6!kh3`, and `(4d6!)!` is the repeated `!`. `(4d6+1)kh3`, `(2d6)>3` and `(4d6>3)kh2` are still errors.
- **Digit 0 in `dX%`:** it is always 0 and draws nothing. `1d20%` gives 10 or 20, and `1d100%` gives 100. Zeros on the left are not dice: `1d06%` is a d6, and only zeros (`1d00%`) are worth 0.
- **The Fate die** accepts modifiers with a letter: `4dFkh2`, `4dFr`, `4dFs`, `4dFu`, `4dFdl1`. Without a count, `dF` followed by a letter is a name.
- **A tie when keeping or dropping:** among equal dice, the first written one always stays. `2d20kh1` and `2d20dl1` with 7 and 7 give `[7, 7d]`.
- **A result that is not finite** (`2^1024`, `(-8)^(1/3)`) is `notFinite`.
- **The number after `!`, `!!`, `r` is how many times, and not a face:** `r1` is `r`, one reroll, and `3d6r2` rerolls each 1 up to twice. Which faces they act on comes as a comparison: `3d6r=2`, `3d6r<3`, `3d6!>=5`. Without one, `r` acts on the lowest face, and the explosions on the highest.
- **A calculated count:** a fraction is cut, so `(5/2)d6` rolls two dice. Below zero, the dice are subtracted: `(1-3)d6` with 4 and 4 is -8. Zero rolls nothing.
- **A condition cannot have a negative number.** `=-` is an operator, which takes one away for each die that meets it: `4dF=-1` takes one away for each 1, and does not count the -1. `4dF>=-1` is an error.
- **Highlight:** it only counts if all the dice that count are critical, and one is not enough. The dice of a count (`2d6>5`), Fate dice, digit dice, Stunt dice and dice of one face have no part in it. The dice of a saved formula do not count, and a formula that is only its name has no highlight.

Calculations here use `+`, `-`, `*`, `/` and `^` for the power (`2^3` is 8), and have no remainder.

### The d66 dice

| Formula | What it is | Try it |
| --- | --- | --- |
| `d66` | a die with 66 faces | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDY2&n=obsidiandiceroller) |
| `d66%` | a digit die: one d6 for the tens and one for the units (`[5, 4]` is 54), from 11 to 66 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDY2JQ&n=obsidiandiceroller) |
| `d606%` | a digit die with three digits: the 0 is always 0 and draws nothing, so it takes two draws | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDYwNiU&n=obsidiandiceroller) |

RPG Dice Roller reads `d66` in the same way, and not the other two, where `%` is the remainder.

```ts
import { obsidiandiceroller, rollTotal } from 'diceglot';

rollTotal('1d66', { notation: obsidiandiceroller, average: true }); // → 33.5
rollTotal('1d66%', { notation: obsidiandiceroller, average: true }); // → 38.5
```

### The Stunt dice

`1dS` (or `dS`) rolls three d6 and adds them. The last one is the Stunt die. When two of the three show the same face, the face of the Stunt die is how many Stunt Points there are, and a note says it. The Stunt die shows with an `S`: `[4, 4], 2S = 10` has 2 Stunt Points. The number before `dS` can only be 1, and it takes no modifiers and no conditions.

## The parity rule

1. **What its documentation says** is the rule.
2. **Where it is silent, what the 11.4.2 code does** is the rule.
3. **A clear defect is not copied:** what goes against the documentation, makes the total zero or silently ignores what was written. Each one is in the table below, with the reason in [parity-diceroller-source.json](https://github.com/paulosincos/diceglot/blob/main/tests/fixtures/parity-diceroller-source.json).
4. **What it refuses or breaks** can be an extension of ours: `-1d6`, `2^-1`, `1.5`, `dF`, `dS`, `(1d4)dF`, `4d6sdl1`, `>d6`.

The examples of the documentation and what the code gives where it is silent are the tests of [parity-diceroller-source.test.ts](https://github.com/paulosincos/diceglot/blob/main/tests/parity-diceroller-source.test.ts). The other parity files of this notation only prove that nothing changed since their results were recorded, and are not the reference (see the [README of the fixtures](https://github.com/paulosincos/diceglot/blob/main/tests/fixtures/README.md)).

### Differences that stay

Each one has a test in `differences`, in the reference file:

| Written | Dice Roller 11.4.2 | Here |
| --- | --- | --- |
| `5d6>=5-=1` | `-=` never matches | it is worth -1, as documented |
| `1d[3,5]` | only 3 or 5 | from 3 to 5, as documented |
| `1d[3-5]` | 3 or 4 | from 3 to 5 |
| `2d6!!N` | up to N+1 extras | up to N, as documented |
| `4d6kh3>=4`, `4d6s>3`, `4d6u>3` | ignores the condition and adds | counts |
| `4d6kh3dl1`, `3d6dh1kh1` | the last `k`/`kh`/`dl` replaces the previous one, the same between `kl` and `dh`, and a group does not see what the other took out | they work in the written order |
| `2d6kl2`, `2d6dh0` | 0 | keeps all |
| a formula with more than 1,000 characters, or with more than 100 levels of expressions | no limit | error (`tooLong`, `tooDeep`) |
| `2d6dl3` | one die is left | drops all |
| `2d4!dl1` | drops extra dice | drops 1 |
| `(3-3)d6`, `0d6` | rolls 1 die | rolls none |
| `(1d4)d6` | broken: rolls `1d6` | a calculated count |
| `3d6=>4`, `=<` | never match | `>=` and `<=` |
| `1d[5,1,3]!` | explodes on the last written face | explodes on the highest |

Also different, with no test of their own:

- `1d0` gives `noFaces`, and `1d-5` is read as `1d` minus 5. Dice Roller reads `-5` as the number of faces.
- `1d20 1d8` and `2(3)` are errors here. In Dice Roller only the last one counts.
- A modifier or a condition on `1d66%` or `1dS` is an error here (`1d66%kh1` gives `modifiersRegular`, and `1dSkh1` gives `unknownModifier`). In Dice Roller they are ignored, and also after a number (`5>3`) or after a parenthesis with a calculation.
- An explosion with a rolled target (`1d6!>1d6`) draws the target at each check. In Dice Roller, the target is checked twice.
- `u` after `!`, with more dice than faces: here no die is replaced, because there are not different values for all of them. The rule of Dice Roller to give up is another.
- **An average ignores the conditions**, as in Dice Roller: `5d6>4` gives 17.5, the sum of five dice, and not how many are over 4. The count of the dice is cut: `(1d4)d6` has 2 dice, and not 2.5.
- `4d6kh3` with `average` uses the `kh3` (10.5 with three dice). In Dice Roller, the average ignores the `kh3`. `1dS` and `1d66%` with `average` give the average (10.5 and 38.5), and in Dice Roller they roll.
- The highlight: here it comes from the dice that count, and in Dice Roller the total is compared with the maximum and the minimum of the formula.

## Grammar, for developers

```
formula     := expr
expr        := term (('+' | '-') term)*
term        := unary (('*' | '/') unary)*
unary       := ('+' | '-') unary | power
power       := primary ('^' unary)?                    right associative
primary     := number | die | name | 'F' | '(' expr ')' dieMod*
die         := [count] 'd' [faces] dieMod* condition*
count       := integer | '(' expr ')'
faces       := integer | '%' | 'F' | 'S' | integer '%' | '[' list ']'
dieMod      := '!' [times] | '!!' [times] | 'r' [times] | 'k' ['h' | 'l'] [integer]
             | 'd' ('h' | 'l') [integer] | 's' ['a' | 'd'] | 'u'
times       := integer | 'i'
condition   := ('=' | '=!' | '<' | '>' | '<=' | '>=' | '=<' | '=>' | '-=' | '=-') target
target      := number | [integer] 'd' [simpleFaces]       a rolled target
```
