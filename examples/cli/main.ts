// A small command line that rolls a formula with the built package. It is the
// first program written on the public API, the way a user would write it:
// `diceglot` is imported by name, never from `src/`.
//
// Safeguard S55 (docs/safeguards.md): the example runs on the compiled package
// (`dist/`), and `paths` to `../src` is only for the type check.
// Safeguard S40 (docs/safeguards.md): `--times` is a whole number from 1 to 1000.
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import type { DiceEngine, Outcome, SeededAlgorithm, TraceNode } from 'diceglot';

const HELP = `Usage: node examples/cli/main.ts [--] <formula...> [options]

Rolls a formula with the built package (run \`npm run build\` first).

Options:
  --notation <name>   auto, obsidiandiceroller, rpgdiceroller or basic
                      (default: obsidiandiceroller)
  --seed <seed>       a whole number or a text; the same seed gives the same roll
  --algorithm <name>  xoshiro128**, sfc32 or mulberry32 (default: xoshiro128**)
  --average           give the average of the formula, without rolling
  --times <n>         roll n times, from 1 to 1000 (default: 1)
  --trace             show how each part of the formula was worked out
  --json              print the whole result as JSON
  --help              show this text

Use single quotes around a formula: in an interactive bash, "4d6!!" expands "!!".
In cmd.exe, use double quotes: there, the single ones are part of the formula.
A formula that starts with "-" needs "--" before it, and a seed needs "=", as
in --seed=-5:

  node examples/cli/main.ts '4d6kh3' --seed 42
  node examples/cli/main.ts '1d20+5' --times 3
  node examples/cli/main.ts --trace -- '-1d4+2'
`;

const NOTATIONS = ['auto', 'obsidiandiceroller', 'rpgdiceroller', 'basic'];
const ALGORITHMS = ['xoshiro128**', 'sfc32', 'mulberry32'];

// Who reads the output may stop early, as `head` does. That is the end of the program, and not an error of it.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(0);
});

/** Writes a piece of the output, and waits when the one who reads it is slower. */
async function write(text: string): Promise<void> {
  if (!process.stdout.write(text)) await once(process.stdout, 'drain');
}

/** A usage mistake: one line on stderr and the exit code 2. */
function usage(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      notation: { type: 'string' },
      seed: { type: 'string' },
      algorithm: { type: 'string' },
      average: { type: 'boolean' },
      times: { type: 'string' },
      trace: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
} catch (error) {
  const said = (error as Error).message.split('\n')[0];
  // `--seed -5`: Node cannot tell the value from one more option.
  const option = /^Option '(--[a-z]+)[^']*' argument is ambiguous/.exec(said)?.[1];
  usage(option ? `a value that starts with "-" needs "=", as in ${option}=-5; see --help` : `${said}; see --help`);
}
const { values, positionals } = parsed;

if (values.help) {
  process.stdout.write(HELP);
  process.exit(0);
}

const formula = positionals.join(' ');
if (formula.trim() === '') usage('missing formula; see --help');
if (values.notation !== undefined && !NOTATIONS.includes(values.notation)) usage(`unknown notation "${values.notation}"; see --help`);
if (values.algorithm !== undefined && !ALGORITHMS.includes(values.algorithm)) usage(`unknown algorithm "${values.algorithm}"; see --help`);
let times = 1;
if (values.times !== undefined) {
  // Safeguard S40: the count is checked here, before anything is rolled.
  times = /^\d+$/.test(values.times) ? Number(values.times) : NaN;
  if (!(times >= 1 && times <= 1000)) usage('--times must be a whole number from 1 to 1000; see --help');
}

let dice: typeof import('diceglot');
try {
  dice = await import('diceglot');
} catch (error) {
  if ((error as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw error;
  process.stderr.write('Run `npm run build` first: the example uses the built package.\n');
  process.exit(2);
}

// A seed of digits is a number, and anything else is a text, as a number that is
// too large to be exact. With no seed, one is drawn from the system, so each run differs.
const isNumber = values.seed !== undefined && /^-?\d+$/.test(values.seed) && Number.isSafeInteger(Number(values.seed));
const seed = values.seed === undefined ? Math.floor(dice.random.crypto().next() * 2 ** 32) : isNumber ? Number(values.seed) : values.seed;
let source;
try {
  source = dice.random.seeded(seed, (values.algorithm as SeededAlgorithm | undefined) ?? 'xoshiro128**');
} catch (error) {
  usage(`${(error as Error).message}; see --help`);
}

// Every notation of the package, so an error can suggest another one; `--notation` chooses the one that reads.
const { basic, obsidiandiceroller, rpgdiceroller } = dice;
const engine: DiceEngine = dice.createEngine({ notation: [obsidiandiceroller, rpgdiceroller, basic] }).with({
  notation: values.notation ?? 'obsidiandiceroller',
  random: source,
  average: values.average === true,
});

/** The children of a node, in the order of the formula. */
function children(node: TraceNode): TraceNode[] {
  const list: TraceNode[] = [];
  switch (node.kind) {
    case 'paren':
    case 'unary':
    case 'inline':
      list.push(node.expr);
      break;
    case 'binary':
      list.push(node.left, node.right);
      break;
    case 'dice':
      if (node.count) list.push(node.count);
      if (node.faces) list.push(node.faces);
      list.push(...node.targets);
      break;
    case 'group':
      list.push(...node.args, ...node.targets);
      break;
    case 'call':
      for (const arg of node.args) list.push(...arg.evaluations);
      break;
    default:
      break;
  }
  return list;
}

function valueText(node: TraceNode): string {
  if (node.kind === 'omitted') return '';
  const value = node.value;
  if (value.kind === 'number') return dice.formatNumber(value.value);
  if (value.kind === 'text') return value.text;
  if (value.kind === 'tally') return value.items.map((item) => `${item.count} ${item.symbol}`).join(', ');
  return `${value.items.length} results`;
}

/** The tree, one node per line, indented by depth: `kind  text -> value`. */
function traceLines(outcome: Outcome): string[] {
  const lines: string[] = [];
  // Saved formulas and table cells have their own text, kept in `outcome.texts`.
  const walk = (start: TraceNode, text: string, depth: number): void => {
    const stack: { node: TraceNode; text: string; depth: number }[] = [{ node: start, text, depth }];
    while (stack.length > 0) {
      const { node, text: where, depth: level } = stack.pop()!;
      const pad = '  '.repeat(level);
      if (node.kind === 'omitted') {
        lines.push(`${pad}omitted  ${node.count} more steps not shown`);
        continue;
      }
      lines.push(`${pad}${node.kind}  ${dice.nodeText(node, where)} → ${valueText(node)}`);
      const next = children(node).map((child) => ({ node: child, text: where, depth: level + 1 }));
      if ((node.kind === 'name' || node.kind === 'table') && node.formula) {
        next.push({ node: node.formula.root, text: outcome.texts[node.formula.text], depth: level + 1 });
      }
      // The stack gives the last one first, so push them in reverse.
      for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]);
    }
  };
  if (outcome.trace) walk(outcome.trace, outcome.formula, 0);
  return lines;
}

/** The lines of one roll, without `--json`. */
function show(outcome: Outcome, withTrace: boolean): string {
  const lines = [outcome.text];
  for (const note of outcome.notes) lines.push(`note: ${note.text}`);
  if (withTrace) lines.push(...traceLines(outcome));
  return lines.join('\n');
}

// Many rolls with nothing to show but the text do not need the detail.
const detail = times > 1 && !values.trace && !values.json ? 'none' : 'full';
const outcomes: Outcome[] = [];
for (let i = 0; i < times; i++) {
  try {
    outcomes.push(engine.roll(formula, { detail }));
  } catch (error) {
    if (!(error instanceof dice.DiceError)) throw error;
    process.stderr.write(`${error.detail.text}\n`);
    if (error.otherNotation) process.stderr.write(`Try --notation ${error.otherNotation}\n`);
    process.exit(1);
  }
}

if (values.json && times === 1) {
  await write(`${JSON.stringify(outcomes[0], null, 2)}\n`);
} else if (values.json) {
  // One result at a time: all of them in one text can be longer than a text may be.
  for (const [i, outcome] of outcomes.entries()) {
    const text = JSON.stringify(outcome, null, 2).replace(/^/gm, '  ');
    await write(`${i === 0 ? '[' : ','}\n${text}`);
  }
  await write('\n]\n');
} else {
  const blocks = outcomes.map((outcome) => show(outcome, values.trace === true));
  await write(`${blocks.join(values.trace ? '\n\n' : '\n')}\n`);
}
