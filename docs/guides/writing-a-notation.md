# Write a notation

A **notation** is a way of writing dice. The package comes with some, and this guide shows how to write one of your own: for a game with its own words, or for the formulas of another program. You write a function that reads a text and makes a **tree**, and the engine does the rest: it rolls the dice, writes the result, keeps the limits and edits the rolls that were made.

The way is the same for everyone, and the notations of the package have no privilege in it:

1. **[Create it](#in-short)**, in a file of your program.
2. **[Test it](#test-it)**, with fixed dice.
3. **[Import it](#import-it-into-the-engine)** into the engine, alone or with others.
4. If other programs want it, **[publish it](#publish-it-in-a-package)** in a package of its own.

Two examples to read or to copy:

- [examples/my-notation](https://github.com/paulosincos/diceglot/tree/main/examples/my-notation) is one file of about 130 lines, with sums, dice, names, tables, functions and modifiers, and its tests;
- [diceglot-narrative](https://github.com/paulosincos/diceglot-narrative) is a real package, with dice of symbols.

To add a function or a modifier to a notation that already exists, see [Extending](extending.md).

## In short

This notation reads `3 of 6`, three dice of six faces, and `3 of 6 best 2`, which keeps the two highest:

```ts
import { createEngine, random, TextReader } from 'diceglot';
import type { Notation } from 'diceglot';

const pool: Notation = {
  name: 'pool',
  read(text, { build }) {
    const reader = new TextReader(text);

    const whole = (): number => {
      reader.skipSpaces();
      const value = reader.readInteger();
      if (value === null) throw reader.unexpected();
      return value;
    };
    const word = (expected: string): boolean => {
      reader.skipSpaces();
      if (!reader.startsWithIgnoreCase(expected)) return false;
      reader.position += expected.length;
      return true;
    };

    reader.skipSpaces();
    const start = reader.position;
    const count = build.number({ value: whole(), start, end: reader.position });
    if (!word('of')) throw reader.unexpected();
    const faces = whole();
    const best = word('best') ? whole() : null;
    const end = reader.position;
    reader.skipSpaces();
    if (!reader.done) throw reader.unexpected();

    return { tree: build.dice({ count, faces, steps: best === null ? [] : [{ type: 'keep', which: 'high', count: best }], start, end }) };
  },
};

const engine = createEngine({ notation: pool, random: random.sequence([0, 0.5, 0.99]) });
engine.roll('3 of 6 best 2').text; // → '3 of 6 best 2 = [1d, 4, 6] = 10'

const wrong = engine.tryRoll('3 of');
wrong.ok ? null : wrong.error.text; // → 'Something is missing at the end of the formula.'
```

The engine takes it as it takes the ones of the package, alone or in a list with them ([Configuration](configuration.md#notations)).

## What a notation is

A notation is an object. Only the first two fields are needed:

| Field | What it says |
| --- | --- |
| `name` | A name of its own. A result has it in `notation`, and a saved formula says with it which notation reads it. It cannot be `'auto'`. |
| `read(text, context)` | Reads a whole text and gives `{ tree, end?, notes?, closed? }`. `closed: true` says that the formula takes nothing beside it without parentheses, as a comparison such as `1d20 > 3`, where a `+1d4` would go in the target: in a [list of parts](editing-a-roll.md), the engine puts it in parentheses. `notes` is a list of messages for the person, when the formula still rolls: they go to `outcome.notes`. |
| `rules` | What holds for every formula: when a result is highlighted, what the average does with a count, the sign of `%`, the mark of a comment. What you leave out is what is most common. |
| `functions` | The functions that a formula can call, when they are always the same. Without it, they are the ones of the configuration. |
| `takesFunctions` | `true` when a formula can call the functions of the configuration too, and not only the ones in `functions`. Yours win over one of the program with the same name. |
| `modifierNames` | The names of your modifiers, so that nobody adds another with the same name. |
| `detects(text)` | Does this text look like yours? `'auto'` asks it. |
| `suggestsOthers`, `canBeSuggested` | Whether an error of your notation may suggest another one (`otherNotation`), and whether another one may suggest yours. |
| `hasSum` | `false` when a formula is not a sum of terms. [Editing a roll](editing-a-roll.md) then puts the parts side by side, with a space between them, so your notation has to take one there. |
| `symbols` | The dice that show symbols and no numbers, and how the symbols combine. See [Dice of symbols](#dice-of-symbols). |

## What `read` gets and gives

`context` has what a notation reads with:

- `build` makes the nodes of the tree;
- `limits` are the limits of the roll. The engine checks them for you: the length of the text before it calls `read`, and the depth and the dice after;
- `functions` are the functions a formula can call, and `modifiers` are the ones that the program added. You may leave both out of your notation. If you take them, `build` checks what each one needs, such as the number of arguments, and gives the error of the formula ([S69](../safeguards.md)).

It gives `tree`, and `end` when the formula ends before the text does: what comes after is a free text, such as `for the attack`.

## The tree

Each node is made with a function of `build`, and never by hand:

| Function | For |
| --- | --- |
| `dice` | A term of dice: `count`, `faces`, and the `steps` that act on the dice. |
| `number`, `paren`, `sign`, `binary` | The calculations. |
| `name` | A number or a saved formula, which `resolve` gives. |
| `group`, `call` | A group of expressions, and a call of a function. |
| `table`, `inline` | A table, and an expression that is rolled on its own. |
| `symbols` | Dice that show symbols. |

- Every node says where it was written: `start` and `end`, offsets in the text you got. The breakdown is made with them.
- Only what is special has to be said. `build.dice({ faces: 6, start, end })` is one die of six faces, with nothing done to it.
- A calculated count, as in `(1d4 - 3)d6`, can have a fraction or be below zero. `rounding` and `negativeCount` say what your notation does with it: when you say nothing, it is rounded, and rolls nothing from zero down.
- The steps happen in the order of the list: `explode`, `reroll`, `unique`, `keep`, `drop`, `count`, `match`, `clamp`, `sort` and `custom`. The type `StepInput` says what each one takes. A group has pieces and not dice, so it takes only `keep`, `drop`, `custom`, `sort` and one `count`, which is always the last. `build` refuses the others.
- In a notation where an explosion or a reroll can come after a `keep` or a `drop`, give it `among: 'kept'`. Without it, a die that is already out explodes too, and the new die counts in the total.
- A step acts on dice that were all thrown. In `draw`, `explode` and `rerolls` act while each die is thrown, before the next one, with the same fields. It changes which random number goes to which die.
- Some steps have fields that only a few notations need. What you leave out is what is most common:

| Field | Of | What it says |
| --- | --- | --- |
| `ties` | `keep`, `drop` | Which of the equal dice is picked: the `'first'` or the `'last'`. |
| `skipLone` | `keep`, `drop` | With one die in the term, do nothing. |
| `merge`, `penetrate` | `explode` | The new die is added to the one that exploded; each new die is worth 1 less. |
| `times` | `explode`, `reroll`, `unique` | How many times for each die. `Infinity` goes on until the limits of the roll. |
| `onBoth` | `count` | What a value is that is a success and a failure: `'both'`, `'success'` or `'failure'`. |
| `rollTargets` | `count` | A target with dice is rolled `'once'`, or `'perDie'`. |
| `counts` | `count` of a group of one expression | Its `'dice'`, or its `'total'`. |
| `sorts` | `sort` | The `'dice'`, for the steps after it, or only the `'breakdown'`. |
| `stepsStart` | `build.group` | Where the text of the steps starts, so that the breakdown leaves it out. |
| `column` | `build.table` | The number of the column, from 1. |

- In `rules`, `commentMark` has to start with `^`: it is looked for at the start of the free text. `averageOfCount`, `countsSavedFormulas` and `savedConstantAs` are in the reference of [`NotationRules`](https://paulosincos.github.io/diceglot/api/interfaces/index.NotationRules.html).
- A node has one place in the tree. To use a piece twice, make it twice.

`build` refuses what the engine could not roll, such as a die with no faces, and the engine looks at the whole tree before it rolls ([S68](../safeguards.md)). These are mistakes of the notation, so they throw a `TypeError`.

## Dice of symbols

Some dice show symbols, and no numbers. The notation says them once, in `symbols`, and a formula only names them:

```ts
import { createEngine, random, TextReader } from 'diceglot';
import type { Notation } from 'diceglot';

const coins: Notation = {
  name: 'coins',
  read(text, { build }) {
    const reader = new TextReader(text);
    const count = reader.readInteger() ?? 1;
    reader.expect('c');
    if (!reader.done) throw reader.unexpected();
    const all = { start: 0, end: text.length };
    return { tree: build.symbols({ dice: [{ name: 'coin', count, ...all }], ...all }) };
  },
  symbols: {
    dice: { coin: [['heads'], ['tails']] },
    cancels: [['heads', 'tails']],
    names: { heads: 'Heads', tails: 'Tails' },
  },
};

createEngine({ notation: coins }).roll('3c', { random: random.sequence([0, 0, 0.5]) }).text; // → '3c = [Heads, Heads, Tails] = 1 Heads'
```

Only `dice` is needed: the faces of each die, by its name. The rest says which symbols cancel out (`cancels`), which one also counts as another (`countsAs`), which ones give the `highlight`, in which `order` a result lists them, and their `names` for people.

## Errors

When the **formula** is wrong, throw a `DiceError`. `throw reader.unexpected()` makes the one for a character out of place or a text that ends early, and for the others there is a `message` of the package: `new DiceError(message('noFaces'))`. `tryRoll` then gives a failure, and a program that translates the messages translates yours too. See [the codes](errors.md#the-codes).

An error with no code cannot be translated, so look for a code first. When none of them says what is wrong, and other notations can have the same error, [ask for a new one](https://github.com/paulosincos/diceglot/issues): a minor version adds it. When only yours can have it, add a code of your own.

### A code of your own

Start it with the name of your notation, so it is never the one of another package, and add it to `MessageVars` with the values it carries. `message` does not have its text and does not take it, so write the whole message:

```ts
import { DiceError, isMessage } from 'diceglot';
import type { DiceMessage } from 'diceglot';

declare module 'diceglot' {
  interface MessageVars {
    /** A pool with fewer dice than `min`. */
    'pool/tooFew': { min: number };
  }
}

const tooFew = (min: number): DiceError => new DiceError({ code: 'pool/tooFew', vars: { min }, text: `A pool has at least ${min} dice.` });

// A program that imports your package has the code in its types, and can translate it.
const show = (error: DiceMessage): string => (error.code === 'pool/tooFew' ? `Roll ${error.vars.min} dice or more.` : error.text);

show(tooFew(2).detail); // → 'Roll 2 dice or more.'
isMessage(tooFew(2).detail); // → true
```

- The values are pieces of the formula, numbers or examples of formulas, and never words of English: a program could not translate them.
- Write the list of your codes in the documentation of your package. A code that leaves is a major version of it.
- `new DiceError(textMessage('A pool has at least 2 dice.'))` works too, and every program shows its text as it is. The notations of the package, and the ones of its author in other packages, never do this ([S70](../safeguards.md#s70-every-error-of-the-engine-and-of-a-notation-has-a-code)).

## When the tree is not enough

A notation can do what no node does, such as variables. Give it a function of its own in `functions`, and make a tree that is one `call` of it: the function decides what is rolled, and when. The engine keeps the random numbers, the limits, the names and the tables, so use only what [a function gets](extending.md#functions):

- `text` of an argument is what was written there;
- `ctx.throwDice` rolls dice, and `ctx.resolve` says what a name is;
- an argument with a `table` or a `name` rolls it each time that the function asks. Put each name of the formula in an argument, even when the function uses only `ctx.resolve`: a table looks at the names of the tree to know if a cell is a formula or a text.

The breakdown shows the text of the call with all its dice, and [an edit](editing-a-roll.md) of that text rolls all of them again. So use the nodes of the tree for what they can do. In a list of parts, the text of the next part comes after it, so say `closed: true` for a formula that would read it as a piece of its own.

## What helps to write one

| Name | What it does |
| --- | --- |
| `TextReader` | A text and a cursor (`position`): spaces, digits, numbers, names, and the errors of what is not there. A number above `MAX_NUMBER` is an error. |
| `isDigit`, `isNameStart`, `isWord`, `isSpace` | What a character is. |
| `notesOfComment(text, end)` | The `notes` of a free text after the formula: one when it has a piece of a roll, as in `1d8 slashing + 2d6`, which was not rolled. |
| `hasDiceOrCall(node)` | Does an expression roll anything? |
| `calculate(op, a, b, remainderSign?)` | What the engine gives for a calculation, for a notation that works out a number while it reads. |
| `readContext(options?)` | A `context` with no engine, to test `read` alone. |

```ts
import { readContext, rpgdiceroller } from 'diceglot';

rpgdiceroller.read('2d6', readContext()).tree.type; // → 'dice'
```

## Test it

A test gives the dice, so it knows the result. `random.sequence` takes the random numbers, from 0 up to 1 and not 1: `(face - 0.5) / faces` is the number that makes a die show a face.

```ts
import { createEngine, random } from 'diceglot';
import { myNotation } from './my-notation.ts';

const engine = createEngine({ notation: myNotation });
const faces = (sides: number, ...values: number[]) => random.sequence(values.map((value) => (value - 0.5) / sides));

engine.roll('4d6kh3 + 2', { random: faces(6, 3, 5, 1, 6) }).text; // → '4d6kh3 + 2 = [3, 5, 1d, 6] + 2 = 16'

const wrong = engine.tryRoll('2d6 +');
wrong.ok ? null : wrong.error.code; // → 'endsEarly'
```

What is worth a test:

- **What each formula gives**, with its breakdown. The breakdown shows a wrong `start` or `end`, and the total does not.
- **What is wrong**, by the `code` of the error: an empty text, a formula that ends early, a character out of place, and one that is too deep.
- **Any text.** Join pieces of your notation at random and give them to `tryRoll`. It gives a failure for a wrong formula, and throws for a mistake of the notation, so the test only has to call it.
- **Editing**, if a program will use it: `edit` reads each part of a roll with your notation again. Read a sum as `build.binary` when you can: each term is then a part with its own dice. This needs two things: the sum is written with `+` and `-`, and each term is a formula alone. Without them, `edit` gives the whole formula as one part. When your notation reads the whole sum as one call, [fewer dice are kept](editing-a-roll.md#when-one-call-rolls-the-whole-sum).

The [tests of the example](https://github.com/paulosincos/diceglot/blob/main/examples/my-notation/my-notation.test.ts) have the first three. To look at the tree alone, call `read` with `readContext()`, as above. It does not know your notation, so when yours has `functions`, give them: `readContext({ functions: { add: functions } })`.

## Import it into the engine

A notation is a value. Import it, from a file or from a package, and give it to the engine:

```ts
import { createEngine, obsidiandiceroller, random } from 'diceglot';
import { myNotation } from './my-notation.ts'; // or from the package that has it

const engine = createEngine({ notation: [myNotation, obsidiandiceroller], random: random.seeded(1) });

engine.roll('max(1d6, 1d6)').notation; // → 'my-notation'
engine.roll('1d66%', { notation: 'obsidiandiceroller' }).notation; // → 'obsidiandiceroller'
```

- The first of the list reads, and a call asks for another by its name. `configure` takes the same list, for `roll` and the other functions with no engine.
- A saved formula and a table cell say their notation by name, so the notation has to be in the list.
- With `'auto'` first in the list, a notation with `detects` reads the texts it knows ([Configuration](configuration.md#auto)).
- Two notations of a list cannot have the same name.

## Publish it in a package

A notation needs nothing that `diceglot` does not export, so it can live in a package of its own. This is a `package.json` for one:

```json
{
  "name": "diceglot-my-notation",
  "version": "1.0.0",
  "description": "My notation, for the diceglot dice engine.",
  "keywords": ["diceglot", "dice-notation"],
  "license": "MIT",
  "type": "module",
  "exports": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "files": ["dist"],
  "sideEffects": false,
  "scripts": { "build": "tsc", "test": "node --test", "prepack": "npm run build" },
  "peerDependencies": { "diceglot": "*" },
  "devDependencies": { "diceglot": "*", "typescript": "^5.9.0" }
}
```

The `tsc` of `build` needs a `tsconfig.json`. This one reads `src/index.ts` and writes `dist/`, and it lets a file import another one with its `.ts` name, as Node does:

```json
{
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist",
    "module": "nodenext",
    "target": "ES2022",
    "declaration": true,
    "strict": true,
    "rewriteRelativeImportExtensions": true
  },
  "include": ["src"]
}
```

- **`diceglot` is a peer dependency**, and never a normal one. A program must have one copy of it, because the engine takes only the errors and the nodes that its own copy made. With two copies, a formula that is right may still roll, and the first wrong one throws a `TypeError` that says so, from `tryRoll` too. In a bundle, leave `diceglot` out of it (`external`).
- **Say the versions that you tested** in place of `"*"`. The types of the tree and `build` follow the rules of [Versioning](../versioning.md), so a range such as `^2.0.0` is safe.
- **Publish JavaScript and its types**, and not only TypeScript: Node does not run TypeScript from `node_modules`.
- **Export the notation by name**, and say in the README the `name` that a saved formula uses.
- **If the notation is the one of a product**, say that yours is not affiliated with it, and write your own examples and tests. The rules of a notation are free to follow, but the text of its documentation has an owner.

Before you publish, try it as a program will have it: `npm pack`, install the file in an empty folder beside `diceglot`, and roll a formula. Then `npm publish`. The people who use it write:

```sh
npm install diceglot diceglot-my-notation
```

and import it as [above](#import-it-into-the-engine).

## See also

- [What the engine does](what-the-engine-does.md) with each node: groups, lists, tables, functions and symbols.
- [Configuration](configuration.md#notations), for a list of notations and `'auto'`.
- [Names and tables](names-and-tables.md), for saved formulas, which say their notation by name.
- The reference of [`Notation`](https://paulosincos.github.io/diceglot/api/interfaces/index.Notation.html) and of [`Build`](https://paulosincos.github.io/diceglot/api/interfaces/index.Build.html).
