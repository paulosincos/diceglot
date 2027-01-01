/** The names a formula can use for a saved formula or a number field. */

/** A word with no accents that does not start with a digit, and that is not all of a die. */
const NAME = /^(?!(?:F|[dD](?:[fFS]|\d\w*)?)$)[A-Za-z_]\w*$/;

/**
 * A name: a word that neither notation can read as a die (`d`, `dF`, `d20`, `d20x`, `d6fogo`, `dS`, `F`).
 *
 * @category Notation helpers
 */
export function isName(name: string): boolean {
  return NAME.test(name);
}
