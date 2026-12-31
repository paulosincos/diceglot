// The Code panel: the call that gives the same roll, ready to copy.
//
// Safeguard S60 (docs/safeguards.md): every text of the person (the formula, a name, a table) is written as the
// literal of `JSON.stringify`, so it can never end the string, a comment or the code around it.
import type { Resolved } from 'diceglot';
import type { EditStep } from './edit.ts';
import { PACKAGES, READ_BY_AUTO } from './notations.ts';
import type { NotationName } from './notations.ts';
import { isDraws } from './state.ts';
import type { Source, State } from './state.ts';

/** A value as a JavaScript literal. The two line separators of Unicode are escaped, because they end a line in JavaScript. */
function literal(value: unknown): string {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** What the Code panel needs: the state, the seed (or the numbers), the `text` of the result and what the Names and Tables areas hold. */
export interface CodeInput {
  state: State;
  source: Source;
  /** The edits that were made in the roll, in order. */
  steps?: readonly EditStep[];
  text: string;
  names: ReadonlyMap<string, Resolved>;
  tables: ReadonlyMap<string, readonly (readonly string[])[]>;
}

/** The code of a source of random numbers. */
function sourceCode(source: Source, algorithm: string): string {
  return isDraws(source) ? `random.sequence(${literal(source)})` : `random.seeded(${literal(source)}, ${literal(algorithm)})`;
}

/** The code of one edit: the dice that leave, and the new list made from the old one, with only what changed. */
function editCode({ out, list, redistribute, source }: EditStep, algorithm: string, first: boolean): string[] {
  const parts = list.map(({ from, op, text }) => {
    const change = [...(op === undefined ? [] : [`op: ${literal(op)}`]), ...(text === undefined ? [] : [`text: ${literal(text)}`])];
    if (from === null) return `{ ${change.join(', ')} }`;
    return change.length === 0 ? `parts[${from}]` : `{ ...parts[${from}], ${change.join(', ')} }`;
  });
  return [
    '',
    first ? 'let parts = engine.edit(outcome);' : 'parts = engine.edit(outcome);',
    ...out.map(([part, die]) => `parts[${part}].dice[${die}].out = true;`),
    'outcome = engine.roll(',
    '  [',
    ...parts.map((part) => `    ${part},`),
    '  ],',
    `  { redistribute: ${literal(redistribute)}, random: ${sourceCode(source, algorithm)} },`,
    ');',
  ];
}

/** The notations the code needs. With Auto, the saved formulas are of the same ones (see `parseNames`). */
const used = ({ notation }: State): readonly NotationName[] => (notation === 'auto' ? READ_BY_AUTO : [notation]);

/** The command that installs what the code imports. A pre-release of diceglot has its own tag on npm (`next`). */
export function installFor(state: State, version: string): string {
  const packages = new Set(['diceglot', ...used(state).map((name) => PACKAGES[name])]);
  return ['npm install', ...packages].join(' ').replace(/ diceglot(?= |$)/, version.includes('-') ? ' diceglot@next' : '$&');
}

/** The first line of the code: what to install. The page of the main branch (`next`) can use what no version on npm has yet. */
export function installLine(state: State, version: string, next: boolean): string {
  return `// ${installFor(state, version)}${next ? ` (this page is newer than diceglot ${version}: something new here needs the next version)` : ''}`;
}

/** The imports, one line for each package. */
function importsOf(state: State): string[] {
  const names = new Map([['diceglot', ['createEngine', 'random']]]);
  for (const name of used(state)) names.set(PACKAGES[name], [...(names.get(PACKAGES[name]) ?? []), name]);
  return [...names].map(([from, list]) => `import { ${list.join(', ')} } from '${from}';`);
}

function notationCode(state: State): string {
  const defaults = Object.keys(state.dicerollerDefaults).length > 0 ? `.with(${literal(state.dicerollerDefaults)})` : '';
  const list = used(state).map((name) => (name === 'obsidiandiceroller' ? `${name}${defaults}` : name));
  return state.notation === 'auto' ? `['auto', ${list.join(', ')}]` : list[0];
}

/** The code, as text. */
export function codeFor(input: CodeInput): string {
  const { state, source, steps = [], text, names, tables } = input;
  const lines = [...importsOf(state), ''];
  if (names.size > 0) {
    lines.push('const names = new Map([');
    for (const [name, value] of names) lines.push(`  [${literal(name)}, ${literal(value)}],`);
    lines.push(']);', '');
  }
  if (tables.size > 0) {
    lines.push('const tables = new Map([');
    for (const [target, rows] of tables) lines.push(`  [${literal(target)}, ${literal(rows)}],`);
    lines.push(']);', '');
  }
  lines.push('const engine = createEngine({');
  lines.push(`  notation: ${notationCode(state)},`);
  lines.push(`  random: ${sourceCode(source, state.algorithm)},`);
  if (state.average) lines.push('  average: true,');
  if (Object.keys(state.limits).length > 0) lines.push(`  limits: ${literal(state.limits)},`);
  if (names.size > 0) lines.push('  resolve: (name) => names.get(name),');
  if (tables.size > 0) {
    lines.push(
      '  table: (target) => {',
      '    const rows = tables.get(target);',
      '    return rows && {',
      '      pick: (random, column) => {',
      '        const cell = rows[Math.floor(random() * rows.length)][(column ?? 1) - 1];',
      '        return cell === undefined ? { error: "no such column" } : { text: cell };',
      '      },',
      '    };',
      '  },',
    );
  }
  lines.push('});', '');
  lines.push(`${steps.length === 0 ? 'const' : 'let'} outcome = engine.roll(${literal(state.formula)});`);
  steps.forEach((step, i) => lines.push(...editCode(step, state.algorithm, i === 0)));
  lines.push(`outcome.text; // ${literal(text)}`);
  return lines.join('\n');
}
