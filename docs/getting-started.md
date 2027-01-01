# Getting started

This page takes you from nothing to your first rolls, one step at a time. It uses plain JavaScript, so you need no knowledge of TypeScript. If you know TypeScript, the same code works and the types come with the package.

## 1. Install

You need Node 22 or later (or a browser, or a Worker). Some examples of the guides are in TypeScript, which Node runs as it is from 22.18 on. In a folder with a `package.json`:

```sh
npm install diceglot
```

diceglot is an ES module. Put `"type": "module"` in your `package.json`, or name your file `dice.mjs`, and use `import`. In Node 22.12 or later, `require('diceglot')` works too.

On a page with no bundler, an import map says where the package is. A notation of another package imports `diceglot` by its name, so it needs the map too:

```html
<script type="importmap">
  { "imports": { "diceglot": "./node_modules/diceglot/dist/index.js" } }
</script>
<script type="module">
  import { createEngine, rpgdiceroller } from 'diceglot';
  document.body.textContent = createEngine({ notation: rpgdiceroller }).roll('2d6+3').text;
</script>
```

## 2. Your first roll

```js
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('2d6+3');
console.log(result.text); // such as: 2d6+3 = [4, 2]+3 = 9
```

`rpgdiceroller` is a **notation**, a way of writing dice, and `configure` says that it reads your formulas. Do it once, when the program starts. There are others, and [step 5](#5-choose-the-notation) shows them.

`2d6+3` is a formula: roll two dice of six faces, add them, and add 3. The text of the formula is the same in every program that reads it, so a player can write it by hand. The [cheat sheet](cheatsheet.md) has the formulas you will use most.

If you only need the number, ask for it:

```js
import { configure, rpgdiceroller, rollTotal } from 'diceglot';

configure({ notation: rpgdiceroller });

const damage = rollTotal('2d6+3'); // a number from 5 to 15
```

## 3. Read the result

`roll` gives an object with everything about the roll. Three fields are enough for most programs:

| Field | What it is |
| --- | --- |
| `total` | The number the roll gave. It is `null` when the result is not one number (a list, a text, or symbols). |
| `text` | A line to show people: the formula, how it was rolled, and the number. |
| `breakdown` | The formula with each die replaced by what it showed. A `d` after a die marks one that was dropped. |

A seed makes the roll the same every time, which is good for examples:

```js
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('4d6kh3', { random: random.seeded(42) });
result.total; // → 9
result.breakdown; // → '[1d, 3, 5, 1]'
```

`4d6kh3` rolls four dice and keeps the three highest. The `1d` is the die that was dropped. [Results](guides/results.md) explains the other fields.

## 4. Handle a mistake

A formula that cannot be read or rolled makes `roll` throw a `DiceError`. Its `message` is a text in English, and its `code` is a short name for the problem:

```js
import { configure, DiceError, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

try {
  roll('2d6+');
} catch (error) {
  if (error instanceof DiceError) console.log(error.message, error.code); // Something is missing at the end of the formula. endsEarly
}
```

When the formula comes from a person, it is easier to use `tryRoll`. It never throws for a formula: it gives a failure to look at.

```js
import { configure, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = tryRoll('2d6+');
if (result.ok) console.log(result.total);
else console.log(result.error.text); // Something is missing at the end of the formula.
```

[Errors](guides/errors.md) says how to show your own words for each code.

## 5. Choose the notation

diceglot comes with three notations: `obsidiandiceroller` (the Obsidian plugin Dice Roller), `rpgdiceroller` (the JavaScript library RPG Dice Roller) and `basic` (simple rolls only, such as `1d6+2`). [Other packages](https://github.com/paulosincos/diceglot#notations) have more, and you can [write your own](guides/writing-a-notation.md). You import the ones you want. Give one to `configure`, or a list: the first one reads, and a call can ask for another by its name:

```js
import { configure, obsidiandiceroller, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: [rpgdiceroller, obsidiandiceroller] });

roll('1d20+5 # Initiative', { random: random.seeded(1) }).comment; // → 'Initiative'
roll('1d66%', { notation: 'obsidiandiceroller', random: random.seeded(3) }).notation; // → 'obsidiandiceroller'
```

With `'auto'` before the list, a notation that knows a formula by its look reads it, and the first one reads the rest ([more](guides/configuration.md#auto)). [Which notation to choose](notations/index.md) helps you decide.

`configure` is for the whole program. An engine has its own configuration, and two engines can read two notations:

```js
import { createEngine, obsidiandiceroller, rpgdiceroller } from 'diceglot';

const forNotes = createEngine({ notation: obsidiandiceroller });
const forChat = createEngine({ notation: rpgdiceroller });
forNotes.roll('4d6kh3').notation; // → 'obsidiandiceroller'
forChat.roll('4d6kh3').notation; // → 'rpgdiceroller'
```

## 6. Repeat a roll with a seed

A seed starts a sequence of random numbers. The same seed gives the same sequence, so a game can save one number and roll the same dice later:

```js
import { createEngine, random, rpgdiceroller } from 'diceglot';

const one = createEngine({ notation: rpgdiceroller, random: random.seeded('campaign 1') });
const two = createEngine({ notation: rpgdiceroller, random: random.seeded('campaign 1') });

one.roll('2d6').total; // → 5
one.roll('2d6').total; // → 8
two.roll('2d6').total; // → 5
two.roll('2d6').total; // → 8
one.roll('2d6').total; // → 7
```

Each engine goes on from where it was, so two engines with the same seed give the same series, roll after roll. The same seed gives the same result within a major version of diceglot.

## 7. Where to go next

- [Results](guides/results.md): the dice, the trace and the draws of a roll.
- [Configuration](guides/configuration.md): engines, the global configuration and limits.
- [Random numbers](guides/random.md): seeds, saved state and tests.
- [Names and tables](guides/names-and-tables.md): saved formulas and tables of your program.
- [Editing a roll](guides/editing-a-roll.md): change a roll that was made, and keep its dice.
- [Notations](notations/index.md): everything a formula can say, written for players too.
- The [glossary](glossary.md) explains the words.
