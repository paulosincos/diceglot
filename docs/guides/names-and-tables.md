# Names and tables

A formula can mention things that only your program knows: a name (`attack+dex`) or a table (`1d6+[[Weapons#Damage]]`). diceglot does not know them. It asks your program, through two functions of the configuration: `resolve` for names and `table` for tables. This guide says how, and how `rollAsync` waits when they answer late.

The notation says whether it has names and tables. Dice Roller has names, and RPG Dice Roller and Basic have neither. In the examples, `myNotation` is the [example notation](https://github.com/paulosincos/diceglot/tree/main/examples/my-notation) of [Write a notation](writing-a-notation.md), which has both.

**To run these examples**, copy `my-notation.ts` from the package to your folder. It is in `node_modules/diceglot/examples/my-notation/`. Node 22.18 or later runs TypeScript as it is, but not from `node_modules`, so a copy is needed. In a `tsconfig.json`, turn `allowImportingTsExtensions` on. With a notation of another package that has names and tables, import that one in its place.

## In short

```ts
import { configure, random, roll } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const saved = new Map<string, number | { formula: string; notation: 'my-notation' }>([
  ['dex', 2],
  ['attack', { formula: '1d20+5', notation: 'my-notation' }],
]);

roll('attack+dex', { resolve: (name) => saved.get(name), random: random.seeded(1) }).text; // → 'attack+dex = ([18]+5)+2 = 25'
```

**Look a name up in a `Map`, and not in a plain object.** Every object also has names of its own, such as `constructor` and `toString`. With `saved[name]`, the formula `1d6+constructor` would get a function of JavaScript. The engine refuses it with a `TypeError`, as any mistake of the program, and `tryRoll` throws it. With a `Map`, the name is only not known. This is also true for tables.

## Names: `resolve`

`resolve(name, context)` gets a name from the formula and gives:

| It gives | The name is |
| --- | --- |
| a number | that number (`dex` is 2). |
| `{ formula, notation }` | a **saved formula**, rolled with that notation. Its dice join the roll, and it can use other names. |
| `{ error }` | a saved formula that cannot be used; the text is the reason. The roll fails with `savedFormula`, which holds the failure. |
| `undefined` | not known: the roll fails with `unknownName`. |

```ts
import { configure, obsidiandiceroller, random, roll } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: [myNotation, obsidiandiceroller] });

const saved = new Map([
  ['strike', { formula: 'weapon+1d4', notation: 'my-notation' }],
  ['weapon', { formula: '1d6', notation: 'obsidiandiceroller' }],
]);

const result = roll('strike', { resolve: (name) => saved.get(name), random: random.seeded(1) });
result.total; // → 7
```

A saved formula keeps **its own notation**, by its name: `weapon` above is read as Dice Roller even though `strike` is not. The notation has to be one that you gave to the engine; if it is not, the roll throws a `TypeError` that names it. A name can be any word that is not a die. `isName(word)` says whether a word can be a name: it is false for `d6`, `dF`, `d20x`, `dS` and `F`, which the notations read as dice, and for anything that does not start with a letter or `_`, or has a character other than a letter, digit or `_`. A **letter** is one from a to z, with no accent: `força` is not a name, and `forca` is. Call `isName` when a person makes a name, and tell them then.

```ts
import { isName } from 'diceglot';

isName('attack'); // → true
isName('my_attack2'); // → true
isName('d6'); // → false
isName('dF'); // → false
isName('2fast'); // → false
isName('força'); // → false
```

Some points about saved formulas:

- A formula that uses itself, directly or through others, fails with `selfRef`. One that only has too many others inside each other fails with `namesTooDeep`.
- A roll reads at most `limits.names` saved formulas and table cells that are formulas, and `limits.nameDepth` levels of them inside each other ([Configuration](configuration.md#limits)).
- Each saved formula is read **once** in a roll, even when it is used many times. A text that was read is kept once in `result.texts`, and the `trace` points into it ([Results](results.md#the-trace)).
- Every layer of the configuration can have a `resolve`. They are chained: the upper one first, and the lower one when it gives `undefined`.

## Tables: `table`

A formula can name a table that your program has: `1d6+[[Weapons#Damage]]`. The text inside the brackets is the **target**, and it means what your program wants: the name of a table, a file, or a file and a part of it. The `table(target, context)` of the configuration finds it, and gives:

- a `TableSource`, an object with `pick(random, column)`: it draws one row with a single use of `random`, and gives the cell, `{ text }`, or `{ text, formula }` when the program reads the whole cell as a roll of its own;
- `{ error }` to fail the roll with a text;
- `undefined` when the table is not (yet) known.

```ts
import { configure, random, roll } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const damage = ['2', '1d4+1', 'a nasty cut'];

const result = roll('1d6+[[Weapons#Damage]]', {
  random: random.seeded(1),
  table: (target) => {
    if (target !== 'Weapons#Damage') return undefined;
    return { pick: (draw) => ({ text: damage[Math.floor(draw() * damage.length)] }) };
  },
});
result.total; // → 8
```

With no `table` in the configuration, a formula with a table fails with `noTables`. With a `table` that gives `undefined`, it fails with `tableNotLoaded` and the `target`.

What a cell is worth depends on its text: a number is a number, a roll of its own is rolled, and anything else is a **text** (`{ kind: 'text', text }`), which can be shown but not used in a calculation (`notNumber`). [What the engine does](what-the-engine-does.md#tables) has the full rule.

```ts
import { configure, random, roll } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const result = roll('[[Treasure]]', {
  random: random.seeded(1),
  table: () => ({ pick: () => ({ text: 'a silver ring' }) }),
});
result.value; // → { kind: 'text', text: 'a silver ring' }
result.total; // → null
```

## Async loading with rollAsync

`table` and `resolve` may return a `Promise`, for a program that reads files or a database. `roll` cannot wait, so it throws a `TypeError` that says to use `rollAsync`. `rollAsync(formula, options)` reads the tables and the saved formulas the formula needs, and then gives the **same result** that `roll` would give with everything in hand:

```ts
import { configure, random, rollAsync } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const tables = new Map([['Weapons#Damage', ['2', '1d4+1', 'a nasty cut']]]);

// Your own code: read a table from a file, a database or the network.
async function readRows(target: string): Promise<string[] | undefined> {
  return tables.get(target);
}

const table = async (target: string) => {
  const rows = await readRows(target);
  if (!rows) return undefined;
  return { pick: (draw: () => number) => ({ text: rows[Math.floor(draw() * rows.length)] }) };
};

const outcome = await rollAsync('1d6+[[Weapons#Damage]]', { table, random: random.seeded(1), signal: AbortSignal.timeout(5000) });
outcome.total; // → 8
```

How it works:

- It reads the tables and the saved formulas of the formula **before it rolls**, and follows the ones that a saved formula names, up to 8 at a time (S33 in [safeguards](../safeguards.md)). What a table cell names is only known when the roll picks the cell, so it is asked for then, one by one.
- It then rolls like `roll`, with the same random numbers in the same order, so the same source gives the same result as `roll` (S34 and S35 in [safeguards](../safeguards.md) say how it stays safe). Two rolls at the same time that share one source take its numbers in the order in which their loaders answer. To know what each one gives, give each a source of its own: `random: source.fork()`.
- A loader that rejects rejects the call, but **only when the roll reaches that name**: a table in a branch that the formula never takes is never an error.
- `signal` (an `AbortSignal`) stops the wait. The call rejects with `signal.reason`, and the loaders get the signal in `context.signal`, so they can stop their own work. A `signal` only works with the async functions: `roll` and `tryRoll` throw a `TypeError` when they get one (S32 in [safeguards](../safeguards.md)).
- `tryRollAsync` gives a `Failure` for a formula that fails, instead of rejecting with a `DiceError`. A loader that throws still rejects, with a `DiceError` too: to make the formula fail, give `{ error }`.

## Loading by hand

The synchronous functions work with tables too, for a program that cannot use `rollAsync`. A `table` that gives `undefined` for a table that is not read yet makes the roll fail with `tableNotLoaded` and the `target`, and the failure is never wrapped in another message ([S49](../safeguards.md#s49-a-table-that-is-not-loaded-always-stops-the-roll)). The program reads the table and rolls again **with the same random numbers**, which `random.record` and `random.sequence` keep ([Random numbers](random.md#recording-and-replaying)):

```ts
import { configure, random, tryRoll } from 'diceglot';
import type { Outcome, RandomSource, TableSource } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const cells = ['2', '1d4+1', '2d6+3'];
const readTable = (_target: string): TableSource => ({
  pick: (draw) => ({ text: cells[Math.floor(draw() * cells.length)] }),
});

function rollWithTables(formula: string, tail: RandomSource): Outcome {
  const loaded = new Map<string, TableSource>();
  let drawn: number[] = [];
  for (;;) {
    // Replay what was drawn before, and then go on with the real source.
    const source = random.record(random.sequence(drawn, { then: tail }));
    const result = tryRoll(formula, { random: source, table: (target) => loaded.get(target) });
    if (result.ok) return result;
    if (result.error.code !== 'tableNotLoaded') throw new Error(result.error.text);
    drawn = source.draws.slice();
    loaded.set(result.error.vars.target, readTable(result.error.vars.target));
  }
}

rollWithTables('1d6+[[Arms#Damage]]', random.seeded(7)).total; // → 8
```

## Errors of a name or a table

| Code | When |
| --- | --- |
| `unknownName` | `resolve` gave `undefined` for a name (or there is no `resolve`). |
| `savedFormula` | A saved formula failed, or `resolve` gave `{ error }`. It holds the message of the failure. |
| `selfRef` | A saved formula uses itself. |
| `namesTooDeep` | There are more saved formulas inside each other than `limits.nameDepth`. |
| `noTables` | A formula has a table and the configuration has no `table`. |
| `tableNotLoaded` | `table` gave `undefined`. |
| `tableShape` | What is in the brackets does not name a table, or has a column that is not a whole number from 1. The notation says which names it takes. |
| `tableCell` | A formula inside a table cell failed. It holds the message of the failure. |
| `averageTable` | A table with `average` on: a table has no average. |
| `tooManyNames` | More saved formulas and cells were used than `limits.names`. |

A callback that **throws**, or whose result has the wrong shape, is not a failure of the formula: the exception reaches the caller as it is, and a wrong shape is a `TypeError` that names the callback ([Errors](errors.md)).

## See also

- [What the engine does](what-the-engine-does.md#tables), for what a cell is worth.
- [Configuration](configuration.md), for `limits.names` and how the layers chain `resolve`.
- The reference of [`TableSource`](https://paulosincos.github.io/diceglot/api/interfaces/index.TableSource.html) and of [`rollAsync`](https://paulosincos.github.io/diceglot/api/functions/index.rollAsync.html).
