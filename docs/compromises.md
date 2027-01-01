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
- **What stopped it:** the recorded roll of `old+3d2` (S11) has the highlight of the dice outside the saved formula only.
- **What we did:** only the dice that are written in the formula of the roll count. With `attack` saved as `1d20`, a natural 20 has no highlight.
- **To change it:** a formula that is only a name has no recorded roll against it, so it can change alone. For the others, a decision that names S11.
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
- **To change it:** a new file with better seeds, beside this one, changes nothing that is frozen.
- **Status:** open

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
