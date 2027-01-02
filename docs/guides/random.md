# Random numbers

Every die in diceglot comes from one source of random numbers. By default it is `Math.random`, but a program can give another: a source with a **seed**, which repeats the same rolls, Web Crypto, or a list of fixed numbers for a test. This guide shows each one, and how to save a roll and replay it.

## In short

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('4d6kh3', { random: random.seeded(42) }).total; // → 9
roll('4d6kh3', { random: random.seeded(42) }).total; // → 9
```

A source is an object with `next()`, which gives a number from 0 up to, but not including, 1. A plain function that does the same (`() => number`) is accepted too. A die with `f` faces is `Math.floor(next() * f) + 1`.

## The sources

The namespace `random` has them all:

| Source | What it is |
| --- | --- |
| `random.math()` | Calls `Math.random`. It is what a roll uses when no `random` is set. |
| `random.crypto()` | Uses Web Crypto (`crypto.getRandomValues`), for rolls that must not be guessed. It throws when it is made if the environment has none. |
| `random.seeded(seed, algorithm?)` | The same numbers for the same seed. |
| `random.sequence(values, { then? })` | Fixed numbers, for tests. |
| `random.record(source?)` | Remembers every number it gives. |
| `random.fromState(state)` | A seeded source that goes on from a saved state. |

Give a source to the `random` key of a [configuration](configuration.md), or to one call:

```ts
import { configure, createEngine, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('1d20', { random: random.crypto() }).ok; // → true
const engine = createEngine({ notation: rpgdiceroller, random: random.seeded('campaign 1') });
engine.roll('2d6').total; // → 5
```

`random` throws a `TypeError` before the roll when it is neither a function nor a source, and a `RangeError` when a number is not from 0 up to, but not including, 1. An exception that the source itself throws reaches the caller as it is, even through a function or a modifier of yours.

## Seeds

`random.seeded(seed, algorithm?)` gives the same numbers for the same seed. The seed is a text or a safe integer, and a number is the same as its text: `seeded(42)` and `seeded('42')` are one sequence. The algorithm is `'xoshiro128**'` (the default), `'sfc32'` or `'mulberry32'`, and each gives its own numbers:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('4d6kh3', { random: random.seeded('42') }).total; // → 9
roll('4d6kh3', { random: random.seeded(42, 'sfc32') }).total; // → 14
roll('4d6kh3', { random: random.seeded(42, 'mulberry32') }).total; // → 9
```

**The same seed gives the same result within a major version**, with the same formula and configuration. Only `rollId`, the id of the roll, is another one each time, unless you give it. The algorithms, the way a seed becomes a state and the number of draws a die uses are part of the contract ([Versioning](../versioning.md#seeds); [S10](../safeguards.md#s10-the-number-and-the-order-of-random-numbers-do-not-change-within-a-major-version) and [S13](../safeguards.md#s13-the-seeded-sources-are-a-contract)). A major version may change them, and a fix of a parity bug (a patch) can change what a formula rolls, as [Versioning](../versioning.md#seeds) says.

A source is a stream: each roll takes the next numbers. To repeat a roll, make a new source with the same seed, or save the state (below).

**`'mulberry32'` is small.** It has 2^32 states, so two seeds can give the same numbers from some point on, and a long chain of forks ends up going around. Use it for a few seeds, and the default for one seed for each user, room or message.

## Saving the state, and `fork`

A seeded source can save its place and go on later, even in another program. The state is plain JSON:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const game = random.seeded('campaign 1');
roll('2d6', { random: game }).total; // → 5

const saved = JSON.stringify(game.getState()); // { algorithm, words }
// ... later, even in another program:
const again = random.fromState(JSON.parse(saved)); // or game.setState(state)
roll('2d6', { random: again }).total; // → 8
roll('2d6', { random: game }).total; // → 8
```

`fork()` gives a new source that does not depend on the first one anymore. The first moves on as it makes the fork. Use it to give a part of a program its own stream, so what it rolls does not change the numbers of the rest:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const game = random.seeded('campaign 1');
roll('2d6', { random: game }).total; // → 5
const side = game.fork();
roll('2d6', { random: side }).total; // → 6
roll('2d6', { random: game }).total; // → 7
roll('2d6', { random: side }).total; // → 10
```

`uint32()` gives the next 32 bits as a whole number, for a program that needs a number of its own from the same stream. A seed, a state and a sequence are checked when they are made or set ([S51](../safeguards.md#s51-seeds-states-and-sequences-are-checked)): a state with an unknown algorithm, a wrong number of words or a word out of range, a seed that is not a text or a safe integer, and a value of a sequence outside 0 up to 1 throw a `TypeError` or a `RangeError` at once, and not in the middle of a roll.

## Fixed numbers for tests

`random.sequence(values, { then? })` gives the numbers you list, in order. A test can say exactly which faces to roll: a number `n` gives the face `Math.floor(n * faces) + 1`, so `0` is always the first face and `0.99` the last.

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('1d6+1d6', { random: random.sequence([0, 0.99]) }).total; // → 7
```

When the numbers end, the source goes on with `then` (a function or a source), or throws an `Error`:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('3d6', { random: random.sequence([0], { then: random.seeded(1) }) }).total; // → 8

try {
  roll('3d6', { random: random.sequence([0]) });
} catch (error) {
  console.log((error as Error).message); // The sequence ran out after 1 numbers.
}
```

## Recording and replaying

`random.record(source?)` wraps a source and remembers every number it gives, in `draws`. And every result already has `draws`, the numbers that roll used. Both can be fed to `random.sequence` to **replay** the roll:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const first = roll('4d6kh3!', { random: random.seeded(7) });
const again = roll('4d6kh3!', { random: random.sequence(first.draws) });
again.text === first.text; // → true
again.draws.length === first.draws.length; // → true
```

A replay gives the same result, with the same dice and `trace` (only the `rollId` is new), as long as the formula and the configuration are the same. It is how to save a roll in a file or a database: keep the formula and `draws` (plain numbers), and roll again with `random.sequence(draws)` to show it. It does not depend on the algorithm, so it works even after a major version changes the seeded sources.

The recorder is for a program that wants the numbers of **several** rolls, or of a roll that fails half way (a failure has no `draws`, but the recorder has what was drawn until then):

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const recorder = random.record(random.seeded(5));
roll('2d6', { random: recorder }).total; // → 9
const drawn = recorder.takeDraws(); // gives the numbers and forgets them
drawn.length; // → 2
recorder.draws.length; // → 0
```

`draws` of a recorder is a live view. Use `takeDraws()` between rolls, or one recorder for each roll: a recorder used for many large rolls keeps everything.

The same pair does the manual loop for tables that load late: roll, read the table that the failure names, and roll again with the same numbers. [`rollAsync`](names-and-tables.md#async-loading-with-rollasync) does it for you.

## What a source must do

- Give numbers from 0 up to, but not including, 1. A die takes `Math.floor(next() * faces)`, and the package checks the range ([S12](../safeguards.md#s12-a-random-number-outside-0-up-to-1-stops-the-roll)).
- Be the only thing a roll takes numbers from, except for the [dice from outside](dice-from-outside.md). A roll with the same source and the same formula takes the same numbers in the same order.
- It can throw. The exception comes out of `roll` as it is.

## See also

- [Results](results.md#draws-and-replay), for `draws`.
- [Dice from outside](dice-from-outside.md), when the faces do not come from random numbers.
- [Configuration](configuration.md), for the layers a `random` can come from.
- The reference of the [`random` namespace](https://paulosincos.github.io/diceglot/api/modules/index.random.html) and of [`SeededRandom`](https://paulosincos.github.io/diceglot/api/interfaces/index.SeededRandom.html).
