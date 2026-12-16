# dice-parsers

Dice notation parsers and one evaluator. A formula is read by the parser of its notation, the Roll20 one or the Dice Roller one, into the same tree, and the evaluator rolls the tree. Nothing here needs a browser, Node or any other package, and a failure is a typed message with its English text, never a translation.

```ts
import { check, roll } from 'dice-parsers';

check('2d6+3', { engine: 'roll20' }); // { ok: true, end: 5 }

const result = roll('4d6kh3', { engine: 'roll20' });
if ('outcome' in result) console.log(result.outcome.value, result.outcome.breakdown);
else console.log(result.error.text);
```

The notation is described in [docs/syntax.md](docs/syntax.md).

This package is not published yet, so its name may change.
