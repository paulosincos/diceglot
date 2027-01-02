# Editing a roll

At the table, people often roll first and see the mistake later: one die is missing, another is too many, the bonus was +7 and not +5, or that die did not explode. Nobody wants to throw everything again. `edit` turns a result into a list of parts that can be rewritten, `preview` says what will happen to each die, and `roll` takes the list back and rolls only what is missing.

To try it, roll something in the [playground](https://paulosincos.github.io/diceglot/) and open "Edit this roll". Its Code section shows the calls that make the same edit.

## In short

```ts
import { configure, edit, preview, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const first = roll('3d6!+5', { random: random.seeded(3) });
first.text; // → '3d6!+5 = [3, 5, 6!, 2]+5 = 21'

const parts = edit(first);
parts.map((part) => part.text); // → ['3d6!', '5']

parts[0].text = '3d6'; // it does not explode any more
parts.push({ text: '1d6' }); // and there is one more die

// What will happen, with nothing rolled yet.
preview(parts, { redistribute: 'removed' })[2].dice[0].state; // → 'moved'

// The die that the explosion made is the new d6.
roll(parts, { redistribute: 'removed' }).text; // → '3d6+5+1d6 = [3, 5, 6]+5+[2] = 21'
```

## The parts

A part is one term of the sum, as a player reads the formula. `(2d6+1)*2-floor(1d8/2)` has two: `(2d6+1)*2` and `- floor(1d8/2)`. What is inside parentheses, a group or a function stays in the text of its part.

Some formulas are one part, whole: the ones of a notation that writes a sum with other signs, or where a term alone is not a formula. `edit` reads the parts again before it gives them, so the parts of a result always roll it again.

| Field of `RollPart` | What it is |
| --- | --- |
| `op` | The sign before the part, `'+'` or `'-'`. Without it, `'+'`. |
| `text` | What is rolled: `3d6!`, `5` or `(2d6+1)*2`. |
| `dice` | The dice that fell for it. |
| `rolled` | How the part was when it was rolled, for the engine. |

- **Only `op` and `text` are for you to change**, and a part of your own only needs `text`. The text says how many dice there are and what is done with them.
- **A sign at the start of the text wins over `op`**, so a person can type `-1d8` in the field.
- **`dice` is what fell, and editing does not change it.** So nothing is lost while a person types: write the old text again, and the old roll is back.
- **A part with an empty text is out of the formula**, but its dice stay in the list. To throw them away for good, take the part out of the list.
- **The list can be in any order.** A new part goes where you put it, and a part that moves takes its dice along, with nothing rolled. Only `'all'`, below, gives the dice again by the new order.
- **A part that is in the list twice has its dice once**, in the first place. The other one is rolled, as a new part. So a button that duplicates a line gives new dice.
- **The parts are plain JSON.** They can be saved and sent to another computer, and no function of diceglot changes them.
- **Dice of symbols are one part**, because they have no signs. A new part, such as `{ text: '1g' }`, is put beside it, with a space.

The spaces around the signs and the free text after the formula are not in the parts.

## Where the dice go

The option `redistribute` says what happens to a die that lost its place, because the text now has fewer dice, does not explode, or is empty:

| `redistribute` | A die that still fits in its part | A die that lost its place |
| --- | --- | --- |
| `'none'` | stays | is discarded |
| `'samePart'` (the default) | stays | may take a new place of the same part |
| `'removed'` | stays | may take a new place of any part |
| `'all'` | is given again | is given again |

The dice that are given again go in the order they were rolled: the first one takes the first free place of its type in the new formula. What is still missing is rolled, and what is left is discarded. With no change in the list, the four give the first roll again.

In these examples, `?` marks a die that was rolled now:

| Roll | The new parts | `'none'` | `'samePart'` | `'removed'` | `'all'` |
| --- | --- | --- | --- | --- | --- |
| `3d6!+5 = [3, 5, 6!, 2]+5` | `4d6`, `5` | `[3, 5, 6, 1?]+5` | `[3, 5, 6, 2]+5` | `[3, 5, 6, 2]+5` | `[3, 5, 6, 2]+5` |
| `3d6!+5 = [3, 5, 6!, 2]+5` | `3d6`, `5`, `1d6` | `[3, 5, 6]+5+[1?]` | `[3, 5, 6]+5+[1?]` | `[3, 5, 6]+5+[2]` | `[3, 5, 6]+5+[2]` |
| `4d6+2d6 = [1, 5, 1, 5]+[2, 3]` | `1d6`, `2d6`, `1d6` | `[1]+[2, 3]+[1?]` | `[1]+[2, 3]+[1?]` | `[1]+[2, 3]+[5]` | `[1]+[5, 1]+[5]` |

`redistribute` is an option of one call, with a list of parts only: with a formula in a text it is a `TypeError`, and `configure` and `createEngine` refuse it. Give the same value to `preview` and to `roll`.

## The rules of the dice

1. **A face only serves a die of the same type.** A 5 of a d6 is not a 5 of a d8 ([S66](../safeguards.md)).
2. **The modifiers of the new text are for the old dice too.** With a new `!`, an old 6 explodes. With a new `r1`, an old 1 is rolled again.
3. **When a die stops exploding, the dice of its explosions lose their place.** From `3d6!` to `4d6`, the die of the explosion becomes the fourth.
4. **A die that moves takes its explosions along** when the new term explodes. If it does not, they are given again as any other die.
5. **An explosion that is born now is always rolled**, even when an old die is left: nobody knows about it before the roll.
6. **When a part has many terms of dice**, they are matched in order: first the ones with the same text, and then the ones that keep more dice.
7. **When a function rolls many times**, each time keeps its dice: from `repeat(3, 2d6)` to `repeat(4, 2d6)`, only the fourth is rolled. In a `repeat(1d4, 2d6)` too, the die that says how many times it is stays, and so do the others.

## Before the roll: `preview`

`preview(parts, options)` rolls nothing. It gives one `PartPreview` for each part, with its `op`, its `text` and the `state` of each die:

| `state` | What it means | How a screen can show it |
| --- | --- | --- |
| `kept` | it stays in its place | as it is |
| `moved` | it goes to another place; `from` is the part where it fell | in another color |
| `new` | it will be rolled | `?` |
| `discarded` | it fell, and does not count any more | crossed out |

```ts
import { configure, edit, preview, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const parts = edit(roll('3d6+1d8', { random: random.seeded(1) }));
parts[0].text = '2d6';
parts[1].text = '2d8';
preview(parts).map((part) => part.dice.map((die) => die.state)); // → [['kept', 'kept', 'discarded'], ['kept', 'new']]
```

It is quick enough to call at each key a person presses. While the text is not complete, it throws a `DiceError` with the code `part`, which says the part and what is wrong in it:

```ts
import { configure, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = tryRoll([{ text: '2d6' }, { text: '3d' }]);
const error = result.ok ? null : result.error;
error?.code; // → 'part'
error?.text; // → 'Part 2: The die at position 2 needs its faces, such as d6.'
```

`preview` does not call `resolve`, `table` or `rollDice`. To count the dice of a function, such as `repeat`, it runs the function a few times, with random numbers of its own, and `unknown` is true when they do not give the same dice. The dice that a function throws by itself, as `bonus` does, are in the preview too. There, a name that the function asks for with [`ctx.resolve`](extending.md#functions) is the number it was. When it was not a number, or it is new, `unknown` is true.

It cannot know if a die will explode or be rolled again. And when `unknown` is true, the part has something else that only the roll tells, such as a saved formula, a table or `(1d4)d6`, or a function that lets a die say how many dice there are, as in `repeat(1d4, 2d6)`, or [one call rolls the whole sum](#when-one-call-rolls-the-whole-sum).

### Choosing the die that leaves

From `3d6` to `2d6`, the last die leaves. To choose another one, give it `out: true`, and it is not used anywhere. With the same text, a die that is `out` is rolled again. The part is then one that changed, so what is [only kept with the same text](#names-tables-and-calculated-dice), such as the dice of a saved formula in it, is rolled again too:

```ts
import { configure, edit, random, roll, rpgdiceroller } from 'diceglot';

configure({ notation: rpgdiceroller });

const parts = edit(roll('3d6', { random: random.seeded(3) }));
parts[0].dice?.map((die) => die.rolls[0]); // → [3, 5, 6]
if (parts[0].dice) parts[0].dice[1].out = true;
parts[0].text = '2d6';
roll(parts).breakdown; // → '[3, 6]'
```

## The result

A list of parts goes wherever a formula goes: `roll`, `tryRoll`, `rollTotal`, `rollAsync`, `tryRollAsync` and `check`. The result is an `Outcome` like any other. It can be [replayed](random.md#recording-and-replaying) with `draws`, and edited again.

- **`reused`**, in each die of `outcome.dice`, is true when the die was made only of old throws, so a table can see that the roll was edited.
- **An old die keeps its number in `thrownIds`**, and a new one gets a number that no die of the first roll had. This is from one result to the next: when you edit the new result, a new die may take the number of one that left before. To know a die in a chain of edits, keep the `rollId` of its result too. When a number of your program changed, [the face says which old die it is](#names-tables-and-calculated-dice).
- **With [`rollDice`](dice-from-outside.md)**, your program is asked only for the dice that are missing.
- **The notation** is the one that read the first roll, unless the call has another. The list says it (`rolled.notation`), so when the list comes from a person you do not trust, give `notation` in the call.
- **A part that takes no sign beside it gets parentheses**, when the notation needs them: a `7d10>>8` with a new part `1` is rolled as `(7d10>>8)+1`. Two formulas that the notation reads in a sum are only joined, so put the parentheses yourself around a part that has to stay whole, such as a comparison.

## Names, tables and calculated dice

A part that did not change gives exactly the same again, with its saved formulas, its tables, its `(1d4)d6` and what your own functions rolled. If a saved formula or a table is not what it was, its dice are rolled again. A saved formula is its text and its notation, so the same text in another notation is another one, and a cell of a table is its text and the formula that it is rolled as. When a table is read more than once, its cells are compared in their order. If a number is not what it was, the new one is used, and the dice stay while they are of the same type: with another `n`, `(n)d6` keeps its dice, and `1d(n)` is rolled again. The dice of `(n+1d20+1d6)*1` stay too.

There are some rare cases with a function of your own that catches an error:

- **A name that was an error and is a saved formula now** may take the die that the function threw, when it is of the same type: if the function threw a d12 for an unknown `x`, and `x` is now `1d12`, the old face is the one of `x`, and the d12 of the function, if it throws one, is new.
- **What was read in an argument that failed is not in the result.** When the types of the dice cannot be told either, as with a table in the part, a change there may not be seen ([C23](../compromises.md)).
- **A function that reads the same table in two arguments, and not in the order they are written**, has its dice rolled again, even when nothing changed ([C24](../compromises.md)).

There is one more rare case. In a part with dice of more than one type, some of them thrown again or exploded, or with a table, the engine may not be able to tell which die had each random number. Then the dice that come after the number that changed are rolled again, while `preview`, which does not ask for the number, shows them as `kept`.

A number that changed may also change which dice explode or are thrown again, so the faces of before may be on other dice. Then each die takes, in `thrownIds`, the number of the first old die of its part that has the same type, showed the same face, and still has its number free. When there is none, it takes a new number, and `reused` is still true: when a die that showed 1 and then 5 is not thrown again any more, the 5 may be the next die, and one number cannot be of two dice.

When the text of that part changes, those dice are rolled again, and they do not go to another place. The dice that are written in the text are kept as usual.

## When one call rolls the whole sum

Some notations read a sum as one call of a function of their own, and that function throws all the dice. The notations of this package do not. Then `edit` gives the whole sum as one part. You can still put more parts beside it, but the engine cannot see which part asks for a die. So there are other rules for a list where one call rolls more than one part:

- **The first parts that did not change keep their dice.** With `{ text: '1d4' }` after an old `1d6`, only the d4 is rolled.
- **From the first part that is new or changed, every die is rolled**, the ones of old parts too: one of their faces could go to another part. So put a new part at the end. A part with an empty text does not count.
- **A part is rolled again, and the ones after it, when nobody can tell which die had each random number:** it has dice and a table, or, in a rare case, dice of more than one type with some of them thrown again.
- **No die takes another place**, so the four values of `redistribute` do the same.
- **`unknown` is true in every part of `preview`**: only the roll tells which dice the function throws. `preview` shows the dice that wait for the function as `kept`. They are used in the order they were thrown, while the function asks for dice of the same types. When it asks for another type, what is left is rolled.

The result is one part again.

## What cannot be edited

`edit` throws a `TypeError` that says why for a result:

- with no `trace`: roll with `detail: 'full'`, which is the default;
- made with `average`, because no die was rolled;
- so big that its trace left nodes out ([limits](configuration.md#limits));
- where a function caught an error that came after a random number was taken, as in `own(1d6+x)` when nobody knows `x`, or in `own([[T]])` when the row is an error or its formula cannot be read. That number is in no die of the result.

Results and parts that you saved with an older version can still be edited. The parts of 2.6.0 or before do not say the notation of a saved formula, nor the formula of a cell. When only that changed, the dice of a name are rolled again if they are of another type, as far as the engine can tell, and the dice of a table stay. A saved result says both, so `edit` of it does not have this limit. The other way does not work: 2.6.0 refuses parts of a newer version that have a saved formula or a table.

`edit` reads the formula with the functions, the modifiers and the limits of the engine. When they are not in the global configuration, use the methods of the engine that rolled: `engine.edit(outcome)`.

A list with something that `edit` did not give is a `TypeError` too: a part with no `text`, or a face that the die does not have. But diceglot cannot tell if someone changed a face for another one of the same die. The numbers in `rolled.draws` also say which row of a table and which symbols fell, and `reused` says nothing of those: it is only about dice with numbers. When the faces and these numbers do not agree, `preview` shows the faces, and the roll of a part that did not change follows the numbers. In a game with people you do not trust, keep the parts on the server.
