# Extending

A formula can use **functions** (`double(2d6)`) and **modifiers** (`5d6skip6`) of your own. You give them in the configuration, by name, and the notation reads them like the ones that come with it.

**The notation has to take them.** The ones of the package do not: Dice Roller and RPG Dice Roller read what the plugin and the library read, RPG Dice Roller has functions of its own, and Basic has none. A notation of another package may take them (its page says so), and so may [one that you write](writing-a-notation.md). In the examples below, `myNotation` is the [example notation](https://github.com/paulosincos/diceglot/tree/main/examples/my-notation) of that guide.

**To run these examples**, copy `my-notation.ts` from the package to your folder. It is in `node_modules/diceglot/examples/my-notation/`. Node 22.18 or later runs TypeScript as it is, but not from `node_modules`, so a copy is needed. In a `tsconfig.json`, turn `allowImportingTsExtensions` on. With a notation of another package that takes functions and modifiers, import that one in its place.

## In short

```ts
import { configure, random, roll } from 'diceglot';
import type { FunctionsConfig } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const functions: FunctionsConfig = {
  add: {
    // A calculation on a number: it applies to each result.
    double: { args: { min: 1, max: 1 }, map: (value) => value * 2 },
  },
};

roll('double(2d6)', { functions, random: random.seeded(1) }).total; // → 14
```

An extension never changes how a formula that already works is read ([S57](../safeguards.md#s57-an-extension-never-changes-how-a-working-formula-reads)), so adding one is always safe for the formulas people have written.

## Functions

A function is called in a formula as `name(...)`, and is added by name in `functions.add`. There are two kinds.

### A function of a number: `map`

A `ValueFunction` has one argument and a `map(value)`. diceglot rolls the argument, and applies `map` to each number of the result, which is how `floor` and `abs` work. It keeps the dice, the breakdown and the highlight of the argument.

### A function that rolls: `evaluate`

A `RollingFunction` gets its arguments **as they are written** and rolls them itself. That is what `max`, `repeat` and `wild` do. `args` says how many it takes (`max: null` means no limit), and `evaluate(args, ctx)` returns a number, or `{ items, notes }` for a list of results with extra notes. The notes are of everything that was rolled: they stay in the result when another function, or a group, leaves the items out.

```ts
import { configure, roll, tryRoll } from 'diceglot';
import type { FunctionsConfig } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const functions: FunctionsConfig = {
  add: {
    even: {
      args: { min: 1, max: 1 },
      evaluate(args, ctx) {
        // `integer` rolls the argument and checks that it is a whole number from 1 to 100.
        const value = args[0].integer(1, 100);
        if (value % 2 !== 0) ctx.fail('Give an even number.');
        return value;
      },
    },
  },
};

roll('even(4)', { functions }).total; // → 4
const result = tryRoll('even(3)', { functions });
const text = result.ok ? null : result.error.text;
text; // → 'Give an even number.'
```

A `FunctionArg` has:

- `text` and `label`: the argument as written, and its `[label]`;
- `roll()`: rolls the argument and gives a `Rolled`. Every call is a new roll, so a function can roll an argument many times;
- `integer(min, max)`: rolls it and checks that it is a whole number in a range, or fails the formula with a message. Its dice are in `outcome.dice`, and in no result of the function: in `repeat(1d4, 1d6)`, the d4 is there, and is not in any of the totals;
- `number()`: rolls it and checks that it is one number, or fails the formula with a message. It gives the number as `value`, and the whole result as `item`, with the dice, the label and the highlight.

Each result of a `Rolled` has its `value` and its `dice`. A `RolledDie` has its faces (`min` and `max`), its `value`, the `natural` face, and two answers: `kept` is false for a die that a modifier dropped, and `counted` is true for a die of a count, as in `4d10>=6`, and false for a die of a sum. So a function can tell three successes from a total of 3. `counted` is the same for all the dice of the count: a success or not, and also one that was dropped, as in `4d10kh2>=6`. A function that counts by itself, as `hunger(4d10, 2d10)` does, does not change it.

The `FunctionContext` (`ctx`) has:

- `fail(message)`: fails the formula with a text or a `DiceMessage`. It never returns;
- `rollDie(faces)`: rolls one die with the random source of the roll. It counts in the limits, and it is a draw that a replay keeps;
- `throwDice(faces)`: rolls dice together, one for each item of the list: how many faces it has, or the numbers on them. It gives the dice, as `RolledDie`. A die that is in no result of the function shows as dropped, and [dice from outside](dice-from-outside.md) are asked for in one group;
- `resolve(name)`: what [`resolve`](names-and-tables.md) knows about a name, with nothing rolled: its number, its saved formula (`{ formula, notation }`), `{ error }`, which your function gives to `fail`, or undefined when nobody knows it. To roll the name, use an argument that has it. What your `resolve` throws leaves the roll, as for a name of the formula, and a saved formula over `limits.length` is a failure. The text of `{ error }` has to be a text, or the roll throws a `TypeError`;
- `average`: true when the roll is an average. `arg.roll()` gives averages then, but `rollDie` and `throwDice` still roll, so look at it before you use them ([below](#functions-and-modifiers-in-an-average));
- `limits`: the limits of the roll ([Configuration](configuration.md#limits)).

**Use `ctx.rollDie`, `ctx.throwDice` and `arg.roll()` for every random number.** A function that calls `Math.random` itself breaks seeds and replays ([Random numbers](random.md)).

Most functions that calculate with their arguments need only `number()`. When a function gives a number, the dice of its arguments stay as they are. Give `items` when you want to say which dice, as here, or more than one result:

```ts
import { configure, random, roll } from 'diceglot';
import type { RollFunction } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const difference: RollFunction = {
  args: { min: 2, max: 2 },
  evaluate(args) {
    const [a, b] = args.map((arg) => arg.number());
    const value = Math.abs(a.value - b.value);
    return { items: [{ value: { kind: 'number', value }, dice: [...a.item.dice, ...b.item.dice] }] };
  },
};

const outcome = roll('difference(1d6, 1d8)', { functions: { add: { difference } }, random: random.seeded(1) });
outcome.total !== null && outcome.total >= 0; // → true
```

### Rules for names

- A name looks like `attack` or `my.attack`, and must not read as a die: `d6`, `dF` and `d20x` are refused with an `Error` when the configuration is made ([S57](../safeguards.md#s57-an-extension-never-changes-how-a-working-formula-reads)).
- `functions.add` puts yours over the functions of the package, and **replaces** one with the same name.
- The functions of the package (`floor`, `ceil`, `round`, `abs`, `max`, `min`, `each`, `repeat`, `wild`, `bonus`, `penalty`, `hunger`) are always there unless you say otherwise.
- `functions.remove` takes names out of the layer below, and a name that is not there throws an `Error`.
- `functions.builtIns: false` starts from no functions at all.

```ts
import { configure, tryRoll } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const noMax = tryRoll('max(1, 2)', { functions: { remove: ['max'] } });
const code = noMax.ok ? null : noMax.error.code;
code; // → 'unknownFunction'

tryRoll('floor(1d6)', { functions: { builtIns: false } }).ok; // → false
tryRoll('floor(1d6)').ok; // → true
```

The layers apply one after the other ([Configuration](configuration.md#how-a-layer-goes-over-another)): the global configuration, then the engine, then the call.

## Modifiers

A modifier is the part after a die: `kh3`, `!`, `r1`. The ones of the notation are always there, and `modifiers.add` adds yours. A `DiceModifier` says what it takes after its name and what it does:

| Field | What it says |
| --- | --- |
| `takes` | What is read after the name: `'nothing'`, a whole `'number'` (`top3`) or a `'target'`, a condition (`top>4` or `top4`). |
| `required` | A missing number or condition is an error. |
| `groups` | It is also valid after a group (`{...}skip6`). |
| `average` | It also acts when the roll asks for the average. Without this, it is skipped there. |
| `apply(dice, arg)` | Changes the dice. |

```ts
import { configure, random, roll } from 'diceglot';
import type { DiceModifier } from 'diceglot';
import { myNotation } from './my-notation.ts';

configure({ notation: myNotation });

const skip: DiceModifier = {
  takes: 'number', // `skip6`
  required: true,
  groups: false,
  average: false,
  // Takes out of the total every die that shows the number.
  apply(dice, arg) {
    for (const piece of dice.kept) if (piece.value === arg.number) dice.discard(piece);
  },
};

// Fixed numbers, for the dice 6, 1, 6, 2 and 4.
const draws = [0.99, 0, 0.99, 0.2, 0.6];
const result = roll('5d6skip6', { modifiers: { add: { skip } }, random: random.sequence(draws) });
result.total; // → 7
result.breakdown; // → '[6d, 1, 6d, 2, 4]'
```

What `apply` gets:

- `arg.number` is the number written after the name, and `arg.test(value)` says whether a value meets the condition, with its target already rolled. Both are `null` when they were not written;
- `dice.kept` lists the pieces that still count, and each has `value`, `min` and `max`;
- `dice.average` is true when the roll is an average. Only a modifier with `average: true` runs in one;
- `dice.discard(piece)` takes a piece out of the total, `dice.reroll(piece)` rolls it again, `dice.score(points)` changes the points of each die, `dice.mark(piece, 'success')` or `'failure'` marks a die in the breakdown and in `outcome.dice`, and `dice.fail(message)` fails the formula. `reroll`, `score` and `mark` do not work on a group.

Rules:

- A modifier acts after keep and drop, and before successes are counted. Several act in the order they are written.
- A name has only lower case letters, and it is not a sequence of modifiers of the notation: `khd` would change the meaning of `4d6khd1`. `top` and `skip` are fine. `modifiers` has only `add`: the modifiers of the notation never go out and are never replaced ([S57](../safeguards.md#s57-an-extension-never-changes-how-a-working-formula-reads)).
- A modifier can only change the pieces of its own dice, and a piece that was discarded is not rolled again. The contract is checked while the roll goes on ([S59](../safeguards.md#s59-the-contract-of-the-extensions-is-checked)).

## Functions and modifiers in an average

With the `average` option, each die that the engine makes is worth the average of its faces, and nothing should be random. So:

- A function that throws dice by itself gives their average, or fails with `noAverage`.
- A modifier with `average: false` is skipped. One that counts dice has `average: true`, and fails with `noAverage`. To count the averages, or to skip the count, gives a number that means nothing.

```ts
import { configure, message, tryRoll } from 'diceglot';
import type { DiceModifier, RollFunction } from 'diceglot';
import { myNotation } from './my-notation.ts';

// `fire(1d8)`: the same, and one more d6.
const fire: RollFunction = {
  args: { min: 1, max: 1 },
  evaluate: ([damage], ctx) => damage.number().value + (ctx.average ? 3.5 : ctx.rollDie(6)),
};

// `4d6odd`: how many dice are odd.
const odd: DiceModifier = {
  takes: 'nothing',
  required: false,
  groups: false,
  average: true,
  apply(dice) {
    if (dice.average) dice.fail(message('noAverage'));
    dice.score((value) => value % 2);
  },
};

configure({ notation: myNotation, average: true, functions: { add: { fire } }, modifiers: { add: { odd } } });

const first = tryRoll('fire(1d8)');
first.ok && first.total; // → 8
const second = tryRoll('4d6odd');
second.ok ? '' : second.error.code; // → 'noAverage'
```

## What goes wrong

- A function that **fails the formula** (`ctx.fail`, `dice.fail`) gives a failure, with the message you wrote. A text becomes the code `text`; a `DiceMessage` keeps its code.
- Any other exception thrown by a function or a modifier of yours is a `functionFailed` failure, with its `message`. The exceptions of the random source, `resolve`, `table`, `pick` and `symbolName` are **not** that: they reach the caller of `roll` as they are ([S14](../safeguards.md#s14-the-error-of-the-source-or-of-a-callback-reaches-the-caller-unchanged)).
- A function that returns something other than a number or a `FunctionResult` fails with `functionResult`, and a result that is not finite is refused. So does a function that changes the `value` or the `kept` of a die it received: to take a die out, leave it out of the result ([S59](../safeguards.md#s59-the-contract-of-the-extensions-is-checked)).
- A text in the result of a function (a value, a symbol, a label or a note) has at most `limits.output` characters, and a longer one fails with `tooMuchOutput` ([S20](../safeguards.md#s20-a-breakdown-has-at-most-100-000-characters-checked-while-it-is-put-together)).
- These rules are the same for `evaluate` and for `map`.
- A function or a modifier that is `async` is refused ([S9](../safeguards.md#s9-a-function-or-modifier-that-is-asynchronous-is-refused)): they work in the middle of a roll, which cannot wait. To wait for something, use `table` and `resolve` with [`rollAsync`](names-and-tables.md#async-loading-with-rollasync).
- A function or a modifier may run more than once for one roll, with `rollAsync` and with [dice from outside](dice-from-outside.md#what-to-know): each run starts the roll again with the same dice. Do the same thing every time, and take chance only from the roll (`ctx.rollDie`, `arg.roll`).

## See also

- [Errors](errors.md), for `functionFailed` and the other codes.
- [Configuration](configuration.md), for the layers.
- The reference of [`RollFunction`](https://paulosincos.github.io/diceglot/api/types/index.RollFunction.html), [`FunctionContext`](https://paulosincos.github.io/diceglot/api/interfaces/index.FunctionContext.html) and [`DiceModifier`](https://paulosincos.github.io/diceglot/api/interfaces/index.DiceModifier.html).
