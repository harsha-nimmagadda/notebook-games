/** Answer inks, one per seat: the shared pen hues, darkened where needed for 4.5:1 text contrast on paper. */
const INKS = ['#1b3fb6', '#b3261e', '#11692f', '#6b1fa8', '#a8420a', '#b0165c'];

export const penColor = (seat: number): string => INKS[seat % INKS.length]!;
