// What the Worker answers to each request. It gets the package from outside, so Node can test it without `dist/`.
import type { createEngine, DiceError } from 'diceglot';
import { toRollOptions } from './config.ts';
import type { Sources, Tools, WithNotations } from './config.ts';
import type { Request, Response } from './protocol.ts';

/** The parts of the package that the Worker uses. */
export interface Package extends Tools, WithNotations {
  createEngine: typeof createEngine;
  DiceError: typeof DiceError;
  random: Sources;
}

/** Makes the function that answers. */
export function answerWith(tools: Package): (request: Request) => Response {
  const readers = { ...tools, ...tools.random };

  const run = (request: Request): Response => {
    const { state } = request;
    // An engine of its own for each request: it never takes a global config, and it has the notations, the limits and the defaults of the roll.
    const engine = tools.createEngine(toRollOptions(state, 'source' in request ? request.source : 0, readers));
    if (request.kind === 'roll') {
      const result = engine.tryRoll(state.formula);
      return result.ok ? { kind: 'outcome', outcome: result } : { kind: 'failure', failure: result };
    }
    if (request.kind === 'edit') return { kind: 'parts', parts: engine.edit(request.outcome) };
    // With no notation in the call, the one of the parts is the one that read the first roll, and not the choice of the screen.
    const { parts, redistribute } = request;
    if (request.kind === 'preview') return { kind: 'preview', preview: engine.preview(parts, { redistribute }) };
    return { kind: 'outcome', outcome: engine.roll(parts, { redistribute }) };
  };

  return (request) => {
    try {
      return run(request);
    } catch (error) {
      if (error instanceof tools.DiceError) return { kind: 'mistake', error: error.detail };
      // `tryRoll` gives a failure for a formula that cannot be read or rolled. What it throws is something
      // else, such as the `RangeError` of a seed or of a limit, or a result that cannot be edited.
      const known = error instanceof Error ? error : new Error(String(error));
      return { kind: 'error', name: known.name, message: known.message };
    }
  };
}
