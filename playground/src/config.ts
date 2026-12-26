// From the state of the screen (raw texts) to the config of diceglot: names, tables and options.
// The functions here read the texts line by line, so a mistake can be shown with its line number.
import type { RandomSource, Resolved, RollOptions, SeededAlgorithm, SeededRandom, TableSource } from 'diceglot';
import { notationsFor } from './notations.ts';
import type { NotationName, Notations } from './notations.ts';
import { isDraws } from './state.ts';
import type { NotationChoice, Source, State } from './state.ts';

/** A mistake in a line of the Names or Tables area. */
export interface LineError {
  /** The number of the line, from 1. */
  line: number;
  message: string;
}

/** What the readers need of the package. The tests give the real ones. */
export interface Tools {
  isName: (name: string) => boolean;
  isNarrative: (formula: string) => boolean;
}

export interface ParsedNames {
  names: Map<string, Resolved>;
  errors: LineError[];
}

/**
 * The Names area: `name = 1d20+5` or `name = 3`. A number becomes a number and anything else a saved formula in the
 * notation of the screen (with `auto`, `isNarrative` chooses between `narrative` and `roll20`). Empty lines are skipped.
 */
export function parseNames(text: string, notation: NotationChoice, tools: Tools): ParsedNames {
  const names = new Map<string, Resolved>();
  const errors: LineError[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === '') return;
    const equals = raw.indexOf('=');
    if (equals < 0) {
      errors.push({ line, message: `line ${line}: missing \`=\`` });
      return;
    }
    const name = raw.slice(0, equals).trim();
    const value = raw.slice(equals + 1).trim();
    if (!tools.isName(name)) {
      errors.push({ line, message: `line ${line}: \`${name}\` is not a name` });
      return;
    }
    if (value === '') {
      errors.push({ line, message: `line ${line}: missing a number or a formula after \`=\`` });
      return;
    }
    if (/^-?(\d+\.?\d*|\.\d+)$/.test(value)) {
      names.set(name, Number(value));
      return;
    }
    const kind: NotationName = notation === 'auto' ? (tools.isNarrative(value) ? 'narrative' : 'roll20') : notation;
    names.set(name, { formula: value, notation: kind });
  });
  return { names, errors };
}

/** The rows of each table, by target. A row is a list of columns. */
export interface ParsedTables {
  tables: Map<string, string[][]>;
  errors: LineError[];
}

/**
 * The Tables area: blocks separated by an empty line. The first line of a block is the target (what comes before
 * the `|` of the link), and each line after it is a row, with the columns separated by ` | `.
 */
export function parseTables(text: string): ParsedTables {
  const tables = new Map<string, string[][]>();
  const errors: LineError[] = [];
  let target: string | null = null;
  let targetLine = 0;
  let rows: string[][] = [];
  const close = (): void => {
    if (target === null) return;
    if (rows.length === 0) errors.push({ line: targetLine, message: `line ${targetLine}: the table \`${target}\` has no rows` });
    else if (tables.has(target)) errors.push({ line: targetLine, message: `line ${targetLine}: the table \`${target}\` is already defined` });
    else tables.set(target, rows);
    target = null;
    rows = [];
  };
  text.split('\n').forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === '') {
      close();
    } else if (target === null) {
      target = raw.trim();
      targetLine = line;
    } else {
      rows.push(raw.split(' | ').map((column) => column.trim()));
    }
  });
  close();
  return { tables, errors };
}

/** A table that draws a row with one number of the source, and gives the column that was asked for (the first when `null`). */
export function tableSource(rows: readonly string[][]): TableSource {
  return {
    pick(random, column) {
      const row = rows[Math.floor(random() * rows.length)];
      const cell = row[(column ?? 1) - 1];
      return cell === undefined ? { error: `This table has no column ${String(column)}.` } : { text: cell };
    },
  };
}

/** The sources of random numbers: `random.seeded` and `random.sequence`, so this file needs no package at run time. */
export interface Sources {
  seeded: (seed: number | string, algorithm: SeededAlgorithm) => SeededRandom;
  sequence: (values: readonly number[]) => RandomSource;
}

/** The notations of the page, for the same reason. */
export interface WithNotations {
  notations: Notations;
}

/** The options of `roll` for a roll of the screen. */
export function toRollOptions(
  state: State,
  source: Source,
  tools: Tools & Sources & WithNotations,
): RollOptions {
  const options: RollOptions = { notation: notationsFor(state, tools.notations), random: isDraws(source) ? tools.sequence(source) : tools.seeded(source, state.algorithm) };
  if (state.average) options.average = true;
  if (Object.keys(state.limits).length > 0) options.limits = { ...state.limits };
  const { names } = parseNames(state.names, state.notation, tools);
  if (names.size > 0) options.resolve = (name) => names.get(name);
  const { tables } = parseTables(state.tables);
  if (tables.size > 0) {
    const sources = new Map([...tables].map(([target, rows]) => [target, tableSource(rows)]));
    options.table = (target) => sources.get(target);
  }
  return options;
}
