# Compromises

A compromise is a decision where the best answer that we knew was not the one that we took, because something else limited it: a frozen file, parity with another program, a [safeguard](safeguards.md), or the promise that a formula that works goes on working. Each one is written here, so it can be looked at again when the limit is no longer there, and so nobody takes it for a mistake.

Rules:

1. When a limit changes a decision, or stops one, the same pull request adds an entry here. A decision that only follows a safeguard, with nothing lost, is not one.
2. An entry says what we wanted, what stopped it, what we did, and what would have to change. It names the safeguards (`S<n>`) and the [decisions](decisions.md) (`D<n>`) that matter.
3. Ids are `C<n>` and are never reused. A compromise that ends keeps its entry, with the status `settled in D<n>`.

A limit of a notation that is in another package is in the documentation of that package. `tests/compromises.test.ts` checks the form of this file, and that each id it names exists.

### C1. The average of a count of successes, in Dice Roller

- **We wanted:** `noAverage`, as in the other notations, or the real average of the count.
- **What stopped it:** the recorded rolls of parity do not change (S11), and 144 of them are averages of formulas with a target.
- **What we did:** nothing in the engine. The average ignores the target and is the one of the sum: `10d10>=8` gives 55, which no roll of it can give.
- **To change it:** decide if an average has to be the one of Dice Roller. If not, a decision that names S11, and a major version.
- **Status:** open

### C2. The highlight of a saved formula, in Dice Roller

- **We wanted:** a natural 20 inside a saved formula gives the highlight `max`, as in the other notations.
- **What stopped it:** two recorded rolls (S11). `old+3d2` has the highlight of the dice outside the saved formula only, and `moeda`, a formula that is only a name, has none when its `1d2` gives 2.
- **What we did:** only the dice that are written in the formula of the roll count. With `attack` saved as `1d20`, a natural 20 has no highlight. The page of the notation says so.
- **To change it:** a decision that names S11, and a major version.
- **Status:** open

### C3. The average with keep, drop and explosions

- **We wanted:** the exact average of the roll: 13.825 for `2d20kh1`.
- **What stopped it:** each die is worth its middle in every result with `average` so far, and programs may depend on the number. The exact one also needs the chance of every result, which the engine does not work out.
- **What we did:** nothing in the engine: `2d20kh1` gives 10.5.
- **To change it:** a new function for the exact average, beside this one, is a minor version.
- **Status:** open

### C4. A step of a term costs half a step of work for each die

- **We wanted:** one step of work for each die, which is simpler to explain.
- **What stopped it:** `{100000d6}kh50000`, which a test needs with the limits raised, would not fit in 200 000 steps (S19).
- **What we did:** half a step for each die, rounded up (D88). A group pays once for its dice and for its first choice.
- **To change it:** a higher default of `limits.steps`, measured as S19 asks.
- **Status:** open

### C5. The dice of an average are steps, and not dice

- **We wanted:** the same count of dice for a roll and for its average.
- **What stopped it:** in Dice Roller and RPG Dice Roller, `9999d6+9999d6` has an average today, and it would fail with `tooManyDice` (S1).
- **What we did:** in those two notations, the dice of an average count only as steps of work (D88).
- **To change it:** a major version.
- **Status:** open

### C6. A result with the limit of dice raised can be very large

- **We wanted:** the ceiling of 10 MB of a result (S31) for every configuration.
- **What stopped it:** `dice` can go up to 100 000 (S17), a die takes about 320 characters of JSON, and a lower ceiling is a major version.
- **What we did:** the 10 MB are for the default limit of dice (D89). With `dice` at its ceiling, a result goes to 30 MB, and to 43 MB in groups. The guide of the configuration says so.
- **To change it:** a limit of its own for the size of a result, or a lower ceiling of `dice` in a major version.
- **Status:** open

### C7. The first die of the recorded rolls is always low

- **We wanted:** recorded rolls whose first number goes over the whole range.
- **What stopped it:** the files of parity are frozen (S11), and the seeds in them give first numbers that are close to each other: in 1 298 of the rolls, the first d6 is always a 2.
- **What we did:** the files stay as they are, so a mistake that shows only with a high first die would pass these tests.
- **To change it:** a new file with better seeds, beside this one, changes nothing that is frozen. D109 did it: `recorded-more.json`.
- **Status:** settled in D109

### C8. The error of another copy of diceglot, inside a function

- **We wanted:** a `TypeError` that says that there are two copies, wherever the error comes from.
- **What stopped it:** any other exception of a function is the failure `functionFailed`, as the guide of extensions says, and programs may depend on it.
- **What we did:** only a notation with another copy gives the `TypeError`. In a function, the text of the error arrives, and its code is lost.
- **To change it:** a major version.
- **Status:** open

### C9. Only two fields of a die are checked after a function

- **We wanted:** a function that cannot change the dice it receives, as a modifier cannot (S59).
- **What stopped it:** a copy of each die would cost memory and time in rolls with thousands of dice.
- **What we did:** the `value` and the `kept` of each die are compared after the function (D90). A change in `natural`, `min` or `max` still goes through, and can change the highlight.
- **To change it:** measure what a copy of each die costs, in the heavy formulas of `scripts/bench.mjs`.
- **Status:** open

### C10. A space joins two numbers, in Dice Roller

- **We wanted:** an error for `1d20 5`, where a person forgot the `+`.
- **What stopped it:** Dice Roller takes every space out before it reads, and this notation reads what it reads (S41). A formula that works today would stop.
- **What we did:** it is still one die of 205 faces, and its page says so. The errors of the other notations do not suggest Dice Roller for a formula like this.
- **To change it:** a decision that names S41, and a major version.
- **Status:** open

### C11. The notes of a reading have a type of their own

- **We wanted:** `notes` as one more field of `Reading`, beside `tree` and `end`.
- **What stopped it:** `diceglot-roll20` 2.1.0 says that it gives a `Required<Reading>`, so a new field there is an error of types in a package that is already out.
- **What we did:** `NotedReading` is a `Reading` with `notes`, and `Notation.read` gives one. At run time it is the same object (D96).
- **To change it:** a major version, with no package that says `Required<Reading>`.
- **Status:** open

### C12. The count of the dice in an average, in Dice Roller

- **We wanted:** 3 dice for the average of `(1d4)d6`, where 2.5 is rounded as in the other notations.
- **What stopped it:** Dice Roller cuts the fraction of a count, and the notation reads what it reads (S41).
- **What we did:** it has 2 dice, and the pages of the notations say so.
- **To change it:** decide it together with C1, which is about the same average.
- **Status:** open

### C13. The remainder of a huge number, in RPG Dice Roller

- **We wanted:** the exact remainder: 1 for `1000000000*1000000000%7`.
- **What stopped it:** the library 5.5.4 gives 0, and the notation gives what it gives (S41).
- **What we did:** the same calculation as the library. Only a remainder that the rounding leaves past 0, as in `1.7%0.1`, is now 0, as there. The page of the notation says it.
- **To change it:** decide that this is a defect that the notation does not copy. The recorded rolls pass with the exact one.
- **Status:** open

### C14. A calculation that is valid only with the dice that stay

- **We wanted:** 2 for `{sqrt(10-4d6)}kh1` with the dice 6, 4, 2 and 2, as the library gives.
- **What stopped it:** the group looks at its expression with all the dice first, and each node of the trace has its value. A value that is not a number would go through the calculations, the functions and the trace, which are made to never have one (S59).
- **What we did:** it is the error `notFinite`, and the page of the notation says how to write it.
- **To change it:** a trace where a node can have no value, which is a major version.
- **Status:** open

### C15. `readNumber` gives 0 when there is no number

- **We wanted:** null, as `readInteger` gives, so the author of a notation does not read `2d6+` as `2d6+0`.
- **What stopped it:** `TextReader` is in the public API, and a number that may be null is an error of types in every notation that uses it.
- **What we did:** its comment says it, and to look first with `isDigit(reader.peek())`.
- **To change it:** a major version.
- **Status:** open

### C16. Dice Roller blames the parentheses for what is wrong inside them

- **We wanted:** `(5 ? 2)` to say that the `?` does not fit, as the other notations do, and `()` to say it of the `)`.
- **What stopped it:** five of the recorded formulas have the codes `missingClose` and `unmatchedClose` for it, and one has the text (S11).
- **What we did:** nothing changes in Dice Roller. RPG Dice Roller and Basic say which character it is. The hints of D104 do not reach what is inside parentheses in Dice Roller either.
- **To change it:** a decision that lets the recordings differ in the code of an error, and not in what a formula rolls.
- **Status:** open

### C17. A comma in the place of the point of a number has no hint

- **We wanted:** `1,5` to say to write a point, as `2d6×2` says to write `*` (D104). Many countries write the comma.
- **What stopped it:** the recorded cases of a notation in another package have `1,5+2` with the code `unexpected`, and they do not change.
- **What we did:** the comma is not in the list of the hints, in any notation.
- **To change it:** a decision in that package that lets this one case have another code. Then the comma is one more entry in the list.
- **Status:** open

### C18. The code `unknownCondition` is never given

- **We wanted:** a list of codes where each one is of an error that exists.
- **What stopped it:** to take a code out is a major version (`docs/versioning.md`), because a program may translate it.
- **What we did:** `unknownCondition` stays in the list and in [the guide of the errors](guides/errors.md). No notation of the package, and none of the five in packages of their own, gives it.
- **To change it:** take it out in the next major version.
- **Status:** open

### C19. Dice in a comment have a note, and are not refused

- **We wanted:** `1d8 slashing + 2d6 fire` to be an error, in a notation that takes any text after the formula. The `2d6` is not rolled, so the total is wrong.
- **What stopped it:** such a formula rolls today, and a comment may have dice in it on purpose, as in "damage, and then 2d6". To refuse it is a major version.
- **What we did:** the roll goes on, and `notesOfComment` gives a note in `outcome.notes` (D96). A program has to show it.
- **To change it:** refuse it in the next major version, if the note is not enough.
- **Status:** open

### C20. A notation with functions of its own does not take the ones of the program

- **We wanted:** the functions of the program to work in every notation that reads functions.
- **What stopped it:** a notation that is already out would begin to take functions that it does not know.
- **What we did:** the notation asks for them with `takesFunctions` (D102). Without it, the functions of the program are not there, as before.
- **To change it:** make it the default in the next major version.
- **Status:** open

### C21. `explode` and `reroll` look at all the dice, and `keep` and `drop` only at the kept ones

- **We wanted:** one default for `among` in the four steps, `'kept'`.
- **What stopped it:** the same seed gives the same dice in a major version (S10), and the other default would throw other dice in a notation that does not say which one it wants.
- **What we did:** `explode` and `reroll` have `'all'` when `among` is left out (D84).
- **To change it:** make it `'kept'` in the next major version.
- **Status:** open

### C22. The parts of 2.6.0 do not say the notation of a saved formula, nor the formula of a cell

- **We wanted:** an edit that always sees when only the notation of a saved formula, or the formula of a cell, changed, as now (D117).
- **What stopped it:** a program may have parts of 2.6.0 saved as JSON, and they have only the text. To roll their dice again when nothing changed would break what works, and to refuse them would too.
- **What we did:** the same text is taken as the same formula, and the type of each die is compared when it can be told (S66). What is left, as in 2.6.0, is a part with a table, a part with dice of more than one type whose numbers do not say whose they are, and dice of symbols. A result of 2.6.0 has all of it in its `trace`, so it has no limit.
- **To change it:** in the next major version, roll the dice of such a part again when their types cannot be proved. To refuse the part would stop the ones that the engine can check too.
- **Status:** open

### C23. An edit does not know what was read in an argument that failed

- **We wanted:** dice that are rolled again always, and only, when a name or a table that a function asked for changed, also when the function caught an error (S66).
- **What stopped it:** the `trace` has only the arguments that gave a result. When one fails, the part does not say which names were read in it, so an error there may be the same as before or a new one. To drop the numbers in both cases would roll again parts where nothing changed, which is what a part never does.
- **What we did:** when the types of the dice are known, they are compared, so no face goes to a die of another type. When they are not, as with a table in the part, an error leaves the part as it is, and a number, a formula or a row drops the rest. So an old number can go to a die of another type: in `(own(inverse(x))+[[T]])*1`, where `inverse` gives 8 for an error and fails for a number, a 12 of a d12 becomes an 8 of a d8 when nobody knows `x` any more. And a saved formula that cannot be read, in a part with a table, is rolled again when nothing changed.
- **To change it:** keep in the `trace` what was read in an argument that failed.
- **Status:** open

### C24. A function that reads one table in two arguments out of order is rolled again

- **We wanted:** a part that did not change to keep all its dice, whatever its functions do.
- **What stopped it:** the rows of a table have to be compared in the order they were picked (S66), and the `trace` has them in the order of the arguments in the formula. They are the same in every formula and every function of this package. They are not when a function of a program rolls its last argument first, or one argument after the other more than once, and the same table is in two of them.
- **What we did:** the order of the `trace` counts, so the dice of such a part are rolled again from the first cell that is another one, and `reused` says so. No face goes to another die. Before, the order did not count, and two rows that changed places gave a face of a d6 to a d8.
- **To change it:** say in the `trace` of a table which random number picked its row.
- **Status:** open

### C25. An `{ error }` that is not a text is taken in a name of the formula

- **We wanted:** the `TypeError` of S15 for `{ error: 5 }`, which says what `resolve` has to return.
- **What stopped it:** it works today: the formula fails with `savedFormula`. To refuse a shape that works is a major version (S15).
- **What we did:** only `ctx.resolve`, which is new, refuses it (D85).
- **To change it:** refuse it everywhere in the next major version.
- **Status:** open
