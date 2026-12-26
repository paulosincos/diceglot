/**
 * Measures what a roll costs: time, size of the JSON of the result and heap.
 * Run it with `node --expose-gc scripts/bench.mjs`. It is not part of the
 * tests or of the package. Run it before and after a change on the same
 * machine and compare the two outputs.
 */
import { createEngine } from '../src/index.ts';
// The notation of the tests: the heaviest formulas use functions, and no notation of the package has `repeat`.
import { plain } from '../tests/plain.ts';

const engine = createEngine({ notation: plain });
const roll = (formula, options) => engine.tryRoll(formula, options);

if (typeof globalThis.gc !== 'function') {
  console.error('Run with --expose-gc: node --expose-gc scripts/bench.mjs');
  process.exit(1);
}

const chain = (n) => Array.from({ length: n }, () => '1').join('+');
/** The heaviest formula of its shape, `repeat(k, max(repeat(k, 1+1+...)))`, that passes the limits it is given. */
const heavy = (k) => `repeat(${k}, max(repeat(${k}, ${chain(100)})))`;
const CEILINGS = { steps: 1_000_000, output: 1_000_000, results: 1000 };

/** Finds the last k that rolls, starting from 10. */
function largestPassing(limits) {
  let best = null;
  for (let k = 10; k <= 1000; k++) {
    if (!roll(heavy(k), { limits }).ok) break;
    best = k;
  }
  return best;
}

/** Did the roll work? A failure of the bench has to stop it: to measure a failure says nothing. */
function check(result, formula) {
  if (!result.ok) throw new Error(`The roll of ${formula.slice(0, 60)} failed: ${JSON.stringify(result.error)}`);
  return result;
}

const heap = () => {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
};

/** Keeps the result alive while the heap is read: a local that is not used again may be let go early. */
const held = { result: undefined };

function measure(name, formula, times, options = {}) {
  check(roll(formula, options), formula);
  let last;
  const start = performance.now();
  for (let i = 0; i < times; i++) last = check(roll(formula, options), formula);
  const ms = performance.now() - start;
  const json = JSON.stringify(last).length;
  // What one result keeps alive: the heap with it held, less the heap after it is let go.
  held.result = last;
  last = undefined;
  const kept = heap();
  held.result = undefined;
  const retainedOne = kept - heap();
  console.log(`${name.padEnd(46)} ${String(times).padStart(6)} rolls  ${(ms / times).toFixed(3).padStart(9)} ms/roll  json ${String(json).padStart(10)} B  retained ${String(retainedOne).padStart(10)} B`);
}

const defaults = largestPassing({});
const ceilings = largestPassing(CEILINGS);
console.log(`Largest k that passes the default limits: ${defaults}; the ceilings: ${ceilings}`);

measure('4d6kh3', '4d6kh3', 10_000);
measure('repeat(6, 4d6kh3)', 'repeat(6, 4d6kh3)', 10_000);
measure('100d6!', '100d6!', 10_000);
measure('chain of 1000 characters, no dice', chain(500).slice(0, 999), 10_000);
measure(`heaviest at the defaults (k = ${defaults})`, heavy(defaults), 10);
measure(`heaviest at the ceilings (k = ${ceilings})`, heavy(ceilings), 10, { limits: CEILINGS });
for (const detail of process.argv.includes('--detail') ? ['full', 'dice', 'none'] : [undefined]) {
  measure(`10000d6${detail ? `, detail ${detail}` : ''}`, '10000d6', 100, detail ? { detail } : {});
}
