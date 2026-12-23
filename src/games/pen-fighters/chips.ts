/**
 * The shell owns the player strip and rebuilds it on every change, so lives-as-pen-caps and struck-through
 * knocked-out players are drawn with a small generated stylesheet, one rule set per seat.
 */

const CAP = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='16' viewBox='0 0 9 16'%3E%3Cpath d='M1.5 15V5a3 3 0 0 1 6 0v10z'/%3E%3Crect x='5.6' y='4' width='1.6' height='8' fill='white' stroke='black' stroke-width='.6'/%3E%3C/svg%3E")`;
const SPENT = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='16' viewBox='0 0 9 16'%3E%3Cpath d='M2 14.5V5a2.5 2.5 0 0 1 5 0v9.5z' fill='none' stroke='%23666' stroke-width='1.2' stroke-dasharray='2 1.5'/%3E%3C/svg%3E")`;

export function chipCss(lives: readonly number[], maxLives: number): string {
  const scope = 'html[data-game="pen-fighters"] .strip .chip';
  return lives
    .map((n, seat) => {
      const chip = `${scope}:nth-child(${seat + 1})`;
      if (n <= 0) {
        return `${chip}{opacity:.72;background:#d8d2c6}${chip} .chip-name,${chip} .chip-score{text-decoration:line-through 2px}`;
      }
      const spent = maxLives - n;
      return (
        `${chip} .chip-score{font-size:0;display:inline-flex}` +
        // The caps are cut out of a block of the seat's ink.
        `${chip} .chip-score::before{content:'';width:${n * 9}px;height:16px;background:var(--ink);-webkit-mask:${CAP} repeat-x;mask:${CAP} repeat-x}` +
        (spent > 0 ? `${chip} .chip-score::after{content:'';width:${spent * 9}px;height:16px;background:${SPENT} repeat-x}` : '')
      );
    })
    .join('\n');
}
