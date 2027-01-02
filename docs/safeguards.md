# Safeguards

A safeguard is a decision that limits something for security, stability, performance, memory, parity or compatibility. Each one is written here, so nobody removes it later thinking it is too much care, and finds the reason only when the problem comes back.

Rules:

1. Every safeguard has an entry here and a `Safeguard S<n>` comment in the code that enforces it.
2. Do not loosen or remove a safeguard on the way to something else: not to make a test pass, not to fit a size budget, not as a cleanup. Changing one is a decision of its own: a new entry of [decisions.md](decisions.md) that names its id, in a pull request whose purpose is that change. The change updates the entry, says why in the CHANGELOG, and measures again what the entry says to measure.
3. Ids are never reused. A removed safeguard keeps its entry, with the status `removed in <version>` and the reason.

`tests/safeguards.test.ts` reads this file and checks it against the code, the tests and its own catalog of ids (`CATALOG`). The `D` ids in the field Decisions are in [decisions.md](decisions.md); "from the start" means that the engine had the rule before any of them. A measure with "before" was made without the safeguard, in the engine that diceglot started from.

### S1. At most 10 000 dice in a roll

- **Kind:** performance
- **Rule:** A roll stops with `tooManyDice` after 10 000 dice. Explosions, rerolls, each roll of a function argument, each table drawn and each saved formula that is used count as dice. A die of digits that are all 0 (`d0%`) counts too, though it draws nothing. In an average of Dice Roller or RPG Dice Roller, only the dice of each term are compared with this limit, and S19 stops the whole. The Dice Roller notation does not count the use of a saved formula, only its dice, and S3 stops it. The check comes before the dice are drawn when the count is known.
- **Why:** A formula from a stranger could keep the CPU and the memory busy with a count such as `99999999d6`, or with explosions that never end.
- **Evidence:** `10000d6` rolls in about 23 ms in Node 22; 10 001 dice give `tooManyDice` at once (2026-12-20).
- **Where:** `src/limits.ts`, `src/evaluator/dice.ts`, `src/evaluator/outside.ts`, `src/evaluator/calls.ts`, `src/evaluator/symbols.ts`, `src/evaluator/tables.ts`, `src/evaluator/index.ts`, `src/parts/arrange.ts`, `docs/notations/index.md`
- **Guarded by:** `tests/edit-calls.test.ts` "a list made by hand does not ask for more places than a roll may have dice (Safeguard S1)"; `tests/facade.test.ts` "the limit of dice is reached exactly at 10,000, and every saved formula used counts as one"; `tests/functions.test.ts` "the rolls of an argument use the dice of the limit one by one, up to exactly 10,000"; `tests/limits-work.test.ts` "a die of digits that are all 0 counts as a die, though it draws nothing (Safeguards S1 and S19)"; `tests/limits-work.test.ts` "the limit of dice is of the whole formula in every way that draws, in each notation of the package (Safeguard S1)"; `tests/roll.test.ts` "too many dice is refused before rolling them"; `tests/roll-dice.test.ts` "a huge count of digit dice that throw nothing is refused at once (Safeguard S1)"
- **Changing it:** Measure again the time and the memory of the slowest formula that reaches the limit, in Node 22 and in a browser. A lower limit makes valid formulas fail, and a higher one lets more work through: both are a major version (`docs/versioning.md`).
- **Decisions:** from the start; D16 and D34 make it configurable; D88 counts the dice that draw nothing
- **Status:** active

### S2. At most 100 results in a list

- **Kind:** performance, memory
- **Rule:** A list of results (`repeat`, `each`, a group that opens a list) has at most 100 results; more is `tooManyResults`. The function helpers keep their own copy of the number.
- **Why:** Every operation on a list works on each result, so a long list multiplies the work of the rest of the formula.
- **Evidence:** The limit is checked when a list is built, so no list is ever longer than 100 (2026-12-20).
- **Where:** `src/limits.ts`, `src/evaluator/index.ts`, `src/evaluator/calls.ts`, `src/functions/lists.ts`, `src/functions/savage.ts`
- **Guarded by:** `tests/functions.test.ts` "a list is limited to 100 results"; `tests/functions.test.ts` "wild says that it has too many results"
- **Changing it:** Measure again the slowest formula with a list of the new size. A lower limit is a major version.
- **Decisions:** from the start; D16 makes it configurable
- **Status:** active

### S3. At most 1 000 uses of saved formulas in a roll

- **Kind:** performance
- **Rule:** A roll reads saved formulas, and table cells that are formulas, at most 1 000 times, in every notation; more is `tooManyNames`.
- **Why:** Saved formulas that use each other many times could take seconds, or much more, in the Dice Roller notation, where saved formulas do not count as dice.
- **Evidence:** Found and fixed before the first release: before the limit, a fan of saved formulas ran for seconds (2026-12-20).
- **Where:** `src/limits.ts`, `src/evaluator/index.ts`, `src/evaluator/tables.ts`
- **Guarded by:** `tests/edge-cases.test.ts` "a roll may use 1,000 saved formulas, and not 1,001"; `tests/edge-cases.test.ts` "a saved formula that fans out is stopped by the limit of saved formulas"
- **Changing it:** Measure again the time and the memory of the slowest formula that reaches the limit, in Node 22 and in a browser. A lower limit makes valid formulas fail, and a higher one lets more work through: both are a major version (`docs/versioning.md`).
- **Decisions:** D16 and D34 make it configurable, with a cap of 3 000
- **Status:** active

### S4. At most 10 saved formulas inside saved formulas

- **Kind:** stability
- **Rule:** Saved formulas, and tables inside table cells, nest at most 10 deep; the eleventh is `namesTooDeep`. This also stops a cycle, and the error is `selfRef` when the name is inside itself.
- **Why:** Without it, a saved formula that uses itself would never end, and a deep chain could overflow the stack of JavaScript.
- **Evidence:** The stack of JavaScript overflows between about 1 000 and 2 500 levels in Node 22; 10 names of 100 levels each is 1 000 levels, already near the edge (measured 2026-12-20).
- **Where:** `src/limits.ts`, `src/evaluator/index.ts`, `src/evaluator/saved.ts`, `src/evaluator/tables.ts`
- **Guarded by:** `tests/facade.test.ts` "ten names across the two notations are fine, and the eleventh is too many"
- **Changing it:** Measure the stack again with the product of this limit and S6. A higher limit can turn a message into a stack overflow, so it may only go down (D16).
- **Decisions:** from the start; D16 makes it lower-only, D103
- **Status:** active

### S5. A formula has at most 1 000 characters

- **Kind:** performance
- **Rule:** Every notation refuses a formula over 1 000 characters (`limits.length`, S17) with `tooLong`, before reading it. `ctx.resolve` does not give a longer saved formula to a function.
- **Why:** Reading and rolling a long formula costs time and stack, and a person never writes one that long.
- **Evidence:** A formula of 1 001 characters gives `tooLong` and no work is done (2026-12-20).
- **Where:** `src/limits.ts`, `src/diceroller/parser.ts`, `src/rpgdiceroller/parser.ts`, `src/basic/parser.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/limits.test.ts` "a formula over 1000 characters is too long, in the plain notation and in Dice Roller"; `tests/function-resolve.test.ts` "a saved formula over the limit of length is not for a function either (Safeguard S5)"
- **Changing it:** Measure again the time and the memory of the slowest formula that reaches the limit, in Node 22 and in a browser. A lower limit makes valid formulas fail, and a higher one lets more work through: both are a major version (`docs/versioning.md`).
- **Decisions:** from the start; D16 makes it configurable
- **Status:** active

### S6. At most 100 levels of expressions

- **Kind:** stability
- **Rule:** A formula has at most 100 levels of expressions, signs included: the top expression is level 1, so 99 parentheses roll and 100 give `tooDeep`. 101 signs `-` also give `tooDeep`. The notations of the package count while they read, and the engine counts the levels of every tree that a notation gives, so the limit holds for a notation that does not count. Two things are not the same everywhere: Dice Roller counts two levels for a sign before parentheses, so 50 pairs of `(-` are `tooDeep` there and roll in the others; and the engine does not count the right side of a power, so a chain of `^` in RPG Dice Roller has only the limit of the length, and the one of the stack (S22).
- **Why:** Each level is a call of the reader and of the evaluator, so a deep formula could overflow the stack of JavaScript.
- **Evidence:** The stack overflows between about 1 000 and 2 500 levels in Node 22 (measured 2026-12-20); a browser may have less.
- **Where:** `src/limits.ts`, `src/check.ts`, `src/diceroller/parser.ts`, `src/rpgdiceroller/parser.ts`, `src/basic/parser.ts`
- **Guarded by:** `tests/basic.test.ts` "Safeguard S6: 99 parentheses roll, and 100 are too deep, with no deep stack"; `tests/limits.test.ts` "the limits of Dice Roller are those of the plain notation"; `tests/limits.test.ts` "long chains that stay under the limits do not overflow"; `tests/build.test.ts` "a notation that does not look at the depth has the limit all the same (Safeguard S6)"; `tests/build.test.ts` "the engine never finds a tree deeper than the notation did: at the limit, what a notation reads is taken"
- **Changing it:** Measure the stack again, in Node and in the browsers of the playground, with the product of this limit and S4. The engine must never count more levels than a notation of the package, or a formula that rolls would fail.
- **Decisions:** from the start; D16 makes it lower-only; D70 makes the engine count too
- **Status:** active

### S7. The largest number that can be written is 1 000 000 000

- **Kind:** stability
- **Rule:** A number written in a formula, a die face or a table column cannot be above 1 000 000 000: `tooLarge` or `faceTooLarge`.
- **Why:** It keeps a typo such as `99999999999d6` from hanging the program. It is not about precision: a double is exact up to 2^53.
- **Evidence:** `1000000001` gives `tooLarge`, and `1000000000` is read (2026-12-20).
- **Where:** `src/reader.ts`, `src/diceroller/parser.ts`, `src/rpgdiceroller/parser.ts`
- **Guarded by:** `tests/limits.test.ts` "a number of 1,000,000,000 is read, and one more is too large"
- **Changing it:** A higher number is a major version if a formula that failed now rolls something; measure again a die with that many faces and a count.
- **Decisions:** from the start
- **Status:** active

### S8. The modifier `u` tries at most 100 rounds

- **Kind:** stability
- **Rule:** The unique modifier `u` draws duplicate dice again for at most 100 rounds, and only while there are enough different faces. Then it keeps what it has.
- **Why:** It guarantees the roll ends, even when the faces cannot all be different.
- **Evidence:** `unique tries 100 times to separate equal dice` (2026-12-20).
- **Where:** `src/evaluator/steps.ts`
- **Guarded by:** `tests/roll.test.ts` "unique tries 100 times to separate equal dice, and then keeps what it has"
- **Changing it:** A different number changes how many random numbers a roll uses: that changes the result for the same seed, so it is a major version (S10).
- **Decisions:** from the start
- **Status:** active

### S9. A function or modifier that is asynchronous is refused

- **Kind:** stability
- **Rule:** An external function (its `evaluate` or its `map`) or modifier that returns a `Promise` is refused with `functionResult`, and the `Promise` gets `.then(undefined, () => undefined)`.
- **Why:** The evaluator is synchronous. A `Promise` it ignores could reject later, and a rejection nobody handles ends the Node process.
- **Evidence:** A test rejects the promise on purpose and watches for `unhandledRejection` (2026-12-20). The `map` of a function had no check, and its rejection ended the process (2026-12-31).
- **Where:** `src/evaluator/custom.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/functions.test.ts` "a Promise becomes functionResult, and a rejection is not left unhandled"; `tests/modifiers.test.ts` "a Promise becomes functionResult, and a rejection is not left unhandled"
- **Changing it:** `rollAsync` is for tables and saved formulas only (D23). Functions stay synchronous; changing that is a decision of its own.
- **Decisions:** from the start; D24 keeps it
- **Status:** active

### S10. The number and the order of random numbers do not change within a major version

- **Kind:** stability, parity
- **Rule:** A roll uses the same random numbers, in the same order, for the same formula. Reading one more or one less changes the result of every saved seed.
- **Why:** Seeds are a contract: the same seed and the same major version give the same result (D8).
- **Evidence:** 2 000 rolls of random formulas, recorded from the engine that diceglot started from with how many random numbers each one took, are the same (2026-12-22).
- **Where:** `src/evaluator/outside.ts`, `src/build.ts`
- **Guarded by:** `tests/parity-diceroller-recorded.test.ts` "every recorded roll is the same"; `tests/roll-dice-fuzz.test.ts` "a rollDice that always answers null gives the roll with no rollDice, in both modes, in thousands of formulas"; `tests/steps-in-order.test.ts` "with `among: kept`, a die that is out does not explode, and is not rolled again"
- **Changing it:** It cannot be loosened inside a major version. A change that moves the draws needs a decision of its own and a major version.
- **Decisions:** D8, D44, D69, D84
- **Status:** active

### S11. The files of the parity tests are frozen

- **Kind:** parity
- **Rule:** `tests/frozen.json` lists the SHA-256 of the recorded rolls and of the parity tests that read them. `tests/frozen.test.ts` fails when one changes.
- **Why:** They are the record of what each notation has to give. If a change could edit them, it could make a regression pass.
- **Evidence:** The test recomputes every hash on each run (2026-12-20).
- **Where:** `tests/frozen.json`, `tests/frozen.test.ts`
- **Guarded by:** `tests/frozen.test.ts` "every frozen file is where frozen.json says and has the same bytes"
- **Changing it:** Only a parity fix, explained in the pull request and the CHANGELOG, with the list updated in the same commit. A new file of recorded rolls takes a decision, as D109, and changes none of the others.
- **Decisions:** D44, D69, D109
- **Status:** active

### S12. A random number outside 0 up to 1 stops the roll

- **Kind:** stability
- **Rule:** A random source that gives a value that is not in `[0, 1)` makes the roll throw a `RangeError`, even when a table or a function catches the error. An external modifier without a `try` is no exception: it gets the `RangeError` too (S14).
- **Why:** A value of 1 or more could give a face that does not exist, and a wrong result nobody notices.
- **Evidence:** A random source of `1`, `-0.1` and `NaN` is tried in the tests (2026-12-20).
- **Where:** `src/evaluator/index.ts`, `src/evaluator/calls.ts`, `src/evaluator/custom.ts`
- **Guarded by:** `tests/edge-cases.test.ts` "a random number outside 0 up to 1 throws a RangeError, whatever draws it"
- **Changing it:** The check is on every draw. Removing it is a major version: a roll that threw would give a result.
- **Decisions:** from the start; D35 extends it
- **Status:** active

### S13. The seeded sources are a contract

- **Kind:** stability
- **Rule:** The three algorithms (`xoshiro128**`, `sfc32`, `mulberry32`), the hash `cyrb128` of the seed text (counted in UTF-16 code units, a number as its decimal text) and the 53-bit calculation of `next()` do not change within a major version. A seed gives the same numbers, and the same state, in every release of that major.
- **Why:** A program saves a seed or a state and expects the same game later. A change in the hash or in the calculation would change every roll made with a seed.
- **Evidence:** The golden values are in the tests: the hash of four seeds, three `next()` and three `uint32()` for each algorithm, the state, the `fork` and `4d6` with the seed 42. They come from a C program (the xoshiro128** vectors with state `[1, 2, 3, 4]` give 11520, 0, 5927040, 70819200).
- **Where:** `src/random/seeded.ts`
- **Guarded by:** `tests/random.test.ts` "three next() from a seed are fixed, for each algorithm"; `tests/random.test.ts` "the hash of a seed gives the words of the state"
- **Changing it:** A new algorithm or a new default is a minor version, with the old ones kept. Any change in the output of an existing one is a major version, written in `docs/versioning.md` and the CHANGELOG, and its golden values are measured again.
- **Decisions:** D8, D12
- **Status:** active

### S14. The error of the source or of a callback reaches the caller unchanged

- **Kind:** stability
- **Rule:** An exception thrown by the random source, `resolve`, `table`, `pick` or `symbolName` reaches the caller of `roll` as it is, also through functions and modifiers, with or without a `try` in them. It never becomes `functionFailed`, and a function or a modifier that catches it cannot give a result: the roll stops at the end with the first such error. A `DiceError` thrown by a callback, by a loader or by an abort passes unchanged too: `tryRoll` throws it, and does not give it as a failure of the formula.
- **Why:** An exception of the program is a mistake of the program. Hiding it in `functionFailed`, or swallowing it, shows the user a wrong result or a message that blames the formula.
- **Evidence:** Before, the engine gave `functionFailed` inside `repeat(2, x)` and in a modifier without a `try`, and swallowed the error where there was a `try` (measured 2026-12-20).
- **Where:** `src/evaluator/host.ts`, `src/evaluator/calls.ts`, `src/evaluator/custom.ts`, `src/evaluator/tables.ts`, `src/evaluator/index.ts`, `src/engine.ts`
- **Guarded by:** `tests/host-errors.test.ts` "a DiceError of the program is thrown, and is never a failure of the formula (Safeguard S14)"; `tests/function-resolve.test.ts` "a DiceError that resolve throws leaves tryRoll, and { error } is what makes the formula fail (Safeguard S14, D98)"; `tests/host-errors.test.ts` "an exhausted sequence reaches the caller through every function and modifier"; `tests/host-errors.test.ts` "resolve, table and pick that throw give the same error on top and inside repeat"
- **Changing it:** Letting an exception become a result or a `functionFailed` again is a major version.
- **Decisions:** D35, D98
- **Status:** active

### S15. A callback that returns the wrong shape throws a TypeError that names it

- **Kind:** stability
- **Rule:** What `resolve`, `table`, `pick` and `symbolName` return is checked: `resolve` gives a number, `{ formula, notation }`, `{ error }` or `undefined`, and the `error` is a text when a function asks for the name (D85); a table is an object with `pick`, `{ error }` or `undefined`; a cell is an object with a `text`, and a `formula` with a notation that exists when it has one, or `{ error }`; a symbol name is a text or `undefined`. Anything else throws a `TypeError` that names the callback and what it returned.
- **Why:** Without it, a wrong shape gives an internal `TypeError` ("Cannot use 'in' operator...") or `functionFailed`, which says nothing about the callback that is wrong.
- **Evidence:** `table: () => 5`, `pick: () => 7` and `resolve: () => '1d6'` throw `TypeError` with the callback name, on top and inside `repeat` (2026-12-20).
- **Where:** `src/evaluator/host.ts`
- **Guarded by:** `tests/host-errors.test.ts` "a callback that returns the wrong shape throws a TypeError that names it"; `tests/function-resolve.test.ts` "an error that is not a text is a mistake of the program when a function asks for the name (Safeguard S15)"
- **Changing it:** Accepting a new shape is a minor version. Refusing a shape that works today is a major version.
- **Decisions:** D35, D85
- **Status:** active

### S16. A random that is not a function or a source throws before the roll

- **Kind:** stability
- **Rule:** `RollRequest.random` is a function, or an object with a `next` method. `undefined` and `null` mean no source, and `Math.random` is used. Anything else throws a `TypeError` when the configuration is made, or at the start of the call, even in a formula without dice (`1+2`).
- **Why:** Without it, a wrong `random` gives an unclear `TypeError` only when a die was drawn, and `functionFailed` inside a function. A mistake of the program must show at once and in the same way.
- **Evidence:** `random: 5` and `random: {}` throw `TypeError` in `1+2` and in `1d6`; `random: null` rolls with `Math.random` (2026-12-20).
- **Where:** `src/types.ts`, `src/config/validate.ts`, `src/evaluator/index.ts`, `src/attempts.ts`
- **Guarded by:** `tests/config-shape.test.ts` "a wrong value of a key is a TypeError in the config, in `with` and in a call"; `tests/random.test.ts` "a random that is neither a function nor a source throws a TypeError, even in a formula without dice"; `tests/random.test.ts` "a random of null or undefined is no random: Math.random is used"
- **Changing it:** Accepting more kinds of source is a minor version. Refusing one that works today is a major version.
- **Decisions:** D100
- **Status:** active

### S17. Every limit has a ceiling

- **Kind:** security, performance
- **Rule:** A limit of a roll (`Limits`) goes down as far as 1 and up to its ceiling in `MAX_LIMITS`: `dice` 100 000, `results` 1 000, `names` 3 000, `length` 10 000, `steps` 1 000 000, `output` 1 000 000 and `traceNodes` 100 000 (ten times the default, and three times for `names`). A value that is not a whole number from 1 up to the ceiling throws a `RangeError` that says the value allowed, when the config is made or at the start of a call.
- **Why:** A limit that anyone could raise without end is no limit: a program that takes limits from a link or a file could be made to spend all its time and memory.
- **Evidence:** The ceilings were measured on 2026-12-20: `{100000d6}kh50000` takes under 2 s at the ceiling of `dice` once the keep and drop is not quadratic (S24), and the ceilings of `names` and `length` together are what `steps` has to catch (S19).
- **Where:** `src/limits.ts`, `src/config/validate.ts`
- **Guarded by:** `tests/config.test.ts` "a limit goes down as far as 1 and up to its ceiling, and a limit over the ceiling throws a RangeError"; `tests/config.test.ts` "the limits of the package are the documented ones, and the ceilings too"
- **Changing it:** Measure again the slowest formula at the new ceiling, in Node 22 and in a browser, with every other limit at its ceiling too. A higher ceiling is a minor version; a lower one makes configs that work fail, and it is a major version.
- **Decisions:** D16 and D34; D33 adds `traceNodes`
- **Status:** active

### S18. `depth` and `nameDepth` only go down

- **Kind:** stability
- **Rule:** The ceiling of `depth` (100) and of `nameDepth` (10) is their default: a config can lower them and never raise them.
- **Why:** The stack of JavaScript overflows between about 1 000 and 2 500 levels, and the levels of expressions and of saved formulas multiply. A higher limit would turn a formula that is only deep into a `RangeError` of the stack instead of a message.
- **Evidence:** Measured on Node 22 with the usual stack: parentheses overflow at about 1 200 to 2 000 levels, in Dice Roller at 1 300 to 1 500, and saved formulas `aN+1` in Dice Roller at about 983. The defaults already give 100 x 10 = 1 000 levels.
- **Where:** `src/limits.ts`, `src/config/validate.ts`
- **Guarded by:** `tests/config.test.ts` "depth and nameDepth cannot go above their default, because the stack of JavaScript has to hold them"
- **Changing it:** Measure the stack again on every supported runtime, with the product of the two limits. A browser may have a smaller stack than Node.
- **Decisions:** D16
- **Status:** active

### S19. A roll does at most 200 000 steps of work

- **Kind:** security, performance
- **Rule:** A roll counts its work in steps (`limits.steps`, 200 000 by default, at most 1 000 000): every node of a formula that is worked out, every die drawn, every die that is made with no draw (an average, and digits that are all 0), half a step for each die that a step of a term goes over, half a step for each die of a group and for each piece that its steps after the first go over, and the nodes of each formula or table cell that is read (a text that comes again from the memo of readings, S25, is not counted again). A list of parts is work too: the size of all its lists is compared with the same limit before anything is read, and the work of `edit`, `preview` and the roll of a list grows with that size, and not with its square. Past the limit, the roll stops with `tooManySteps`.
- **Why:** The limits on dice, names and length each look at one thing. Together they still let a stranger's formula spend seconds: a formula can be long, use many saved formulas, and each of those can be long too. Reading is work too, and without counting it, 3 000 different saved formulas of 10 000 characters (the ceilings of `names` and `length`) would only cost 3 000 steps. Each step of a term filters, and often sorts, all its dice: a chain of `k` on 10 000 dice took seconds and counted nothing.
- **Evidence:** About 100 to 150 ns per node worked out in Node 22, so the ceiling is under 0.2 s. `repeat(100, max(repeat(100, 1+1+...)))` with a chain of 200 terms stops in about 40 ms. 29 saved formulas of 100 saved formulas each, every one a different chain of 4 990 terms, with `names` 3 000 and `length` 10 000, stop with `tooManySteps` in about 80 ms (before, with the limits raised by hand, they overflowed the stack) (2026-12-20). With the default limits, the slowest formulas found that still roll are 9 999 dice with 37 steps, in about 0.27 s, and 9 999 dice with 400 targets in one count, in about 0.25 s. 9 999 dice with a chain of steps as long as a formula may be took 1 to 2 s before, and stop now (2027-01-01).
- **Where:** `src/parts/read.ts`, `src/parts/arrange.ts`, `src/parts/known.ts`, `src/parts/outcome.ts`, `src/evaluator/values.ts`, `src/evaluator/index.ts`, `src/evaluator/dice.ts`, `src/evaluator/symbols.ts`, `src/evaluator/steps.ts`, `src/evaluator/groups.ts`, `src/evaluator/calls.ts`, `src/evaluator/tables.ts`, `src/limits.ts`
- **Guarded by:** `tests/edit-from-json.test.ts` "every list of a part counts in its size (Safeguard S19)"; `tests/edit-from-json.test.ts` "the explosions that wait for a place again are not quadratic: four times as many go over about four times the items"; `tests/edit-from-json.test.ts` "the names that a part read are looked up once, however many they are"; `tests/edit-from-json.test.ts` "a saved text longer than any formula can be is refused, and not read again for each node"; `tests/limits-work.test.ts` "the limit of steps stops every way of rolling, in each notation of the package (Safeguard S19)"; `tests/limits-work.test.ts` "a step of the dice costs half a step of work for each die, rounded up, and an average pays the same (Safeguard S19)"; `tests/limits-work.test.ts` "a group costs half a step for each of its dice, and so does each step after the first and each group around it"; `tests/limits.test.ts` "steps: a long chain inside two repeats stops with tooManySteps in under 2 seconds"; `tests/limits.test.ts` "steps: a fan of saved formulas, ten on each of four levels, ends with a message"; `tests/limits-config.test.ts` "1000 different saved formulas of 10 000 characters stop with tooManySteps in under 2 seconds"
- **Changing it:** Measure again the slowest formula that stays under the limit, with every other limit at its ceiling. Not counting a part of the work (a new kind of node, a read) brings back the cost this limit stops.
- **Decisions:** D34, D88
- **Status:** active

### S20. A breakdown has at most 100 000 characters, checked while it is put together

- **Kind:** memory
- **Rule:** The breakdown, the text of a table cell, and each text in the result of a function have at most `limits.output` characters (100 000 by default, at most 1 000 000); more is `tooMuchOutput`. The size is checked while the text is put together: `render` gives each piece the room that is left, and stops at the first piece that goes over. A saved formula, an inline roll and each roll of the argument of a function use the room of the text around them, so nothing is counted twice and no join builds more than the limit before it is checked.
- **Why:** A table cell of text that is long enough to pass the reading, rolled a hundred times, wrote a breakdown of 9.9 MB before; at the ceilings, a join would pass the largest text of V8 (536 870 888 characters) and throw a bare `RangeError`.
- **Evidence:** `repeat(100, [[T]])` with a cell of 99 000 characters: 9 900 211 characters before; now it stops at the second roll. 1 000 pieces of 1 000 characters with room for 100 000 call `text()` at most 101 times, and 100 rolls of an argument with room for 10 000 at most 11 (2026-12-20).
- **Where:** `src/evaluator/breakdown.ts`, `src/evaluator/tables.ts`, `src/evaluator/inline.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/functions.test.ts` "a text in the result of a function is as long as the breakdown may be, and no longer (Safeguard S20)"; `tests/limits.test.ts` "render checks the size while it puts the text together: 1 000 pieces of 1 000 characters stop after 101"; `tests/limits.test.ts` "the pieces of a function call stop at the room too: 100 rolls of 1 000 characters, with room for 10 000, stop after 11"; `tests/limits.test.ts` "output: a breakdown over the limit stops the roll, and a table cell of text over the limit too"
- **Changing it:** Measure again the largest breakdown that is built, in memory and time, at the ceiling. Measuring after the text is built brings back the 9.9 MB.
- **Decisions:** D34, D90
- **Status:** active

### S21. A parser checks the length before any work

- **Kind:** performance
- **Rule:** `readWith` checks `limits.length` before a notation gets the text, and every parser of the package checks it before anything else too: the Dice Roller one before it builds the clean text and its map, and with `notation: 'auto'` the door checks it before it asks `detects`. A formula that is too long for the first notation is not read again with the other one to suggest `otherNotation`.
- **Why:** A text of 1 MB should cost microseconds to refuse, not the time to read it: the Dice Roller notation built its map first, and `failure` read the formula again with the other notation.
- **Evidence:** 1 MB of text took 97 ms to give `tooLong` in the Dice Roller notation and 165 ms to pass `check` in a notation of dice of symbols; now every notation refuses it in under 50 ms, and the formula of the roll is read once (`readCounts.main` is 1) (2026-12-20).
- **Where:** `src/readers.ts`, `src/diceroller/parser.ts`, `src/rpgdiceroller/parser.ts`, `src/basic/parser.ts`, `src/engine.ts`
- **Guarded by:** `tests/build.test.ts` "each notation checks the length on its own too, before it reads (Safeguard S21)"; `tests/limits.test.ts` "a formula of 1 000 000 characters is too long at once, in every notation, and the other notation is not tried"; `tests/limits-config.test.ts` "'auto' refuses a formula of 1 000 000 characters at once, and reads signs and plain formulas by their look"
- **Changing it:** Measure again a text of 1 MB in every notation and in `'auto'`. Reading the other notation of a text that is too long only brings back the cost.
- **Decisions:** none
- **Status:** active

### S22. The tree is walked without recursion

- **Kind:** stability
- **Rule:** What goes down a tree the length of a chain of operators (`1+1+1+...`) uses a loop and a list of what is left, never a call for each level: the evaluator (`binary`, and the total of a chain), `hasDiceOrCall`, and the names of a cell. The right side of a power is the exception: it is a call. With the limit of 1 000 characters that is at most 500 levels, and a longer chain ends in `tooDeep` when the stack does. The order in which the nodes are visited does not change, so neither do the draws. A `RangeError` of the stack that still gets out of the engine is `tooDeep`, unless it came from a callback of the program (`resolve`, `table`, `pick`, `symbolName` or the random source): that one reaches the caller as it is (S14).
- **Why:** Before, each level of a chain was a call. With its limits, eight saved formulas of 400 terms inside each other already made `roll` throw a `RangeError`, and with the ceiling of `length`, one chain of 5 000 terms did too.
- **Evidence:** Before, eight nested saved formulas of 400 terms (about 800 characters, all valid) throw a `RangeError` in Node 22; one chain of 4 990 terms with `length` 10 000 overflows in the evaluator and in the rest. Now both roll, and with `--stack-size` 120, 100, 80 and 65 the deep formula is `tooDeep` when the parser overflows (2026-12-20). The whole suite, with the test of the small stack, passes on Node 24.24.0 too, and the CI runs the tests on Node 24 as well as on the Node of `.nvmrc` (2026-12-21).
- **Where:** `src/evaluator/index.ts`, `src/ast.ts`, `src/evaluator/tables.ts`, `src/engine.ts`
- **Guarded by:** `tests/limits.test.ts` "a chain of operators is rolled with a loop: the limits that raise the length let 4 990 terms through"; `tests/limits.test.ts` "an overflow of the stack inside a callback of the program reaches the caller as it is"; `tests/limits.test.ts` "every overflow of the stack with a small stack is tooDeep, never a RangeError"; `tests/limits-config.test.ts` "one chain of 4990 terms rolls alone, in a group, in repeat and in a table cell"
- **Changing it:** Measure the deepest chain that rolls with a small stack (`--stack-size`) in Node and, if you can, in a browser. A new walk over the tree has to be a loop too.
- **Decisions:** D46
- **Status:** active

### S23. The total of a calculation with no dice does not keep the trees alive

- **Kind:** memory
- **Rule:** When a calculation has no unit that a group could discard, its total is a fixed value, made by `fixedTotal` (`src/evaluator/values.ts`) and not by a closure made inside the code that builds the result (`binary`, `negate`, `callMapped`). The totals that a group can still change are made by functions outside them (`chainTotal`, `negatedTotal`, `mappedTotal`).
- **Why:** The result of each saved formula stays in the pool of the node above until the end of the roll, and a closure made inside `binary` holds the whole tree of both sides (V8 puts the variables a closure captures in one context for all the closures of the call). A fan of saved formulas kept 110 MB alive, and the garbage collector took 75 % of the time.
- **Evidence:** Ten saved formulas on each of four levels, with leaves of 990 characters and `steps` 1 000 000, stop with `tooManyNames` at the thousandth use; the heap grew by 164 MB before and grows by 5 MB now (with the limit of names raised to 3 000, 474 MB and 5 MB), measured inside `resolve` after two collections (2026-12-20).
- **Where:** `src/evaluator/values.ts`, `src/evaluator/index.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/limits.test.ts` "a fan of saved formulas with long leaves does not keep the trees it rolled: the heap grows by less than 30 MB"
- **Changing it:** Measure the heap of the fan with long leaves, after a collection. Leaves of one character do not show the problem (the peak is 1 MB even without the safeguard).
- **Decisions:** none
- **Status:** active

### S24. Nothing is quadratic in a chain or a group

- **Kind:** performance
- **Rule:** A chain of operators puts its dice and its terms into one array each, with `push`, and copies only when a side is a list; keep and drop in a group uses a `Set`, not `includes` for each unit; a count of the Dice Roller notation whose targets are all plain numbers makes its conditions once, and not for each die; a saved formula finds its place in the breakdown once for each text, not at each use; a group collects its units with a loop. The result and the order of the draws do not change.
- **Why:** A copy of the dice at each operator makes a chain of n terms cost n squared, and with the ceilings of `dice` and `length` it was a second or more.
- **Evidence:** `50d6+50d6+...` with 1 999 terms and `limits` of `dice` 100 000, `length` 10 000 and `output` 1 000 000: 1 400 ms before (with the limits raised by hand) and about 100 ms now; `{100000d6}kh50000`: 1 300 ms before and about 170 ms now (2026-12-20, Node 22). With four times the terms or the dice, a roll goes over 4.0 times the items of arrays; with the copy at each operator put back it is 14.8 times, or 14.3 when a loop with `push` makes it, and with the `includes` 15.7. In Node 26 the first formula takes about 150 ms and the second about 280 ms (2026-12-30). `{100000d6}kh50000` goes over 39 items for each die, as it does with 2 500 dice, and 50 039 with the `includes`. Its first roll takes about 0.8 s with coverage when it is alone, and up to 4 s with 24 of them at once on 12 processors, with about the same 1.5 s of processor (2026-12-30, Node 22).
- **Where:** `src/evaluator/index.ts`, `src/evaluator/groups.ts`, `src/evaluator/steps.ts`, `src/evaluator/saved.ts`
- **Guarded by:** `tests/limits.test.ts` "a chain of 4 990 terms of dice keeps the order of the draws, and the dice of a term in the same array"; `tests/limits.test.ts` "a chain of operators is not quadratic: four times the terms go over about four times the items"; `tests/limits.test.ts` "the keep and drop of a group is not quadratic: four times the dice go over about four times the items"; `tests/limits-config.test.ts` "{100000d6}kh50000 rolls with dice and output raised, and goes over fewer than 100 items for each die"
- **Changing it:** Measure the two formulas above again. The two tests called "not quadratic", and the one of `{100000d6}kh50000`, count the items that the methods and the iterator of the arrays go over, and the ones that `push` adds, and not milliseconds, so they give the same answer on every computer. They do not see a loop with an index that only reads, or that writes with `list[i] = x`: when the work moves to one, put the old code back and see that they fail.
- **Decisions:** D46, D75, D79
- **Status:** active

### S25. Each text is read once in a roll, and never between rolls

- **Kind:** performance
- **Rule:** Inside one call of `roll`, `tryRoll` or `check`, a saved formula is read once for each notation and text, and a table cell once for each notation and text too (the notation of the formula that asked for the table), in two `Map`s that are made for the call and thrown away at its end. A reading that fails is not kept; a cell that is only text (`null`) is. The two memos are never one: a saved formula and a cell read the same text in different ways.
- **Why:** `repeat(100, name)` read the same text 100 times. A memo that is kept between rolls would need a key with the whole configuration, and it was left out (D48). With one `Map` only, `resolve('x')` giving `1d6 fire` and a cell `1d6 fire` changed `x+[[T]]` from `notNumber` to 7, and made `[[T]]+x` throw a `TypeError`.
- **Evidence:** `repeat(100, name)` with a text of 1 000 characters took 21 ms before the memo and takes 6.4 ms now; a fan of saved formulas, 400 ms and 40 ms. The draws do not change.
- **Where:** `src/readers.ts`
- **Guarded by:** `tests/readers.test.ts` "a saved formula used five times in one roll is read once"; `tests/readers.test.ts` "the memo lives for one roll: two rolls read the text twice"; `tests/readers.test.ts` "a reading that fails is not kept: a function that catches it and tries again reads again, and gets the same error"; `tests/readers.test.ts` "a saved formula and a table cell with the same text are not mixed"; `tests/readers.test.ts` "one memo keeps the same cell apart for each notation"
- **Changing it:** A memo between rolls changes how a `resolve` that changes its answer behaves: it is a decision of its own (D48). Measure `repeat(100, name)` and the fan again.
- **Decisions:** D49, D48, D66
- **Status:** active

### S26. The config is frozen one level deep, and a key that is not known throws

- **Kind:** stability
- **Rule:** The config an instance keeps, and the global one, are frozen with `Object.freeze` one level deep, and so are the plain objects in them (`limits`, the list of `notation`, `functions`, `functions.add`, `modifiers`, `modifiers.add`). `random`, the functions and what `table` returns are never frozen. A key that is not known, at any level, throws a `TypeError` with its name.
- **Why:** A host that changes a config after handing it over, or a typo such as `notaton`, would otherwise change a roll in silence. A seeded source has to go on moving its own state, and a deep freeze would make it throw in an ES module.
- **Evidence:** A config with a seeded source keeps rolling after it is frozen (2026-12-20).
- **Where:** `src/config/validate.ts`, `src/config/merge.ts`, `src/engine.ts`
- **Guarded by:** `tests/notation-mistakes.test.ts` "a rule with a typo is a TypeError, and a right one is not (Safeguard S26)"; `tests/config-again.test.ts` "a key that an object of the config inherits counts as its own, and a typo in it is seen (Safeguard S26)"; `tests/config.test.ts` "a key that is not known throws a TypeError with its name, at every level"; `tests/config.test.ts` "the merged config is frozen one level deep, and the objects inside it, but not random, functions or what table gives"; `tests/config.test.ts` "engine.config is frozen one level deep and has no defaults of the package; random keeps going"
- **Changing it:** A deeper freeze breaks the seeded sources, so it needs a new design for them. Accepting an unknown key is a major version.
- **Decisions:** D68 takes out `dicerollerDefaults`
- **Status:** active

### S27. A call without options builds nothing, and a registry is built once for each object

- **Kind:** performance
- **Rule:** A call with no options (`options === undefined`) uses the `Settings` of the instance as they are: no merge, no check, no new object. A call that brings `functions` or `modifiers` builds the registry once for each `add` (or `remove`) object, and keeps it in a `WeakMap` by the identity of that object together with the registry below it; the same object in the next call builds nothing. The object is read once: changing it in place later has no effect, and a program that wants a change passes another object.
- **Why:** The lookup tables of the modifiers (`lookupOf`) are kept by the identity of the registry, so a registry made for each call never finds them. A new registry for each call doubled the cost of `4d6kh3`.
- **Evidence:** `4d6kh3` costs about 4 us with the registry of the instance and about 10 us when each call makes a new modifiers registry (Node 22, 2026-12-20).
- **Where:** `src/engine.ts`, `src/config/resolve.ts`
- **Guarded by:** `tests/config.test.ts` "a call without options makes no settings, and the same add object builds its registry once"
- **Changing it:** Measure `4d6kh3` again with and without options, and with the same `add` object in every call. Reading the `add` object on every call brings the cost back; reading it once is part of the contract.
- **Decisions:** none
- **Status:** active

### S28. The trace has at most `limits.traceNodes` nodes, decided while the roll goes on

- **Kind:** memory
- **Rule:** The `trace` of a result has at most `limits.traceNodes` nodes that are not `omitted` (10 000 by default, at most 100 000; only the evaluator reads it). The count is made at the entry of each node, before its children, in the order the nodes are made (depth first, from left to right). A node that comes after the limit makes no function that builds it, and neither do its children: the part of the evaluator that gave it only keeps how many nodes it would be (`Evaluated.nodes`), and its parent shows it as `{ kind: 'omitted', count }`. Each child that is left out is an `omitted` of its own. A name that a function asks for with `ctx.resolve` counts as a node too, and when the names of a call do not fit, the call is left out. The value of the nodes above stays right, because it comes from the evaluator and not from the children.
- **Why:** A tree of one node for each part of the formula is much bigger than the formula. With the text in each node, a chain `1+1+...` would hold a prefix of the formula in each node and grow with the square of its length; a function that rolls its arguments many times would hold one tree for each roll. A closure that holds its children keeps the whole roll alive until the end.
- **Evidence:** Without the limit, `repeat(98, max(repeat(98, 1+...(470 terms))))` (970 characters, under the limit of length) would have about 9 million nodes, nearly 1 GB of heap and 2.1 GB of JSON. With the limit, the heaviest formula that passes the default limits (`repeat(22, max(repeat(22, 1+...(100 terms))))`) has a result of 1.1 MB of JSON, and the one that passes the ceilings of `steps`, `output` and `results` has 2.9 MB (`scripts/bench.mjs`, Node 22, 2026-12-20).
- **Where:** `src/limits.ts`, `src/evaluator/trace.ts`, `src/evaluator/index.ts`, `src/evaluator/types.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/function-resolve.test.ts` "each name of the trace is a node of its limit, and the call is left out when they do not fit (Safeguard S28)"; `tests/trace.test.ts` "omitted: past limits.traceNodes the nodes that do not fit are left out, and they are all counted"; `tests/trace.test.ts` "omitted: the arguments of a call past limits.results do not count as nodes (thrice(1d6+1) with results 1 and traceNodes 2)"; `tests/config.test.ts` "the limits of the package are the documented ones, and the ceilings too"; `tests/results-invariants.test.ts` "the result of every formula of the notation plain holds the invariants"
- **Changing it:** Measure again the JSON and the heap of the two heavy formulas of `scripts/bench.mjs` with `detail: 'full'`. A lower default or ceiling cuts trees that are whole today (a major version); a higher ceiling is a minor version.
- **Decisions:** D33
- **Status:** active

### S29. The trace is at most 1 000 levels of objects deep

- **Kind:** stability
- **Rule:** The trace never has more than `TRACE_DEPTH` = 1 000 levels of objects (a constant, not a limit that can be set). The levels are those of the objects of the result, not of the nodes: the root is level 1, and a child adds 1 for a property that is the node itself (`expr`, `left`, `right`, `count`, `faces`), 2 for an element of a list (`targets[i]`, `args[i]` of a group) and for `formula.root`, and 4 for an evaluation of an argument of a `call` (node, `args`, argument, `evaluations`). A node whose children would be below level 1 000 is left out, as an `omitted` node that is the last level, and the roll counts the nodes it would have from the `nodes` of each part, without walking the children, which are already let go.
- **Why:** `JSON.stringify` and `structuredClone` of the result go through the trace, and a deep tree breaks them: a chain of 5 000 levels is "Maximum call stack size exceeded", and ten saved formulas that each put 99 `abs(` around the next one fit in the default limits and gave 800 levels of `call` nodes, 3 200 levels of objects, which broke `structuredClone`, the call the Worker of the playground uses. Building the tree with nested functions needs the same bound.
- **Evidence:** Measured with Node 22: a chain of `binary` nodes passes `JSON.stringify` at 3 200 levels and breaks at 5 000; `structuredClone` of `call` nodes passes at 500 nodes (2 000 levels of objects) and breaks at 800. A chain of 1 500 terms now stops at level 1 000, and the ten saved formulas with 99 `abs(` pass both calls with an `omitted` node (2026-12-20).
- **Where:** `src/evaluator/trace.ts`, `src/evaluator/index.ts`
- **Guarded by:** `tests/trace-depth.test.ts` "ten saved formulas, each with 99 abs( around the next one, go through JSON and structuredClone with detail full, and leave a node out"; `tests/trace-depth.test.ts` "the depth of the trace, in levels of objects, never goes past 1 000"; `tests/results-invariants.test.ts` "the result of every formula of the Dice Roller notation holds the invariants"
- **Changing it:** Measure again `JSON.stringify` and `structuredClone` on the deepest trace the limits allow, in Node 22 and in a browser. A higher depth makes the result break where it works; it is a decision of its own.
- **Decisions:** D33, D51
- **Status:** active

### S30. The dice of a result, their faces and the trace are kept only when `detail` asks for them

- **Kind:** memory
- **Rule:** With `detail: 'none'`, no die is put in the list of the roll, no die keeps the faces drawn for it (`rolls` stays empty), and the result has no `DieTrace`: `dice` is `[]`. With `detail` other than `'full'`, no function that builds a node of the `trace` is made, `trace` is `null` and `texts` is `[]`. The random numbers (`draws`) are always kept: there is one for each draw, and the draws are limited by `limits.dice`. The functions that make a node live outside the code that rolls (`src/evaluator/trace.ts` and a few small helpers next to the parts), and take only what the node needs: V8 puts all the variables that the closures of one call capture in one context, so a closure made inside a big function keeps all of them alive until the end. The texts of saved formulas and table cells are kept once each, in `outcome.texts`, and nodes point to them by index.
- **Why:** A result that points to every die costs memory that a program that only wants the total never uses. A `DieTrace` takes about 200 bytes for each die, and a roll may have 10 000 or more. Closures that hold their children keep the whole evaluation alive until the tree is made: about 265 MB was measured in a formula that keeps 1.3 MB without them. A text copied into each node would cost up to `limits.traceNodes` times the length of the text.
- **Evidence:** A `DieTrace` takes about 200 B. One result of `10000d6` with `detail: 'none'` keeps 137 KB (median of three measures of 20 results; the engine that diceglot started from kept about 30 KB, the draws add 80 KB and the text the rest), under the ceiling of 168 KB. With `detail: 'none'`, the heaviest formulas that pass the default limits and the ceilings hold 0.3 MB at the end of the evaluation; with `'full'`, 1.7 MB (`tests/results-size.test.ts`, Node 22, 2026-12-20).
- **Where:** `src/evaluator/dice.ts`, `src/evaluator/index.ts`, `src/evaluator/types.ts`, `src/evaluator/trace.ts`
- **Guarded by:** `tests/results-dice.test.ts` "with detail none the result has no dice and no die keeps its faces, and the draws are still there"; `tests/results-size.test.ts` "a result of 10000d6 with detail none keeps at most 168 KB"; `tests/results-size.test.ts` "the heaviest formulas keep at most 200 MB alive with detail full, and 20 MB with detail none"
- **Changing it:** Measure again the heap a result keeps with `detail: 'none'` (`tests/results-size.test.ts`) and what the heavy formulas hold while the evaluation goes on. Keeping the faces, the list or the closures in that mode is a decision of its own. The 168 KB are not to be raised.
- **Decisions:** D33, D40
- **Status:** active

### S31. The detail of a roll is put together once, and the result has a size ceiling

- **Kind:** memory, performance
- **Rule:** `evaluateFormula` puts the breakdown together once, up to where the formula ends (`render(0, end)`). The `text` of the result uses it, and the `breakdown` is it plus the free text, which has no snippets. A second assembly, anywhere, is a mistake. The size of the whole stays within `limits.output`, free text included. The names that functions ask for with `ctx.resolve`, with their formulas and their errors, have together at most `limits.output` characters in the `trace` of a roll: the call that goes over it is left out, as in S28, and the roll does not fail. A formula counts for each name that has it. The JSON of the result of the heaviest formulas that pass the default limits, or the ceilings of `steps`, `output` and `results`, is at most 10 MB with `detail: 'full'`. With `dice` raised there is no ceiling of size: a die takes about 320 characters. Also, and a result of `10000d6` with `detail: 'none'` keeps at most 168 KB.
- **Why:** The breakdown can be megabytes in the worst case (S20). To build it again for `text` would double that cost and the memory it holds at the end of the roll. A result bigger than that cannot be sent to a Worker or saved.
- **Evidence:** `renderCalls` counts one assembly for `1d20+5: Attack`, `repeat(3, 1d6)`, `x+1` with a saved formula that has a die, `[[2d6]]+1` and `{3d6}kh2+x`; the pieces inside saved formulas, arguments and inline rolls are made by the assembly of the top and do not count (2026-12-20). The heaviest formula that passes the default limits has 1.1 MB of JSON with `detail: 'full'`, and the one that passes the ceilings has 2.9 MB (2026-12-20). With many dice: `9999d6` has 3.0 MB, and 5.0 MB inside 37 groups, the most that the default limits let through; `99999d6` has 30 MB with `dice` at its ceiling (2027-01-01). Without the limit of the names, a function that asks for 20 names of 1 MB, or an error of 20 MB, gave a result of 20 MB, and 9 999 names with formulas of 1 000 characters gave 10.03 MB (2027-01-01).
- **Where:** `src/evaluator/breakdown.ts`, `src/evaluator/index.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/results-size.test.ts` "the names that a function asks for keep the result within 10 MB of JSON, with many dice too"; `tests/function-resolve.test.ts` "the names that functions ask for have as much text in the trace as a breakdown, and then the call is left out (Safeguard S31)"; `tests/results-size.test.ts` "the heaviest results with many dice have at most 10 MB of JSON with the default limits"; `tests/results.test.ts` "the detail of a roll is put together once (renderCalls): free text, repeat and a saved formula with a die"; `tests/results-size.test.ts` "the heaviest results that pass the limits have at most 10 MB of JSON with detail full"; `tests/results-size.test.ts` "a result of 10000d6 with detail none keeps at most 168 KB"
- **Changing it:** Measure again the time and the heap of the heavy formulas of `scripts/bench.mjs`. A second assembly of the detail is a decision of its own, and so is a higher ceiling of size or of heap: the 168 KB are not to be raised.
- **Decisions:** D85, D89
- **Status:** active

### S32. A roll that is not asynchronous never takes a Promise or a `signal` in silence

- **Kind:** stability
- **Rule:** `signal` in the options of `roll`, `tryRoll`, `rollTotal`, `check` and the other methods that are not asynchronous throws a `TypeError`: only `rollAsync` can be stopped, and a program must not think that `roll` is. A `table` or a `resolve` that returns a Promise to `roll` throws a `TypeError` that says to use `rollAsync`, and the Promise is given a handler for its rejection, so nothing is left unhandled. The same goes for a `rollDice` that returns a Promise (D59).
- **Why:** An option that is ignored makes a program wait for a cancellation that never comes, and a Promise that nobody awaits turns its rejection into an unhandled rejection, which ends a Node process by default. A loader that gives a Promise to `roll` would also be read as a table or a name of the wrong shape, with a message that does not say what to do.
- **Evidence:** `roll('2d6', { signal })` throws at once, in the four ways of rolling. A `resolve`, a `table` or a function inside `repeat` that gives a Promise that rejects throws a `TypeError`, and the test listens to `unhandledRejection` and hears nothing (2026-12-20).
- **Where:** `src/engine.ts`, `src/evaluator/host.ts`, `src/attempts.ts`
- **Guarded by:** `tests/api.test.ts` "roll with a signal throws a TypeError: only rollAsync can be stopped"; `tests/async.test.ts` "a roll that is not asynchronous refuses a Promise from a loader with a TypeError, and leaves no rejection alone (Safeguard S32)"; `tests/roll-dice.test.ts` "a Promise in roll, rollTotal and tryRoll is a TypeError that says to use rollAsync, and its rejection is handled (Safeguard S32)"
- **Changing it:** A new kind of option that only `rollAsync` takes goes the same way. Allowing a Promise in `roll` is a major version: the evaluator is synchronous, so the answer could not be used.
- **Decisions:** D24, D59
- **Status:** active

### S33. The preload of `rollAsync` loads at most 8 at once, and at most `limits.names` targets

- **Kind:** performance
- **Rule:** The preload of `rollAsync` has at most 8 loaders running at the same time, in a plain queue, and takes on at most `limits.names` distinct names and tables for the whole call; what is left is found by the attempts. The formula and the saved formulas that arrive are walked with a list, never with recursion.
- **Why:** A formula that cites thousands of names would start thousands of requests at once, and a long chain of operators in a saved formula must not overflow the stack while the names are collected (S22).
- **Evidence:** With 20 targets at most 8 loads are in flight; a saved formula with 500 names loads in one attempt in about 11 ms, where `roll` with the same names takes about 3 ms (2026-12-20).
- **Where:** `src/async.ts`
- **Guarded by:** `tests/async.test.ts` "with 20 targets, there are never more than 8 loads at once (Safeguard S33)"; `tests/async.test.ts` "the preload asks for every name and table before the first attempt"
- **Changing it:** Measure again a call with 500 names and with 20 slow targets. A higher number of loads at once can overload a server of the program: it is a decision of its own, with the measure.
- **Decisions:** D36
- **Status:** active

### S34. The attempts of a roll are bounded by their steps together, and an attempt with nothing new to load is a defect

- **Kind:** security, performance
- **Rule:** The steps of all the attempts of one call together (of `rollAsync`, and of `roll` with `rollDice`) are at most `4 × limits.steps`; the last attempt is given only what is left, and a call that goes over ends with `tooManySteps`. An attempt that stops at a name or a table with nothing new to load throws an `Error` (a defect of the package), so the loop cannot run for ever. There is no fixed limit of attempts: each one loads something new, or gets new dice from outside, and spends at least one step (D52). An attempt that stops is also charged one step for each die from outside that it was given again, because it can go over the dice of a term and stop before it counts them (D59). The first throws and the explosions of a term that an attempt before went over are kept, and they are neither done nor charged again. An attempt that has less left asks for the same groups as the others, and fails with `tooManySteps` when they do not fit. An attempt that goes over what it has left fails even when a function or a modifier catches the error, because a roll with all its steps may give another result (D59).
- **Why:** Every attempt reads and rolls the formula again, so a formula that stops many times, each time near the limit of steps, would cost many times the limit. A limit by `limits.names` does not work: a table is not a name, and a name that is a number is not counted.
- **Evidence:** A formula of about 4 800 steps and a chain of 10 tables, each one found by one attempt, with `steps: 10000`, stops after 8 whole attempts (38 520 steps) with `tooManySteps`, and `roll` rolls the same formula. `repeat(100, [[Enc]])` with 100 sub-tables, found one at a time, takes 65 attempts and about 30 ms (2026-12-20). `5000d6!` with a `rollDice` that leaves every die to the engine needs an attempt for each die that explodes: 1 042 attempts, in under 0.1 s. If each attempt goes over all the dice again, and does not keep the explosions, they take 17 s. `2000d6!+2000d6!` still goes over the first term in each attempt of the second, and stops with `tooManySteps` after 758 attempts and 0.6 s (2026-12-21). When a function could catch the end of the steps that were left, `safe([[T0]])`, with `safe` giving 0 for an argument that fails and a chain of 9 tables that arrive late, gave 0 in `rollAsync` and 169 in `roll`, with no error (2026-12-21).
- **Where:** `src/async.ts`, `src/attempts.ts`, `src/evaluator/host.ts`, `src/evaluator/outside.ts`, `src/evaluator/types.ts`
- **Guarded by:** `tests/async.test.ts` "the steps of all the attempts together are at most four times limits.steps (Safeguard S34)"; `tests/async.test.ts` "an attempt that stops again for what is loaded already throws an Error and does not loop (Safeguard S34)"; `tests/async.test.ts` "with names: 1 there is no limit of attempts: four asynchronous tables give the roll that is not asynchronous (D52)"; `tests/roll-dice.test.ts` "the steps of all the attempts together are at most four times limits.steps, in roll too (Safeguard S34)"; `tests/roll-dice.test.ts` "a stopped attempt is charged for the dice it was given again (Safeguard S34)"; `tests/roll-dice.test.ts` "an attempt goes on with the explosions of a term from where the one before stopped (Safeguard S34)"; `tests/roll-dice.test.ts` "a roll that runs out of steps between attempts says tooManySteps, and never that the program changed (Safeguard S34)"; `tests/roll-dice.test.ts` "a function that catches the end of the steps left to an attempt gives no result, and no false error (Safeguard S34)"
- **Changing it:** Do not raise the factor 4 to make a test pass. Measure the worst case of the sum of steps and the time of a call that waits many times, in Node 22; a case that is normal and needs more is a reason to stop and ask.
- **Decisions:** D36, D52, D59
- **Status:** active

### S35. After the marker, an attempt takes no number from the source and calls no loader, and nothing is left behind

- **Kind:** stability
- **Rule:** When an attempt (of `rollAsync`, or of `roll` with `rollDice`) stops for a name or a table that is not loaded, or for dice from outside, the random function of the attempt, and the `resolve` and `table` that it gives the evaluator, throw or answer with the marker from then on, even to a function or a modifier that caught the error: the source of the program is read for no new number, and no loader is called. The numbers the source gave are kept and given again, so each number is read once. The listener of `abort` is taken away at the end of each wait, and every Promise that is not awaited has its rejection handled, so nothing is an unhandled rejection.
- **Why:** A function such as `alt(x, 3d6)` that catches the marker and goes on would take numbers from the source that the roll that is not asynchronous never takes, and the numbers after it would move. A listener left on a signal that lives long grows with every call, and an unhandled rejection ends a Node process.
- **Evidence:** `alt([[T]], 3d6)` followed by `roll('1d6')` with the same seed gives the same numbers as the roll that is not asynchronous; after 100 calls with the same signal no listener is left (2026-12-20).
- **Where:** `src/async.ts`, `src/attempts.ts`, `src/evaluator/host.ts`, `src/evaluator/index.ts`, `src/types.ts`
- **Guarded by:** `tests/async.test.ts` "what a function rolls after it caught a name that is not loaded does not take numbers from the source (Safeguard S35)"; `tests/async.test.ts` "after 100 calls with the same signal, it has no listener left (Safeguard S35)"; `tests/async.test.ts` "an abort leaves no rejection alone: neither the loaders that lose the race nor the ones that fail later"
- **Changing it:** A change in how the attempt reads the source needs the test of the draws again, with a function that catches the marker. The source is never `random.sequence`: it checks the numbers when it is made, and a bad one that a modifier with a `try` swallowed would stop the repetition.
- **Decisions:** D36, D59
- **Status:** active

### S36. `rollTotal` rolls with `detail: 'none'`

- **Kind:** performance
- **Rule:** `rollTotal` rolls with `detail: 'none'`, whatever `detail` the config says: only the number leaves, so no `trace`, no `rolls` and no `DieTrace` are made.
- **Why:** A program that wants the total of a large roll should not pay for a detail that it throws away.
- **Evidence:** `10000d6` takes 8.5 ms with `detail: 'full'` and 4.6 ms with `rollTotal`, in Node 22 (2026-12-20).
- **Where:** `src/engine.ts`
- **Guarded by:** `tests/api.test.ts` "rollTotal keeps no detail of the roll, whatever the config says, and gives the same number as roll"
- **Changing it:** Measure again `10000d6` with `detail: 'full'` and with `rollTotal`. Making `rollTotal` build the detail again is a decision of its own.
- **Decisions:** D37
- **Status:** active

### S37. The playground rolls in a Worker with 3 seconds, and a heavy link does not roll by itself

- **Kind:** security
- **Rule:** The playground rolls in a Web Worker, and a roll has 3 seconds (`ROLL_TIMEOUT_MS`, 3000 ms). The parts and the preview of a roll that is edited come from the same Worker, with the same time. A roll that is not done by then is stopped: the Worker is terminated, the screen says "This roll took too long (over 3 seconds), so it was stopped.", and a new Worker is made. The page passes that constant to `withTimeout`, and no other number. A link with limits above the default, with names or with tables only fills the screen and waits for the Roll button (`holdsRoll`, `decodeHash`).
- **Why:** The limits of a roll (steps, output, dice) bound the work, but a program that runs in the page would freeze the tab for as long as they allow, and a link is something a stranger sends. Only terminating a Worker stops a loop that does not give control back.
- **Evidence:** The default limits alone keep a roll to a few hundred milliseconds in Node 22, but the ceilings (`MAX_LIMITS`, ten times the default) can take several seconds; the Worker keeps the page responsive in either case (2026-12-21). A test opens links with each kind of heavy content and with lower limits, and only the heavy ones hold the roll; the browser check opens a link with names and sees that nothing rolls (2026-12-21).
- **Where:** `playground/src/timeout.ts`, `playground/src/main.ts`, `playground/src/state.ts`
- **Guarded by:** `tests/playground-timeout.test.ts` "a Worker that never answers is terminated at the time limit, and another one is made"; `tests/playground-timeout.test.ts` "Safeguard S37: the time limit is 3 seconds, and the page passes that constant and no other number"; `tests/playground-state.test.ts` "Safeguard S37: a link with limits above the default, with names or with tables waits for Roll"
- **Changing it:** A decision that names S37. Measure again the slowest roll that the ceilings allow, in a browser; a longer time limit leaves the tab slower to answer a stopped roll.
- **Decisions:** D42
- **Status:** active

### S38. Nothing is in the JavaScript of the playground twice, and it fits in 300 kB

- **Kind:** performance
- **Rule:** No source file is in the JavaScript of the page and of the Worker more than once, not even from another folder: they are ES modules, and share the package and the notations through `splitting`. All of the JavaScript, minified, is at most 300 000 bytes. `playground/build.mjs` fails when one of the two is not so, and prints the bytes of each package.
- **Why:** The playground is the first thing a person sees of the package, and it is loaded over any connection. It is a demonstration, so a notation more is worth its bytes, and the same code twice never is. The ceiling is loose for that, and is there for what the first rule does not see, such as a page that grows with no copy in it. A second copy of the package, about 136 kB, does not fit in it.
- **Evidence:** Measured on 2026-12-30 (D80). The real page, with six notations: with `splitting`, 198 718 bytes, of which 136 071 are the package and 2 to 12 kB each notation of another package; with one copy in each file, 359 952 bytes, and the first rule names each file that is there twice. With two notations more, about 220 kB and 402 kB. A small page that imports what the whole screen needs (`check`, `DEFAULT_LIMITS`, `MAX_LIMITS`, `isName`, `random`, `nodeText`, `formatNumber`), and a Worker with `createEngine`: (1) one copy of the package in each file, 231 217 bytes; (2) `splitting` with module Workers, 115 902 bytes; (3) one copy in each file, without `check` in the page, 125 373 bytes. The ceiling was 150 kB (D53) and then 200 kB (D62), and each time a small addition reached it.
- **Where:** `playground/build.mjs`, `playground/weight.ts`
- **Guarded by:** `playground/build.mjs` "has these files twice (S38)"; `playground/build.mjs` "over the budget of ${BUDGET_BYTES} bytes (S38)"; `tests/examples.test.ts` "Safeguard S38: a file that the page and the Worker do not share is found"; `tests/examples.test.ts` "Safeguard S38: the build of the playground has a budget of 300 kB of JavaScript, and fails above it"
- **Changing it:** Only by a decision of its own that names S38 and D80. Look for waste in the list of the build first. The ceiling stays below the size of the page with two copies of the package.
- **Decisions:** D42, D53, D62, D80
- **Status:** active

### S39. The playground makes no request outside its own folder

- **Kind:** security
- **Rule:** The page, its style and its scripts ask for nothing from another origin: no web fonts, no CDN, no analytics, no `fetch`. The only addresses with `http` in the generated files are the `href` of links that the reader follows. The playground works offline once it is loaded.
- **Why:** A request to another site tells that site who uses the playground, and a script from a CDN would run with the power of the page. A dice roller needs neither.
- **Evidence:** The files of the build have no `http://` or `https://` outside `href` (2026-12-21).
- **Where:** `playground/index.html`, `playground/build.mjs`
- **Guarded by:** `tests/examples.test.ts` "Safeguard S39: the page and its files ask for nothing outside their own folder"; `tests/examples.test.ts` "the playground builds inside the budget, and the files it makes ask for nothing outside"
- **Changing it:** A decision that names S39, with what is sent and to whom.
- **Decisions:** none
- **Status:** active

### S40. The CLI rolls at most 1 000 times in a run

- **Kind:** performance
- **Rule:** `--times` of the command line example is a whole number from 1 to 1000; another value is a usage mistake (exit code 2, one line on stderr), checked before anything is rolled. Many rolls with nothing to show but the text use `detail: 'none'`. The playground screen has the same kind of limit: at most 100 rows of dice before "show all", at most 100 parts to edit (`MAX_PARTS`), with at most 100 of their dice, and at most 100 kB of each block of the Raw layer, with a download button for the rest.
- **Why:** The program is a demo that people run on their own machine, but a typing mistake such as `--times 1e9` would fill the memory with results and the terminal with lines.
- **Evidence:** 1 000 rolls of `4d6kh3`, with the trace of each, take about 0.1 s and print about 50 kB (2026-12-21). On the screen, 20 000 dice would make 20 000 table rows, and the JSON of a big result is many MB.
- **Where:** `examples/cli/main.ts`, `playground/src/edit.ts`, `playground/src/editor.ts`, `playground/src/layers.ts`, `playground/src/render.ts`
- **Guarded by:** `tests/examples.test.ts` "a mistake in the command exits with 2 and one line on stderr"; `tests/examples.test.ts` "--times rolls many times on one source, in text, with a trace for each, or as a JSON array"; `tests/playground-layers.test.ts` "Safeguard S40: rows are cut at 100, and show all gives them all"; `tests/playground-layers.test.ts` "Safeguard S40: a block of Raw is cut at 100 kB, and a smaller one is not"; `tests/playground-edit.test.ts` "Safeguard S40: the screen edits at most 100 parts, and shows at most 100 of their dice"
- **Changing it:** Measure again the run of the biggest `--times` with `--trace` and `--json` on a formula that reaches the limits of the roll. A higher limit is a decision of its own.
- **Decisions:** none
- **Status:** active

### S41. Each notation reads as its reference

- **Kind:** parity
- **Rule:** The Dice Roller notation reads as Dice Roller 11.4.2, and the RPG Dice Roller notation as the library 5.5.4 with the differences listed on its page (D65). A notation of another package keeps its own reference there (D69). In Dice Roller `d66` is a die of 66 faces, and `1d66` with `average` is 33.5; `d66%` and `d606%` are digit dice: one `d6` for each digit, read together (`[5, 4]` is 54), where a 0 is always 0 and draws nothing; `1d66%` with `average` is 38.5.
- **Why:** The package exists so that a formula means what it means in the tool the player knows.
- **Evidence:** The examples of the documentation of Dice Roller and the rolls recorded from the library run in `tests/parity-*.test.ts` (2026-12-22).
- **Where:** `src/diceroller/parser.ts`, `src/rpgdiceroller/parser.ts`
- **Guarded by:** `tests/parity-diceroller-source.test.ts` "every row of every list ran"; `tests/parity-rpgdiceroller.test.ts` "every recorded roll has the same total, with the same random numbers"
- **Changing it:** A change is a parity fix (patch) only when the reference does it. Check the reference again, and add the case to a fixture.
- **Decisions:** D44, D65, D69
- **Status:** active

### S42. A parity difference needs an authorized entry

- **Kind:** parity
- **Rule:** A difference between the frozen engine, a copy of the one that diceglot started from, and the current one passed only through an entry of a list, in a strict schema, that a decision of its own foresaw.
- **Why:** Without it a change could hide a regression behind a loose entry or a clever adapter.
- **Evidence:** The canaries break the net on purpose, one rule each, and the net sees every one (2026-12-20).
- **Where:** nothing in this repository
- **Guarded by:** nothing in this repository
- **Changing it:** Never loosen the schema to fit a new entry. A change that needs a new key stops, because `compare.ts` is frozen.
- **Decisions:** D44, D69
- **Status:** removed in D69: the frozen engine and its comparer went with the notations they were for. What the other notations gave is recorded, and S11 keeps it.

### S43. The floors of coverage and of the number of tests never go down

- **Kind:** parity, stability
- **Rule:** The coverage of `src/` (as a whole and per file) and the number of tests have a floor in `tests/floors.json`. `npm run test:coverage` fails below any of them. A change that raises one may raise its floor. The tests of the parity files (`parity-*.test.ts`) are not in the number, because S11 freezes those files.
- **Why:** A test that is deleted, or code that stops being tested, would go unseen.
- **Evidence:** The floors are the values measured on 2026-12-20: 99.5 % of lines, 97.5 % of branches and 99 % of functions as a whole. Node's own report merged the coverage of the test processes in the order the directory listed them, so the same tests gave different numbers (`src/evaluator/result.ts`: 100 % or 95 % of branches). Since 2026-12-21 `scripts/coverage.mjs` reads the coverage of V8 (`NODE_V8_COVERAGE`) and merges it with Node's rules in a fixed order: three runs gave the same numbers, all at or above the floors, and no floor changed. D69 changed the floor of the count, from 3,985 to 1,661, only because two notations moved with their tests: they have 3,431 and 38 in their repositories. No floor of a file that stays went down. D110 took the parity files out of the count. They were 804 of about 2,000 tests, one for each recorded formula, and the floor was 300 under the number of tests, so 300 could be deleted and nobody would know. The new floor, 1,191, is the number of the other tests on 2027-01-01.
- **Where:** `scripts/coverage.mjs`, `tests/floors.json`
- **Guarded by:** `scripts/coverage.mjs` "tests ran; the floor is"
- **Changing it:** Only a new `D` decision that names S43. Merging two tests on purpose keeps the count with subtests.
- **Decisions:** D45, D69, D110
- **Status:** active

### S44. The CI fails on an out-of-date API report, a missing comment or bad TSDoc

- **Kind:** compatibility
- **Rule:** `npm run build` runs the api-extractor. In CI (`CI=true`) it fails when `etc/diceglot.api.md` differs from the saved report, or on any warning, such as `ae-undocumented`. ESLint fails on a TSDoc syntax error in `src/`. `npm run docs:api` builds the API reference with TypeDoc and fails on any warning (`treatWarningsAsErrors`, an unresolved `{@link}`, a type that is used and not exported), and the CI runs it.
- **Why:** An API change should never happen by accident, and every export must be documented.
- **Evidence:** Without the comments, the api-extractor found 87 `ae-undocumented` warnings; with them it finds none (2026-12-20).
- **Where:** `build.mjs`, `api-extractor.json`, `eslint.config.mjs`, `typedoc.json`, `tsdoc.json`, `scripts/docs-api.mjs`
- **Guarded by:** `build.mjs` "The API report is out of date, or an export has no comment."; `typedoc.json` "treatWarningsAsErrors"; `scripts/docs-api.mjs` "TypeDoc found problems; see above."; `.github/workflows/ci.yml` "npm run docs:api"
- **Changing it:** Only a decision that names S44. A change to the report in a pull request is an API change and follows `docs/versioning.md`.
- **Decisions:** D7, D10
- **Status:** active

### S45. A message code never leaves

- **Kind:** compatibility
- **Rule:** A `MessageCode` is only ever added: the 56 of the first version are still there. An export that leaves is an API change, and the report `etc/diceglot.api.md` shows it (S44).
- **Why:** A feature that disappears by accident is a break nobody chose.
- **Evidence:** The list of the first version is in the test (2026-12-22).
- **Where:** `src/messages.ts`
- **Guarded by:** `tests/api.test.ts` "Safeguard S45: no code of a message of the first version is gone"
- **Changing it:** Removing a code is a major version, with a decision of its own.
- **Decisions:** D38, D69
- **Status:** active

### S46. The package is ESM only, with one entry and one type file

- **Kind:** compatibility
- **Rule:** `package.json` has `type: "module"`, `exports` with `"."` (`types` and `default`) and `"./package.json"`, `files` with `dist`, `docs` and the example notation (D107), and one `dist/index.d.ts`. No file of `examples/` can be imported by the name of the package. `engines` says Node 22 or later. `publint` and `attw --profile esm-only` pass in the CI. Raising the lowest Node is a major version. The one of `.nvmrc`, 22.18, is for the tests.
- **Why:** Users and bundlers read the package through these keys. A change in them can break an install without any code change.
- **Evidence:** `npm run lint:package` passes on the package (2026-12-20).
- **Where:** `package.json`, `build.mjs`
- **Guarded by:** `tests/safeguards-cases.test.ts` "the package is ESM only with one entry and one type file"
- **Changing it:** Run `npm run lint:package` again, with the new shape, and write the major version in the CHANGELOG.
- **Decisions:** D4; D107 adds the example notation, and D112 adds `engines`
- **Status:** active

### S47. Publishing is only through the workflow, with trusted publishing

- **Kind:** security, compatibility
- **Rule:** The package is published only by `.github/workflows/publish.yml`, with trusted publishing (no npm token) and provenance. The tag has to be `v` plus the version of `package.json`. A pre-release goes to the dist-tag `next`, never to `latest`. One job tests and packs, and another publishes that file. Nothing from 2.0.0 on is unpublished.
- **Why:** A token in the repository can be stolen, and a wrong tag or a pre-release on `latest` reaches every user.
- **Evidence:** The workflow reads the tag and the version before it publishes (2026-12-20).
- **Where:** `.github/workflows/publish.yml`
- **Guarded by:** `.github/workflows/publish.yml` "does not match the version"; `.github/workflows/publish.yml` "case "$VERSION" in"
- **Changing it:** Do not add a token. A change in the workflow has to be tested with a release of a pre-release version. The versions before 2.0.0 were removed once (D72); npm never lets a number be used again.
- **Decisions:** D4, D5, D72, D111
- **Status:** active

### S48. Infinite explosions and rerolls stop at 100 in Dice Roller

- **Kind:** parity, stability
- **Rule:** In the Dice Roller notation, `!i`, `ri` and the numbers after `!`, `!!` and `r` are at most 100 (`INFINITE`), as in Dice Roller: `1d1!i` gives 101.
- **Why:** It ends a roll that would explode forever, and it is what the reference does.
- **Evidence:** The fixture case `10d1!i` = 1010 pins the 100 (2026-12-20).
- **Where:** `src/diceroller/parser.ts`
- **Guarded by:** `tests/notation.test.ts` "explode, explode-and-combine and reroll, with counts and "infinite""; `tests/parity-diceroller.test.ts` "every case and error of every file ran"
- **Changing it:** A different cap changes the draws (S10) and the parity: a major version, and only if the reference changes.
- **Decisions:** from the start
- **Status:** active

### S49. A table that is not loaded always stops the roll

- **Kind:** stability
- **Rule:** A `table` that gives `undefined` makes the roll stop with `tableNotLoaded`, even inside a function or a modifier that catches errors. The program loads the table and rolls again with the same random numbers. The marker of an attempt (a name or a table that is not loaded yet, or dice from outside that did not come yet) takes the same path: it is kept in `run.notLoaded`, and an attempt that met it never gives a result.
- **Why:** If a function could catch the error, the roll would go on with a wrong value and the program would never know to load the table. With `rollAsync`, a function that caught the marker would give a result with the wrong value, and the roll would never wait.
- **Evidence:** A test with a function that catches the error of its argument keeps the roll stopped (2026-12-20). `safe([[Z]])` and `repeat(2, safe([[Z]]))`, with `Z` loaded late, give what the roll gives with `Z` loaded (2026-12-20).
- **Where:** `src/evaluator/index.ts`, `src/evaluator/tables.ts`, `src/evaluator/calls.ts`, `src/evaluator/host.ts`, `src/attempts.ts`
- **Guarded by:** `tests/tables.test.ts` "a function that catches the error of an argument cannot go on after a table that is not loaded"; `tests/async.test.ts` "a function that catches the error of a name that is not loaded cannot make the roll finish with 0 (Safeguard S49)"
- **Changing it:** Test again a function that catches the error of its argument, with a table that is not loaded in the roll that is not asynchronous, and a name that is not loaded yet in `rollAsync`.
- **Decisions:** D36 and D59 use it
- **Status:** active

### S50. An instance does not take the global config, and `configure` gives back the one it replaced

- **Kind:** stability
- **Rule:** `createEngine()` and `new DiceEngine()` start from the defaults of the package, never from what `configure` set: a library that rolls with its own instance is not changed by the app that uses it. `configure` returns the config it had before, so a test or a host can put it back with `configure(before, { mode: 'replace' })`.
- **Why:** The global config is shared by every module of a program. A library that took it would roll in another notation, with other limits or another random source, because of a call it never saw.
- **Evidence:** A `configure({ notation: obsidiandiceroller })` changes the loose functions and leaves an instance of `createEngine` reading with its own notation (the test below).
- **Where:** `src/engine.ts`
- **Guarded by:** `tests/config-again.test.ts` "the config of any engine makes the same engine"; `tests/config.test.ts` "configure changes the loose functions and not an instance of createEngine, and gives back the config it replaced"
- **Changing it:** It is a decision of its own: a library that wants the global config would have to ask for it by name.
- **Decisions:** D2, D39
- **Status:** active

### S51. Seeds, states and sequences are checked

- **Kind:** stability
- **Rule:** A seed is a text or a safe integer (`TypeError` for another type, `RangeError` for another number). A state has a known algorithm, the same as the source for `setState`, the right number of words, and each word a whole number from 0 up to 2^32 - 1. xoshiro128** never keeps four zero words: the hash and `fork` turn them into `[1, 0, 0, 0]`, and `setState` and `fromState` refuse them. `random.sequence` checks every value when it is created: each must be a number from 0 up to, but not including, 1, and the first bad one throws a `RangeError` that names its index.
- **Why:** xoshiro128** with four zero words gives only zeros and never moves. A bad word or a bad value found in the middle of a roll would stop it far from the mistake, and a state that is not a whole number would break the saved game it came from.
- **Evidence:** `random.sequence([0.1, 1])` throws at once, naming index 1; `fromState` with `[0, 0, 0, 0]` and `seeded(1.5)` throw `RangeError`; no real seed hashes to four zeros, so a test calls the internal fix by hand (2026-12-20).
- **Where:** `src/random/seeded.ts`, `src/random/index.ts`
- **Guarded by:** `tests/random.test.ts` "sequence() checks every value when it is created, and names the first bad index"; `tests/random.test.ts` "xoshiro128** never has four zero words"; `tests/random.test.ts` "a seed that is not a safe integer or a text is refused"; `tests/random.test.ts` "a state with the wrong number of words, or a bad word, is refused"
- **Changing it:** Accepting more seeds or states is a minor version; refusing more is a major one. Measure again that no accepted state can stop a generator.
- **Decisions:** D12, D13
- **Status:** active

### S52. A `call` node keeps at most `limits.results` evaluations of each argument

- **Kind:** memory
- **Rule:** The node of a function call keeps, for each argument, the trees of the first `limits.results` times the function worked it out. The other times are not part of the tree: they do not count toward `limits.traceNodes`, they make no function that builds a node, and each one only adds 1 to `args[i].omitted`, which counts evaluations, not nodes.
- **Why:** A function of the program may roll its argument as many times as `limits.dice` allows, and each roll is a tree. Without the cut, the tree of one call would hold a tree for each of those rolls, up to the limit of dice.
- **Evidence:** Without the limit, the trees of `repeat(98, max(repeat(98, ...)))` have about 9 million nodes. `thrice(1d6+1)` with `{ results: 1, traceNodes: 2 }` makes exactly 2 nodes and `omitted: 2` (2026-12-20).
- **Where:** `src/evaluator/calls.ts`
- **Guarded by:** `tests/trace.test.ts` "omitted: the arguments of a call past limits.results do not count as nodes (thrice(1d6+1) with results 1 and traceNodes 2)"
- **Changing it:** Measure again the heaviest formula of `scripts/bench.mjs` with the ceilings of `results`. Keeping more evaluations is a decision of its own.
- **Decisions:** D33
- **Status:** active

### S53. A hash of more than 64 kB is ignored

- **Kind:** security
- **Rule:** The playground reads the hash of the URL only when it has at most 65 536 characters (`MAX_HASH_CHARS`). A longer one is ignored, the page opens in its usual state, and a warning says so.
- **Why:** The link is something a stranger sends. Decoding and filling the fields from a hash of many MB would cost memory and time before the Worker, with its time limit, is even started.
- **Evidence:** A test reads a hash of 63 kB and ignores one of 65 kB (2026-12-21).
- **Where:** `playground/src/state.ts`
- **Guarded by:** `tests/playground-state.test.ts` "Safeguard S53: a hash of 65 kB is ignored with a warning, and one of 63 kB is read"
- **Changing it:** A decision that names S53. Measure again the time to read a hash of the new size in a browser.
- **Decisions:** D42
- **Status:** active

### S54. The history keeps 10 rolls, and `check` waits 150 ms after the typing

- **Kind:** memory, performance
- **Rule:** The history of the playground has at most 10 rolls (`HISTORY_MAX`), only in memory, the newest first. The reading line calls `check`, and the screen that edits a roll asks for the preview, only after 150 ms without typing (`CHECK_PAUSE_MS`, `pause`).
- **Why:** Each history entry keeps the text of a result, and an endless list would grow with every roll. `check` reads the whole formula, which is linear (4 to 15 ms for 10 000 characters), so running it on every key would waste work on a long formula.
- **Evidence:** A test adds 11 rolls and keeps 10, and, with a made-up clock, two keys in 100 ms give one `check` (2026-12-21).
- **Where:** `playground/src/state.ts`, `playground/src/main.ts`
- **Guarded by:** `tests/playground-state.test.ts` "Safeguard S54: the history keeps 10 rolls, and the oldest leaves"; `tests/playground-state.test.ts` "Safeguard S54: two keys in 100 ms give one check, 150 ms after the last"
- **Changing it:** A decision that names S54. Measure again the time of `check` on the longest formula that the limit `length` allows.
- **Decisions:** D43
- **Status:** active

### S55. The playground and the CLI run on the built package

- **Kind:** compatibility
- **Rule:** The examples and the playground import `diceglot` by its name and run on the built package in `dist/`, never on `src/`. In the root of the site, it is the `dist/` of the newest release (D114). The notations of other packages that the playground offers are built from their source, with that same copy of `diceglot`. `paths` that point `diceglot` to `../src/index.ts` are only in `examples/tsconfig.json`, `playground/tsconfig.json` and `tests/tsconfig.json`, and only for the type check.
- **Why:** The demo has to test what goes to npm, not the source. It also has to fail, in the same way as a user, when the package is not built or its `exports` are wrong.
- **Evidence:** `node examples/cli/main.ts` resolves `diceglot` through the `exports` of the package (self reference) and, without `dist/`, stops with the message "Run `npm run build` first" (2026-12-21).
- **Where:** `examples/cli/main.ts`, `examples/my-notation/my-notation.ts`, `examples/tsconfig.json`, `playground/build.mjs`, `playground/tsconfig.json`, `tests/tsconfig.json`
- **Guarded by:** `tests/examples.test.ts` "Safeguard S55: the CLI imports the package by name and never reads src/"; `tests/examples.test.ts` "the CLI rolls with a seed and prints the text"; `tests/examples.test.ts` "the tests of the example notation pass on the built package"; `tests/examples.test.ts` "Safeguard S55: the playground bundle uses dist/ through an alias, and the paths to src/ are only for the types"
- **Changing it:** A decision that names S55. Check that `npm run check` and `npm run lint` still work in a clone that has not been built (D41).
- **Decisions:** D41, D92, D114
- **Status:** active

### S56. The registry of safeguards is checked

- **Kind:** stability
- **Rule:** `tests/safeguards.test.ts` checks the fields, the ids, the `Where` paths, the code comments and the `Guarded by` tests of this file. Every id from S1 up to `CATALOG` in the test has an entry, so an entry is never deleted (D54); a new safeguard raises `CATALOG` in the same pull request. Its own rules change only by a decision of their own.
- **Why:** Without it a limit could move out of its file, or lose its test, with nobody noticing.
- **Evidence:** The test has a broken registry for each rule, and each one has to fail (2026-12-20).
- **Where:** `tests/safeguards.test.ts`
- **Guarded by:** `tests/safeguards.test.ts` "a broken registry fails each of the rules"
- **Changing it:** A decision that names S56. Never loosen a rule of the test to make a change pass.
- **Decisions:** D50, D54, D58
- **Status:** active

### S57. An extension never changes how a working formula reads

- **Kind:** parity, compatibility
- **Rule:** The name of an external modifier has only lower case letters, and is never a modifier of a notation of the engine nor a sequence of them. A notation says the names of its modifiers (`modifierNames`), and they never leave or change. The names are looked at each time the notations or the modifiers of an engine or of a call change. The name of a function that reads as a die (`d`, `dF`, `d20`, `d6fire`) is refused.
- **Why:** A formula that works today must read the same after a program adds an extension.
- **Evidence:** The registries refuse these names with an `Error` when they are built, and the settings refuse the ones of a notation, whichever comes first, the notation or the modifier (2026-12-22).
- **Where:** `src/modifiers/registry.ts`, `src/functions/registry.ts`, `src/config/resolve.ts`, `src/config/validate.ts`
- **Guarded by:** `tests/modifiers.test.ts` "createModifiers refuses names that change a formula that works, and the ones outside the grammar"; `tests/config.test.ts` "the names of functions and of modifiers follow the rules of the registries, with their messages"; `tests/modifiers.test.ts` "a notation says the names of its modifiers, and the registry has only the ones of the program"; `tests/functions.test.ts` "the registry refuses a name that reads as a die"
- **Changing it:** Test every formula of the fixtures with the new name allowed. A looser rule can change what a saved formula means: a major version.
- **Decisions:** D14 keeps it; D68: only the notations that the engine has count, because the others read nothing there
- **Status:** active

### S58. The package has no runtime dependencies

- **Kind:** security, performance
- **Rule:** `dependencies`, `peerDependencies` and `optionalDependencies` are empty or absent, and `sideEffects` is `false`. The `devDependencies` are only the ones of a closed list in the test; a new one enters only by a decision that names it. The CLI adds no dependency. The playground takes only the notations it offers from other packages, each one by the address of a commit, and `diceglot` as a link to this repository, so that they find the one copy of the engine (D69). `overrides` keeps it so for a pre-release too (D113).
- **Why:** Every dependency is code that runs in the program of every user, and a supply chain risk.
- **Evidence:** The package has none, and the dev tools are the ones of the closed list (2026-12-20).
- **Where:** `package.json`
- **Guarded by:** `tests/safeguards-cases.test.ts` "the package has no runtime dependencies, no side effects and only the listed dev dependencies"
- **Changing it:** A decision that names S58. A change that installs a new dev dependency adds its name to the list in the test in the same commit.
- **Decisions:** D25, D69, D113
- **Status:** active

### S59. The contract of the extensions is checked

- **Kind:** stability
- **Rule:** An external modifier only receives and only changes the pieces of its own dice; a piece that is discarded is not drawn again nor marked; `reroll`, `score` and `mark` after a group are refused. The return of a function is checked (`functionResult`, a number that is not finite, a die of another roll, a die whose `value` or `kept` the function changed).
- **Why:** An extension is code of another author. Without the checks, it could break the totals, the highlight or the limits of the roll.
- **Evidence:** The tests below try each wrong use (2026-12-20).
- **Where:** `src/evaluator/custom.ts`, `src/evaluator/groups.ts`, `src/evaluator/calls.ts`
- **Guarded by:** `tests/functions.test.ts` "a function that changes a die it received gives an invalid result (Safeguard S59)"; `tests/modifiers.test.ts` "a piece that is not one of the dice of the modifier is refused"; `tests/modifiers.test.ts` "a piece that is discarded cannot be drawn again, and discarding it twice is not an error"; `tests/modifiers.test.ts` "reroll and score after a group are errors of the modifier, and fail reaches the user"; `tests/modifiers.test.ts` "a modifier marks a die as a success or a failure, and only a die that is kept (Safeguard S59)"; `tests/functions.test.ts` "an invalid return becomes functionResult"
- **Changing it:** A looser check can let a result through that is not a number: a major version if a formula that failed now rolls.
- **Decisions:** from the start; D90, D105
- **Status:** active

### S60. The playground never turns text of the screen or of the link into HTML or code

- **Kind:** security
- **Rule:** The output of the playground is made with `textContent` and `createElement`, never by giving text to the HTML parser. There is no `eval` and no `new Function`. Functions and modifiers cannot be registered from the screen. The Code panel writes each text as the literal of `JSON.stringify`.
- **Why:** A formula, a name or a table comes from the person, or from a link that someone else made. Treated as HTML or code, it would run in the page of the playground.
- **Evidence:** The page shows `<img src=x onerror=alert(1)>` as text and creates no `img` (checked in a browser, 2026-12-21, and again by `playground:smoke`). The Code panel is tested with a formula that has `'`, a backtick, `${`, a line break and `</script>`, and a name with `"`.
- **Where:** `playground/src/render.ts`, `playground/src/main.ts`, `playground/src/code.ts`
- **Guarded by:** `tests/playground-safety.test.ts` "Safeguard S60: no file of playground/src/ turns text into HTML or code"; `tests/playground-safety.test.ts` "Safeguard S60: the check can fail"; `tests/playground-state.test.ts` "Safeguard S60: the Code panel writes each text as the literal of JSON.stringify"
- **Changing it:** A decision that names S60.
- **Decisions:** D42
- **Status:** active

### S61. The workflows ask for the least permissions

- **Kind:** security
- **Rule:** `ci.yml` has only `contents: read`. `publish.yml` has only `contents: read`, and its job `publish` has `id-token: write` too: it runs no code of a package, only `npm publish` of what another job packed. `pages.yml` has only `contents: read`, `pages: write` and `id-token: write`. No workflow uses `pull_request_target`.
- **Why:** A workflow with more permissions could be used to change the repository or the package from a pull request.
- **Evidence:** The permissions are at the top of each file (2026-12-20; `pages.yml`, 2026-12-21), and only the job `publish` has its own (2027-01-01). Before D111, the development dependencies and the tests ran with `id-token: write`, so any of them could publish. Pages needs `pages: write` and `id-token: write` to deploy, and runs only on the main branch: after a push, after the workflow `Publish` and by hand, never on a pull request.
- **Where:** `.github/workflows/ci.yml`, `.github/workflows/publish.yml`, `.github/workflows/pages.yml`
- **Guarded by:** `tests/safeguards-cases.test.ts` "the workflows ask for the least permissions"
- **Changing it:** A decision that names S61, and a check of what the new permission can do from a pull request of a fork.
- **Decisions:** D5, D111, D116
- **Status:** active

### S62. The output of the playground makes only what is open

- **Kind:** performance
- **Rule:** The Dice section makes its table when it opens (and no row before). The children of a node of the trace are made when the node opens. The tree opens by itself only down to depth 2 (`OPEN_DEPTH`).
- **Why:** A result can have a trace of up to 100 000 nodes and 10 000 dice. Making every element at once would freeze the page for a result that the person may never open.
- **Evidence:** A trace of about 4 000 nodes gives at most 7 nodes on the page before anything is opened (2026-12-21; the test could not get 10 000 nodes of this shape, because the depth rule of S29 leaves a long chain out).
- **Where:** `playground/src/layers.ts`, `playground/src/render.ts`
- **Guarded by:** `tests/playground-layers.test.ts` "Safeguard S62: a trace of thousands of nodes with nothing open gives only the nodes down to depth 2"; `tests/playground-layers.test.ts` "Safeguard S62: with the Dice section closed no row is made"
- **Changing it:** A decision that names S62. Measure again the time to open a section on the biggest result the ceilings allow.
- **Decisions:** D42
- **Status:** active

### S63. The defaults of the Dice Roller notation are whole numbers from 1 to 1 000 000 000

- **Kind:** stability
- **Rule:** The `count` and the `faces` that a Dice Roller die gets when it leaves them out are used only as whole numbers from 1 to 1 000 000 000; anything else is the usual (1 die, 100 faces). `obsidiandiceroller.with` throws a `RangeError` before.
- **Why:** A default such as `1e308` or `NaN` could make every die fail, or hang the roll.
- **Evidence:** A test passes `0`, `-1`, `1.5`, `NaN` and a number above the largest, and the roll uses 1 and 100 (2026-12-20).
- **Where:** `src/diceroller/parser.ts`
- **Guarded by:** `tests/facade.test.ts` "a default that is not a whole number from 1 up is refused by the configuration, and the parser keeps the usual one"; `tests/config.test.ts` "a default of Dice Roller that is not a whole number from 1 to 1 000 000 000 throws a RangeError (Safeguard S63)"
- **Changing it:** A different range changes which formulas roll: a major version.
- **Decisions:** from the start; D16 checks it in the configuration; D68 moves the check to the notation
- **Status:** active

### S64. The package can be tree-shaken

- **Kind:** performance
- **Rule:** A program that imports a helper of the package and not the engine (`isName`, `nodeText`, `traceChildren`, `formatNumber`, `random`, the limits, the messages) does not get the engine in its bundle, and one that makes an engine gets only the notations it imports. Every top-level value of `src/` that is made by a call (`Object.freeze`, `new RegExp`, `createRegistry`, `new DiceEngine`, ...) is marked `/* @__PURE__ */`, so a bundler may leave it out when nothing uses it. `dist/index.js` stays one file (S46).
- **Why:** Each top-level call was kept by every bundler, and it kept what it used, so importing `isName` alone gave a bundle of 90 kB, the whole engine.
- **Evidence:** A minified esbuild bundle of `dist/index.js` that imports only `isName` went from 90 480 bytes to 10 231 bytes; one that imports `roll` is about 90 kB, as before (2026-12-21). The notations are cut too: an engine alone is 111 kB, with one notation 115 to 124 kB, and with the four 143 kB. A namespace (`export * as`) for the contract of the notations took `isName` to 27 300 bytes, so the contract is exported name by name (2026-12-22).
- **Where:** `src/index.ts`, `scripts/shake.mjs`, `tests/package-shake.test.ts`
- **Guarded by:** `tests/package-shake.test.ts` "Safeguard S64: a bundle that imports a helper and not the engine is at most 20 kB, and one with roll keeps the engine"
- **Changing it:** A pull request whose purpose is that change. A new top-level value made by a call needs `/* @__PURE__ */`, or the test fails. Measure again the bundle of each helper.
- **Decisions:** D68 adds the notations
- **Status:** active

### S65. A die from outside is asked for once, checked, and used where it was asked for

- **Kind:** stability, parity
- **Rule:** With `rollDice`, a roll runs again each time it needs dice, and the groups that came are given again in the same order. A die that was answered is never asked for again. After an attempt stops for dice, it asks for nothing more, even from a function or a modifier that caught the error. An answer is a list with one entry for each die, each one null or a whole number from 1 to the number of faces; anything else throws a `TypeError` that names `rollDice` and the value. A run that needs other dice than the ones that came, or fewer, throws an `Error`: a face never goes to another die.
- **Why:** Someone threw these dice, on a table or on a screen. Asking twice, asking for a die that the roll does not use, or giving a face to another die makes the result a lie that nobody sees. A face out of range would give a die that shows 7 on a d6.
- **Evidence:** In 4 500 fuzz formulas of the three notations and the formulas of the extensions, `roll` and `rollAsync` ask for the same dice and give the same result, and rolling `draws` again gives it too; a run of 60 000 more formulas showed no die asked for twice (2026-12-21).
- **Where:** `src/attempts.ts`
- **Guarded by:** `tests/roll-dice.test.ts` "after a term stops for dice, a function that catches the error reaches neither rollDice, nor a loader, nor random (Safeguard S65)"; `tests/roll-dice.test.ts` "a function that does another thing when the roll runs again is an Error, and never a die of another term (Safeguard S65)"; `tests/roll-dice.test.ts` "a target that changes when the roll runs again is an Error, and the explosions kept are not used (Safeguard S65)"; `tests/roll-dice.test.ts` "a wrong answer is a TypeError that says rollDice and the value, in every way of rolling"; `tests/roll-dice-fuzz.test.ts` "a rollDice that always answers null gives the roll with no rollDice, in both modes, in thousands of formulas"
- **Changing it:** Test again a function that catches the marker, and one that behaves in another way in the second run. Which dice come together in a group is what a program shows on the screen: changing it is a decision of its own.
- **Decisions:** D59
- **Status:** active

### S66. A die that fell is used once, and only as a die of its type

- **Kind:** stability, parity
- **Rule:** In the roll of a list of parts, a face that fell goes only to a die of the same type, and to one place at most. When a part is in the list twice, the first one has its dice, and the other one is new (D95). A part that did not change replays its own random numbers; when a saved formula or a table in it is not what it was, the rest of its numbers is dropped and rolled again. A saved formula is its text and its notation, a cell is its text and its formula, and an error is a change too, also when a function catches it (D117). A name is one thing in a roll, and a table gives another row each time it is read, so the cells are compared in their order (C24). A row that the part did not have picks a new number, and not the one of a die. When an argument of a function fails, the dice that were asked for it and took no number leave the numbers for the dice after them. When nobody can tell if a name or a table changed, because the part is of 2.6.0 or before (C22) or a function caught an error and the trace does not say what was read, the type of each die is compared, when it is known. When it is not known, a number, a formula or a row that the part did not have drops the rest, and what may be the same text of 2.6.0, or an error, leaves the part as it is: there, an old number can go to a die of another type (C22, C23). When a number in it changed, each random number still goes only to a die of the type that had it: at the first one that would not, the rest is dropped too. When the part has dice of more than one type, the types are known only when an order of the dice is proved: each number gives the face that the result shows. Without that, the rest is dropped (D87). A digit of a `d66%` is a type of its own. A die that waited for a number that was dropped is a new throw, with `reused: false`, and `rollDice` is asked for it. When one call of a function rolls more than one part, nobody can tell which part asks for a die: only the parts at the start that did not change give their numbers again, and only while the type of each one can be told. That type is always compared there. `preview` and the roll give the dice with the same function, and what `preview` calls `discarded` is in no die of the result. A face that the die does not have throws a `TypeError` before anything is rolled.
- **Why:** A person sees the dice they threw and trusts that they are the ones in the new total. A 5 of a d6 that counts as a 5 of a d20, or a die that counts twice, is a wrong result that looks right.
- **Evidence:** The first prototype counted the die of an explosion twice, in the die it came from and in its new place, and only a fuzz with this rule found it. In the final code, 80 000 formulas of the three notations, with four seeds, each one that rolls edited in the four values of `redistribute`, showed no die used twice, no die that `preview` did not foresee, and the same roll in `roll`, in `rollAsync` and with a `rollDice` that answers null. The same fuzz found, on the way, a letter of dice of symbols that kept its face when the rest of the formula made it another die (2026-12-22). In 2.5.0, a `1d(n)` or a function that throws a die of `n` faces gave the number of a d6 to a d20 when `n` changed: a 6 became a 19 with `reused: true`. The fuzz did not see it, because it never changed a name. Now it does, and 80 000 more formulas of each kind, with ten new seeds, showed no old die with a face that did not fall on its type (2026-12-31). For a sum that is one call, 38 000 lists of three notations, with three new seeds, showed the same. The first version failed there: the face of a d6 became a digit of a `d36%`, which the program throws as a d6 (2026-12-31). In 2.5.2 the same happened in one part, when a number chose between a `1d66%` and a `2d6`. Of 11,877 parts with dice of more than one type, 98.9 % pass one of the two orders (2026-12-31). A fuzz where names, notations of saved formulas, tables and the formulas of cells change, alone and in a function that catches their errors, found 6,693 mistakes in 14,302 lists in 2.6.0. The first version of the correction had none in 120,702 lists, but that fuzz had no table whose rows changed places and no argument with a die that fails. With them, it had 547 mistakes in 22,804 lists, and 2.6.0 has 8,636 in 23,737. Now there are none in 90,441 lists with four seeds (2027-01-02). The case of C23 is not in this fuzz.
- **Where:** `src/attempts.ts`, `src/evaluator/calls.ts`, `src/evaluator/tables.ts`, `src/parts/arrange.ts`, `src/parts/known.ts`, `src/parts/read.ts`, `src/parts/terms.ts`
- **Guarded by:** `tests/function-resolve.test.ts` "an edit sees that a name changed when the function caught the error that it gives (Safeguard S66)"; `tests/function-resolve.test.ts` "an edit tells apart a name that nobody knew, an empty formula, an error, and a formula of another notation (Safeguard S66, D117)"; `tests/function-resolve.test.ts` "an edit keeps the dice while the name is the same, and rolls them when it changed (Safeguard S66)"; `tests/function-resolve.test.ts` "an edit keeps the dice of a function when a number that it asked for changed, while they are of the same type (Safeguard S66)"; `tests/function-resolve.test.ts` "the dice of more than one type stay too when a number that a function asked for changed (Safeguard S66, D87)"; `tests/edit.test.ts` "a part that is twice in a list has its dice once (Safeguard S66)"; `tests/edit.test.ts` "a die never becomes a die of another type"; `tests/edit.test.ts` "when the saved formula itself changed, its dice are rolled: no face goes to another die (Safeguard S66)"; `tests/edit.test.ts` "when a saved formula is now a number, its dice go to no other die (Safeguard S66)"; `tests/edit.test.ts` "when only the notation of a saved formula changed, its dice are rolled: the same text may be another die (Safeguard S66, D117)"; `tests/edit.test.ts` "a name that is now an error, which a function caught, gives its die to no other one, and the same error keeps it (Safeguard S66)"; `tests/edit.test.ts` "when the formula of a table cell changed and its text did not, its dice are rolled (Safeguard S66, D117)"; `tests/edit.test.ts` "a table that is now an error, which a function caught, gives its die to no other one (Safeguard S66)"; `tests/edit.test.ts` "when the rows of a table that is read twice change places, no face goes to a die of another type (Safeguard S66)"; `tests/edit.test.ts` "the dice of an argument that failed take no number of the dice after them (Safeguard S66)"; `tests/edit.test.ts` "a table that was an error and has a row now: the number of a die does not pick the row (Safeguard S66)"; `tests/edit-fuzz.test.ts` "when a name or a table changed, and functions catch the errors, an old die shows a face that fell on its type (Safeguard S66, D117)"; `tests/edit-saved.test.ts` "a table of 2.6.0 gives the same, and its dice are rolled again when the cell changed, but its parts only see the text (Safeguard S66, C22)"; `tests/edit-saved.test.ts` "the same dice in another notation stay in the parts of 2.6.0, which do not say the notation, and are rolled again for a result (C22)"; `tests/edit.test.ts` "a number that changed and is the faces of a die gives no face to a die of another type (Safeguard S66)"; `tests/edit.test.ts` "a number that changed gives the number of a die to no table, and the one of a table to no die (Safeguard S66)"; `tests/edit.test.ts` "a saved die with a list of faces is not the die of the same ends when a number changes (Safeguard S66)"; `tests/edit.test.ts` "the digits of a d36% keep their places when a number changes (Safeguard S66)"; `tests/edit.test.ts` "a number that changed keeps the dice of a part with more than one type, each on its type (Safeguard S66)"; `tests/edit.test.ts` "a part with dice of more than one type is rolled again when its numbers do not say whose they are (Safeguard S66)"; `tests/edit.test.ts` "in one part too, a digit of a d36% is not a d3 or a d6 (Safeguard S66)"; `tests/edit-fuzz.test.ts` "when a number changed that says nothing about the dice, they all stay (Safeguard S66)"; `tests/edit.test.ts` "a new explosion of a number that changed takes no number of an old die"; `tests/edit.test.ts` "when a part stops being the same, the dice that waited for its numbers are thrown now, by the program too (Safeguard S66)"; `tests/edit.test.ts` "a letter of signs dice that is another die in the new formula does not keep its face (Safeguard S66)"; `tests/edit.test.ts` "a list that edit did not make is refused, with the place of the part"; `tests/edit-fuzz.test.ts` "after a change, the roll does what preview said"; `tests/edit-fuzz.test.ts` "when a number changed, an old die shows a face that fell on a die of its type (Safeguard S66)"; `tests/edit.test.ts` "in a list that is one call, a die takes no number of a die of another type (Safeguard S66)"; `tests/edit.test.ts` "a part whose numbers may be of any die is rolled again in a list that is one call, and preview says so (Safeguard S66)"; `tests/edit-fuzz.test.ts` "a list that is one call follows the same rules"
- **Changing it:** Run the fuzz of `tests/edit-fuzz.test.ts` with more formulas and new seeds (`FUZZ_COUNT`, `FUZZ_SEED`), in the four values of `redistribute`. A new kind of dice needs its own type in `src/parts/terms.ts`: two dice with the same type must have the same faces in the same order.
- **Decisions:** D61, D85, D87, D95, D117
- **Status:** active

### S67. Explosions and rerolls stop at 1000 in RPG Dice Roller

- **Kind:** parity, stability
- **Rule:** In the RPG Dice Roller notation, each `!`, `!!`, `r` and `u` acts at most 1000 times on a die (`MAX_REPEATS`), as in the library: `1d6r<=6` draws 1001 numbers.
- **Why:** It ends a roll that would explode, or be drawn again, forever, and it is what the reference does. The limits of dice (S1) and of work (S19) still stop a roll with many of these dice.
- **Evidence:** 48 000 random formulas, rolled by the library (5.5.4) and here with the same random numbers, took the same number of draws, some of them more than 1000 for one die (2026-12-22).
- **Where:** `src/rpgdiceroller/parser.ts`
- **Guarded by:** `tests/rpgdiceroller.test.ts` "an explosion, a reroll and a different value stop at 1000 for each die (Safeguard S67)"; `tests/parity-rpgdiceroller.test.ts` "every recorded roll has the same total, with the same random numbers"
- **Changing it:** A different cap changes the draws (S10) and the parity: a major version, and only if the reference changes.
- **Decisions:** D65
- **Status:** active

### S68. The engine takes only trees made by `build`, and looks at each one

- **Kind:** stability, performance
- **Rule:** A notation makes every node with `build` (`src/build.ts`), which refuses what the evaluator could not roll: a position that is not one, a face or a number of times that is not whole, an operator, a step or a choice that does not exist. When a reading ends, and before anything uses the tree, `checkReading` (`src/check.ts`) goes over it once: each node was made by the `build` of that reading, has one place only, is inside the text, and names only dice of symbols that the notation has. A mistake here is of the notation and not of the formula, so it is a `TypeError`. What a formula itself can get wrong is a `DiceError`: the depth (S6), and the functions and modifiers of the program (S69).
- **Why:** A notation can be code of another author. A node in two places is walked twice at each level above it, so a tree of 30 nodes could cost a thousand million steps with no limit seeing it; and the evaluator does not check what it is given.
- **Evidence:** The tests try each wrong use, and a tree that doubles 30 times is refused at once. The check takes the place of the count of the nodes that the limit of steps (S19) already made, so a roll walks the tree as many times as before. A first version kept every node in one `WeakSet` and made a common roll 45 % slower and a sum of 300 terms 3.4 times slower; with a `Set` for each reading, in Node 22, a common roll takes 0.4 to 1.3 µs more, 10 to 17 % (2026-12-22).
- **Where:** `src/build.ts`, `src/check.ts`, `src/readers.ts`
- **Guarded by:** `tests/notation-mistakes.test.ts` "read has to give an object with a tree (Safeguard S68)"; `tests/maths-and-dice.test.ts` "build refuses a new throw of digits and stunts (Safeguard S68)"; `tests/notes.test.ts` "the notes of a reading are messages, or the notation is wrong (Safeguard S68)"; `tests/build.test.ts` "build refuses what the engine could not roll, with a TypeError that says what it is (Safeguard S68)"; `tests/build.test.ts` "the tree of a notation is checked before it is rolled: made by build, each node once, inside the text (Safeguard S68)"; `tests/boundary.test.ts` "every file of the package imports only what its group may import"
- **Changing it:** A new node, step or kind of faces needs its check in `src/build.ts` and its children in `childrenOf` (`src/ast.ts`). A looser check lets a notation of another author break the limits.
- **Decisions:** D67
- **Status:** active

### S69. What a function or a modifier says it takes holds in every notation

- **Kind:** stability, compatibility
- **Rule:** `build.call` refuses a function that is not there (`unknownFunction`) and a wrong number of arguments (`functionArgs`). A step `custom` refuses a number or a target that is required and is not there (`conditionNumber`), and a modifier after a group when it is not for groups (`modifierGroup`). These are errors of the formula, a `DiceError`. A number or a target for a modifier that takes none is a mistake of the notation, a `TypeError`.
- **Why:** The code of a function or of a modifier trusts what it declared (`args`, `takes`, `required`, `groups`). When each notation had to check it, one that forgot gave the function an argument that was not there, and the program got an internal `TypeError`. The example for authors had this mistake.
- **Evidence:** Before it, with a notation that did not check, `floor` with no argument threw "Cannot read properties of undefined", with three it ignored two, and a modifier that needed a condition ran with none (2026-12-22).
- **Where:** `src/build.ts`
- **Guarded by:** `tests/build.test.ts` "build checks what a function and a modifier of the program say they take, as an error of the formula (Safeguard S69)"
- **Changing it:** A new field of a function or of a modifier that says what it takes needs its check here, and not in a notation.
- **Decisions:** D70
- **Status:** active

### S70. Every error of the engine and of a notation has a code

- **Kind:** compatibility
- **Rule:** An error that the engine, a notation or a function of the package gives is `message(code, values)`, with a code of its own in `MessageVars`. It is never `textMessage`, `new DiceError` or `fail` with a text written in the code. A new kind of error adds its code, its English text and its line in the [guide of the errors](guides/errors.md#the-codes) in the same change. A value is a piece of the formula, a number or an example of a formula, and never a word of English. The notations of the author in other packages follow the same rule: they use a code of the engine, or one of their own that starts with the name of the notation, as in `'pool/tooFew'`, and that the package adds to `MessageVars` with its types. The code `text` is only for a text that comes from the program.
- **Why:** A program translates an error by its code. One that is only a text shows in English to everyone, and no test of the program says so.
- **Evidence:** Three packages had nine errors like that, and a program with nine languages showed them in English (2026-12-31).
- **Where:** `src/messages.ts`, `eslint.config.mjs`
- **Guarded by:** `tests/error-codes.test.ts` "Safeguard S70: no error of the package is only a text"; `tests/error-codes.test.ts` "Safeguard S70: every code is in the guide of the errors, with its values and its text"; `tests/function-resolve.test.ts` "a message with the code of another package reaches the program as it is (D86)"; `eslint.config.mjs` "An error needs a code of its own"
- **Changing it:** Only a decision that names S70. The one text left, in `src/evaluator/host.ts`, never leaves the engine.
- **Decisions:** D82, D86
- **Status:** active

### S71. A wrong formula is read at most 8 more times to find a hint

- **Kind:** performance
- **Rule:** To say what to write in the place of a character, the notation reads the formula again with the other character. It does so at most 8 times for a formula, and it stops when the next error is not further ahead. The hint is given only when the formula is read to the end of what was wrong.
- **Why:** A text full of `×` would be read once for each one of them, and the cost would be the square of its length.
- **Evidence:** Without the limit, a text of 1 000 characters with 500 of them would be read 500 times.
- **Where:** `src/readers.ts`
- **Guarded by:** `tests/hints.test.ts` "a formula with many wrong characters is read at most 9 times (Safeguard S71)"
- **Changing it:** The test has the number. A higher one makes a wrong formula slower, and no person writes a formula like that.
- **Decisions:** D104
- **Status:** active
