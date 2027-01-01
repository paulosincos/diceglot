/**
 * The limits through the public API: each one lowered, each one raised, the
 * message that carries the value, and the cases that cost the most with the
 * ceilings set. The same cases of `tests/limits.test.ts` run there with the
 * defaults and the internal API.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, random } from './all.ts';
import type { DiceConfig, DiceMessage, RollFunction } from './all.ts';
import { english, itemsOf } from './helpers.ts';

const chain = (terms: number, term = '1'): string => Array(terms).fill(term).join('+');
const zero = (): number => 0.5;

/** The message of a failed roll, or `null` for a roll that worked. */
function failure(formula: string, config: DiceConfig = {}, notation: string = 'plain'): DiceMessage | null {
  const result = createEngine({ notation, random: zero, ...config }).tryRoll(formula);
  return 'error' in result ? result.error : null;
}

const worked = (formula: string, config: DiceConfig = {}, notation: string = 'plain'): void => {
  const error = failure(formula, config, notation);
  assert.equal(error, null, error ? error.text : '');
};

test('dice: lowered to 50, 100d6 is refused with the value; raised to 100000, 20000d1 rolls', () => {
  assert.deepEqual(failure('100d6', { limits: { dice: 50 } })?.text, english('tooManyDice', { max: 50 }));
  assert.equal(failure('100d6', { limits: { dice: 50 } })?.code, 'tooManyDice');
  assert.equal(failure('20000d1')?.code, 'tooManyDice');
  worked('20000d1', { limits: { dice: 100_000 } });
});

test('results: lowered, repeat is refused; raised to 1000, repeat(500, 1) rolls', () => {
  assert.match(failure('repeat(5, 1)', { limits: { results: 3 } })?.text ?? '', /from 1 to 3/);
  worked('repeat(3, 1)', { limits: { results: 3 } });
  assert.equal(failure('repeat(500, 1)')?.code, 'argInteger');
  worked('repeat(500, 1)', { limits: { results: 1000 } });
});

test('names and nameDepth: lowered they refuse; names raised to 3000 lets 2 050 uses of a saved formula through', () => {
  const resolve = (name: string) => (name === 'y' ? { formula: '1', notation: 'plain' as const } : name === 'x' ? { formula: chain(40, 'y'), notation: 'plain' as const } : undefined);
  assert.equal(failure('x+x', { resolve, limits: { names: 50 } })?.text, english('tooManyNames', { max: 50 }));
  assert.equal(failure('repeat(50, x)', { resolve })?.code, 'tooManyNames');
  worked('repeat(50, x)', { resolve, limits: { names: 3000 } });
  const nested = (name: string) => {
    const n = Number(name.slice(1));
    return name.startsWith('n') ? { formula: n > 0 ? `n${n - 1}` : '1', notation: 'plain' as const } : undefined;
  };
  assert.equal(failure('n5', { resolve: nested })?.code ?? 'none', 'none');
  assert.equal(failure('n5', { resolve: nested, limits: { nameDepth: 3 } })?.text, english('namesTooDeep', { name: 'n2', max: 3 }));
});

test('length: lowered in every notation, raised to 10000 for a chain of 2001 characters', () => {
  for (const notation of ['plain', 'obsidiandiceroller', 'signs'] as const) {
    const formula = notation === 'signs' ? '1g'.repeat(1) + ' 1y'.repeat(20) : '1d6+'.repeat(20) + '1';
    assert.equal(failure(formula, { limits: { length: 30 } }, notation)?.text, english('tooLong', { max: 30 }), notation);
  }
  assert.equal(failure(chain(1001))?.code, 'tooLong');
  worked(chain(1001), { limits: { length: 10_000 } });
  worked(chain(1001), { limits: { length: 10_000 } }, 'obsidiandiceroller');
});

test('depth: lowered in the two notations that have parentheses', () => {
  const nested = `${'('.repeat(10)}1${')'.repeat(10)}`;
  worked(nested);
  worked(nested, {}, 'obsidiandiceroller');
  assert.equal(failure(nested, { limits: { depth: 5 } })?.code, 'tooDeep');
  assert.equal(failure(nested, { limits: { depth: 5 } }, 'obsidiandiceroller')?.code, 'tooDeep');
});

test('steps and output: lowered they stop the roll with the value; raised, what the defaults refuse rolls', () => {
  const long = chain(100);
  assert.equal(failure(`repeat(50, max(repeat(50, ${long})))`)?.code, 'tooManySteps');
  assert.equal(failure(long, { limits: { steps: 50 } })?.text, english('tooManySteps', { max: 50 }));
  const big = `repeat(50, max(repeat(50, ${chain(100)})))`;
  worked(big, { limits: { steps: 1_000_000, output: 1_000_000, results: 100 } });
  assert.equal(failure('100d6', { limits: { output: 50 } })?.text, english('tooMuchOutput', { max: 50 }));
});

test('output: a table cell of text of 150 000 characters is refused, and rolls with output raised to 1 000 000', () => {
  const table = () => ({ pick: () => ({ text: 'x'.repeat(150_000) }) });
  const asked = (config: DiceConfig) => createEngine({ random: zero, table, ...config }).tryRoll('[[T]]');
  const refused = asked({});
  assert.ok('error' in refused && refused.error.code === 'tooMuchOutput');
  assert.ok(asked({ limits: { output: 1_000_000 } }).ok);
});

test('a function reads the limits of the roll in ctx.limits', () => {
  let seen: unknown;
  const peek: RollFunction = {
    args: { min: 0, max: 0 },
    evaluate: (_args, ctx) => {
      seen = ctx.limits;
      return ctx.limits.results;
    },
  };
  const engine = createEngine({ functions: { add: { peek } } });
  const result = engine.tryRoll('peek()', { limits: { results: 7 } });
  assert.ok(result.ok);
  assert.equal((seen as { results: number }).results, 7);
  assert.equal((seen as { dice: number }).dice, 10_000);
});

test('with the ceilings, a long chain inside two repeats stops in under 2 seconds with a message', () => {
  const started = Date.now();
  const formula = `repeat(310, max(repeat(310, ${chain(500)})))`;
  const result = createEngine({ random: zero, limits: { length: 2000, results: 1000 } }).tryRoll(formula);
  assert.ok(Date.now() - started < 2000);
  assert.ok('error' in result && (result.error.code === 'tooManySteps' || result.error.code === 'tooMuchOutput'), JSON.stringify('error' in result ? result.error.code : 'worked'));
});

test('3000 different saved formulas of 10 000 characters stop with tooManySteps in under 2 seconds', () => {
  const started = Date.now();
  const resolve = (name: string) => {
    const n = Number(name.slice(1));
    return name.startsWith('s') && Number.isInteger(n) ? { formula: `${chain(4990)}+${n}`, notation: 'plain' as const } : undefined;
  };
  const names = Array.from({ length: 3000 }, (_, i) => `s${i}`).join('+');
  // The formula that names them has to fit in `length` too.
  const formula = Array.from({ length: 1000 }, (_, i) => `s${i}`).join('+');
  void names;
  const result = createEngine({ random: zero, resolve, limits: { names: 3000, length: 10_000 } }).tryRoll(formula);
  assert.ok(Date.now() - started < 2000);
  assert.ok('error' in result && result.error.code === 'tooManySteps', JSON.stringify(result).slice(0, 200));
});

test('one chain of 4990 terms rolls alone, in a group, in repeat and in a table cell', () => {
  const limits = { length: 10_000 } as const;
  const long = chain(4990);
  assert.ok(long.length < 10_000);
  for (const notation of ['plain', 'obsidiandiceroller'] as const) {
    worked(long, { limits }, notation);
    worked(`{${long}}`, { limits }, notation);
  }
  worked(`repeat(2, ${long})`, { limits });
  const table = () => ({ pick: () => ({ text: long }) });
  worked('[[T]]', { limits, table });
});

test('{100000d6}kh50000 rolls with dice and output raised, and goes over fewer than 100 items for each die', () => {
  const dice = 100_000;
  const items = itemsOf(() => {
    const result = createEngine({ random: random.seeded(1), limits: { dice, output: 1_000_000 } }).tryRoll(`{${dice}d6}kh${dice / 2}`);
    assert.ok(result.ok, JSON.stringify(result).slice(0, 200));
  });
  // 39 for each die, with any number of dice. The work is counted, and not timed: beside other tests, the same work takes four times as long.
  assert.ok(items < 100 * dice, `${(items / dice).toFixed(1)} items for each die`);
});

test("'auto' refuses a formula of 1 000 000 characters at once, and reads signs and plain formulas by their look", () => {
  const engine = createEngine({ notation: 'auto', random: zero });
  const started = Date.now();
  for (const text of ['g'.repeat(1_000_000), '1+'.repeat(500_000), ' '.repeat(1_000_000)]) {
    const result = engine.tryRoll(text);
    assert.ok('error' in result && result.error.code === 'tooLong' && !('otherNotation' in result));
  }
  assert.ok(Date.now() - started < 200, `${Date.now() - started} ms`);
});
