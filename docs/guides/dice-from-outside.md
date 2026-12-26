# Dice from outside

The faces of the dice do not have to come from the engine. Your program can roll 3D dice on the screen, or a person can type what they rolled on the table: you give the faces, and diceglot does the rest of the formula, from the explosions and the dropped dice to the total, the text and the `trace`. This guide shows how to give the faces, which dice come together, and what happens when an answer is wrong.

## In short

```ts
import { configure, roll, rpgdiceroller, rollAsync } from 'diceglot';

configure({ notation: rpgdiceroller });

// The faces are here already: typed by a person, or from another system.
roll('4d6kh3+1d8', { rollDice: () => [3, 5, 6, 2, 7] }).text; // → '4d6kh3+1d8 = [3, 5, 6, 2d]+[7] = 21'

// The faces take time: `rollAsync` waits for them.
const outcome = await rollAsync('4d6kh3+1d8', { rollDice: async () => [3, 5, 6, 2, 7] });
outcome.total; // → 21
```

`rollDice(dice, context)` gets a list of dice and gives a list with one answer for each die, in the same order. It is a key of the [configuration](configuration.md) like any other, so it can be in a call, in an engine or in `configure`, and the upper layer replaces the lower one. `check` never calls it, because it rolls nothing.

With `roll`, `tryRoll` and `rollTotal` the answers must be ready: a `Promise` is a `TypeError` that says to use `rollAsync` ([S32](../safeguards.md)). The two ways ask for the same dice, in the same order, and give the same result.

## The dice you get

Each die of the list is a `DieRequest`:

| Field | What it is |
| --- | --- |
| `thrownId` | The number of the die in this roll, the same one that [the result](results.md#result-dice-and-thrown-dice) has. A die that is thrown again comes with the number it had, and an explosion is a new die, with a new number. |
| `reason` | `'throw'` for the first throw of a die, `'explosion'` for a new die because one exploded, `'reroll'` when the same die is thrown again (`r`, `ro`, `u`, or a modifier of yours). |
| `from` | For a die that an explosion made, the `thrownId` of the die of the formula it comes from. `null` for a die written in the formula. |
| `sides` | How many faces the die has, always 2 or more. |
| `min`, `max` | The smallest and the largest face: 1 and 6 on a d6, -1 and 1 on a Fate die. |
| `faces` | The faces of a die that lists them (`d[1,3,5]` of the Dice Roller notation, and dice of symbols). `null` for the others. |

## The answers

An answer is the **position** of the face, from 1 to `sides`:

| Die | The answer |
| --- | --- |
| d6, d20, d100 | The number on the die. |
| Fate die (`dF`) | 1 is -1, 2 is 0 and 3 is +1. |
| `d[1,3,5]` | The place in `faces`: 1 is the face 1, 2 is the face 3 and 3 is the face 5. |
| Die of symbols | The place in `faces`, which has the symbols of each face. |

```ts
import { configure, obsidiandiceroller, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('4dF', { rollDice: () => [1, 2, 3, 3] }).text; // → '4dF = [-1, 0, 1, 1] = 1'
roll('2d[1,3,5]', { notation: obsidiandiceroller, rollDice: () => [2, 3] }).breakdown; // → '[3, 5]'
```

**`null` gives the die back to the engine**, which rolls it with `random`. So a program can show the d20 on the screen and leave the rest to the engine:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('1d20+2d6', {
  random: random.seeded(1),
  rollDice: (dice) => dice.map((die) => (die.sides === 20 ? 17 : null)),
});
result.breakdown; // → '[17]+[6, 1]'
```

## Which dice come together

Each call of `rollDice` has every die that is already known to be needed, so an interface can throw them together. A die that explodes makes a new die only when its face is known, so one roll may need many calls. This is `5d6!`:

| Call | What it asks for | The answer |
| --- | --- | --- |
| 1 | the five dice | 6, 2, 6, 1, 4 |
| 2 | two dice, one for each 6 | 3, 6 |
| 3 | one die, for the new 6 | 5 |

```ts
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const answers = [[6, 2, 6, 1, 4], [3, 6], [5]];
const asked: string[] = [];
const result = roll('5d6!', {
  rollDice: (dice) => {
    asked.push(dice.map((die) => (die.from === null ? die.reason : `${die.reason} of ${die.from}`)).join(', '));
    return answers[asked.length - 1];
  },
});
result.text; // → '5d6! = [6!, 3, 2, 6!, 6!, 5, 1, 4] = 33'
asked[1]; // → 'explosion of 0, explosion of 2'
asked[2]; // → 'explosion of 2'
```

- The **first call** has the first throw of every part of the formula that is sure to roll: the operands, what is in parentheses, in a `{}` group and in a `[[ ]]`, when the number of dice and of faces is written as a number.
- Then the explosions and the rerolls come, one part of the formula at a time, a round in each call.
- What depends on something else comes in a call of its own, when its turn comes: a calculated number of dice or faces (`(1d4)d6`), a target that rolls (`!>1d4`), the rerolls of `u`, a modifier of yours, a saved formula, the cell of a table, and what is inside a function. `repeat(6, 4d6kh3)` makes six calls, because it is the function that decides what rolls.

Special dice ask for the dice they are made of: `d66%` of the Dice Roller notation asks for one die for each digit that is not 0, `dS` asks for three d6, and `ctx.rollDie` in a [function of yours](extending.md) asks for its die.

Three things never call `rollDice`: the row of a table and a die of one face, which use `random`, and a roll with `average`, which has no dice.

## On the screen, with rollAsync

`rollAsync` awaits the answers, and it works together with names and tables that arrive late. The `signal` of the call is in `context.signal`, so the dice can stop too:

```ts no-run
import { configure, rpgdiceroller, rollAsync } from 'diceglot';
import type { DieRequest } from 'diceglot';

configure({ notation: rpgdiceroller });

// Your own code: throws the dice on the screen, and gives the position of the face each one shows.
declare function throwOnScreen(dice: readonly DieRequest[], signal?: unknown): Promise<number[]>;

const outcome = await rollAsync('8d6!', {
  rollDice: (dice, { signal }) => throwOnScreen(dice, signal),
  signal: AbortSignal.timeout(60_000),
});
```

When the `signal` aborts, the call rejects with `signal.reason`, whether or not the dice stopped.

## Many rolls at the same time

An engine with one `rollDice` may have many rolls waiting for their dice at the same time, and the numbers of the dice start at 0 in each one. To tell the rolls apart, `rollDice` gets [the id of the roll](results.md#the-id-of-a-roll) in `context.rollId`. It is the same in every call for one roll, and it is the one in the result.

```ts
import { createEngine, rpgdiceroller } from 'diceglot';

// The dice on the screen, by roll.
const screen = new Map<string, number[]>();
const engine = createEngine({
  notation: rpgdiceroller,
  rollDice: async (dice, { rollId }) => {
    const before = screen.get(rollId) ?? [];
    screen.set(rollId, [...before, ...dice.map((die) => die.thrownId)]);
    return dice.map(() => 4);
  },
});

const [attack, damage] = await Promise.all([
  engine.rollAsync('2d20kh1', { rollId: 'attack' }),
  engine.rollAsync('3d6'),
]);
attack.rollId; // → 'attack'
screen.get(attack.rollId); // → [0, 1]
screen.get(damage.rollId); // → [0, 1, 2]
```

Give your own `rollId` when you have to take the dice of a roll that fails off the screen: a failure has no `rollId`.

## Which die is which in the result

A program that shows the dice wants to know what became of each one: which was dropped, which is a critical. Each die of `outcome.dice` has `thrownIds`, the numbers of the dice you threw that it is made of:

```ts
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const { dice } = roll('4d6kh3', { rollDice: () => [3, 5, 6, 2] });
dice.filter((die) => !die.kept).flatMap((die) => die.thrownIds); // → [3]
```

[Result dice and thrown dice](results.md#result-dice-and-thrown-dice) explains why it is a list, and why it is not the `id` of the die.

## Replaying the roll

`outcome.draws` has a number for each die, also for the ones that came from outside: the number in the middle of the ones that give that face, `(position - 0.5) / sides`. So the roll can be saved and [replayed](random.md#recording-and-replaying) like any other, without `rollDice`:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const first = roll('2d6!+1', { rollDice: (dice) => dice.map((die) => (die.thrownId === 0 ? 6 : 2)) });
first.text; // → '2d6!+1 = [6!, 2, 2]+1 = 11'
roll('2d6!+1', { random: random.sequence(first.draws) }).text === first.text; // → true
```

The numbers in `thrownIds` may come in another order in the replay: the engine throws one die to its end before the next one, where `rollDice` gets the explosions a round at a time.

## When an answer is wrong

A wrong answer is a mistake of the program, not of the formula. An answer that is not a list, has another size, or has something that is not `null` or a whole number from 1 to `sides`, throws a `TypeError` that names `rollDice` and the value, also in `tryRoll` and `tryRollAsync` ([S65](../safeguards.md)). What `rollDice` itself throws reaches the caller as it is.

Check what a person types before you answer:

```ts
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

let text = '';
try {
  roll('1d6', { rollDice: () => [7] });
} catch (error) {
  text = (error as Error).message;
}
text; // → 'rollDice returned 7 for the die 0, which has 6 faces; an answer must be a whole number from 1 to 6, or null.'
```

## What to know

- **The roll runs again for each call.** The engine cannot stop in the middle of a formula, so each time it needs dice it stops, asks, and rolls again from the start with the dice it has. A die that was answered is never asked for again. A function or a modifier of yours may run more than once for one roll, so it must do the same each time and take its chance only from the roll (`ctx.rollDie`, `arg.roll`). If it does not, the roll throws an `Error`.
- **Names and tables are asked for once.** With `rollDice`, `roll` calls `resolve` and `table` once for each name and each table in a roll.
- **Every die is used in a roll that gives a result.** When the formula fails after the dice were thrown (an unknown name, for example), those dice are lost. `check` finds the mistakes of reading before anyone throws.
- **A roll with many calls may stop.** All the runs together may use at most four times `limits.steps` ([S34](../safeguards.md)). The explosions of one term are not gone over again, so `3000d6!` rolls. A formula with thousands of dice before a term that explodes many times (`2000d6!+2000d6!`), or a huge one inside a function, may fail with `tooManySteps` where a roll without `rollDice` works. A function of yours that catches this error cannot give a result in its place.
- **Dice that cannot help are not asked for.** A part of the formula that goes over a [limit](configuration.md#limits), such as `99999d6`, fails before its dice are thrown.

## See also

- [Random numbers](random.md), for the `random` that rolls the dice you leave to the engine.
- [Names and tables](names-and-tables.md#async-loading-with-rollasync), for the rest of `rollAsync`.
- [Results](results.md), for what a roll gives, with `rollId` and `thrownIds`.
- The reference of [`DieRequest`](https://paulosincos.github.io/diceglot/api/interfaces/index.DieRequest.html) and of [`RollDice`](https://paulosincos.github.io/diceglot/api/types/index.RollDice.html).
