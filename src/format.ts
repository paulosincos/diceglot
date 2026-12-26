/** How a number is written in a breakdown. */

/**
 * A number as a breakdown has it: rounded to at most two decimals. A whole number is never changed.
 *
 * @category Notation helpers
 */
export function formatNumber(n: number): string {
  const rounded = Number.isInteger(n) ? n : Math.round(n * 100) / 100;
  return `${rounded}`;
}
