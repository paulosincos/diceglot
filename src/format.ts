/** How a number is written in a breakdown. */

/** A number as shown in a breakdown: whole numbers as is, others with at most two decimals. */
export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}
