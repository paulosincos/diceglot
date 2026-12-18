# diceglot

A dice engine that speaks more than one notation: Roll20, Dice Roller and narrative dice (Genesys and Star Wars). Each notation has its own parser, and one evaluator rolls them all. Nothing here needs a browser, Node or any other package.

```sh
npm install diceglot
```

It is an ES module, with its TypeScript types.

```ts
import { check, roll } from 'diceglot';

check('2d6+3', { notation: 'roll20' }); // { ok: true, end: 5 }

const result = roll('4d6kh3', { notation: 'roll20' });
if ('outcome' in result) console.log(result.outcome.value, result.outcome.breakdown);
else console.log(result.error.text);
```

The notation is described in [docs/syntax.md](docs/syntax.md), in Portuguese.

## Check and roll

`check(formula, request)` reads a formula without rolling it. It gives `{ ok: true, end }`, where `end` is where the formula stops and free text begins (`1d20+5 Initiative` ends at 6), or a failure.

`roll(formula, request)` gives `{ outcome }` or a failure. The outcome has:

| Field | What it is |
| --- | --- |
| `value` | `{ kind: 'number', value }`, `{ kind: 'text', text }`, `{ kind: 'tally', items }` (narrative dice) or `{ kind: 'list', items }` (several results, each with its own value and highlight). |
| `breakdown` | The formula with its dice, such as `[4, 5, 1d, 2]`. A `d` marks a dropped die. |
| `highlight` | `'max'`, `'min'`, `'mixed'` or `null`. |
| `notes` | Extra lines, such as `6 Stunt Points`, as messages. |
| `average` | True when the request asked for the average. |

`check` gives a `CheckResult`, and `roll` gives a `RollResult`. A failure is a `Failure`: `{ error, otherNotation? }`.

`rollFormula(formula, request)` is `roll` that throws. It gives the `Outcome` itself, or throws a `DiceError` ([Errors](#errors)). It has no `otherNotation`:

```ts
import { rollFormula } from 'diceglot';

rollFormula('2d6+3', { notation: 'roll20' }).value; // such as { kind: 'number', value: 11 }
```

The request is a `RollRequest`. It says how to roll. Only `notation` is required:

| Field | What it does |
| --- | --- |
| `notation` | `'roll20'`, `'diceroller'` or `'narrative'`, below. |
| `average` | Every die counts as the average of its faces. |
| `defaults` | `{ count, faces }`: how many dice, and how many faces, a die has when it omits them in the `diceroller` notation (`d6` has `count` dice, `3d` has `faces` faces). Each is a whole number from 1; anything else, or nothing, is 1 die and 100 faces. A saved formula and a rolled target (`3d6>1d`) read it too. The other notations never do. |
| `random` | A function that returns a number from 0 up to, but not including, 1. `Math.random` when absent; give your own for tests. Any other value throws a `RangeError`. |
| `resolve` | What a name in the formula stands for, below. |
| `functions`, `modifiers` | The registries of functions and modifiers, below. |
| `table` | The tables a formula can use, below. |
| `symbolName` | The name of a narrative symbol in the breakdown. English when absent. |

## Notations

| Notation | Reads |
| --- | --- |
| `roll20` | The Roll20 notation, with our extensions. |
| `diceroller` | The notation of the Dice Roller plugin (version 11.4.2), with [a few differences](docs/syntax.md#a-notação-dice-roller). |
| `narrative` | Genesys and Star Wars dice, such as `2g1y1p` or `3pro boo`. |

Nothing chooses the notation for you. A program that wants narrative dice to work with any other notation asks `isNarrative(formula)` first:

```ts
import { isNarrative, roll } from 'diceglot';

const formula = '2g1y1p';
const result = roll(formula, { notation: isNarrative(formula) ? 'narrative' : 'roll20' });
```

A narrative result is a tally: `{ kind: 'tally', items: [{ symbol: 'success', count: 1 }, { symbol: 'advantage', count: 2 }] }`. The symbols are `success`, `failure`, `advantage`, `threat`, `triumph`, `despair`, `light` and `dark`.

## Names

A name in a formula is looked up with `resolve`. It gives a number, a saved formula with the notation that reads it, or an error text:

```ts
import { roll } from 'diceglot';

const resolve = (name) => {
  if (name === 'dex') return 2;
  if (name === 'attack') return { formula: '1d20+5', notation: 'roll20' };
  return undefined;
};
roll('attack+dex', { notation: 'roll20', resolve });
```

A name can be any word that is not a die. `isName(name)` says whether a word is one: it is false for `d6`, `dF`, `d20x` and `dS`, which a notation reads as dice, and for anything that does not start with a letter or `_`, or has a character other than a letter, digit or `_`.

```ts
import { isName } from 'diceglot';

isName('attack'); // true
isName('dex'); // true
isName('d6'); // false
isName('dF'); // false
```

## Errors

Every failure is a `DiceMessage`: a `code`, the `vars` that go with it, and the complete English `text`. A program can show `text` as it is, or write its own text for each `code`. The `notes` of an outcome are messages too.

```ts
import { roll } from 'diceglot';

roll('1d6+', { notation: 'roll20' });
// { error: { code: 'endsEarly', vars: {}, text: 'The formula ends too early.' } }

roll('1dS', { notation: 'roll20' });
// { error: { code: 'unexpected', vars: { char: 'd', pos: 2 }, text: 'Unexpected "d" at position 2.' }, otherNotation: 'diceroller' }
```

- `MessageVars` lists every code and its values. A `Record<MessageCode, ...>` of your texts makes TypeScript tell you when a code has none.
- `otherNotation` is set when the notation of the request could not read the formula and the other one can, and the formula has dice, a table or a function.
- A message can hold another one: `savedFormula` (a saved formula that failed) and `tableCell` (a formula inside a table cell that failed) carry the message of the failure inside.
- `message(code, vars)` builds a message, and `isMessage(value)` tells whether a value is one.
- A mistake in a registry, such as a repeated name, is not a message: `createRegistry` and `createModifiers` throw an `Error`.
- `textMessage(text)` is a message that is only text: `{ code: 'text', vars: { text }, text }`. A function gives one when it fails with a string.
- `DiceError` is the `Error` that `rollFormula` and `readFormula` throw. Its `message` is the English text, and its `detail` is the `DiceMessage`. Give it a message or a string (a string becomes a `textMessage`).

```ts
import { DiceError, rollFormula, textMessage } from 'diceglot';

textMessage('Give an even number.');
// { code: 'text', vars: { text: 'Give an even number.' }, text: 'Give an even number.' }

try {
  rollFormula('1d6+', { notation: 'roll20' });
} catch (e) {
  if (e instanceof DiceError) console.log(e.message, e.detail.code); // The formula ends too early. endsEarly
}
```

## Functions

A function is called in a formula as `name(...)`. A registry holds them by name. `createRegistry` takes a list of `[name, function]` pairs:

```ts
import { createRegistry, roll } from 'diceglot';

const functions = createRegistry([
  // A calculation on a number: it applies to each result.
  ['double', { args: { min: 1, max: 1 }, map: (value) => value * 2 }],
  // A function that rolls its arguments itself.
  [
    'even',
    {
      args: { min: 1, max: 1 },
      evaluate(args, ctx) {
        const value = args[0].integer(1, 100);
        if (value % 2 !== 0) ctx.fail('Give an even number.');
        return value;
      },
    },
  ],
]);

roll('double(2d6)', { notation: 'roll20', functions }); // twice the total of the 2d6
roll('even(3)', { notation: 'roll20', functions }); // { error: { code: 'text', ..., text: 'Give an even number.' } }
```

- A function without a rolled result is a `ValueFunction` (`map`). One that needs its arguments as they are written is a `RollingFunction` (`evaluate`), and it gets each argument with `text`, `label`, `roll()` and `integer(min, max)`.
- `evaluate` can return a number or `{ items, notes }`. A function can fail with a text or with a message (`ctx.fail(message)`).
- A name must look like `attack` or `my.attack`, and must not read as a die (`d6`, `dF`).
- The registry of a request **replaces** the one that comes with the package. A request with the registry above knows `double` and `even`, and not `floor`, `max` or `wild`.
- Only the Roll20 notation calls functions.

## Modifiers

`kh`, `dl`, `s` and the others of the notation live in a registry as well. `createModifiers` returns the modifiers of the notation **and** the ones you add, so a request that carries it still reads `4d6kh3`:

```ts
import { createModifiers, roll } from 'diceglot';

const modifiers = createModifiers([
  [
    'skip',
    {
      takes: 'number', // `skip6`
      required: true,
      groups: false,
      average: false,
      // Takes out of the total every die that shows the number.
      apply(dice, arg) {
        for (const piece of dice.kept) if (piece.value === arg.number) dice.discard(piece);
      },
    },
  ],
]);

const draws = [0.99, 0, 0.99, 0.2, 0.6]; // the dice 6, 1, 6, 2 and 4
let at = 0;
roll('5d6skip6', { notation: 'roll20', modifiers, random: () => draws[at++] });
// total 7, breakdown "[6d, 1, 6d, 2, 4]"
```

- `takes` is what is read after the name: `'nothing'`, a whole `'number'` (`top3`) or a `'target'`, a condition (`top>4` or `top4`). With `'target'`, `arg.test` is a function that says whether a value meets it.
- A modifier acts after keep and drop, and before successes are counted. Several act in the order written.
- Through `dice` it can look at the dice (`kept`), `discard` one, `reroll` one, change the points of each die with `score`, or `fail` with a message. `reroll` and `score` do not work on a group.
- `average: true` makes it act with `average` on too. Otherwise it is skipped.
- A name has only lower case letters, is not repeated, and is not a sequence of modifiers of the notation: `khd` would change the meaning of `4d6khd1`. `top` and `skip` are fine.
- Only the Roll20 notation reads modifiers from the registry.

## Tables

A formula of the Roll20 notation can name a table (`1d6+[[Arms#Damage]]`). The evaluator does not wait, so the program gives the tables it has already read, in `request.table`:

- `table(target)` gets what is written before the `|` in the link, such as `Arms#Damage`. It gives a table source, `{ error }` to fail with a text, or `undefined` when the table is not read yet.
- A table source has `pick(random, column)`. It draws one row with a single use of `random`, and gives the cell: `{ text }`, or `{ text, formula }` when the program reads the whole cell as a roll of its own.
- With no `table` in the request, a formula with a table fails with `noTables`. With `undefined`, it fails with `tableNotLoaded` and the `target`.

A `[[...]]` in a formula is a table or an inline roll (`[[2d6]]`, `[[5+3]]`), and the text inside decides which: [docs/syntax.md](docs/syntax.md#rolagem-inline) has the rule. A program that has to tell them apart, for instance to split a formula at a `|`, asks the package, so there is one rule:

```ts
import { findLinks, isInlineRoll } from 'diceglot';

isInlineRoll('2d6'); // true
isInlineRoll('Arms#Damage|2'); // false
findLinks('1d6+[[Arms#Damage|2]]+[[2d6]]d5');
// [{ start: 4, end: 21, inside: 'Arms#Damage|2', roll: false }, { start: 22, end: 29, inside: '2d6', roll: true }]
```

- `isInlineRoll(inside, request?)` says whether the text between `[[` and `]]` is an inline roll. It is false for `5`, `2026-12-16` and anything with a `|` or a `#`.
- `findLinks(text, request?)` gives the outermost `[[...]]` that are closed, in order: where each starts and ends, the text inside, and `roll`. Brackets are counted until they balance, so `[[ 3d6>[[1+3]] ]]` is one link.
- A `request` with `functions` or `modifiers` decides with them, and without one the built-in ones decide. Only the Roll20 notation reads inline rolls.

`tableNotLoaded` is the way to ask for a table, and it is never wrapped in another message. The program reads the table and rolls again **with the same random numbers**, so waiting does not change the result:

```ts
import { roll } from 'diceglot';

function rollWithTables(formula, readTable) {
  // Of this roll only: the next one draws new numbers and reads the tables again.
  const loaded = new Map();
  const drawn = [];
  for (;;) {
    let at = 0;
    const random = () => {
      if (at === drawn.length) drawn.push(Math.random());
      return drawn[at++];
    };
    const result = roll(formula, { notation: 'roll20', random, table: (target) => loaded.get(target) });
    if ('error' in result && result.error.code === 'tableNotLoaded') loaded.set(result.error.vars.target, readTable(result.error.vars.target));
    else return result;
  }
}

const cells = ['2', 'Sword', '2d6+3'];
const readTable = () => ({ pick: (random) => ({ text: cells[Math.floor(random() * cells.length)] }) });
rollWithTables('1d6+[[Arms#Damage]]', readTable);
```

[docs/syntax.md](docs/syntax.md#o-que-vale-a-célula) says when a cell is a number, a formula or text. A text is a result of its own, `{ kind: 'text', text }`, and cannot be used in a calculation (`notNumber`).

## Moving formulas

`reviewFormula(formula, defaults?)` is for a program that has formulas written for the Dice Roller notation and wants to move them to Roll20. It reads the formula with both notations and gives a `Review`:

| Gives | Means |
| --- | --- |
| `null` | The formula reads the same in Roll20, or it never worked in the Dice Roller notation. |
| `{ reason: 'invalid', error }` | The Roll20 notation cannot read it. `error` is a `DiceMessage`. |
| `{ reason: 'changed' }` | Roll20 reads it, but it may roll something else (`1d6dl1`, `4d6!`, `2d6>3`). |

```ts
import { reviewFormula } from 'diceglot';

reviewFormula('1d6'); // null
reviewFormula('4d6!'); // { reason: 'changed' }
reviewFormula('1d20}'); // { reason: 'invalid', error: { code: 'unexpected', vars: { char: '}', pos: 5 }, text: 'Unexpected "}" at position 5.' } }
```

`defaults` is the same as in the request, so a formula such as `d6` is read as it was written. The differences are in [docs/syntax.md](docs/syntax.md#a-notação-dice-roller).

## Lower level

`readFormula(formula, notation, functions, modifiers, defaults?)` reads a formula into its tree without rolling it. It throws a `DiceError`. `functions` and `modifiers` are the registries (`createRegistry` and `createModifiers`), and `defaults` is the one of the request.

The tree is `{ node, end, rules }`. Its type, `Formula`, is not exported, and the tree is internal: it may change in any version. A program should prefer `check`, which gives `end` and a failure as a message.

`formatNumber(n)` is how a number is written in a `breakdown`: a whole number as it is, any other with at most two decimals.

```ts
import { formatNumber } from 'diceglot';

formatNumber(3); // '3'
formatNumber(3.14159); // '3.14'
formatNumber(2.5); // '2.5'
```

## Development

It needs Node 22.18 or later, which runs the TypeScript of the tests as it is.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests on the source. |
| `npm run check`, `npm run lint` | Checks the types and the code style. |
| `npm run build` | Writes `dist/`, what is published: the package as JavaScript and the type declarations. |

To release a version, run `npm version <x.y.z>`, push the commit and its tag, and publish a GitHub release from that tag. The [Publish](.github/workflows/publish.yml) workflow then publishes it to npm.

## Credits

Made for [Flex Dice Roller](https://github.com/paulosincos/flex-dice-roller), an Obsidian plugin. Based on [Dice Rolls](https://github.com/perezamadorluisenrique-gif/dice-rolls) by Siulved54, under the same [MIT license](LICENSE).
