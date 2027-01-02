# Errors

A formula that cannot be read or rolled is not a bug in your program, so diceglot gives you a failure to look at. Every failure is a message with a **code** that a program can test, the **values** that go with it, and a complete English **text** for a person. It can have a piece of the formula in it, as it was typed, so [show it as a text](results.md#show-a-text-with-care), and never as HTML. This guide says how a failure arrives, what is in it, and how to show it in your own words.

## In short

```ts
import { configure, DiceError, roll, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: rpgdiceroller });

// `tryRoll` never throws for a formula: it gives an outcome or a failure.
const result = tryRoll('2d6+');
if (!result.ok) {
  result.error.code; // → 'endsEarly'
  result.error.text; // → 'Something is missing at the end of the formula.'
}

// `roll` throws a DiceError.
try {
  roll('2d6+');
} catch (error) {
  if (error instanceof DiceError) console.log(error.code, error.message); // endsEarly Something is missing at the end of the formula.
}
```

## `roll` and `tryRoll`

| Function | A formula that fails |
| --- | --- |
| `roll`, `rollAsync`, `rollTotal` | Throws a `DiceError`. |
| `tryRoll`, `tryRollAsync` | Gives a `Failure`, `{ ok: false, error, notation, otherNotation? }`. |
| `check` | Gives the same `Failure`, and `{ ok: true, end, notation }` when the formula reads. |

Use `roll` when a wrong formula is a mistake of the program, and `tryRoll` when it comes from a person. The `Failure` and the `DiceError` carry the same information:

- `error` (in a `Failure`) or `detail` (in a `DiceError`) is the `DiceMessage`. `DiceError.code` is `detail.code`, and its `message` is the English text;
- `notation` is the notation that read the formula (what `'auto'` chose);
- `otherNotation` is set when the notation of the roll could not read the formula and **another** one can, and the formula has dice, a table or a function. Only a notation that you gave to the engine is suggested, and only one that says it can be: of the ones of the package, `'obsidiandiceroller'`. The page of a notation in another package says if it can. Offer it to the person, with a name that tells Dice Roller from RPG Dice Roller: "Did you mean the notation of Dice Roller (Obsidian)?" A formula that is too long, or that comes from a saved formula, never gets the suggestion.

```ts
import { configure, obsidiandiceroller, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: [rpgdiceroller, obsidiandiceroller] });

const result = tryRoll('1dS');
if (!result.ok) {
  result.error.code; // → 'unexpected'
  result.otherNotation; // → 'obsidiandiceroller'
}
```

Only the formula can fail. A mistake in the **configuration** (a `random` that is not a function or a source, a limit out of range, a function named like a die, no notation at all) is a mistake of the program: `createEngine`, `configure` and the calls throw an `Error` (`TypeError` for an unknown key or a wrong type, `RangeError` for a value out of range) and never give a failure. The exceptions of your own callbacks (`resolve`, `table`, `pick`, `symbolName`, `rollDice`, the random source) reach the caller of `roll` as they are ([S14](../safeguards.md#s14-the-error-of-the-source-or-of-a-callback-reaches-the-caller-unchanged)), and a callback that returns the wrong shape throws a `TypeError` that names it ([S15](../safeguards.md#s15-a-callback-that-returns-the-wrong-shape-throws-a-typeerror-that-names-it)).

**A `DiceError` does not go to a Worker as it is.** `structuredClone` and `postMessage` make a plain `Error` of every class of error, with no `code` and no `detail`. Send `error.detail`, or use `tryRoll`: both are plain JSON.

## A message

A `DiceMessage` is `{ code, vars, text }`. `vars` depends on the code, and TypeScript knows it: after you test `code`, `vars` has the right fields.

```ts
import { configure, rpgdiceroller, tryRoll } from 'diceglot';

configure({ notation: rpgdiceroller });

const result = tryRoll('1d6+unknownThing');
if (!result.ok && result.error.code === 'unknownName') {
  result.error.vars.name; // → 'unknownThing'
  result.error.text; // → '"unknownThing" is not a known name.'
}
```

A message can hold another one. `savedFormula` (a saved formula that failed), `tableCell` (a formula inside a table cell that failed) and `part` (a part of a [list of parts](editing-a-roll.md) that failed) carry the message of the failure in `vars.message`, so a program can show where it happened and why.

The `notes` of an outcome are messages too: [these ones](#notes-of-an-outcome).

## Your own words

`text` is English. A program that speaks another language, or wants its own tone, writes a text for each `code`. `MessageVars` lists every code and its values, so a `Record` over `MessageCode` makes TypeScript tell you when a new code has no text:

```ts
import { configure, isMessage, message, rpgdiceroller, tryRoll } from 'diceglot';
import type { DiceMessage, MessageCode } from 'diceglot';

configure({ notation: rpgdiceroller });

// Your own words for some codes. The others fall back to the English text of the package.
const words: Partial<Record<MessageCode, (message: DiceMessage) => string>> = {
  endsEarly: () => 'Your formula stops too soon. Did you forget a number?',
  unknownName: (m) => (m.code === 'unknownName' ? `I do not know "${m.vars.name}".` : m.text),
  tooManyDice: (m) => (m.code === 'tooManyDice' ? `That is a lot of dice! ${m.vars.max} is the most.` : m.text),
};

function show(error: DiceMessage): string {
  return words[error.code]?.(error) ?? error.text;
}

const result = tryRoll('2d6+');
const shown = result.ok ? null : show(result.error);
shown; // → 'Your formula stops too soon. Did you forget a number?'
show(message('divZero')); // → 'A number cannot be divided by zero.'
isMessage(message('divZero')); // → true
```

For a complete translation, write `Record<MessageCode, ...>` without `Partial`: the compiler then lists the codes you forgot, and lists the new ones when a minor version adds a code (`MessageCode` only grows: [Versioning](../versioning.md)).

The helpers:

- `message(code, vars)` builds a message with its English text, for a function of yours that wants to fail with a code of the package. It does not have the texts of the codes of other packages;
- `isMessage(value)` tells whether a value is a message;
- `textMessage(text)` is a message that is only a text, `{ code: 'text', vars: { text }, text }`. A function fails with one when it gives a string to `ctx.fail`;
- `new DiceError(message)` makes the error that `roll` throws, with a message or a string (a string becomes a `textMessage`).

```ts
import { DiceError, textMessage } from 'diceglot';

textMessage('Give an even number.'); // → { code: 'text', vars: { text: 'Give an even number.' }, text: 'Give an even number.' }
new DiceError('Give an even number.').code; // → 'text'
```

## The codes

Each code, the values it carries, and its English text, in groups. A value written as `<name>` is replaced by the text, and a number by the number.

The codes are the same for every notation, and some of them come only from notations of other packages: `modifierDice`, `neverMatches`, `usePower`, `textLooksLikeDice`, `repeatedModifier`, `failureAlone`, `tableShape`, `afterCalculation`, `onlyNumber`, `neverEnds`, `writtenNumber`, `timesRange`, `comparisonLast`, `twoResults`, `onlyDiceBefore`, `diceAtLeast`, `diceExactly` and, in the notes, `notRolled`. Nothing gives `unknownCondition` today: it is there because a code never goes out before a major version.

A notation in another package can have codes that are only its own. They start with its name, as in `'pool/tooFew'`, they are in the documentation of that package, and they are in `MessageCode` only in a program that imports it ([how to write one](writing-a-notation.md#a-code-of-your-own)).

Every error of the engine, and of the notations of its author, has a code of its own ([S70](../safeguards.md#s70-every-error-of-the-engine-and-of-a-notation-has-a-code)). The code `text` is only for a text that comes from your program, such as the one that a function of yours gives to `ctx.fail`.

### Reading a formula

| Code | Values | English text |
| --- | --- | --- |
| `empty` | | There is no formula to roll. |
| `unexpected` | `char`, `pos` | "`<char>`" does not fit at position `<pos>`. |
| `endsEarly` | | Something is missing at the end of the formula. |
| `unmatchedClose` | | There is a ")" with no "(" before it. |
| `missingClose` | | A "(" was not closed. |
| `missingBracket` | | A "[" was not closed. |
| `missing` | `close` | Missing "`<close>`". |
| `useInstead` | `char`, `pos`, `instead` | "`<char>`" does not fit at position `<pos>`. Write "`<instead>`" in its place. |
| `usePower` | `pos` | Write ** for powers, not ^ (position `<pos>`). |
| `tooLarge` | `number` | `<number>` is over the largest number allowed. |
| `wholeDice` | | Use a whole number of dice. |
| `noFaces` | | There is no die without faces. |
| `faceTooLarge` | | A face is over the largest number allowed. |
| `missingFaces` | `pos` | The die at position `<pos>` needs its faces, such as d6. |
| `facesShape` | `inside` | "[`<inside>`]" does not say the faces of a die. Write them as [3,5], [3-5] or [1,3,5]. |
| `stuntOne` | | Stunt dice have no number before them but 1: write 1dS. |
| `textLooksLikeDice` | `text`, `pos` | "`<text>`" at position `<pos>` is after a space, so it does not count in the roll. Join it to the formula, or write \ before it if it is a comment. |

### Modifiers, conditions and groups

| Code | Values | English text |
| --- | --- | --- |
| `unknownModifier` | `name`, `pos` | There is no modifier "`<name>`", at position `<pos>`. |
| `repeatedModifier` | `name`, `pos` | "`<name>`" at position `<pos>` repeats or conflicts with another modifier. |
| `modifiersRegular` | | Percent and stunt dice take no modifiers. |
| `conditionsRegular` | | Percent and stunt dice take no conditions. |
| `unknownCondition` | `pos` | The condition at position `<pos>` is not valid. |
| `conditionNumber` | `condition` | Write a number after "`<condition>`". |
| `failureAlone` | `pos` | "f" at position `<pos>` only works with a success target, such as 3d6>4f1. |
| `groupShape` | | A group can only count successes for one set of dice. Separate the others with commas. |
| `modifierGroup` | `name` | `<name>` only works on dice, not on a group. |
| `modifierDice` | `name`, `pos`, `dice` | "`<name>`" at position `<pos>` does not work on `<dice>`. |
| `afterCalculation` | `name`, `pos` | "`<name>`" at position `<pos>` is after a calculation. It works on dice and on sets: for a set of one, write a comma before the ")". |
| `onlyNumber` | `text`, `name`, `pos` | "`<text>`" at position `<pos>`: "`<name>`" takes only a number, such as `<name>`2. |
| `neverEnds` | `text`, `pos`, `once` | "`<text>`" at position `<pos>` would never end: there is always a highest and a lowest die. Use "`<once>`" to roll it again once. |
| `writtenNumber` | `name` | "`<name>`" needs a written number, such as `<name>`2: a calculation or a name does not work here. |
| `diceAtLeast` | `name`, `pos`, `min`, `example` | "`<name>`" at position `<pos>` is for `<min>` dice or more, such as `<example>`. |
| `diceExactly` | `name`, `pos`, `count`, `example` | "`<name>`" at position `<pos>` is for `<count>` dice, such as `<example>`. |

### Calculations and results

| Code | Values | English text |
| --- | --- | --- |
| `twoResults` | `name`, `example` | "`<name>`" next to another operator can have two results. Use parentheses to say what goes first, as in `<example>`. |
| `onlyDiceBefore` | `name` | "`<name>`" works on each die, so what is before it can only have dice, as in 4d6`<name>`2 or (2d6 + 1d8)`<name>`2. |
| `comparisonLast` | `name`, `pos` | "`<name>`" at position `<pos>`: a formula has one comparison, and it comes last, outside of any parentheses. |
| `timesRange` | `sign`, `max`, `value` | The number before "`<sign>`" goes from 1 to `<max>`; it is `<value>`. |
| `divZero` | | A number cannot be divided by zero. |
| `notFinite` | | The result is not a valid number. |
| `notNumber` | | This result is not a number and cannot be used here. |
| `notANumber` | | The result is not one number. (`rollTotal` throws it for a list, a text or symbols.) |
| `listHere` | | Several results cannot be used here; only one number fits. |
| `listSizes` | `a`, `b` | Lists of different sizes cannot be combined: `<a>` and `<b>` results. |
| `noAverage` | | The average is not available when counting successes or matches. |
| `averageSymbols` | | The average is not available for narrative dice. |
| `averageTable` | | The average is not available with a table. |

### Functions

| Code | Values | English text |
| --- | --- | --- |
| `unknownFunction` | `name`, `pos` | Unknown function "`<name>`" at position `<pos>`. |
| `functionArgs` | `name` | Wrong number of arguments for `<name>`. |
| `argInteger` | `index`, `name`, `min`, `max` | Argument `<index>` of `<name>` must be a whole number from `<min>` to `<max>`. |
| `needsDice` | `name` | `<name>` needs dice rolled in the formula. |
| `notParts` | `name` | `<name>` needs dice without a bonus: write the bonus after the function. |
| `oneWildDie` | `name` | `<name>` takes exactly one wild die. |
| `onlyD10` | `name` | `<name>` takes only d10. |
| `functionResult` | `name` | The function `<name>` returned an invalid result. |
| `functionFailed` | `name`, `message` | `<name>`: `<message>`. The function threw an exception. |
| `text` | `text` | The text itself. A function or a modifier failed with a string. |

### Names and tables

| Code | Values | English text |
| --- | --- | --- |
| `unknownName` | `name` | "`<name>`" is not a known name. |
| `selfRef` | `name` | "`<name>`" is used inside itself. |
| `namesTooDeep` | `name`, `max` | "`<name>`" is inside too many other names: at most `<max>` can be one inside the other. |
| `savedFormula` | `name`, `message` | In the saved formula "`<name>`": and the message of the failure. |
| `part` | `index`, `message` | Part `<index>`: and the message of the failure. Only for a [list of parts](editing-a-roll.md). |
| `noTables` | | Tables cannot be used here. |
| `tableNotLoaded` | `target` | The table "`<target>`" is not loaded. |
| `tableShape` | `target` | "[[`<target>`]]" is not a table: write [[Note#Heading]] or [[Note#Heading\|2]], with the number of the column. |
| `tableCell` | `target`, `message` | Table "`<target>`": and the message of the failure. |

### Limits

| Code | Values | English text |
| --- | --- | --- |
| `tooLong` | `max` | The formula is longer than `<max>` characters. |
| `tooDeep` | | The formula has too many levels of parentheses. |
| `tooManyDice` | `max` | A roll has at most `<max>` dice. |
| `tooManyResults` | `max` | That is more than `<max>` results. |
| `tooManyNames` | `max` | That uses saved formulas more than `<max>` times. |
| `tooManySteps` | `max` | That takes more than `<max>` steps to roll. |
| `tooMuchOutput` | `max` | The result is longer than `<max>` characters. |

Each one comes from a limit ([Configuration](configuration.md#limits)).

### Notes of an outcome

| Code | Values | English text |
| --- | --- | --- |
| `notRolled` | `text`, `pos` | "`<text>`" at position `<pos>` is in the comment, and it was not rolled. |
| `neverMatches` | `text`, `pos` | "`<text>`" at position `<pos>` does nothing: these dice have no such face. |
| `stuntPoints` | `points` | `<points>` Stunt Points |
| `criticalFailure` | | Critical failure |
| `criticalSuccess` | | Critical success |
| `messyCritical` | | Messy critical |
| `bestialFailure` | | Bestial failure |

## See also

- [Configuration](configuration.md), for the limits behind the `tooMany...` codes.
- [Extending](extending.md), for failing from a function of your own.
- The reference of [`DiceMessage`](https://paulosincos.github.io/diceglot/api/types/index.DiceMessage.html), [`MessageVars`](https://paulosincos.github.io/diceglot/api/interfaces/index.MessageVars.html) and [`DiceError`](https://paulosincos.github.io/diceglot/api/classes/index.DiceError.html).
