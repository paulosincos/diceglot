/**
 * A notation that is only for the tests: `signs`, whose dice show symbols and no numbers, for the part of the engine that
 * counts symbols. `2g1y` is two green dice and a yellow one, and an
 * `o` is one more yellow die beside a green one, and a red die when there is none: what a letter means may depend on the others. A `sun` and a `cloud` cancel out, a `star` is a sun too, and
 * a `storm` a cloud.
 */
import { DiceError, message } from '../src/index.ts';
import type { Notation, ReadContext, Reading, SymbolDice } from '../src/index.ts';

type Sign = 'sun' | 'cloud' | 'moon' | 'star' | 'storm';

const FACES: Readonly<Record<string, readonly (readonly Sign[])[]>> = {
  green: [[], ['sun'], ['sun', 'sun'], ['moon'], ['sun', 'moon'], ['moon', 'moon']],
  yellow: [[], ['sun', 'sun'], ['sun', 'moon'], ['star']],
  red: [[], ['cloud'], ['cloud', 'cloud'], ['storm']],
};
const DICE = /\s*(\d*)([gyro])/y;

export function isSigns(text: string): boolean {
  return /^\s*(?:\d*[gyro]\s*){2,}$|^\s*\d+[gyro]\s*$/.test(text);
}

function read(text: string, { build, limits }: ReadContext): Reading {
  if (text.length > limits.length) throw new DiceError(message('tooLong', { max: limits.length }));
  if (text.trim() === '') throw new DiceError(message('empty'));
  const dice: SymbolDice[] = [];
  let at = 0;
  for (;;) {
    DICE.lastIndex = at;
    const found = DICE.exec(text);
    if (!found) break;
    const [whole, count, letter] = found;
    const name = letter === 'o' ? (text.includes('g') ? 'yellow' : 'red') : letter === 'g' ? 'green' : letter === 'y' ? 'yellow' : 'red';
    dice.push({ count: count === '' ? 1 : Number(count), name, start: at + whole.length - count.length - 1, end: DICE.lastIndex });
    at = DICE.lastIndex;
  }
  const rest = text.slice(at);
  if (rest.trim() !== '' || dice.length === 0) {
    const pos = at + rest.search(/\S/);
    throw new DiceError(message('unexpected', { char: text[pos], pos: pos + 1 }));
  }
  return { tree: build.symbols({ dice, start: dice[0].start, end: at }) };
}

export const signs: Notation = {
  name: 'signs',
  read,
  detects: isSigns,
  hasSum: false,
  symbols: {
    dice: FACES,
    countsAs: [
      ['star', 'sun'],
      ['storm', 'cloud'],
    ],
    cancels: [['sun', 'cloud']],
    highlight: { max: 'star', min: 'storm' },
    order: ['sun', 'cloud', 'moon', 'star', 'storm'],
    names: { sun: 'Sun', cloud: 'Cloud', moon: 'Moon', star: 'Star', storm: 'Storm' },
  },
};
