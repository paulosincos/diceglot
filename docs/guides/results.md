# Results

A roll gives more than a number. This guide goes from the simple (a line to show, a number to use) to the complete (how each part of the formula was worked out), so you can stop when you have what your program needs.

## In short

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('2d6+3', { random: random.seeded(7) });
result.total; // → 12
result.text; // → '2d6+3 = [6, 3]+3 = 12'
result.breakdown; // → '[6, 3]+3'
result.highlight; // → 'max'
result.dice.map((die) => die.value); // → [6, 3]
```

`roll` throws a `DiceError` when the formula fails ([Errors](errors.md)). `tryRoll` gives the same result with `ok: true`, or a failure with `ok: false`. Both give an `Outcome`.

## The fields of an outcome

| Field | What it is |
| --- | --- |
| `ok` | Always `true`; a failure has `false`. |
| `rollId` | The id of this roll: the one you gave in the options of the call, or one that the engine made, such as `'roll-1'` ([more about it](#the-id-of-a-roll)). |
| `formula`, `notation` | The formula as given, and the notation that read it (what `'auto'` chose). |
| `total` | The number, when the result is one number; `null` for a list, a text or symbols. |
| `totals` | The numbers of the result: `[total]`, or the numbers of a list whose items are all numbers. |
| `text` | A line to show people, such as `2d6+3 = [4, 2]+3 = 9`. |
| `comment` | The free text after a formula, in a notation that has one (`Initiative` in `1d20+5 # Initiative`), or `null`. |
| `value` | What the roll gave, with a `kind`: `'number'`, `'text'`, `'tally'` or `'list'`. |
| `breakdown` | The formula with its dice, such as `[4, 5, 1d, 2]`. A `d` marks a dropped die. |
| `highlight` | `'max'`, `'min'`, `'mixed'` or `null`: whether a die was at its largest or smallest face. |
| `notes` | Extra lines, such as `6 Stunt Points`, as messages. |
| `average` | True when the roll asked for the average. |
| `dice` | Every numeric die of the roll, with its marks and the faces drawn for it. |
| `trace` | How each part of the formula was worked out, as a tree; `null` unless `detail` is `'full'`. |
| `texts` | The saved formulas and table cells the roll read, once each; the `trace` points into it. |
| `draws` | Every random number the roll used, in order. |

## The id of a roll

Every result has a `rollId`, which tells it from the result of any other roll. A program can use it as the key of a list, or to find the roll that a message is about.

```ts
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

roll('1d20+5', { rollId: 'attack' }).rollId; // → 'attack'
roll('1d20+5').rollId === roll('1d20+5').rollId; // → false
```

- **Without one, the engine makes it:** `roll-1`, `roll-2` and so on. No other roll of the program gets the same one while it runs, but the count starts again the next time the program runs.
- **Give your own**, any text that is not empty, when the id has to last longer than the program or leave it: a roll that you save, or that you send to another computer. The engine does not check that it is unique.
- It is an option of a call, and not a key of the configuration, because it is of one roll. In `createEngine` or `configure` it is a `TypeError`.
- A [failure](errors.md) has no `rollId`. A program that needs one there gives its own to the call.
- It changes nothing in the roll, and it takes no random number. But two rolls with the same seed have two ids, so a test that compares whole results leaves `rollId` out, or gives the same one to both.

## Totals and rollTotal

`total` is the number when the result is one number, and `null` otherwise. `totals` has the numbers of a list:

```ts
import { configure, random, roll } from 'diceglot';
import { myNotation } from './my-notation.ts'; // the example notation, which has functions

configure({ notation: myNotation });

const list = roll('repeat(3, 1d6)', { random: random.seeded(2) });
list.total; // → null
list.totals; // → [6, 4, 5]
```

A program that needs a number and has no use for the rest calls `rollTotal`. It gives the number, and it builds no `trace` and keeps no faces, which makes it the cheap way to roll a large formula. It throws a `DiceError` with the code `notANumber` when the result is a list, a text or symbols:

```ts
import { configure, random, rpgdiceroller, rollTotal } from 'diceglot';

configure({ notation: rpgdiceroller });

rollTotal('2d6+3', { random: random.seeded(7) }); // → 12
```

## Text

`text` is for showing a roll to people: the formula, how it was rolled and the result. Its wording can change in a minor version, so a program that needs a number reads `total` or `value`, and a program that wants its own words builds them from the fields below.

## Show a text with care

The texts of a result are **as the person typed them**. A label, a comment or the name of a table can have HTML, Markdown, a mention such as `@everyone` or a control character in it, and it goes to `formula`, `breakdown`, `text`, `comment`, and to the messages of [errors](errors.md) and notes. The engine does not change them, because only your program knows where they go:

- **On a page**, use `textContent`, or what your framework does with a text. Never `innerHTML`.
- **In a chat**, escape the marks of its format, and turn off the mentions of the message.
- **In a terminal or a log**, take the control characters out.

```ts
import { configure, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const { breakdown } = roll('1d1[<img src=x>]');
breakdown; // → '[1][<img src=x>]'
```

## Value, breakdown, highlight and notes

`value` is a union, told apart by `kind`:

| `kind` | Fields | When |
| --- | --- | --- |
| `'number'` | `value` | Almost every formula. |
| `'text'` | `text` | A table cell that is only text. |
| `'tally'` | `items`: `{ symbol, count }` | Dice of symbols, such as the ones of [diceglot-narrative](https://github.com/paulosincos/diceglot-narrative). The notation says which symbols there are. |
| `'list'` | `items`: `{ value, highlight, label? }` | Several results, such as `repeat(3, 1d6)` or `each(3d6)`. |

```ts
import { createEngine, random } from 'diceglot';
import { myNotation } from './my-notation.ts'; // the example notation, which has functions

const engine = createEngine({ notation: myNotation, random: random.seeded(1) });
engine.roll('repeat(2, 1d6)').value; // → { kind: 'list', items: [{ value: { kind: 'number', value: 6 }, highlight: 'max' }, { value: { kind: 'number', value: 1 }, highlight: 'min' }] }
```

Show a symbol in your own words with `symbolName` in the [configuration](configuration.md). Write a `switch` on `kind` with a `default` branch: a new `kind` can come in a minor version (see below).

`highlight` says whether a die counted for its largest face (`'max'`), for its smallest (`'min'`), or both in one result (`'mixed'`). It looks at `value`, and not at `natural`: a 6 and a 4 that `!!` puts together are 10, and not `'max'`. A function can give a highlight of its own, and then a note says what it means: a messy critical of [`hunger`](what-the-engine-does.md#vampire-with-hunger) is `'mixed'` with no die at its smallest face. A program can use it to color the total.

## Dice

`dice` lists every numeric die the roll drew. A die has:

- `id`, the position of the die in the list, which `trace` uses;
- `value`, what it counts for, and `natural`, the face it showed;
- `min` and `max`, the smallest and the largest face;
- `faces`, the number on each face, only in a die that a function threw with a list of them (`ctx.throwDice`);
- `rolls`, every face drawn for it, in order, so a reroll shows both faces;
- `from`, the `id` of the die whose explosion made this one, or `null`;
- the marks as booleans: `kept`, `rerolled`, `exploded`, `unique`, `matched`, `success`, `failure`, `criticalSuccess` and `criticalFailure`;
- `origin`, `'dice'` for a die of the formula or `'function'` for one that a function rolled by itself;
- `thrownIds`, the numbers of the thrown dice it is made of (see below);
- `reused`, only in [an edited roll](editing-a-roll.md): false when the die has a throw of now.

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('2d20kh1', { random: random.seeded(5) });
result.dice.map((die) => [die.value, die.kept]); // → [[20, true], [8, false]]
```

### Result dice and thrown dice

A roll has two kinds of dice, and **one result die can be made of many thrown dice**:

| | Thrown die | Result die |
| --- | --- | --- |
| What it is | A die that is thrown: the one you would pick up from the table. | An entry of `outcome.dice`: a value that counts in the formula. |
| Its number | `thrownId`: 0, 1, 2... in each roll. | `id`: its place in the result. |
| Where you see it | In `thrownIds` of a result die. | In `outcome.dice` and in the `trace`. |

`thrownIds` joins the two: it has the `thrownId` of every thrown die that a result die is made of. This is what each formula of the Dice Roller notation gives when the two dice show 6 and 3, and the explosion shows 2:

| Formula | Result die | `id` | `thrownIds` | Why |
| --- | --- | --- | --- | --- |
| `2d6!` | 6 | 0 | `[0]` | |
| | 3 | 1 | `[1]` | |
| | 2 | 2 | `[2]` | The 6 explodes, and `!` makes a die of the result for the explosion. |
| `2d6!!` | 8 | 0 | `[0, 2]` | `!!` adds the explosion to the die that exploded: one result die, two thrown dice. |
| | 3 | 1 | `[1]` | The third thrown die has no entry of its own. |

So never take one number for the other. This finds the thrown dice that `kh1` dropped:

```ts
import { configure, obsidiandiceroller, random, roll } from 'diceglot';

configure({ notation: obsidiandiceroller });

// The numbers that make a d6 show 6, 3 and 2.
const result = roll('2d6!!kh1', { random: random.sequence([0.9, 0.4, 0.2]) });
result.text; // → '2d6!!kh1 = [8!, 3d] = 8'
result.dice.map((die) => die.thrownIds); // → [[0, 2], [1]]
result.dice.filter((die) => !die.kept).flatMap((die) => die.thrownIds); // → [1]
```

How many thrown dice a result die has:

- **One**, nearly always. A reroll throws the same die again, so `1d6r1` that shows 1 and then 4 has `rolls: [1, 4]` and only one number in `thrownIds`.
- **Two or more**, when `!!` adds explosions, and when `d66%` of the Dice Roller notation reads its digits as one number.
- **None**, when nothing is thrown: a die of one face (`1d1`), and every die of an `average`.

`thrownIds` has only the dice that count in the value. When a reroll takes away the explosions of a `!!`, their numbers leave the list, and `rolls` still shows their faces. Dice of symbols are thrown too, but they are not in `dice`, so nothing in the result has their numbers.

Each number is unique in its roll. The order in which the dice get them is not a contract, so do not read anything from it.

## The trace

`trace` is a tree that follows the formula. Each node has a `kind`, `start` and `end` (where it is in the text), `value` (what it gave) and what is its own: a `dice` node lists its dice as `{ id, kept }`, and the `id` points into `dice`. This is the trace of `2d6+3` with seed 7, with the `value` of each node left out:

```json
{
  "kind": "binary", "start": 0, "end": 5, "op": "+",
  "left": { "kind": "dice", "start": 0, "end": 3, "count": null, "faces": null, "targets": [], "dice": [{ "id": 0, "kept": true }, { "id": 1, "kept": true }], "shown": null },
  "right": { "kind": "number", "start": 4, "end": 5 }
}
```

The kinds of node are `number`, `paren`, `unary`, `binary`, `dice`, `group`, `call`, `name`, `table`, `inline`, `symbols` and `omitted`. The nodes do not carry their text: `nodeText` cuts it from the formula.

```ts
import { configure, nodeText, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('2d6+3', { random: random.seeded(7) });
if (result.trace?.kind === 'binary') {
  nodeText(result.trace.left, result.formula); // → '2d6'
  nodeText(result.trace.right, result.formula); // → '3'
}
```

A saved formula or a table cell that was rolled is a node of its own (`name`, `table`) with a `formula` that holds the tree of what it rolled. Its offsets are in its own text, which is `result.texts[formula.text]`: pass that text to `nodeText`.

`traceChildren` gives the nodes right under a node, in the order of the formula, so a program can walk the tree without a `switch` on `kind`. The child of a `name` or a `table` is the root of its formula, and a `call` that left some evaluations out ends with an `omitted` node. When its function asked what a name is ([`ctx.resolve`](extending.md#functions)), a `call` has `names`, with the number of each one, its formula (the place of the text in `result.texts`, and the notation), or the error that `resolve` gave. A name that cannot be used, such as a number that is not finite, is not there. Walk the tree with a list of what is left, not with a function that calls itself for each level: a trace can be 1 000 levels deep.

```ts
import { configure, random, roll, rpgdiceroller, traceChildren } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('{4d6}kh3 + max(1d6, 1d8)', { random: random.seeded(7) });
const kinds: string[] = [];
const left = result.trace ? [result.trace] : [];
while (left.length > 0) {
  const node = left.pop()!;
  kinds.push(node.kind);
  for (const child of traceChildren(node).reverse()) left.push(child);
}
kinds.join(' '); // → 'binary group dice call dice dice'
```

A big formula has a big trace, so it is limited: `limits.traceNodes` is how many nodes it may have (10 000 by default, at most 100 000), and the tree is never deeper than 1 000 levels of objects. The rest is left out as `{ kind: 'omitted', count }` nodes, and the `value` of the nodes above is still right. A roll never fails because of the size of its trace.

## Draws and replay

`draws` has every random number the roll used. Rolling again with them gives the same result (only the `rollId` is new), so a program can save a roll and show it again later. See [Random numbers](random.md#recording-and-replaying) for the details.

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const first = roll('4d6kh3', { random: random.seeded(7) });
const again = roll('4d6kh3', { random: random.sequence(first.draws) });
again.text === first.text; // → true
```

## Detail: less work for less data

`detail` says how much of how the roll went is built:

| `detail` | `dice` | `trace` and `texts` | Use it for |
| --- | --- | --- | --- |
| `'full'` (the default) | yes | yes | Showing a roll in full. |
| `'dice'` | yes | no (`null` and empty) | Showing the dice, with no tree. |
| `'none'` | empty | no | Rolling many times and keeping only the totals. |

`draws` is always there. With `'none'` the dice keep no faces, which makes a roll cheaper in time and in memory:

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const quick = roll('2d6+3', { detail: 'none', random: random.seeded(7) });
quick.total; // → 12
quick.dice; // → []
quick.trace; // → null
```

`rollTotal` rolls with `detail: 'none'` for you.

## The result is plain JSON

The result has no functions, getters or `undefined`, so `JSON.stringify` and `structuredClone` work on it: send it to a Worker, store it, or log it.

```ts
import { configure, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = roll('4d6kh3', { random: random.seeded(7) });
JSON.stringify(result).length > 0; // → true
structuredClone(result).total === result.total; // → true
```

## What a version may change

[Versioning](../versioning.md) says it in full. For a result:

- `total`, `totals` and `value` are a contract: the same formula, configuration and random numbers give the same ones in every version of the same major.
- The wording of `text` and of `breakdown` is **not** a contract. A minor version can change it.
- A minor version can add a field to a result, a `kind` to `value` or to `trace`, and a code to `MessageCode`. Handle a `kind` you do not know with a `default` branch.
- A major version changes the order of the draws, and with it the numbers a seed gives.

## See also

- [Errors](errors.md), for the failures.
- [Configuration](configuration.md), for `detail` and `limits.traceNodes`.
- The reference of [`Outcome`](https://paulosincos.github.io/diceglot/api/interfaces/index.Outcome.html) and of the [`TraceNode`](https://paulosincos.github.io/diceglot/api/types/index.TraceNode.html) union.
