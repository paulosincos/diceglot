/**
 * The only door into the dice engine. A program checks and rolls formulas
 * with the loose functions (they use the global config, see `configure`) or with
 * an instance of its own (`createEngine`); nothing outside `src/` imports a
 * parser directly (`tests/boundary.test.ts` enforces it).
 *
 * This file only exports; the work is in `engine.ts`.
 *
 * Safeguard S64 (docs/safeguards.md): the package can be tree-shaken. Every top-level value of `src/` made by a call
 * is marked `/* @__PURE__ *\/`, so a program that imports a helper and not the engine does not keep the engine.
 */
export { DiceEngine, check, configure, createEngine, edit, getConfig, preview, roll, rollAsync, rollTotal, tryRoll, tryRollAsync } from './engine.ts';
export type { CheckResult, Failure, TryRollResult } from './engine.ts';
export { DiceError } from './errors.ts';
export { formatNumber } from './format.ts';
export { nodeText, traceChildren } from './trace.ts';
export { basic } from './basic/parser.ts';
export { obsidiandiceroller } from './diceroller/parser.ts';
export type { DiceRollerNotation, DicerollerDefaults } from './diceroller/parser.ts';
export { rpgdiceroller } from './rpgdiceroller/parser.ts';
export { notesOfComment } from './comment.ts';
export type { Notation, NotationChoice, NotedReading } from './notation.ts';
// What a notation is written with (D67): the same names as in `kit.ts`. Not a namespace, which no bundler can cut (S64).
export { MAX_NUMBER, TextReader, calculate, hasDiceOrCall, isDigit, isNameStart, isSpace, isWord, readContext } from './kit.ts';
export type {
  Build,
  Comparison,
  DiceInput,
  DiceNode,
  Explode,
  Faces,
  FormulaArg,
  FormulaNode,
  FormulaNodeOf,
  NotationRules,
  NotationSymbols,
  Operator,
  ReadContext,
  ReadOptions,
  Reading,
  Reroll,
  Span,
  Step,
  StepInput,
  SymbolDice,
  Target,
} from './kit.ts';
export { DEFAULT_LIMITS, MAX_LIMITS } from './limits.ts';
export type { Limits } from './limits.ts';
export { isMessage, message, textMessage } from './messages.ts';
export type { DiceMessage, MessageCode, MessageVars } from './messages.ts';
export { isName } from './names.ts';
/**
 * Ready-made random sources and seeds for `DiceConfig.random`.
 *
 * @category Random
 */
export * as random from './random/index.ts';
export type { RecordingRandom, SeededAlgorithm, SeededRandom, SeededState } from './random/types.ts';
export type { AsyncRollOptions, MergeOptions, DiceConfig, FunctionsConfig, ModifiersConfig, RollOptions } from './config/types.ts';
export type { DiceModifier, ModifierArg, ModifierDice, Piece } from './modifiers/types.ts';
export type {
  FunctionArg,
  RolledNumber,
  FunctionContext,
  FunctionResult,
  RollFunction,
  RolledDie,
  RolledItem,
  Rolled,
  RollingFunction,
  ValueFunction,
} from './functions/types.ts';
export type { SymbolId } from './ast.ts';
export type {
  AbortSignalLike,
  Detail,
  DieAnswers,
  DieRef,
  DieRequest,
  DieTrace,
  Highlight,
  ItemValue,
  LoadContext,
  Outcome,
  RandomInput,
  RandomSource,
  Resolve,
  ResultItem,
  ResultValue,
  Resolved,
  PartDie,
  PartExplosion,
  PartPreview,
  PartRolled,
  PreviewDie,
  Redistribute,
  RollDice,
  RollDiceContext,
  RollPart,
  TableCell,
  TableLookup,
  TableSource,
  TraceFormula,
  TraceNode,
  TraceNodeBase,
} from './types.ts';
