/**
 * What a notation is written with (decision D67). A folder of a notation imports this file and the ones of its own, and
 * nothing else of the package. All of it is exported by `index.ts` too, so a notation in another package can do all that the
 * ones here do.
 */
export { calculate } from './arith.ts';
export { hasDiceOrCall } from './ast.ts';
export type { FormulaArg, Operator, DiceNode, Explode, Faces, FormulaNode, FormulaNodeOf, Comparison, NotationRules, NotationSymbols, Reroll, Span, Step, SymbolDice, Target } from './ast.ts';
export type { Build, DiceInput, StepInput } from './build.ts';
export { readContext } from './context.ts';
export type { ReadOptions } from './context.ts';
export { DiceError } from './errors.ts';
export type { FunctionArg, FunctionContext, RolledItem, RollFunction } from './functions/types.ts';
export type { Limits } from './limits.ts';
export { message } from './messages.ts';
export type { DiceModifier } from './modifiers/types.ts';
export type { Notation, ReadContext, Reading } from './notation.ts';
export { MAX_NUMBER, TextReader, isDigit, isNameStart, isSpace, isWord } from './reader.ts';
