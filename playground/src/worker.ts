// The Worker: it gets a request, does it with the built package, and answers with the result (see answer.ts).
import { basic, createEngine, DiceError, isName, obsidiandiceroller, random, rpgdiceroller } from 'diceglot';
import { fvtt } from 'diceglot-fvtt';
import { isNarrative, narrative } from 'diceglot-narrative';
import { roll20 } from 'diceglot-roll20';
import { answerWith } from './answer.ts';
import type { Request } from './protocol.ts';

const answer = answerWith({ createEngine, DiceError, isName, isNarrative, notations: { roll20, obsidiandiceroller, rpgdiceroller, basic, fvtt, narrative }, random });

self.addEventListener('message', (event: MessageEvent<{ id: number; request: Request }>) => {
  const { id, request } = event.data;
  self.postMessage({ id, response: answer(request) });
});
