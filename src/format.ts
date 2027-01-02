/** How a number is written in a breakdown. */

/**
 * A number as a breakdown has it: rounded to at most two decimals, and a half goes away from zero. A whole number is never changed.
 *
 * @category Notation helpers
 */
export function formatNumber(n: number): string {
  const rounded = Number.isInteger(n) ? n : (Math.sign(n) * Math.round(Math.abs(n) * 100)) / 100;
  return `${rounded}`;
}
