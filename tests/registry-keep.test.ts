/**
 * The registry of an `add` object is kept for the next call that passes the same object (Safeguard S27, docs/safeguards.md),
 * and it is built again when what goes with the object changes.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCounts } from '../src/config/resolve.ts';
import { createEngine } from './all.ts';
import type { RollFunction } from './all.ts';

test('the registry of an add object is built again when builtIns or remove change', () => {
  const engine = createEngine();
  const add: Record<string, RollFunction> = { twice: { args: { min: 1, max: 1 }, map: (value: number) => value * 2 } };
  buildCounts.functions = 0;
  engine.tryRoll('twice(2)', { functions: { add } });
  engine.tryRoll('twice(2)', { functions: { add } });
  assert.equal(buildCounts.functions, 1);
  engine.tryRoll('twice(2)', { functions: { add, builtIns: true } });
  assert.equal(buildCounts.functions, 2, 'builtIns changed');
  engine.tryRoll('twice(2)', { functions: { add, builtIns: true } });
  assert.equal(buildCounts.functions, 2, 'the same again: kept');
  engine.tryRoll('twice(2)', { functions: { add, builtIns: true, remove: ['floor'] } });
  assert.equal(buildCounts.functions, 3, 'remove changed');
  // With neither `add` nor `remove` there is no object to keep the registry by: it is built for each call.
  engine.tryRoll('floor(2.5)', { functions: { builtIns: true } });
  engine.tryRoll('floor(2.5)', { functions: { builtIns: true } });
  assert.equal(buildCounts.functions, 5);
});
