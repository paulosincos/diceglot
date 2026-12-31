// The example formulas. Choosing one fills the formula, the notation, the names and the tables, and rolls, so an
// example with a name or a table never fails with `unknownName` or `noTables`.
import type { NotationChoice } from './state.ts';

export interface Example {
  label: string;
  /** In the words of a player, with the notation at the end. */
  description: string;
  formula: string;
  notation: NotationChoice;
  names?: string;
  tables?: string;
  /** The page that explains it, from `docs/notations/`, with the anchor of a heading. */
  about: string;
}

// Five notations are of packages outside this repository, each with a page of its own there.
const ROLL20 = '../../../../../diceglot-roll20/blob/main/docs/notation.md';
const FVTT = '../../../../../diceglot-fvtt/blob/main/docs/notation.md';
const AVRAE = '../../../../../diceglot-avrae/blob/main/docs/notation.md';
const ROLLEM = '../../../../../diceglot-rollem/blob/main/docs/notation.md';
const NARRATIVE = '../../../../../diceglot-narrative/blob/main/docs/notation.md';

export const EXAMPLES: readonly Example[] = [
  { label: '4d6kh3', description: 'Roll four d6 and keep the highest three (Roll20)', formula: '4d6kh3', notation: 'roll20', about: `${ROLL20}#dice-modifiers` },
  { label: 'Successes', description: 'Count successes: 6d10, 8 or more (Roll20)', formula: '6d10>=8', notation: 'roll20', about: `${ROLL20}#dice-modifiers` },
  { label: 'Exploding', description: 'Exploding dice: a 6 rolls another die (Dice Roller, Obsidian)', formula: '3d6!', notation: 'obsidiandiceroller', about: 'diceroller.md' },
  { label: 'Penetrating', description: 'Penetrating dice: a 6 rolls another die, which loses 1 (RPG Dice Roller, JS)', formula: '4d6!p + 2 # damage', notation: 'rpgdiceroller', about: 'rpgdiceroller.md' },
  { label: 'Basic', description: 'Simple arithmetic: a d8 and a bonus, doubled (Basic)', formula: '(1d8 + 3) * 2', notation: 'basic', about: 'basic.md' },
  { label: 'Advantage', description: 'Two d20, keep the higher one, plus 5 (Roll20)', formula: '2d20kh1+5', notation: 'roll20', about: `${ROLL20}#dice-modifiers` },
  { label: 'Group', description: 'A group: roll 3d6 and 2d8 and keep the higher total (Roll20)', formula: '{3d6, 2d8}kh1', notation: 'roll20', about: `${ROLL20}#groups` },
  { label: 'Function', description: 'An attack and its damage, each with a label (Roll20)', formula: 'each({1d20+5[Attack], 2d6+3[Damage]})', notation: 'roll20', about: `${ROLL20}#functions` },
  { label: 'Savage Worlds', description: 'A Savage Worlds trait die and wild die, plus 2 (Roll20)', formula: 'wild(1d8!, 1d6!)+2', notation: 'roll20', about: `${ROLL20}#functions` },
  { label: 'Call of Cthulhu', description: 'A Call of Cthulhu test with one bonus die (Roll20)', formula: 'bonus(1)', notation: 'roll20', about: `${ROLL20}#functions` },
  { label: 'Vampire', description: 'A Vampire test with four normal dice, two Hunger dice and a difficulty of 3 (Roll20)', formula: 'hunger(4d10>=6, 2d10>=6, 3)', notation: 'roll20', about: '../guides/what-the-engine-does.md#vampire-with-hunger' },
  { label: 'Name', description: 'Saved formulas used by name: attack and strength (Roll20)', formula: 'attack+strength', notation: 'roll20', names: 'attack = 1d20+5\nstrength = 3', about: 'index.md#names-and-labels' },
  { label: 'Table', description: 'Draw three rows from a table (Roll20)', formula: 'repeat(3, [[Loot]])', notation: 'roll20', tables: 'Loot\n10 gold\nA rusty sword\n1d6+1', about: `${ROLL20}#tables` },
  { label: 'Inline', description: 'An inline roll inside a formula (Roll20)', formula: '1d6+[[2d4]]', notation: 'roll20', about: `${ROLL20}#inline-rolls` },
  { label: 'Free text', description: 'A roll with a comment after it (Roll20)', formula: '1d20+5 to hit the goblin', notation: 'roll20', about: `${ROLL20}#free-text` },
  { label: 'Fate', description: 'Four Fate dice (Roll20)', formula: '4dF', notation: 'roll20', about: `${ROLL20}#dice` },
  { label: 'Dice pool', description: 'A pool of d10: a 10 rolls another die, and 8 or more is a success (Foundry VTT)', formula: '6d10x10cs>=8', notation: 'fvtt', about: `${FVTT}#modifiers` },
  { label: 'Reliable', description: 'A d20 that is worth at least 10, plus a value of the program (Foundry VTT)', formula: '{1d20, 10}kh + @prof', notation: 'fvtt', names: 'prof = 4', about: `${FVTT}#pools` },
  { label: 'Set', description: 'A set: roll 2d8 and 1d12 + 1, and keep the higher total (Avrae)', formula: '(2d8, 1d12 + 1)kh1', notation: 'avrae', about: `${AVRAE}#sets` },
  { label: 'Raised', description: 'Damage where a die below 3 is worth 3, with the kind of the damage beside it (Avrae)', formula: '5d8mi3 [cold] + 4', notation: 'avrae', about: `${AVRAE}#operations` },
  { label: 'Each die', description: 'Three rolls of 5d6, with 1 added to each die (Rollem)', formula: '3#5d6++1', notation: 'rollem', about: `${ROLLEM}#each-die-and-counts` },
  { label: 'High dice', description: 'Count the dice that show 8 or more, of seven d10 (Rollem)', formula: '7d10>>8', notation: 'rollem', about: `${ROLLEM}#each-die-and-counts` },
  { label: 'Narrative', description: 'Genesys dice: two ability, one proficiency, one difficulty (Narrative)', formula: '2g1y1p', notation: 'narrative', about: NARRATIVE },
  { label: 'Auto', description: 'The notation is chosen for you: this one reads as narrative dice (Auto)', formula: '3a2d', notation: 'auto', about: NARRATIVE },
];
