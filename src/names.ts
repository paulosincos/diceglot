/** The names a formula can use for a saved formula or a number field. */

/** A name: a word that neither notation can read as a die (`d`, `dF`, `d20`, `d20x`, `d6fogo`, `dS`). */
export function isName(name: string): boolean {
  return /^[A-Za-z_]\w*$/.test(name) && !/^[dD]([fF]|S|\d\w*)?$/.test(name);
}
