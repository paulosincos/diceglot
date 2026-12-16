/**
 * Which formulas written for the Dice Roller notation read differently, or not at
 * all, in the Roll20 one. Pure: it only reads the trees of the two parsers.
 */
import type { Node, Step, Target } from './ast.ts';
import { DiceError } from './errors.ts';
import { functionsOf } from './evaluator/index.ts';
import type { DiceMessage } from './messages.ts';
import { parseFormula } from './diceroller/parser.ts';
import { parse } from './roll20/parser.ts';
import type { Defaults } from './types.ts';

/** `null`: the formula reads the same (or never worked). */
export type Review = { reason: 'invalid'; error: DiceMessage } | { reason: 'changed' } | null;

/** A calculated count with `/` or a minus (a sign included): the Roll20 notation rounds it, or rolls no dice. */
function countChanges(node: Node): boolean {
  switch (node.type) {
    case 'negate':
      return true;
    case 'binary':
      return node.op === '/' || node.op === '-' || countChanges(node.left) || countChanges(node.right);
    case 'paren':
      return countChanges(node.expr);
    default:
      return false;
  }
}

/** `>` and `<` do not include the target in the Dice Roller notation, and a rolled target is rolled in another order. */
function targetChanges(target: Target, formula: string): boolean {
  if (target.op === '>' || target.op === '<') return true;
  return target.value.type !== 'number' || changes(target.value, formula);
}

function stepChanges(step: Step, formula: string): boolean {
  return step.type === 'count' && [...step.hits, ...step.misses].some((target) => targetChanges(target, formula));
}

/** Does anything in the Dice Roller tree mean something else in the Roll20 notation? `formula` is the text it was read from. */
function changes(node: Node, formula: string): boolean {
  switch (node.type) {
    case 'binary':
      return changes(node.left, formula) || changes(node.right, formula);
    case 'negate':
    case 'paren':
    case 'inline':
      return changes(node.expr, formula);
    case 'dice': {
      // The Roll20 notation reads `1d66%` as a remainder, and `dS` as a name.
      if (node.faces.kind === 'digits' || node.faces.kind === 'stunt') return true;
      // A lone `F` is a Fudge die there, and a name in the Roll20 notation.
      if (formula[node.start] === 'F') return true;
      if (node.count && (countChanges(node.count) || changes(node.count, formula))) return true;
      if (node.steps.some((step) => stepChanges(step, formula))) return true;
      // A lone die is left as it is by `dl1` in the Dice Roller notation, and the Roll20 one drops it.
      const lone = !node.count || node.count.type !== 'number' || node.count.value === 1;
      let keeps = false;
      let drops = false;
      for (const step of node.steps) {
        if (step.type === 'explode' || step.type === 'reroll') return true;
        if (lone && step.type === 'keep' && step.count < 1) return true;
        if (lone && step.type === 'drop' && step.count >= 1) return true;
        if (step.type === 'keep') keeps = true;
        if (step.type === 'drop') drops = true;
      }
      return keeps && drops;
    }
    default:
      return false;
  }
}

/**
 * Reviews one formula (no flags, no `dice:` prefix) that the Dice Roller notation
 * read. `invalid` when the Roll20 notation does not read it, `changed` when it
 * reads it but may roll something else.
 */
export function reviewFormula(formula: string, defaults?: Defaults): Review {
  let diceroller: Node;
  try {
    diceroller = parseFormula(formula, defaults).node;
  } catch (e) {
    if (e instanceof DiceError) return null;
    throw e;
  }
  let end: number;
  try {
    end = parse(formula, functionsOf({})).end;
  } catch (e) {
    if (e instanceof DiceError) return { reason: 'invalid', error: e.detail };
    throw e;
  }
  // Free text after the formula (`2d6 r`) is dropped by the Roll20 notation, but the Dice Roller one read it.
  if (formula.includes('{') || end < formula.replace(/\s+$/, '').length || changes(diceroller, formula)) return { reason: 'changed' };
  // A count or faces the formula leaves out are the defaults here, and the usual ones in the Roll20 notation.
  if (defaults && JSON.stringify(diceroller) !== JSON.stringify(parseFormula(formula).node)) return { reason: 'changed' };
  return null;
}
