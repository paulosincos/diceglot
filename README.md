# diceglot

A polyglot dice engine. It reads a basic notation for simple rolls, the notations of Dice Roller (the Obsidian plugin) and RPG Dice Roller (the JavaScript library), of Roll20, of Foundry VTT, of the Discord bots Avrae and Rollem, and of the narrative dice of Genesys and Star Wars with packages of their own, and the one that you write. You import the ones you want, and one evaluator rolls them all. It has no dependencies, and it runs in Node, in a browser and in a Worker.

- Try it in the [playground](https://paulosincos.github.io/diceglot/): write a formula, pick a notation, and see the result from the total down to how each part was rolled.
- Read the [documentation and the API reference](https://paulosincos.github.io/diceglot/api/).

## Install

```sh
npm install diceglot
```

diceglot is an ES module, with its TypeScript types. It has nothing to set up but the notation, which says how you write your dice.

## Quick start

Roll a formula and get the number, or a line to show to people:

```ts
import { configure, roll, rpgdiceroller, rollTotal } from 'diceglot';

configure({ notation: rpgdiceroller });

const total = rollTotal('2d6+3'); // a number from 5 to 15
const result = roll('2d6+3');
console.log(result.text); // such as: 2d6+3 = [4, 2]+3 = 9
```

`roll` throws a `DiceError` when the formula is wrong. `tryRoll` does not throw for a formula: it gives a result with `ok: true` or a failure with `ok: false` and a message.

```ts
import { configure, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = tryRoll('2d6+');
if (!result.ok) {
  console.log(result.error.text); // Something is missing at the end of the formula.
  console.log(result.error.code); // endsEarly
}
```

An engine keeps a configuration. With a seed, it gives the same rolls every time the program runs:

```ts
import { createEngine, random, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: rpgdiceroller, random: random.seeded(42) });
const first = engine.roll('4d6kh3').total;
const again = createEngine({ notation: rpgdiceroller, random: random.seeded(42) }).roll('4d6kh3').total;
console.log(first === again); // true
```

New to the package? [Getting started](docs/getting-started.md) goes step by step. New to dice formulas? The [cheat sheet](docs/cheatsheet.md) shows the most used ones, and each can be opened in the playground.

## Notations

| Notation | Where it is |
| --- | --- |
| [Dice Roller](docs/notations/diceroller.md), the Obsidian plugin (11.4.2) | `obsidiandiceroller`, in this package |
| [RPG Dice Roller](docs/notations/rpgdiceroller.md), the JavaScript library (5.5.4) | `rpgdiceroller`, in this package |
| [Basic](docs/notations/basic.md): the usual arithmetic with dice in it, such as `1d6+2` and `(1d6+2)*2` | `basic`, in this package |
| Roll20 | `roll20`, in another package: [diceglot-roll20](https://github.com/paulosincos/diceglot-roll20) |
| Foundry VTT | `fvtt`, in another package: [diceglot-fvtt](https://github.com/paulosincos/diceglot-fvtt) |
| Avrae, the Discord bot | `avrae`, in another package: [diceglot-avrae](https://github.com/paulosincos/diceglot-avrae) |
| Rollem, the Discord bot | `rollem`, in another package: [diceglot-rollem](https://github.com/paulosincos/diceglot-rollem) |
| Narrative dice, of Genesys and Star Wars | `narrative`, in another package: [diceglot-narrative](https://github.com/paulosincos/diceglot-narrative) |
| Yours | [Write a notation](docs/guides/writing-a-notation.md): how to create one, test it, publish it and import it |

Install the other packages beside the engine, such as `npm install diceglot diceglot-narrative`. All of them go to the engine in the same way:

```ts
import { createEngine, obsidiandiceroller, rpgdiceroller } from 'diceglot';

// The first one reads, and the others are there by name. A notation of another package goes in the same list.
const engine = createEngine({ notation: [rpgdiceroller, obsidiandiceroller] });
engine.roll('4d6kh3 # strength').notation; // → 'rpgdiceroller'
engine.roll('1d66%', { notation: 'obsidiandiceroller' }).notation; // → 'obsidiandiceroller'
```

## Features

| Feature | What it gives | Guide |
| --- | --- | --- |
| Notations | Three in the package, more in packages of their own, or `'auto'`, where a notation that knows a formula by its look reads it, and the first of the list reads the rest. Only the ones you import are in your program. | [Notations](docs/notations/index.md) |
| Results | A total, a line of text, the dice with their faces, a tree that says how each part was worked out, every random number used, and an id for the roll and for each thrown die. | [Results](docs/guides/results.md) |
| Configuration | Layers (package, global, engine, call), `configure`, `createEngine`, limits for formulas of people you do not trust. | [Configuration](docs/guides/configuration.md) |
| Random numbers | Seeds, a saved state, `fork`, Web Crypto, fixed sequences for tests, and replay. | [Random numbers](docs/guides/random.md) |
| Names and tables | Saved formulas, tables of your program, inline rolls, and `rollAsync` for tables that load late. | [Names and tables](docs/guides/names-and-tables.md) |
| Dice from outside | Bring your own dice: with `rollDice`, 3D dice roll on the screen, or a person types the faces, and the engine does the rest of the formula, explosions and rerolls included. | [Dice from outside](docs/guides/dice-from-outside.md) |
| Editing a roll | Change a roll that was made, such as one more `d6`, a `kh1` or another bonus: the dice that fell stay, a preview says where each one goes, and only what is missing is rolled. | [Editing a roll](docs/guides/editing-a-roll.md) |
| Your own notation | A function that reads a text and makes a tree; the engine does the rest: the roll, the result, the limits and the edits. | [Write a notation](docs/guides/writing-a-notation.md) |
| Your own functions and modifiers | Add a function or a modifier, for the notations that take them. | [Extending](docs/guides/extending.md) |
| Errors | Every failure has a code, values and an English text, so a program can write its own. | [Errors](docs/guides/errors.md) |

## Documentation

- [Getting started](docs/getting-started.md): from the first roll to seeds.
- Guides: [results](docs/guides/results.md), [configuration](docs/guides/configuration.md), [random numbers](docs/guides/random.md), [names and tables](docs/guides/names-and-tables.md), [dice from outside](docs/guides/dice-from-outside.md), [editing a roll](docs/guides/editing-a-roll.md), [extending](docs/guides/extending.md), [write a notation](docs/guides/writing-a-notation.md), [what the engine does](docs/guides/what-the-engine-does.md) and [errors](docs/guides/errors.md).
- Notations, for players and for developers: [which one to choose](docs/notations/index.md), [Dice Roller](docs/notations/diceroller.md), [RPG Dice Roller](docs/notations/rpgdiceroller.md) and [Basic](docs/notations/basic.md). A [cheat sheet](docs/cheatsheet.md) and a [glossary](docs/glossary.md) go with them.
- [Versioning](docs/versioning.md) says what a major, a minor and a patch version may change, [safeguards](docs/safeguards.md) lists every limit and why it is there, [decisions](docs/decisions.md) records the choices of design behind the API, and [compromises](docs/compromises.md) lists the ones that a limit held back.
- The [API reference](https://paulosincos.github.io/diceglot/api/) is built from the comments of the code.

To work on diceglot itself, see [CONTRIBUTING.md](https://github.com/paulosincos/diceglot/blob/main/CONTRIBUTING.md).

## Roadmap

Ideas for what comes next, in no order. They are directions, not promises or dates, and each one will be designed on its own before any code. Ideas and use cases are welcome in the [issues](https://github.com/paulosincos/diceglot/issues).

- **More notations.** Read the formulas of other dice rollers and virtual tabletops, next to the ones of today.
- **Compiled formulas.** Read a formula once and roll it many times, without parsing and checking it again on every roll.
- **A notation of its own.** A friendly notation, close to the syntax of mathematics, designed from the start for everything the other notations do. The other notations stay supported.
- **More ways to explode.** Go on while the die repeats its first result: when a `1d6` starts with a 4, each new 4 brings one more die, and any other face ends it. And several chosen faces at once, such as 3 and 6, in the notations that take only one face or one comparison today (`!3`, `!>=5`).

## Credits and license

Made for [Flex Dice Roller](https://github.com/paulosincos/flex-dice-roller), an Obsidian plugin. The idea of it came from [Dice Rolls](https://github.com/perezamadorluisenrique-gif/dice-rolls) by Siulved54. It is under the [MIT license](https://github.com/paulosincos/diceglot/blob/main/LICENSE).

diceglot is an independent project. It is not affiliated with, endorsed by or sponsored by Roll20 or Foundry Gaming LLC, or by the owners of Avrae, Rollem, Genesys, Star Wars, Dice Roller, RPG Dice Roller, Savage Worlds, Call of Cthulhu or Vampire: The Masquerade. These names are trademarks of their respective owners, and are used only to say which notations can be read, here or with another package, and which games a function is for.
