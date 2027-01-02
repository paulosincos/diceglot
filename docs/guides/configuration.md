# Configuration

How diceglot rolls is a configuration: which notation, where the random numbers come from, what a name stands for, which functions exist, and how much a roll may do. This guide says where a configuration lives, how the layers go over each other, and how to keep a roll cheap when the formula comes from someone you do not trust.

## In short

```ts
import { configure, createEngine, obsidiandiceroller, random, roll, rpgdiceroller } from 'diceglot';

// An engine has a configuration of its own.
const engine = createEngine({ notation: obsidiandiceroller, random: random.seeded(42) });
engine.roll('3d6').total; // → 9

// The loose functions (`roll`, `check`...) use the global one.
configure({ notation: rpgdiceroller });
roll('1d1').total; // → 1

// A call can go over both.
engine.roll('1d1', { notation: rpgdiceroller }).total; // → 1
```

A library should use `createEngine`. The global configuration belongs to the program that uses the library, and an engine never takes it.

## The layers

A roll uses these layers, each one over the one below:

1. the defaults of the package;
2. the global configuration, which `configure` changes and the loose functions (`roll`, `check`, `rollTotal`...) use;
3. the configuration of an instance, made by `createEngine(config)`, `new DiceEngine(config)` or `engine.with(config)`;
4. the configuration of the call: the `options` of `roll(formula, options)`.

The loose functions use layers 1, 2 and 4. An engine uses layers 1, 3 and 4: **an engine does not take the global configuration**, so a change by the program cannot reach a library that rolls with its own engine.

## The keys

Every key is optional.

| Key | What it does |
| --- | --- |
| `notation` | The notations that read the formulas ([below](#notations)). There is none by default. |
| `average` | Every die counts as the average of its faces (`1d6` is 3.5). With keep, drop or explosions, it is not the average of many rolls ([Average](../notations/index.md#average)). |
| `random` | Where the random numbers come from: a source of the `random` namespace ([Random numbers](random.md)) or a function that gives a number from 0 up to, but not including, 1. `Math.random` when absent (or `null`). A number outside the range throws a `RangeError`, and anything that is not a function or a source throws a `TypeError`, before the roll. |
| `rollDice` | The faces of the dice, when they come from outside the engine: from 3D dice on the screen, or typed by a person ([Dice from outside](dice-from-outside.md)). |
| `resolve` | What a name in the formula stands for ([Names and tables](names-and-tables.md)). |
| `table` | The tables a formula can use ([Names and tables](names-and-tables.md)). |
| `functions`, `modifiers` | The functions and modifiers a formula can use ([Extending](extending.md)). |
| `symbolName` | The name of a symbol in the breakdown, for dice of symbols. The one of the notation when absent. |
| `limits` | How much one roll may do, below. |
| `detail` | How much of the roll goes in the result: `'full'` (the default), `'dice'` or `'none'` ([Results](results.md#detail-less-work-for-less-data)). |

The options of a call take these keys and four more, which are of one call only: `mode` ([below](#how-a-layer-goes-over-another)), `redistribute`, for a list of parts ([Editing a roll](editing-a-roll.md#where-the-dice-go)), `rollId`, an id of your own for the roll ([Results](results.md#the-id-of-a-roll)), and `signal` in `rollAsync` ([Names and tables](names-and-tables.md#async-loading-with-rollasync)).

A key that is not known throws a `TypeError` with its name, and a value out of range throws a `RangeError`. It happens when the configuration is made, or at the start of the call, and never half way through a roll.

## configure and getConfig

`configure(config)` puts `config` over the global configuration and **gives back the one it replaced**, so a test or a host can put it back. `getConfig()` reads the current one.

```ts
import { configure, getConfig, obsidiandiceroller, random, roll } from 'diceglot';

const before = configure({ notation: obsidiandiceroller, random: random.seeded(7) });
getConfig().notation === obsidiandiceroller; // → true
roll('2d6').total; // → 9

configure(before, { mode: 'replace' }); // put it back
getConfig().notation; // → undefined
```

The configuration it gives back is frozen one level deep: the object and its nested objects (such as `limits`) cannot be changed, but `random`, a function and what `table` gives are never touched.

## Engines

`createEngine(config)` makes an engine, and `new DiceEngine(config)` is the same. It has the same methods as the loose functions: `roll`, `tryRoll`, `rollTotal`, `rollAsync`, `tryRollAsync`, `check`, `edit` and `preview`. They are tied to the instance, so they work when taken apart:

```ts
import { createEngine, random, rpgdiceroller } from 'diceglot';

const { roll, check } = createEngine({ notation: rpgdiceroller, random: random.seeded(1) });
check('1d6').ok; // → true
roll('1d6').total; // → 6
```

`engine.config` is the configuration of the instance as it was merged, frozen one level deep. The defaults of the package are not in it.

`engine.with(config)` makes **another** engine with `config` over the first one. The first does not change:

```ts
import { createEngine, random, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: rpgdiceroller, random: random.seeded(3), limits: { dice: 1000 } });
const hard = engine.with({ average: true });
hard.roll('1d6').total; // → 3.5
engine.config.average; // → undefined
```

## How a layer goes over another

| Key | What the upper layer does |
| --- | --- |
| `notation` | A notation, or a list, goes before the ones below, and takes the place of the ones with the same name. A name chooses one of the ones below. |
| `average`, `random`, `rollDice`, `table`, `symbolName`, `detail` | Wins when it is set. `undefined` (and, for `random`, `null`) is not set; to clear one, use `mode: 'replace'`. |
| `limits` | Key by key, with the same rule. |
| `resolve` | Chained: the upper one first, and the lower one when it gives `undefined`. A call can know one name and the instance another in the same formula. |
| `functions` | Layer by layer: `builtIns` starts again from the functions of the package (`true`) or from none (`false`); then `remove` takes names out; then `add` puts functions in, replacing a name that is there. A name in `remove` that is not there throws an `Error`. In a call, the same `add` object is read once: to change it, give another one. |
| `modifiers` | `add` is merged by name, and the upper layer replaces a name that is there. The modifiers of the notation are always there. |

`mode: 'replace'` (in `configure`, `with` or a call) uses the layer alone, over the defaults of the package. The notations of the layers below leave too, so the layer has to bring its own. `mode: 'merge'` is the default.

```ts
import { createEngine, obsidiandiceroller, random, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: obsidiandiceroller, random: random.seeded(7) });
engine.roll('2d6').notation; // → 'obsidiandiceroller'
engine.roll('2d6', { notation: rpgdiceroller }).notation; // → 'rpgdiceroller'
engine.roll('2d6', { mode: 'replace', notation: rpgdiceroller }).notation; // → 'rpgdiceroller'
```

The `add` and `remove` objects of a call are read **once, by identity**, so a program that always passes the same object builds nothing for each call, and a new object each call costs a few microseconds. Changing the object between calls has no effect: pass another one.

## Notations

The package reads nothing until you give it a notation, so a program has only the ones it uses. `notation` takes:

| Value | What it does |
| --- | --- |
| a notation, such as `rpgdiceroller` | It reads the formulas. |
| a list, such as `[rpgdiceroller, obsidiandiceroller]` | The first one reads. The others are there for the calls and the saved formulas that ask for them by name, and for the errors, which may suggest one ([Errors](errors.md)) when it reads what the first could not. |
| a name, such as `'obsidiandiceroller'` | One of the notations that are already there reads. A name that is not there is a `RangeError` that says which ones are. |
| `'auto'`, alone or as the first of a list | The look of the formula says which one reads it ([below](#auto)). |

```ts
import { createEngine, obsidiandiceroller, random, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: [rpgdiceroller, obsidiandiceroller], random: random.seeded(7) });
engine.roll('2d6').notation; // → 'rpgdiceroller'
engine.roll('2d6', { notation: 'obsidiandiceroller' }).notation; // → 'obsidiandiceroller'
```

A roll with no notation is a `TypeError`. A result has the name of its notation as a text, so it is still plain JSON. The notations of the package are `obsidiandiceroller`, `rpgdiceroller` and `basic`; see [which one to choose](../notations/index.md), and [Write a notation](writing-a-notation.md) for one of your own.

A notation may have options of its own. In the one of Dice Roller, a die may leave out its count or its faces, and `with` says what they are then: whole numbers from 1 to 1 000 000 000 ([S63](../safeguards.md#s63-the-defaults-of-the-dice-roller-notation-are-whole-numbers-from-1-to-1-000-000-000)), 1 die and 100 faces when you say nothing.

```ts
import { createEngine, obsidiandiceroller } from 'diceglot';

const engine = createEngine({ notation: obsidiandiceroller.with({ faces: 20 }), average: true });
engine.roll('2d').total; // → 21
```

## Auto

With `'auto'`, the first notation that knows the formula by its look reads it, and the first of the list reads what none of them knows. A notation says what it knows in [`detects`](writing-a-notation.md#what-a-notation-is). The ones of the package have none, because a formula of one and a formula of the other can look the same and mean other things: put the one you want first. A program can give them one, as here, where a comment tells the formulas of RPG Dice Roller:

```ts
import { createEngine, obsidiandiceroller, rpgdiceroller } from 'diceglot';

const commented = { ...rpgdiceroller, detects: (text: string) => text.includes('#') };
const engine = createEngine({ notation: ['auto', obsidiandiceroller, commented] });
engine.roll('1d20+5 # attack').notation; // → 'rpgdiceroller'
engine.roll('4d6kh3').notation; // → 'obsidiandiceroller'
```

A saved formula keeps the notation that `resolve` gives it. See [Which notation to choose](../notations/index.md).

## Limits

`limits` says how much one roll may do. A limit is a whole number from 1 up to its ceiling, and anything else throws a `RangeError`. `DEFAULT_LIMITS` and `MAX_LIMITS` are exported.

| Limit | What it limits | Default | Ceiling | Safeguard |
| --- | --- | --- | --- | --- |
| `dice` | Dice drawn in one roll, with explosions, rerolls and saved formulas. | 10 000 | 100 000 | [S1](../safeguards.md#s1-at-most-10-000-dice-in-a-roll) |
| `results` | Results in one list. | 100 | 1 000 | [S2](../safeguards.md#s2-at-most-100-results-in-a-list) |
| `names` | Saved formulas used in one roll, and table cells that are formulas. | 1 000 | 3 000 | [S3](../safeguards.md#s3-at-most-1-000-uses-of-saved-formulas-in-a-roll) |
| `nameDepth` | Saved formulas inside saved formulas. | 10 | 10 | [S4](../safeguards.md#s4-at-most-10-saved-formulas-inside-saved-formulas), [S18](../safeguards.md) |
| `length` | The longest formula, in characters. | 1 000 | 10 000 | [S5](../safeguards.md#s5-a-formula-has-at-most-1-000-characters) |
| `depth` | Expressions inside expressions. | 100 | 100 | [S6](../safeguards.md#s6-at-most-100-levels-of-expressions), [S18](../safeguards.md) |
| `steps` | The work of one roll: every part of a formula worked out, every die, half a step for each die that a modifier or a group goes over, and the size of every saved formula or table cell that is read. | 200 000 | 1 000 000 | [S19](../safeguards.md#s19-a-roll-does-at-most-200-000-steps-of-work) |
| `output` | The longest breakdown, the longest text of a table cell, and how much text the names that functions ask for have in the `trace`, in characters. | 100 000 | 1 000 000 | [S20](../safeguards.md#s20-a-breakdown-has-at-most-100-000-characters-checked-while-it-is-put-together) |
| `traceNodes` | The nodes of the `trace` of a result. What comes after is left out of the tree, as one `omitted` node for each part. | 10 000 | 100 000 | [S28](../safeguards.md) |

Every limit has a ceiling ([S17](../safeguards.md#s17-every-limit-has-a-ceiling)), and a value over it throws a `RangeError`. `depth` and `nameDepth` can only be lowered: the deeper a formula goes, the more stack of JavaScript it needs, and the stack is not the package's to give.

A roll that goes over a limit fails with a message that carries the value: `tooManyDice`, `tooManyResults`, `tooManyNames`, `namesTooDeep`, `tooLong`, `tooDeep`, `tooManySteps` or `tooMuchOutput`. `traceNodes` never fails a roll: it only cuts the trace, and so does `output` for the names that functions ask for. No limit is of the size of the result in memory: with `detail: 'full'` each die takes about 320 characters of JSON, so with `dice` raised to 100 000 a result can have 30 MB or more. A function of your own reads the limits of its roll in `ctx.limits` ([Extending](extending.md)).

```ts
import { createEngine, DEFAULT_LIMITS, MAX_LIMITS, rpgdiceroller } from 'diceglot';

DEFAULT_LIMITS.dice; // → 10000
MAX_LIMITS.dice; // → 100000

const small = createEngine({ notation: rpgdiceroller, limits: { dice: 20 } });
const result = small.tryRoll('21d6');
result.ok; // → false
const code = result.ok ? null : result.error.code;
code; // → 'tooManyDice'
```

## Formulas from people you do not trust

A formula from a stranger can ask for a lot: `99999999d6`, a saved formula that uses itself many times, an explosion that never ends. The limits above stop most of it before it costs anything:

- `dice`, `results`, `length` and `names` refuse the obvious cases at once;
- `steps` counts the work of the roll (every part of the formula worked out, every die, the dice that each modifier goes over, and the size of every saved formula or cell that is read), so a small formula cannot do a huge amount of work;
- `output` stops a breakdown or a table cell that would write a huge text, while it is being written.

For a program that takes formulas from strangers, **lower them**. A chat bot that never needs more than 50 dice can say so:

```ts
import { createEngine, rpgdiceroller } from 'diceglot';

const stranger = createEngine({ notation: rpgdiceroller, limits: { dice: 50, steps: 5000, length: 100, output: 2000 } });
stranger.tryRoll('1000d6').ok; // → false
stranger.tryRoll('4d6kh3').ok; // → true
```

The limits make a roll cheap enough for a program, but they are **not a sandbox**: a function or a table of your own, or the random source, can still be slow, and a limit counts work, not time. For formulas from people you do not trust, roll in a Worker (or a process) that you can stop. The [playground](https://paulosincos.github.io/diceglot/) does it, with a time limit of 3 seconds ([S37](../safeguards.md#s37-the-playground-rolls-in-a-worker-with-3-seconds-and-a-heavy-link-does-not-roll-by-itself)):

```js no-run
// worker.js: answers each message with the result of one roll.
import { createEngine, rpgdiceroller } from 'diceglot';

const engine = createEngine({ notation: rpgdiceroller, limits: { dice: 1000, steps: 20000 } });

self.addEventListener('message', (event) => {
  const { id, formula } = event.data;
  const result = engine.tryRoll(formula);
  // The result is plain JSON, so it goes through postMessage as it is.
  self.postMessage({ id, result });
});
```

```js no-run
// page.js: rolls in the Worker, and ends it when it takes too long.
let worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let nextId = 0;

export function rollInWorker(formula, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      // A loop that does not give control back can only be stopped by ending the Worker.
      worker.terminate();
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      reject(new Error('The roll took too long.'));
    }, timeoutMs);
    const onMessage = (event) => {
      if (event.data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      resolve(event.data.result);
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage({ id, formula });
  });
}
```

## See also

- [Random numbers](random.md) for the `random` key, [Dice from outside](dice-from-outside.md) for `rollDice`, and [Names and tables](names-and-tables.md) for `resolve` and `table`.
- [Safeguards](../safeguards.md) for the reason and the measure behind every limit.
- The reference of [`DiceConfig`](https://paulosincos.github.io/diceglot/api/interfaces/index.DiceConfig.html) and of [`Limits`](https://paulosincos.github.io/diceglot/api/interfaces/index.Limits.html).
