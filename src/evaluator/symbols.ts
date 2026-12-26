/**
 * Rolls dice of symbols: every die shows the symbols of one of its faces, and
 * the symbols are counted, with the pairs that cancel out. Nothing here knows
 * a game: the faces, the pairs and the order come from the notation.
 */
import { message } from '../messages.ts';
import type { FormulaNode, SymbolId, Symbols } from '../ast.ts';
import { DiceError } from '../errors.ts';
import { highlightFor } from './highlight.ts';
import { symbolText } from './host.ts';
import { throwsOf } from './outside.ts';
import { nodeValue } from './result.ts';
import { symbolsTrace } from './trace.ts';
import type { Evaluated, Run, Scope } from './types.ts';
import { spendSteps } from './values.ts';

type SymbolsNode = Extract<FormulaNode, { type: 'symbols' }>;

/** The name that a notation of this roll gives a symbol; the last one that has it counts. */
function wordFor(run: Run, symbol: SymbolId): string | undefined {
  for (let i = run.symbolWords.length - 1; i >= 0; i--) {
    if (Object.prototype.hasOwnProperty.call(run.symbolWords[i], symbol)) return run.symbolWords[i][symbol];
  }
  return undefined;
}

/** The name of a symbol: the one `symbolName` gives, or the one of the notation. The answer is kept in `run.symbolNames`. */
function askName(run: Run, symbol: SymbolId): string {
  const given = run.settings.symbolName;
  const name = (given ? symbolText(run, given, symbol) : undefined) ?? wordFor(run, symbol) ?? symbol;
  run.symbolNames.set(symbol, name);
  return name;
}

/** The name the roll gave a symbol, for the line of text of the result: the program is not asked again for a symbol it was asked about. */
export function shownName(run: Run, symbol: SymbolId): string {
  return run.symbolNames.get(symbol) ?? askName(run, symbol);
}

/** A blank face. */
const BLANK = '–';

/** A face as text: `Success + Advantage`, `2 Threat`, or a dash for a blank face. */
function faceText(face: readonly SymbolId[], order: readonly SymbolId[], name: (symbol: SymbolId) => string): string {
  const parts: string[] = [];
  for (const symbol of order) {
    const count = face.filter((shown) => shown === symbol).length;
    if (count > 0) parts.push(count === 1 ? name(symbol) : `${count} ${name(symbol)}`);
  }
  return parts.length === 0 ? BLANK : parts.join(' + ');
}

/** What is left after the symbols that count as others are added, and the pairs cancel out. */
function remaining({ countsAs, cancels }: Symbols, rolled: ReadonlyMap<SymbolId, number>): Map<SymbolId, number> {
  const left = new Map<SymbolId, number>(rolled);
  const amount = (symbol: SymbolId): number => left.get(symbol) ?? 0;
  for (const [from, to] of countsAs) left.set(to, amount(to) + (rolled.get(from) ?? 0));
  for (const [a, b] of cancels) {
    const net = amount(a) - amount(b);
    left.set(a, Math.max(net, 0));
    left.set(b, Math.max(-net, 0));
  }
  return left;
}

export function rollSymbols(node: SymbolsNode, scope: Scope, traced: boolean): Evaluated {
  const { run } = scope;
  const symbols = scope.rules.symbols as Symbols;
  const { order, names, highlight: critical } = symbols;
  if (run.average) throw new DiceError(message('averageSymbols'));
  // The limit is checked before any die is drawn.
  const total = node.dice.reduce((sum, die) => sum + die.count, 0);
  // Safeguard S1 (docs/safeguards.md): dice of symbols count toward the limit before any is drawn.
  if (run.rolled + total > run.limits.dice) throw new DiceError(message('tooManyDice', { max: run.limits.dice }));
  // Each die is one step of work (Safeguard S19, docs/safeguards.md).
  spendSteps(run, total);

  if (!run.symbolWords.includes(names)) run.symbolWords.push(names);
  const throws = throwsOf(scope, node);
  const name = (symbol: SymbolId): string => askName(run, symbol);
  const rolled = new Map<SymbolId, number>();
  // For the trace: the faces each written die showed, as copies.
  const seen: { start: number; end: number; faces: SymbolId[][] }[] = [];
  for (const die of node.dice) {
    const shown: string[] = [];
    const faces: SymbolId[][] = [];
    const ofDie = symbols.dice[die.name];
    for (let k = 0; k < die.count; k++) {
      run.rolled++;
      const face = ofDie[Math.floor(throws.next(ofDie.length) * ofDie.length)];
      for (const symbol of face) rolled.set(symbol, (rolled.get(symbol) ?? 0) + 1);
      shown.push(faceText(face, order, name));
      if (traced) faces.push([...face]);
    }
    if (traced) seen.push({ start: die.start, end: die.end, faces });
    scope.snippets.push({ start: die.start, end: die.end, text: () => `[${shown.join(', ')}]` });
  }

  const left = remaining(symbols, rolled);
  const items = order.filter((symbol) => (left.get(symbol) ?? 0) > 0).map((symbol) => ({ symbol, count: left.get(symbol) ?? 0 }));
  // The highlight comes from what was rolled, before anything cancels out.
  const shows = (symbol: SymbolId | undefined): boolean => symbol !== undefined && rolled.has(symbol);
  const highlight = highlightFor(shows(critical.max), shows(critical.min));
  const result: Evaluated['items'] = [{ value: { kind: 'tally', items }, dice: [], highlight }];
  const trace = traced
    ? symbolsTrace(
        node.start,
        node.end,
        nodeValue(result),
        seen,
        [...rolled].map(([symbol, count]) => ({ symbol, count })).sort((a, b) => order.indexOf(a.symbol) - order.indexOf(b.symbol)),
      )
    : null;
  return { items: result, pool: null, trace, nodes: 1 };
}
