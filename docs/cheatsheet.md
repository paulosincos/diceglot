# Cheat sheet

One page for players: the formulas you will use most, side by side. Each row says what the formula does, and "Try it" opens the [playground](https://paulosincos.github.io/diceglot/) with the formula ready to roll. For the full rules, follow the link of each notation: [Basic](notations/basic.md), [Dice Roller](notations/diceroller.md) and [RPG Dice Roller](notations/rpgdiceroller.md). New to the words? See the [glossary](glossary.md). To choose a notation, see the [notations page](notations/index.md).

## Basic

The usual arithmetic with dice in it, and nothing else. Full page: [Basic](notations/basic.md).

| Formula | What it does | Try it |
| --- | --- | --- |
| `2d6+3` | two d6 plus 3 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2KzM&n=basic) |
| `d6` | a single d6 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDY&n=basic) |
| `1d8 + 2d6 - 1` | dice of more than one kind, and a penalty | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ4ICsgMmQ2IC0gMQ&n=basic) |
| `(1d6+2)*2` | a d6 plus 2, doubled | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=KDFkNisyKSoy&n=basic) |
| `1d6/2` | half of a d6, not rounded | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ2LzI&n=basic) |
| `d100` | a number from 1 to 100 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDEwMA&n=basic) |

## Dice Roller (Obsidian)

The notation of the Obsidian plugin Dice Roller. Full page: [Dice Roller](notations/diceroller.md).

| Formula | What it does | Try it |
| --- | --- | --- |
| `2d6+3` | two d6 plus 3 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2KzM&n=obsidiandiceroller) |
| `d6` | a single d6 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ZDY&n=obsidiandiceroller) |
| `3d` | three dice of 100 faces (a program may change the default) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q&n=obsidiandiceroller) |
| `4d6kh3` | roll four d6, keep the three highest | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2a2gz&n=obsidiandiceroller) |
| `4d6dl1` | drop the lowest die | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2ZGwx&n=obsidiandiceroller) |
| `3d6!` | explode on the highest face | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IQ&n=obsidiandiceroller) |
| `3d6!!` | compound explosion | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2ISE&n=obsidiandiceroller) |
| `3d6r` | reroll 1s, once | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2cg&n=obsidiandiceroller) |
| `3d6r=2` | reroll 2s, once: the number alone (`r2`) is how many times | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2cj0y&n=obsidiandiceroller) |
| `5d6>4` | count dice that are above 4 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NWQ2PjQ&n=obsidiandiceroller) |
| `5d6>=4` | count dice that are 4 or above | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NWQ2Pj00&n=obsidiandiceroller) |
| `4dF` | four Fate dice | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGRG&n=obsidiandiceroller) |
| `1d[3,5]` | a die whose faces go from 3 to 5 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWRbMyw1XQ&n=obsidiandiceroller) |
| `1d66%` | a digit die: tens and units, from 11 to 66 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQ2NiU&n=obsidiandiceroller) |
| `2^3` | power (8) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=Ml4z&n=obsidiandiceroller) |

## RPG Dice Roller (JS)

The notation of the JavaScript library RPG Dice Roller, which is another project. Full page: [RPG Dice Roller](notations/rpgdiceroller.md).

| Formula | What it does | Try it |
| --- | --- | --- |
| `2d6+3` | two d6 plus 3 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MmQ2KzM&n=rpgdiceroller) |
| `4d6kh3` | roll four d6, keep the three highest | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2a2gz&n=rpgdiceroller) |
| `4d6dl1` | drop the lowest die | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2ZGwx&n=rpgdiceroller) |
| `3d6!` | explode on the highest face | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IQ&n=rpgdiceroller) |
| `3d6!!` | compound explosion | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2ISE&n=rpgdiceroller) |
| `3d6!p` | penetrating explosion: each new die loses 1 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=M2Q2IXA&n=rpgdiceroller) |
| `4d6r=1` | reroll 1s | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2cj0x&n=rpgdiceroller) |
| `4d6u` | four different values | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2dQ&n=rpgdiceroller) |
| `4d6min2` | a die is worth at least 2 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NGQ2bWluMg&n=rpgdiceroller) |
| `5d6>4` | count dice that are above 4 | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NWQ2PjQ&n=rpgdiceroller) |
| `5d6>4f=1` | the same, and each 1 takes one away | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=NWQ2PjRmPTE&n=rpgdiceroller) |
| `1d20cs>=19` | a 19 is critical too | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=MWQyMGNzPj0xOQ&n=rpgdiceroller) |
| `{4d6, 3d8}kh1` | group: keep the higher total | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=ezRkNiwgM2Q4fWtoMQ&n=rpgdiceroller) |
| `floor(1d20/2)` | round down (also `ceil`, `round`, `abs`) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=Zmxvb3IoMWQyMC8yKQ&n=rpgdiceroller) |
| `2^3` | power (8) | [Try it](https://paulosincos.github.io/diceglot/#v=1&f=Ml4z&n=rpgdiceroller) |
