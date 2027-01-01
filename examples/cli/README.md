# diceglot command line example

A small program that rolls a formula with the built package. It is written the way a user of the package would write it: `diceglot` is imported by name, and the code never reads `src/`.

It needs the built package, so run this once (and again after you change `src/`):

```sh
npm run build
```

Node 22.18 or newer runs the TypeScript file directly. Use single quotes around the formula: in an interactive bash, `"4d6!!"` expands `!!`. In `cmd.exe`, use double ones: there, the single quotes are part of the formula.

```sh
node examples/cli/main.ts '4d6kh3' --seed 42
# 4d6kh3 = [1, 3, 5, 1d] = 9

node examples/cli/main.ts '1d20+5' --times 3 --notation rpgdiceroller

# A formula that starts with "-" needs "--" before it, and the options go before it.
node examples/cli/main.ts --trace -- '-1d4+2'
```

Options (`--help` lists them):

| Option | What it does |
| --- | --- |
| `--notation <name>` | `auto`, `obsidiandiceroller` (the Obsidian plugin, the default), `rpgdiceroller` (the JavaScript library) or `basic` (the usual arithmetic with dice, only). |
| `--seed <seed>` | A whole number or a text. The same seed gives the same roll. One that starts with `-` needs `=`, as in `--seed=-5`. Without it, each run is different. |
| `--algorithm <name>` | `xoshiro128**` (the default), `sfc32` or `mulberry32`. |
| `--average` | Give the average of the formula, without rolling. |
| `--times <n>` | Roll `n` times, from 1 to 1000, with the same source. |
| `--trace` | Show how each part of the formula was worked out, one node per line. |
| `--json` | Print the whole result as JSON (an array with `--times`). |

Exit codes: 0 when it rolled, 1 when the formula is wrong (the message goes to stderr, and a second line suggests another notation when that one reads it), 2 for a mistake in the command (no formula, an unknown option, a bad `--times`) or when `dist/` is missing.
