# The RPG Dice Roller notation

This is the notation of the JavaScript library [RPG Dice Roller](https://github.com/dice-roller/rpg-dice-roller) (`@dice-roller/rpg-dice-roller`), version 5.5.4. A program picks it with `notation: rpgdiceroller`. It has dice, modifiers, groups, functions and comments. It has no names, tables, inline rolls or lists of results.

**It is not [Dice Roller](diceroller.md)**, the Obsidian plugin, whose name in the code is `'obsidiandiceroller'`. The two have almost the same name and are two projects, and many formulas mean something else in each one: `4d6r` rerolls a 1 once there, and until it is not a 1 here. `4d6r1` is right there and an error here, where the number needs a comparison: `4d6r=1`.

You do not need to program to read the first part of this page. The part about [parity](#the-parity-rule) and the [grammar](#grammar-for-developers) are for developers. What all the notations share (limits, highlight, average, breakdown) is on the [notations page](index.md), and the [cheat sheet](../cheatsheet.md) has a table for this notation.

## In short, for players

| Formula | What it does | Try it |
| --- | --- | --- |
| `2d6+3` | rolls two 6-sided dice and adds 3 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2KzM&n=rpgdiceroller) |
| `4d6kh3` | rolls four d6 and keeps the three highest | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2a2gz&n=rpgdiceroller) |
| `4d6dl1` | rolls four d6 and drops the lowest | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2ZGwx&n=rpgdiceroller) |
| `3d6!` | the highest face gives one more die | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IQ&n=rpgdiceroller) |
| `3d6!!` | the same, and the new die is added to the first | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2ISE&n=rpgdiceroller) |
| `3d6!p` | the same as `!`, and each new die loses 1 (a penetrating die) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IXA&n=rpgdiceroller) |
| `4d6r=1` | rerolls while the die shows 1; `4d6ro=1` rerolls once | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2cj0x&n=rpgdiceroller) |
| `4d6u` | four different values: an equal one is rolled again | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2dQ&n=rpgdiceroller) |
| `4d6min2` | a die below 2 becomes 2; `max5` is the opposite | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2bWluMg&n=rpgdiceroller) |
| `6d10>=8` | counts the dice that show 8 or more | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NmQxMD49OA&n=rpgdiceroller) |
| `6d10>=8f=1` | the same, and each 1 takes one success away | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NmQxMD49OGY9MQ&n=rpgdiceroller) |
| `1d20cs>=19` | a 19 is a critical success too | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQyMGNzPj0xOQ&n=rpgdiceroller) |
| `4dF` | four Fate dice; `4dF.1` is the variant with one plus and one minus | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGRG&n=rpgdiceroller) |
| `{4d6, 3d8}kh1` | rolls the two and keeps the higher total | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ezRkNiwgM2Q4fWtoMQ&n=rpgdiceroller) |
| `floor(1d20/2)` | half of a d20, rounded down | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=Zmxvb3IoMWQyMC8yKQ&n=rpgdiceroller) |
| `1d20+5 # attack` | a roll with a comment | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQyMCs1ICMgYXR0YWNr&n=rpgdiceroller) |

## What this notation does

- **Dice:** `d6` is one die, `d%` has 100 faces, and `dF` is the Fate die (`dF.2` is the same). `dF.1` is a die of six faces with one -1, four 0 and one +1. The `d` is lower case. There is no `0d6` and no `02d6`.
- **A calculated count or calculated faces** have only numbers, in parentheses: `(2+1)d6`, `1d(2*3)`. A fraction is cut: `(5/2)d6` rolls two dice. `(1d4)d6` is an error.
- **Modifiers** come right after the die, with no space. They run in an order of their own, and not in the written one: `min`, `max`, `!`, `r`, `u`, `k`, `d`, the target, `cs`, `cf` and `s`. So `4d6kh3!` is the same as `4d6!kh3`.
- **A modifier written twice:** the last one replaces the first, as in `4d6r=1r=2`. `kh` and `kl` are two modifiers, and so are `dh` and `dl`. `k` alone is `kh`, and `d` alone is `dl`.
- **A comparison** is `=`, `!=`, `<>` (the same as `!=`), `<`, `>`, `<=` or `>=` and a number, which can have a minus and decimals. After `!`, `r`, `u`, `cs` and `cf` it says when they act: `3d6!>=5`, `4d6r<3`. Alone, it is a target that counts dice: `5d6>4`. A failure comes right after a target: `5d6>4f=1`.
- **`4d6!=3`** explodes on 3, because the `!` is read first. For a target of "not 3", write `4d6<>3`.
- **Without a comparison**, `!` acts on the highest face, `r` on the lowest, `cs` marks the highest and `cf` the lowest.
- **`u`** rolls a die again while its value came out before in the same term. `uo` does it only once. With a comparison, only the values that meet it have to be different.
- **An explosion, a reroll or a `u`** acts at most 1000 times on a die ([S67](../safeguards.md)).
- **Groups**, `{...}`, take `k`, `d`, a target and `s`. With one expression, `k` and `d` act on its dice: `{4d6+2d8}kh3`. With more, they act on the total of each one. **A target always compares totals**, with one expression too: `{4d6}>13` is 1 when the four dice add to more than 13, and `4d6>3` counts dice. `s` puts the dice of each expression in order in the breakdown. A group cannot have another group inside.
- **Functions:** `abs`, `ceil`, `cos`, `exp`, `floor`, `log`, `round`, `sign`, `sin`, `sqrt` and `tan` take one argument, and `max`, `min` and `pow` take two. They are in lower case, and the parenthesis comes right after the name.
- **Calculations** use `+`, `-`, `*`, `/`, `%` and `^` or `**` for the power. The remainder has the sign of the second number, and not of the first: `-7%3` is 2.
- **Comments and labels:** `[...]` and `/*...*/` are labels, and they stay in the breakdown. `#` and `//` start a comment that goes to the end of the line. The one at the end of the formula is the `comment` of the result.
- **Highlight:** one critical die is enough.
- **Dice from outside:** `5d4u` asks for five different values and a d4 has four, so a die is drawn again 1000 times. With [`rollDice`](../guides/dice-from-outside.md), a roll like this one can end with `tooManySteps`.

```ts
import { configure, random, roll, rollTotal, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const options = { notation: rpgdiceroller, random: random.seeded(3) } as const;
roll('4d6min2kh3 + 2 # damage', options).comment; // → 'damage'
rollTotal('-7%3', { notation: rpgdiceroller }); // → 2
rollTotal('4d6kh3', { notation: rpgdiceroller, average: true }); // → 10.5
```

## The parity rule

1. **What the library gives** for a formula, with the same random numbers, is the rule: the same total and the same number of draws.
2. **What it refuses** is an error here too, unless it is in the list of extensions below.
3. **A clear defect is not copied**, and neither is a result that no notation of diceglot has, such as Infinity. Each one is in the table below.

[recorded.json](https://github.com/paulosincos/diceglot/blob/main/tests/fixtures/rpgdiceroller/recorded.json) has what the library gave for about 2 000 rolls and 150 wrong formulas, all of them written or generated by us, and [parity-rpgdiceroller.test.ts](https://github.com/paulosincos/diceglot/blob/main/tests/parity-rpgdiceroller.test.ts) rolls them again. The parser and the evaluator are our own code. The library is not a dependency, and no part of it is in the package.

### Differences that stay

Each one has a test in `differences`, in the same file:

| Written | RPG Dice Roller 5.5.4 | Here |
| --- | --- | --- |
| `4d6kh5`, `4d6dh5` | with more dice to keep or drop than there are, keeps or drops only 1 | keeps or drops all |
| `(1-1)d6` | rolls 1 die | error: no dice |
| `4dF^2` when the dice give -4 | -16: the text `-4^2` takes the place of the dice | 16 |
| `1/0`, `7%0` | Infinity and 7 | error (`divZero`) |
| `sqrt(0-1)`, `log(0)`, `(0-8)^(1/3)` | 0, -Infinity and the real part of a complex number | error (`notFinite`) |
| `10/3` | 3.33: a total has 2 decimals | not rounded |
| `{max(2d6, 5)+1d6}kh1` | the `kh1` takes the dice inside `max`, `min` and `pow` too | only the dice outside them |
| `1000d6` | error: at most 999 dice | the [limit](index.md#limits) of the configuration |
| `1d1!` | error: a die of one face cannot explode | explodes 1000 times |

Also different, with no test of their own: the breakdown is the one of diceglot, where the expressions of `{2d6, 1d8}s` stay as they were written and only their dice are sorted, and huge numbers and remainders of fractions can differ in the last digits. A calculation in a group that is not valid with all the dice is an error, even when the dice that stay would make it valid: with the dice 6, 4, 2 and 2, `{sqrt(10-4d6)}kh1` gives `notFinite`, and the library gives 2. Write the choice beside the dice: `sqrt(10-4d6kh1)`.

A remainder is exact only while the division has at most 16 digits, as in the library: `1000000000*1000000000%7` is 0 in both, and the real one is 1.

### Extensions

The library refuses these, and they work here:

- a minus before anything, and not only before a number: `-1d6`, `-(1d6+2)`. So any [part](../guides/editing-a-roll.md) of a roll can be the first one;
- parentheses inside a calculated count, or with one number: `(1+(1+1))d6`, `(3)d6`;
- spaces before and after the formula;
- a comment or a label after any term, and an empty one: `2 [bonus] + 1d6`.

## Grammar, for developers

```
formula     := expr
expr        := term (('+' | '-') term)*
term        := signed (('*' | '/' | '%') signed)*
signed      := ['-'] power
power       := factor (('^' | '**') signed)?           right associative
factor      := (call | die | number | '(' expr ')' | group) note*
call        := function '(' expr [',' expr] ')'
die         := [count] 'd' (count | '%' | 'F' ['.' ('1' | '2')]) dieMod*
count       := integer from 1 | '(' calculation of numbers ')'
dieMod      := ('!' | '!!') ['p'] [compare] | ('r' | 'ro' | 'u' | 'uo') [compare]
             | ('cs' | 'cf') [compare] | ('min' | 'max') ['-'] number | groupMod
group       := '{' expr (',' expr)* '}' groupMod*      no group inside
groupMod    := ('k' | 'kh' | 'kl' | 'd' | 'dl' | 'dh') integer from 1
             | compare ['f' compare] | 's' | 'sa' | 'sd'
compare     := ('=' | '!=' | '<>' | '<' | '>' | '<=' | '>=') ['-'] number
note        := '[' text ']' | '/*' text '*/' | ('#' | '//') text to the end of the line
```

Spaces and line breaks can go around the operators, inside the parentheses and around the commas, and nowhere else.
