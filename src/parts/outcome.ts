/**
 * Is a value the whole result of a roll? A result may come back from JSON, and from a browser, so `edit` looks at all that
 * it is going to read, and says what is wrong in place of an error of JavaScript with no meaning.
 */
import { MAX_LIMITS } from '../limits.ts';
import { traceChildren } from '../trace.ts';
import type { Outcome, TraceNode } from '../types.ts';
import { isThrownId } from './read.ts';

type Thing = Record<string, unknown>;

const isObject = (value: unknown): value is Thing => typeof value === 'object' && value !== null;
const isPlace = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isText = (value: unknown): value is string => typeof value === 'string';
const all = (value: unknown, test: (item: unknown, i: number) => boolean): boolean => Array.isArray(value) && value.every(test);
const orNull = (value: unknown, test: (item: unknown) => boolean): boolean => value === null || test(value);

/** A die of the list of the result, in its place. */
const isDie = (die: unknown, i: number): boolean =>
  isObject(die) &&
  die.id === i &&
  orNull(die.from, isPlace) &&
  Number.isFinite(die.min) &&
  Number.isFinite(die.max) &&
  (die.faces === undefined || (all(die.faces, Number.isFinite) && (die.faces as unknown[]).length > 0)) &&
  all(die.rolls, Number.isFinite) &&
  (die.rolls as unknown[]).length > 0 &&
  all(die.thrownIds, isThrownId);

/** Is it a node of the tree? It looks at the node only, and the caller looks at its children. `dice` and `texts` are the lists of the result. */
function isNode(node: unknown, { dice, texts }: { dice: readonly unknown[]; texts: readonly string[] }): node is TraceNode {
  if (!isObject(node)) return false;
  if (node.kind === 'omitted') return true;
  if (!isPlace(node.start) || !isPlace(node.end)) return false;
  const isIn = (list: readonly unknown[]) => (at: unknown): boolean => isPlace(at) && at < list.length;
  const isRef = (die: unknown): boolean => isObject(die) && isIn(dice)(die.id);
  // No formula is longer than this ceiling, so a longer text was never read. Safeguard S19 (docs/safeguards.md): it may be looked at once for each node.
  const isShort = (at: unknown): at is number => isIn(texts)(at) && texts[at as number].length <= MAX_LIMITS.length;
  const isSaved = (formula: unknown): formula is Thing => isObject(formula) && isShort(formula.text) && isText(formula.notation);
  const isFormula = (formula: unknown): boolean => isSaved(formula) && isObject(formula.root);
  const isAsked = (asked: unknown): boolean => isObject(asked) && isText(asked.name) && orNull(asked.value, Number.isFinite) && orNull(asked.formula, isSaved) && orNull(asked.error, isText);
  switch (node.kind) {
    case 'number':
      return true;
    case 'paren':
    case 'unary':
    case 'inline':
      return isObject(node.expr);
    case 'binary':
      return isText(node.op) && isObject(node.left) && isObject(node.right);
    case 'dice':
      return all(node.dice, isRef) && Array.isArray(node.targets) && orNull(node.count, isObject) && orNull(node.faces, isObject);
    case 'group':
      return Array.isArray(node.args) && Array.isArray(node.targets);
    case 'call':
      return all(node.dice, isRef) && all(node.args, (arg) => isObject(arg) && Array.isArray(arg.evaluations) && isPlace(arg.omitted)) && (node.names === undefined || all(node.names, isAsked));
    case 'name':
      return isText(node.name) && (node.formula === null ? isObject(node.value) && Number.isFinite(node.value.value) : isFormula(node.formula));
    case 'table':
      return isText(node.target) && isIn(texts)(node.cell) && orNull(node.formula, isFormula);
    case 'symbols':
      return all(node.dice, (die) => isObject(die) && Array.isArray(die.faces));
    default:
      return false;
  }
}

/** Is it a whole result, with the shape that a roll gives? Its trace may be missing, which has a message of its own. */
export function isOutcome(value: unknown): value is Outcome {
  if (!isObject(value)) return false;
  const { ok, formula, notation, rollId, texts, dice, draws, trace } = value;
  if (ok !== true || !isText(formula) || !isText(notation) || !isText(rollId)) return false;
  if (!all(texts, isText) || !all(draws, (draw) => typeof draw === 'number' && draw >= 0 && draw < 1)) return false;
  // The dice of an average have no faces that fell, and `edit` refuses it with its own message.
  if (value.average === true || !trace) return Array.isArray(dice);
  if (!all(dice, isDie)) return false;
  const lists = { dice: dice as unknown[], texts: texts as string[] };
  // Safeguard S22 (docs/safeguards.md): a list of what is left, not recursion.
  const left: unknown[] = [trace];
  while (left.length > 0) {
    const node = left.pop();
    if (!isNode(node, lists)) return false;
    for (const child of traceChildren(node)) left.push(child);
  }
  return true;
}
