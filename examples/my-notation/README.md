# A notation of your own

A small notation, complete, for you to copy and change: [my-notation.ts](my-notation.ts) reads the text, and [my-notation.test.ts](my-notation.test.ts) tests it. The guide [Write a notation](../../docs/guides/writing-a-notation.md) explains each part, and says how to put it in a package of its own.

```sh
npm run build
node --test examples/my-notation/my-notation.test.ts
```

It is written with what the package exports and nothing else, as a notation of another package is. [diceglot-narrative](https://github.com/paulosincos/diceglot-narrative) is a real one.
