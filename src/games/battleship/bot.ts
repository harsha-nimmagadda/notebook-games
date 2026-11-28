/**
 * Battleship bot AI.
 *  easy:   random shots at unshot cells.
 *  normal: hunt/target mode. Hunts unshot cells, targets adjacent cells when a hit is found.
 *  hard:   probability-density map with parity across remaining unsunk ships.
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  countShipsAfloat,
  generateRandomFleet,
  getFleetSpec,
  getShipCells,
  getSunkShips,
  type BSAction,
  type BSState,
  type PlacedShip,
  type PlayerFleetState,
  type ShotRecord,
} from './engine';

export function botPlacement(s: BSState, rng: Rng): PlacedShip[] {
  return generateRandomFleet(s.gridSize, s.allowTouch, rng);
}

function pickRandom<T>(arr: readonly T[], rng: Rng): T {
  return arr[rng.int(arr.length)]!;
}

/** Check if a cell has already been shot on this fleet. */
function isShot(shots: readonly ShotRecord[], r: number, c: number): boolean {
  return shots.some((s) => s.row === r && s.col === c);
}

/** Get all unshot coordinates on the target fleet. */
function getUnshotCells(gridSize: number, shots: readonly ShotRecord[]): { r: number; c: number }[] {
  const unshot: { r: number; c: number }[] = [];
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      if (!isShot(shots, r, c)) {
        unshot.push({ r, c });
      }
    }
  }
  return unshot;
}

/** Hits on the target that do not belong to an already sunk ship. */
export function getUnsunkHits(fleet: PlayerFleetState): { r: number; c: number }[] {
  const sunk = getSunkShips(fleet);
  const sunkCells = new Set<string>();
  for (const ship of sunk) {
    for (const cell of getShipCells(ship)) {
      sunkCells.add(`${cell.row},${cell.col}`);
    }
  }
  const hits: { r: number; c: number }[] = [];
  for (const s of fleet.shotsReceived) {
    if (s.hit && !sunkCells.has(`${s.row},${s.col}`)) {
      hits.push({ r: s.row, c: s.col });
    }
  }
  return hits;
}

/** Pick best target opponent to attack in FFA. */
function pickTargetOpponent(s: BSState, shooter: Seat, rng: Rng): Seat | null {
  const aliveOpponents: Seat[] = [];
  for (let i = 0; i < s.n; i++) {
    if (i !== shooter && !s.fleets[i]!.eliminated) {
      aliveOpponents.push(i);
    }
  }
  if (aliveOpponents.length === 0) return null;
  if (aliveOpponents.length === 1) return aliveOpponents[0]!;

  // Prioritize opponents who already have unsunk hits (finish wounded opponents)
  const withHits = aliveOpponents.filter((opp) => getUnsunkHits(s.fleets[opp]!).length > 0);
  if (withHits.length > 0) {
    return pickRandom(withHits, rng);
  }

  // Otherwise pick opponent with fewest ships afloat to eliminate players faster
  let minAfloat = Infinity;
  let bestOpponents: Seat[] = [];
  for (const opp of aliveOpponents) {
    const afloat = countShipsAfloat(s.fleets[opp]!);
    if (afloat < minAfloat) {
      minAfloat = afloat;
      bestOpponents = [opp];
    } else if (afloat === minAfloat) {
      bestOpponents.push(opp);
    }
  }
  return pickRandom(bestOpponents, rng);
}

// ---- Bot strategies ----------------------------------------------------------------------------

export function easyShot(gridSize: number, targetFleet: PlayerFleetState, rng: Rng): { r: number; c: number } {
  const unshot = getUnshotCells(gridSize, targetFleet.shotsReceived);
  return pickRandom(unshot, rng);
}

export function normalShot(gridSize: number, targetFleet: PlayerFleetState, rng: Rng): { r: number; c: number } {
  const unshot = getUnshotCells(gridSize, targetFleet.shotsReceived);
  const unsunkHits = getUnsunkHits(targetFleet);

  if (unsunkHits.length > 0) {
    // Target mode: find unshot orthogonal neighbors of unsunk hits
    const candidates: { r: number; c: number }[] = [];

    // If multiple hits exist, check if they form a line
    if (unsunkHits.length >= 2) {
      const sameRow = unsunkHits.every((h) => h.r === unsunkHits[0]!.r);
      const sameCol = unsunkHits.every((h) => h.c === unsunkHits[0]!.c);
      if (sameRow) {
        const r = unsunkHits[0]!.r;
        const cols = unsunkHits.map((h) => h.c).sort((a, b) => a - b);
        const minC = cols[0]!;
        const maxC = cols[cols.length - 1]!;
        if (minC > 0 && !isShot(targetFleet.shotsReceived, r, minC - 1)) {
          candidates.push({ r, c: minC - 1 });
        }
        if (maxC < gridSize - 1 && !isShot(targetFleet.shotsReceived, r, maxC + 1)) {
          candidates.push({ r, c: maxC + 1 });
        }
      } else if (sameCol) {
        const c = unsunkHits[0]!.c;
        const rows = unsunkHits.map((h) => h.r).sort((a, b) => a - b);
        const minR = rows[0]!;
        const maxR = rows[rows.length - 1]!;
        if (minR > 0 && !isShot(targetFleet.shotsReceived, minR - 1, c)) {
          candidates.push({ r: minR - 1, c });
        }
        if (maxR < gridSize - 1 && !isShot(targetFleet.shotsReceived, maxR + 1, c)) {
          candidates.push({ r: maxR + 1, c });
        }
      }
    }

    if (candidates.length === 0) {
      for (const h of unsunkHits) {
        const deltas = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        for (const [dr, dc] of deltas) {
          const nr = h.r + dr!;
          const nc = h.c + dc!;
          if (nr >= 0 && nr < gridSize && nc >= 0 && nc < gridSize && !isShot(targetFleet.shotsReceived, nr, nc)) {
            candidates.push({ r: nr, c: nc });
          }
        }
      }
    }

    if (candidates.length > 0) {
      return pickRandom(candidates, rng);
    }
  }

  // Hunt mode: parity checkerboard (r + c) % 2 === 0
  const parityCells = unshot.filter((cell) => (cell.r + cell.c) % 2 === 0);
  if (parityCells.length > 0) {
    return pickRandom(parityCells, rng);
  }
  return pickRandom(unshot, rng);
}

export function hardShot(
  gridSize: number,
  allowTouch: boolean,
  targetFleet: PlayerFleetState,
  rng: Rng,
): { r: number; c: number } {
  const unshot = getUnshotCells(gridSize, targetFleet.shotsReceived);
  if (unshot.length === 0) return { r: 0, c: 0 };

  const sunk = getSunkShips(targetFleet);
  const sunkShipIds = new Set(sunk.map((s) => s.id));
  const fullSpecs = getFleetSpec(gridSize);
  const remainingSpecs = fullSpecs.filter((_, id) => !sunkShipIds.has(id));

  const unsunkHits = getUnsunkHits(targetFleet);
  const hasUnsunkHits = unsunkHits.length > 0;

  // Build forbidden cells (misses, sunk ships, and if allowTouch===false, surrounding cells of sunk ships)
  const forbidden = new Set<string>();
  for (const s of targetFleet.shotsReceived) {
    if (!s.hit) forbidden.add(`${s.row},${s.col}`);
  }
  for (const s of sunk) {
    for (const cell of getShipCells(s)) {
      forbidden.add(`${cell.row},${cell.col}`);
      if (!allowTouch) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = cell.row + dr;
            const nc = cell.col + dc;
            if (nr >= 0 && nr < gridSize && nc >= 0 && nc < gridSize) {
              forbidden.add(`${nr},${nc}`);
            }
          }
        }
      }
    }
  }

  // Density map for unshot cells
  const density: number[][] = Array.from({ length: gridSize }, () => new Array(gridSize).fill(0));

  for (const spec of remainingSpecs) {
    const L = spec.size;

    // Horizontal
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c <= gridSize - L; c++) {
        let valid = true;
        let hitsCovered = 0;
        for (let i = 0; i < L; i++) {
          const key = `${r},${c + i}`;
          if (forbidden.has(key)) {
            valid = false;
            break;
          }
          const shot = targetFleet.shotsReceived.find((sh) => sh.row === r && sh.col === c + i);
          if (shot) {
            if (shot.hit) hitsCovered++;
            else {
              valid = false;
              break;
            }
          }
        }

        if (valid) {
          if (hasUnsunkHits && hitsCovered === 0) {
            // In target mode, placements that cover none of the hits are ignored
            continue;
          }
          const baseWeight = hasUnsunkHits ? Math.pow(100, hitsCovered) : 1;
          for (let i = 0; i < L; i++) {
            const cr = r;
            const cc = c + i;
            if (!isShot(targetFleet.shotsReceived, cr, cc)) {
              let w = baseWeight;
              // If adjacent to a known hit, give strong bonus
              if (hasUnsunkHits) {
                const isAdj = unsunkHits.some((h) => Math.abs(h.r - cr) + Math.abs(h.c - cc) === 1);
                if (isAdj) w *= 5;
              }
              density[cr]![cc]! += w;
            }
          }
        }
      }
    }

    // Vertical
    for (let r = 0; r <= gridSize - L; r++) {
      for (let c = 0; c < gridSize; c++) {
        let valid = true;
        let hitsCovered = 0;
        for (let i = 0; i < L; i++) {
          const key = `${r + i},${c}`;
          if (forbidden.has(key)) {
            valid = false;
            break;
          }
          const shot = targetFleet.shotsReceived.find((sh) => sh.row === r + i && sh.col === c);
          if (shot) {
            if (shot.hit) hitsCovered++;
            else {
              valid = false;
              break;
            }
          }
        }

        if (valid) {
          if (hasUnsunkHits && hitsCovered === 0) {
            continue;
          }
          const baseWeight = hasUnsunkHits ? Math.pow(100, hitsCovered) : 1;
          for (let i = 0; i < L; i++) {
            const cr = r + i;
            const cc = c;
            if (!isShot(targetFleet.shotsReceived, cr, cc)) {
              let w = baseWeight;
              if (hasUnsunkHits) {
                const isAdj = unsunkHits.some((h) => Math.abs(h.r - cr) + Math.abs(h.c - cc) === 1);
                if (isAdj) w *= 5;
              }
              density[cr]![cc]! += w;
            }
          }
        }
      }
    }
  }

  // Parity enhancement when hunting (no unsunk hits)
  if (!hasUnsunkHits && remainingSpecs.length > 0) {
    const minSize = Math.min(...remainingSpecs.map((s) => s.size));
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if ((r + c) % minSize !== 0) {
          // In hunt mode, only parity cells are shot
          density[r]![c] = 0;
        }
      }
    }
  }

  // Find max density unshot cell
  let maxScore = -1;
  let bestCells: { r: number; c: number }[] = [];
  for (const cell of unshot) {
    const score = density[cell.r]![cell.c]!;
    if (score > maxScore) {
      maxScore = score;
      bestCells = [cell];
    } else if (score > 0 && Math.abs(score - maxScore) < 1e-6) {
      bestCells.push(cell);
    }
  }

  if (bestCells.length > 0 && maxScore > 0) {
    return pickRandom(bestCells, rng);
  }
  return normalShot(gridSize, targetFleet, rng);
}

export function botMove(s: BSState, seat: Seat, level: BotLevel, rng: Rng): BSAction | null {
  // Placement phase
  if (s.phase === 'placement') {
    const fleet = s.fleets[seat];
    if (fleet && !fleet.ready) {
      return { type: 'ready', fleet: botPlacement(s, rng) };
    }
    return null;
  }

  // Battle phase
  if (s.phase === 'battle') {
    if (seat !== s.turn) return null;
    const targetSeat = pickTargetOpponent(s, seat, rng);
    if (targetSeat === null) return null;
    const targetFleet = s.fleets[targetSeat]!;

    let shot: { r: number; c: number };
    if (level === 'easy') {
      shot = easyShot(s.gridSize, targetFleet, rng);
    } else if (level === 'normal') {
      shot = normalShot(s.gridSize, targetFleet, rng);
    } else {
      shot = hardShot(s.gridSize, s.allowTouch, targetFleet, rng);
    }

    return {
      type: 'shoot',
      target: targetSeat,
      row: shot.r,
      col: shot.c,
    };
  }

  return null;
}
