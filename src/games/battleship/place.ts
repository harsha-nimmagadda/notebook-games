/** Placement helpers for the UI (pure). */
import { canPlaceShip, type PlacedShip } from './engine';

/** Keeps a ship's origin inside the board. */
export function clampShip(ship: PlacedShip, n: number): PlacedShip {
  const maxR = n - (ship.horizontal ? 1 : ship.size);
  const maxC = n - (ship.horizontal ? ship.size : 1);
  return { ...ship, row: Math.max(0, Math.min(maxR, ship.row)), col: Math.max(0, Math.min(maxC, ship.col)) };
}

/**
 * Rotates `ship` around the tapped cell, nudging it (at most `reach` cells) back into bounds and clear of other
 * ships. Returns null when there is no room.
 */
export function rotateAround(
  ship: PlacedShip,
  row: number,
  col: number,
  fleet: PlacedShip[],
  n: number,
  allowTouch: boolean,
  reach = 2,
): PlacedShip | null {
  const i = Math.max(0, Math.min(ship.size - 1, ship.horizontal ? col - ship.col : row - ship.row));
  const horizontal = !ship.horizontal;
  const base = clampShip({ ...ship, horizontal, row: horizontal ? row : row - i, col: horizontal ? col - i : col }, n);
  const offsets: [number, number][] = [];
  for (let dr = -reach; dr <= reach; dr++) {
    for (let dc = -reach; dc <= reach; dc++) offsets.push([dr, dc]);
  }
  offsets.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])));
  for (const [dr, dc] of offsets) {
    const c = { ...base, row: base.row + dr, col: base.col + dc };
    if (canPlaceShip(c, fleet, n, allowTouch)) return c;
  }
  return null;
}
