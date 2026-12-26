/**
 * The functions of the RPG Dice Roller notation. They are always the same, so they are part of the rules of the notation
 * and not of the settings: a program cannot add to them or take them out.
 */
import { message } from '../kit.ts';
import type { FunctionArg, FunctionContext, RolledItem, RollFunction } from '../kit.ts';

/** The only result of an argument, as a number. */
function single(arg: FunctionArg, ctx: FunctionContext): { value: number; dice: RolledItem['dice'] } {
  const { items } = arg.roll();
  const [{ value, dice }] = items;
  if (items.length !== 1) ctx.fail(message('listHere'));
  if (value.kind !== 'number') ctx.fail(message('notNumber'));
  return { value: value.value, dice };
}

const TWO = { min: 2, max: 2 };

const mapping = (map: (value: number) => number): RollFunction => ({ args: { min: 1, max: 1 }, map });

/** The larger, or the smaller, of what two arguments gave; among equals, the first. */
const ofTwo = (better: (a: number, b: number) => boolean): RollFunction => ({
  args: TWO,
  evaluate(args, ctx) {
    const items: RolledItem[] = [];
    for (const arg of args) items.push(...arg.roll().items);
    const values = items.map(({ value }) => (value.kind === 'number' ? value.value : ctx.fail(message('notNumber'))));
    let best = 0;
    values.forEach((value, i) => {
      if (better(value, values[best])) best = i;
    });
    return { items: [items[best]] };
  },
});

const pow: RollFunction = {
  args: TWO,
  evaluate(args, ctx) {
    const base = single(args[0], ctx);
    const exponent = single(args[1], ctx);
    const value = Math.pow(base.value, exponent.value);
    if (!Number.isFinite(value)) ctx.fail(message('notFinite'));
    return { items: [{ value: { kind: 'number', value }, dice: [...base.dice, ...exponent.dice] }] };
  },
};

/** A half goes away from zero: `round(-2.5)` is -3, and the `round` of the engine gives -2. */
const round = (value: number): number => Math.sign(value) * Math.round(Math.abs(value));

export const RPG_DICE_ROLLER_FUNCTIONS: Readonly<Record<string, RollFunction>> = {
  abs: /* @__PURE__ */ mapping(Math.abs),
  ceil: /* @__PURE__ */ mapping(Math.ceil),
  cos: /* @__PURE__ */ mapping(Math.cos),
  exp: /* @__PURE__ */ mapping(Math.exp),
  floor: /* @__PURE__ */ mapping(Math.floor),
  log: /* @__PURE__ */ mapping(Math.log),
  round: /* @__PURE__ */ mapping(round),
  sign: /* @__PURE__ */ mapping(Math.sign),
  sin: /* @__PURE__ */ mapping(Math.sin),
  sqrt: /* @__PURE__ */ mapping(Math.sqrt),
  tan: /* @__PURE__ */ mapping(Math.tan),
  max: /* @__PURE__ */ ofTwo((a, b) => a > b),
  min: /* @__PURE__ */ ofTwo((a, b) => a < b),
  pow,
};
