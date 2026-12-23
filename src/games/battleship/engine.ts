/**
 * Battleship engine: pure, deterministic rules.
 * 2–4 players free-for-all with hidden information.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, clampInt, isInt, isObj } from '../util';
import { botMove } from './bot';

export interface ShipSpec {
  name: string;
  size: number;
}

export const CLASSIC_FLEET: readonly ShipSpec[] = [
  { name: 'Carrier', size: 5 },
  { name: 'Battleship', size: 4 },
  { name: 'Cruiser', size: 3 },
  { name: 'Submarine', size: 3 },
  { name: 'Destroyer', size: 2 },
];

export const SMALL_FLEET: readonly ShipSpec[] = [
  { name: 'Battleship', size: 4 },
  { name: 'Cruiser', size: 3 },
  { name: 'Submarine', size: 3 },
  { name: 'Destroyer', size: 2 },
];

export function getFleetSpec(gridSize: number): readonly ShipSpec[] {
  return gridSize === 8 ? SMALL_FLEET : CLASSIC_FLEET;
}

export interface PlacedShip {
  id: number;
  name: string;
  size: number;
  row: number;
  col: number;
  horizontal: boolean;
}

export interface ShotRecord {
  row: number;
  col: number;
  hit: boolean;
  shooter: Seat;
  shipId?: number; // ship that was hit, if any
}

export interface BSSettings {
  gridSize: 8 | 10;
  allowTouch: boolean;
  salvo: boolean;
  extraShotOnHit: boolean;
}

export const DEFAULT_SETTINGS: BSSettings = {
  gridSize: 10,
  allowTouch: false,
  salvo: false,
  extraShotOnHit: false,
};

export function parseSettings(x: unknown): BSSettings {
  const o = isObj(x) ? x : {};
  const s = clampInt(o.gridSize, 8, 10, DEFAULT_SETTINGS.gridSize);
  const gridSize: 8 | 10 = s === 8 ? 8 : 10;
  return {
    gridSize,
    allowTouch: bool(o.allowTouch, DEFAULT_SETTINGS.allowTouch),
    salvo: bool(o.salvo, DEFAULT_SETTINGS.salvo),
    extraShotOnHit: bool(o.extraShotOnHit, DEFAULT_SETTINGS.extraShotOnHit),
  };
}

export interface PlayerFleetState {
  seat: Seat;
  ready: boolean;
  eliminated: boolean;
  ships: PlacedShip[];
  shotsReceived: ShotRecord[];
}

export interface ShotFeedback {
  shooter: Seat;
  target: Seat;
  row: number;
  col: number;
  hit: boolean;
  sunkShipName?: string;
  eliminatedSeat?: Seat;
}

export interface BSState {
  gridSize: number;
  allowTouch: boolean;
  salvo: boolean;
  extraShotOnHit: boolean;
  n: number;
  phase: 'placement' | 'battle' | 'over';
  turn: Seat;
  shotsRemaining: number;
  fleets: PlayerFleetState[];
  winner: Seat | null;
  lastFeedback?: ShotFeedback;
  moves: number;
  rng: number;
}

/** Player's view of an opponent board. */
export interface OpponentView {
  seat: Seat;
  ready: boolean;
  eliminated: boolean;
  shipsAfloat: number;
  shotsReceived: ShotRecord[];
  sunkShips: PlacedShip[];
}

/** What a player sees. Un-sunk opponent ships are completely hidden. */
export interface BSView {
  gridSize: number;
  allowTouch: boolean;
  salvo: boolean;
  extraShotOnHit: boolean;
  n: number;
  phase: 'placement' | 'battle' | 'over';
  turn: Seat;
  shotsRemaining: number;
  /** The viewing seat (or null if omniscient). */
  viewer: Seat | null;
  /** Full fleet of the viewer (or null if viewer is a spectator and game is ongoing). */
  myFleet: PlayerFleetState | null;
  /** Opponent views. Sunk ships are visible; living unhit ships are never included. */
  opponents: OpponentView[];
  /** When viewer is null (omniscient / over), all fleets are visible. */
  allFleets?: PlayerFleetState[];
  winner: Seat | null;
  lastFeedback?: ShotFeedback;
  moves: number;
}

export type BSAction =
  | { type: 'ready'; fleet: PlacedShip[] }
  | { type: 'shoot'; target: Seat; row: number; col: number };

// ---- Geometry and placement validation ---------------------------------------------------------

export function getShipCells(ship: PlacedShip): { row: number; col: number }[] {
  const cells: { row: number; col: number }[] = [];
  for (let i = 0; i < ship.size; i++) {
    cells.push({
      row: ship.horizontal ? ship.row : ship.row + i,
      col: ship.horizontal ? ship.col + i : ship.col,
    });
  }
  return cells;
}

export function validateFleet(fleet: PlacedShip[], gridSize: number, allowTouch: boolean): boolean {
  const specs = getFleetSpec(gridSize);
  if (!Array.isArray(fleet) || fleet.length !== specs.length) return false;

  // Check matching specs
  const matched = new Set<number>();
  for (const ship of fleet) {
    if (!isInt(ship.id, 0, specs.length - 1) || matched.has(ship.id)) return false;
    matched.add(ship.id);
    const spec = specs[ship.id]!;
    if (ship.size !== spec.size || ship.name !== spec.name) return false;
    if (typeof ship.horizontal !== 'boolean') return false;
    if (!isInt(ship.row, 0, gridSize - 1) || !isInt(ship.col, 0, gridSize - 1)) return false;

    // Bounds check
    if (ship.horizontal) {
      if (ship.col + ship.size > gridSize) return false;
    } else {
      if (ship.row + ship.size > gridSize) return false;
    }
  }

  // Check overlaps and touching
  for (let i = 0; i < fleet.length; i++) {
    const s1 = fleet[i]!;
    const c1 = getShipCells(s1);
    for (let j = i + 1; j < fleet.length; j++) {
      const s2 = fleet[j]!;
      const c2 = getShipCells(s2);
      for (const p1 of c1) {
        for (const p2 of c2) {
          const dr = Math.abs(p1.row - p2.row);
          const dc = Math.abs(p1.col - p2.col);
          if (dr === 0 && dc === 0) return false; // overlap
          if (!allowTouch && dr <= 1 && dc <= 1) return false; // touch
        }
      }
    }
  }

  return true;
}

export function canPlaceShip(
  ship: PlacedShip,
  existing: PlacedShip[],
  gridSize: number,
  allowTouch: boolean,
): boolean {
  if (ship.horizontal) {
    if (ship.row < 0 || ship.row >= gridSize || ship.col < 0 || ship.col + ship.size > gridSize) return false;
  } else {
    if (ship.col < 0 || ship.col >= gridSize || ship.row < 0 || ship.row + ship.size > gridSize) return false;
  }
  const c1 = getShipCells(ship);
  for (const s2 of existing) {
    if (s2.id === ship.id) continue;
    const c2 = getShipCells(s2);
    for (const p1 of c1) {
      for (const p2 of c2) {
        const dr = Math.abs(p1.row - p2.row);
        const dc = Math.abs(p1.col - p2.col);
        if (dr === 0 && dc === 0) return false;
        if (!allowTouch && dr <= 1 && dc <= 1) return false;
      }
    }
  }
  return true;
}

export function generateRandomFleet(gridSize: number, allowTouch: boolean, rng: { int(n: number): number }): PlacedShip[] {
  const specs = getFleetSpec(gridSize);
  for (let attempt = 0; attempt < 500; attempt++) {
    const placed: PlacedShip[] = [];
    let ok = true;
    for (let id = 0; id < specs.length; id++) {
      const spec = specs[id]!;
      let placedOne = false;
      for (let tries = 0; tries < 200; tries++) {
        const horizontal = rng.int(2) === 0;
        const maxR = horizontal ? gridSize : gridSize - spec.size + 1;
        const maxC = horizontal ? gridSize - spec.size + 1 : gridSize;
        const row = rng.int(maxR);
        const col = rng.int(maxC);
        const candidate: PlacedShip = { id, name: spec.name, size: spec.size, row, col, horizontal };
        if (canPlaceShip(candidate, placed, gridSize, allowTouch)) {
          placed.push(candidate);
          placedOne = true;
          break;
        }
      }
      if (!placedOne) {
        ok = false;
        break;
      }
    }
    if (ok) return placed;
  }
  // Fallback default deterministic grid placement if dense
  const fallback: PlacedShip[] = [];
  for (let id = 0; id < specs.length; id++) {
    fallback.push({
      id,
      name: specs[id]!.name,
      size: specs[id]!.size,
      row: id * (allowTouch ? 1 : 2),
      col: 0,
      horizontal: true,
    });
  }
  return fallback;
}

export function isShipSunk(ship: PlacedShip, shots: readonly ShotRecord[]): boolean {
  const cells = getShipCells(ship);
  return cells.every((cell) =>
    shots.some((s) => s.hit && s.row === cell.row && s.col === cell.col),
  );
}

export function countShipsAfloat(fleet: PlayerFleetState): number {
  if (fleet.ships.length === 0) return 0;
  return fleet.ships.filter((ship) => !isShipSunk(ship, fleet.shotsReceived)).length;
}

export function getSunkShips(fleet: PlayerFleetState): PlacedShip[] {
  return fleet.ships.filter((ship) => isShipSunk(ship, fleet.shotsReceived));
}

export function nextAliveSeat(fleets: readonly PlayerFleetState[], current: Seat): Seat {
  const n = fleets.length;
  for (let i = 1; i <= n; i++) {
    const candidate = (current + i) % n;
    if (!fleets[candidate]!.eliminated) return candidate;
  }
  return current;
}

// ---- Engine contract ---------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: BSSettings, seed: number, _now: number): BSState {
  const n = players.length;
  const fleets: PlayerFleetState[] = players.map((p) => ({
    seat: p.seat,
    ready: false,
    eliminated: false,
    ships: [],
    shotsReceived: [],
  }));

  return {
    gridSize: settings.gridSize,
    allowTouch: settings.allowTouch,
    salvo: settings.salvo,
    extraShotOnHit: settings.extraShotOnHit,
    n,
    phase: 'placement',
    turn: 0,
    shotsRemaining: 1,
    fleets,
    winner: null,
    moves: 0,
    rng: seed,
  };
}

export function parseAction(x: unknown): BSAction | null {
  if (!isObj(x) || typeof x.type !== 'string') return null;
  if (x.type === 'ready') {
    if (!Array.isArray(x.fleet) || x.fleet.length > CLASSIC_FLEET.length) return null;
    const fleet: PlacedShip[] = [];
    for (const item of x.fleet) {
      if (!isObj(item)) return null;
      if (!isInt(item.id, 0, CLASSIC_FLEET.length - 1)) return null;
      if (typeof item.name !== 'string' || item.name.length > 20) return null;
      if (!isInt(item.size, 1, 5)) return null;
      if (!isInt(item.row, 0, 9) || !isInt(item.col, 0, 9)) return null;
      if (typeof item.horizontal !== 'boolean') return null;
      fleet.push({
        id: item.id,
        name: item.name,
        size: item.size,
        row: item.row,
        col: item.col,
        horizontal: item.horizontal,
      });
    }
    return { type: 'ready', fleet };
  }
  if (x.type === 'shoot') {
    if (!isInt(x.target, 0, 3)) return null;
    if (!isInt(x.row, 0, 9) || !isInt(x.col, 0, 9)) return null;
    return { type: 'shoot', target: x.target, row: x.row, col: x.col };
  }
  return null;
}

export function apply(s: BSState, seat: Seat, a: BSAction, _now: number): BSState | null {
  if (s.phase === 'over') return null;

  // Placement phase
  if (s.phase === 'placement') {
    if (a.type !== 'ready') return null;
    const fleetState = s.fleets[seat];
    if (!fleetState || fleetState.ready) return null; // already ready or invalid seat
    if (!validateFleet(a.fleet, s.gridSize, s.allowTouch)) return null;

    const newFleets = s.fleets.map((f, i) =>
      i === seat ? { ...f, ready: true, ships: a.fleet.map((ship) => ({ ...ship })) } : f,
    );

    const allReady = newFleets.every((f) => f.ready);
    if (!allReady) {
      return {
        ...s,
        fleets: newFleets,
        moves: s.moves + 1,
      };
    }

    // All players ready -> start battle phase!
    const firstTurn = 0;
    const initialShots = s.salvo ? countShipsAfloat(newFleets[firstTurn]!) : 1;
    return {
      ...s,
      phase: 'battle',
      fleets: newFleets,
      turn: firstTurn,
      shotsRemaining: initialShots,
      moves: s.moves + 1,
    };
  }

  // Battle phase
  if (s.phase === 'battle') {
    if (a.type !== 'shoot') return null;
    if (seat !== s.turn) return null; // not your turn
    if (a.target === seat || a.target < 0 || a.target >= s.n) return null; // cannot shoot yourself or invalid seat
    const targetFleet = s.fleets[a.target];
    if (!targetFleet || targetFleet.eliminated) return null; // target already defeated
    if (!isInt(a.row, 0, s.gridSize - 1) || !isInt(a.col, 0, s.gridSize - 1)) return null; // out of bounds

    // Check if cell already shot
    if (targetFleet.shotsReceived.some((sh) => sh.row === a.row && sh.col === a.col)) {
      return null; // already shot this cell
    }

    // Determine hit or miss
    let hit = false;
    let hitShip: PlacedShip | undefined;
    for (const ship of targetFleet.ships) {
      const cells = getShipCells(ship);
      if (cells.some((c) => c.row === a.row && c.col === a.col)) {
        hit = true;
        hitShip = ship;
        break;
      }
    }

    const shotRecord: ShotRecord = {
      row: a.row,
      col: a.col,
      hit,
      shooter: seat,
      shipId: hitShip?.id,
    };

    const updatedTargetShots = [...targetFleet.shotsReceived, shotRecord];
    let sunkShipName: string | undefined;
    let targetEliminated = false;

    if (hit && hitShip) {
      // Check if newly sunk
      const wasSunk = isShipSunk(hitShip, targetFleet.shotsReceived);
      const nowSunk = isShipSunk(hitShip, updatedTargetShots);
      if (!wasSunk && nowSunk) {
        sunkShipName = hitShip.name;
      }
      // Check if all ships of target are now sunk
      const remainingAfloat = targetFleet.ships.filter((sh) => !isShipSunk(sh, updatedTargetShots)).length;
      if (remainingAfloat === 0) {
        targetEliminated = true;
      }
    }

    const newFleets = s.fleets.map((f, i) => {
      if (i === a.target) {
        return {
          ...f,
          shotsReceived: updatedTargetShots,
          eliminated: targetEliminated || f.eliminated,
        };
      }
      return f;
    });

    const feedback: ShotFeedback = {
      shooter: seat,
      target: a.target,
      row: a.row,
      col: a.col,
      hit,
      sunkShipName,
      eliminatedSeat: targetEliminated ? a.target : undefined,
    };

    // Check game over
    const aliveFleets = newFleets.filter((f) => !f.eliminated);
    if (aliveFleets.length <= 1) {
      const winner = aliveFleets.length === 1 ? aliveFleets[0]!.seat : null;
      return {
        ...s,
        phase: 'over',
        fleets: newFleets,
        winner,
        shotsRemaining: 0,
        lastFeedback: feedback,
        moves: s.moves + 1,
      };
    }

    // Turn / salvo calculation
    let nextTurn = s.turn;
    let nextShotsRemaining = s.shotsRemaining - 1;

    if (s.salvo) {
      if (s.extraShotOnHit && hit) {
        nextShotsRemaining += 1;
      }
      if (nextShotsRemaining <= 0) {
        nextTurn = nextAliveSeat(newFleets, s.turn);
        nextShotsRemaining = countShipsAfloat(newFleets[nextTurn]!);
      }
    } else {
      // Standard single shot
      if (s.extraShotOnHit && hit) {
        nextShotsRemaining = 1;
      } else {
        nextTurn = nextAliveSeat(newFleets, s.turn);
        nextShotsRemaining = 1;
      }
    }

    return {
      ...s,
      turn: nextTurn,
      shotsRemaining: nextShotsRemaining,
      fleets: newFleets,
      lastFeedback: feedback,
      moves: s.moves + 1,
    };
  }

  return null;
}

/** Shots on an opponent board without the ship id of hits on ships that are still afloat (it would link hit cells). */
function redactShots(f: PlayerFleetState): ShotRecord[] {
  const sunkIds = new Set(getSunkShips(f).map((sh) => sh.id));
  return f.shotsReceived.map((sh) =>
    sh.shipId !== undefined && !sunkIds.has(sh.shipId) ? { row: sh.row, col: sh.col, hit: sh.hit, shooter: sh.shooter } : sh,
  );
}

export function view(s: BSState, viewer: Seat | null): BSView {
  const isOver = s.phase === 'over';
  const isOmniscient = viewer === null || isOver;

  if (isOmniscient) {
    const opponents: OpponentView[] = s.fleets
      .filter((f) => viewer === null || f.seat !== viewer)
      .map((f) => ({
        seat: f.seat,
        ready: f.ready,
        eliminated: f.eliminated,
        shipsAfloat: countShipsAfloat(f),
        shotsReceived: f.shotsReceived,
        sunkShips: getSunkShips(f),
      }));
    return {
      gridSize: s.gridSize,
      allowTouch: s.allowTouch,
      salvo: s.salvo,
      extraShotOnHit: s.extraShotOnHit,
      n: s.n,
      phase: s.phase,
      turn: s.turn,
      shotsRemaining: s.shotsRemaining,
      viewer,
      myFleet: viewer !== null ? s.fleets[viewer] ?? null : null,
      opponents,
      allFleets: s.fleets,
      winner: s.winner,
      lastFeedback: s.lastFeedback,
      moves: s.moves,
    };
  }

  // Perspective of a specific player: hide unhit opponent ships!
  const myFleet = s.fleets[viewer] ?? null;
  const opponents: OpponentView[] = s.fleets
    .filter((f) => f.seat !== viewer)
    .map((f) => ({
      seat: f.seat,
      ready: f.ready,
      eliminated: f.eliminated,
      shipsAfloat: countShipsAfloat(f),
      shotsReceived: redactShots(f),
      sunkShips: getSunkShips(f),
    }));

  return {
    gridSize: s.gridSize,
    allowTouch: s.allowTouch,
    salvo: s.salvo,
    extraShotOnHit: s.extraShotOnHit,
    n: s.n,
    phase: s.phase,
    turn: s.turn,
    shotsRemaining: s.shotsRemaining,
    viewer,
    myFleet,
    opponents,
    winner: s.winner,
    lastFeedback: s.lastFeedback,
    moves: s.moves,
  };
}

function parseShips(x: unknown, gridSize: number): PlacedShip[] | null {
  if (!Array.isArray(x) || x.length > CLASSIC_FLEET.length) return null;
  const ships: PlacedShip[] = [];
  const ids = new Set<number>();
  for (const ship of x) {
    if (!isObj(ship)) return null;
    if (!isInt(ship.id, 0, CLASSIC_FLEET.length - 1) || ids.has(ship.id)) return null;
    ids.add(ship.id);
    if (typeof ship.name !== 'string' || ship.name.length > 20 || !isInt(ship.size, 1, 5)) return null;
    if (!isInt(ship.row, 0, gridSize - 1) || !isInt(ship.col, 0, gridSize - 1)) return null;
    if (typeof ship.horizontal !== 'boolean') return null;
    if ((ship.horizontal ? ship.col : ship.row) + ship.size > gridSize) return null;
    ships.push({ id: ship.id, name: ship.name, size: ship.size, row: ship.row, col: ship.col, horizontal: ship.horizontal });
  }
  return ships;
}

function parseShots(x: unknown, gridSize: number, n: number): ShotRecord[] | null {
  if (!Array.isArray(x) || x.length > gridSize * gridSize) return null;
  const seen = new Set<number>();
  const out: ShotRecord[] = [];
  for (const sh of x) {
    if (!isObj(sh)) return null;
    if (!isInt(sh.row, 0, gridSize - 1) || !isInt(sh.col, 0, gridSize - 1)) return null;
    if (typeof sh.hit !== 'boolean' || !isInt(sh.shooter, 0, n - 1)) return null;
    const key = sh.row * 16 + sh.col;
    if (seen.has(key)) return null;
    seen.add(key);
    out.push({
      row: sh.row,
      col: sh.col,
      hit: sh.hit,
      shooter: sh.shooter,
      shipId: isInt(sh.shipId, 0, CLASSIC_FLEET.length - 1) ? sh.shipId : undefined,
    });
  }
  return out;
}

function parseFleetState(x: unknown, gridSize: number, n: number): PlayerFleetState | null {
  if (!isObj(x)) return null;
  if (!isInt(x.seat, 0, n - 1)) return null;
  if (typeof x.ready !== 'boolean' || typeof x.eliminated !== 'boolean') return null;
  const ships = parseShips(x.ships, gridSize);
  const shotsReceived = parseShots(x.shotsReceived, gridSize, n);
  if (!ships || !shotsReceived) return null;
  return { seat: x.seat, ready: x.ready, eliminated: x.eliminated, ships, shotsReceived };
}

function parseFeedback(x: unknown, gridSize: number, n: number): ShotFeedback | undefined | null {
  if (x === undefined || x === null) return undefined;
  if (!isObj(x)) return null;
  if (!isInt(x.shooter, 0, n - 1) || !isInt(x.target, 0, n - 1)) return null;
  if (!isInt(x.row, 0, gridSize - 1) || !isInt(x.col, 0, gridSize - 1) || typeof x.hit !== 'boolean') return null;
  if (x.sunkShipName !== undefined && (typeof x.sunkShipName !== 'string' || x.sunkShipName.length > 20)) return null;
  if (x.eliminatedSeat !== undefined && !isInt(x.eliminatedSeat, 0, n - 1)) return null;
  return {
    shooter: x.shooter,
    target: x.target,
    row: x.row,
    col: x.col,
    hit: x.hit,
    sunkShipName: x.sunkShipName as string | undefined,
    eliminatedSeat: x.eliminatedSeat as number | undefined,
  };
}

export function parseView(x: unknown): BSView | null {
  if (!isObj(x)) return null;
  const { gridSize, n, phase, turn, moves, salvo, extraShotOnHit, allowTouch } = x;
  if (!isInt(gridSize, 8, 10) || (gridSize !== 8 && gridSize !== 10)) return null;
  if (!isInt(n, 2, 4)) return null;
  if (phase !== 'placement' && phase !== 'battle' && phase !== 'over') return null;
  if (!isInt(turn, 0, n - 1) || !isInt(moves, 0, 1e6)) return null;
  if (typeof salvo !== 'boolean' || typeof extraShotOnHit !== 'boolean' || typeof allowTouch !== 'boolean') return null;
  if (!isInt(x.shotsRemaining, 0, 100)) return null;

  const viewer = x.viewer === null ? null : isInt(x.viewer, 0, n - 1) ? x.viewer : null;
  if (x.viewer !== null && viewer === null) return null;

  if (!Array.isArray(x.opponents) || x.opponents.length > n) return null;
  const opponents: OpponentView[] = [];
  const oppSeats = new Set<number>();
  for (const opp of x.opponents) {
    if (!isObj(opp)) return null;
    if (!isInt(opp.seat, 0, n - 1) || oppSeats.has(opp.seat) || opp.seat === viewer) return null;
    oppSeats.add(opp.seat);
    if (typeof opp.ready !== 'boolean' || typeof opp.eliminated !== 'boolean') return null;
    if (!isInt(opp.shipsAfloat, 0, CLASSIC_FLEET.length)) return null;
    const shotsReceived = parseShots(opp.shotsReceived, gridSize, n);
    const sunkShips = parseShips(opp.sunkShips, gridSize);
    if (!shotsReceived || !sunkShips) return null;
    opponents.push({
      seat: opp.seat,
      ready: opp.ready,
      eliminated: opp.eliminated,
      shipsAfloat: opp.shipsAfloat,
      shotsReceived,
      sunkShips,
    });
  }

  let myFleet: PlayerFleetState | null = null;
  if (x.myFleet !== null && x.myFleet !== undefined) {
    myFleet = parseFleetState(x.myFleet, gridSize, n);
    if (!myFleet) return null;
  }

  let allFleets: PlayerFleetState[] | undefined;
  if (x.allFleets !== undefined) {
    if (!Array.isArray(x.allFleets) || x.allFleets.length !== n) return null;
    allFleets = [];
    for (const f of x.allFleets) {
      const pf = parseFleetState(f, gridSize, n);
      if (!pf || pf.seat !== allFleets.length) return null;
      allFleets.push(pf);
    }
  }

  const winner = x.winner === null || x.winner === undefined ? null : isInt(x.winner, 0, n - 1) ? x.winner : null;
  const lastFeedback = parseFeedback(x.lastFeedback, gridSize, n);
  if (lastFeedback === null) return null;

  return {
    gridSize,
    allowTouch,
    salvo,
    extraShotOnHit,
    n,
    phase,
    turn,
    shotsRemaining: x.shotsRemaining,
    viewer,
    myFleet,
    opponents,
    ...(allFleets ? { allFleets } : {}),
    winner,
    ...(lastFeedback ? { lastFeedback } : {}),
    moves,
  };
}

export function summary(v: BSView): ViewSummary {
  // Placement phase: everyone not ready is in toAct
  if (v.phase === 'placement') {
    const toAct: Seat[] = [];
    if (v.myFleet) {
      if (!v.myFleet.ready) toAct.push(v.myFleet.seat);
    }
    for (const opp of v.opponents) {
      if (!opp.ready && !toAct.includes(opp.seat)) toAct.push(opp.seat);
    }
    toAct.sort((a, b) => a - b);
    return {
      toAct,
      status: 'Fleet placement',
      outcome: null,
    };
  }

  // Ships afloat per player, shown as pips in the player strip.
  const total = getFleetSpec(v.gridSize).length;
  const pips = (afloat: number) => '\u25AE'.repeat(afloat) + '\u25AF'.repeat(Math.max(0, total - afloat));
  const scores: string[] = new Array(v.n).fill(pips(0));
  if (v.myFleet) {
    scores[v.myFleet.seat] = pips(countShipsAfloat(v.myFleet));
  }
  for (const opp of v.opponents) {
    scores[opp.seat] = pips(opp.shipsAfloat);
  }

  if (v.phase === 'over') {
    const winners = v.winner !== null ? [v.winner] : [];
    return {
      toAct: [],
      scores,
      status: 'Battle concluded',
      outcome: {
        winners,
        text: v.winner !== null ? 'Last fleet afloat rules the seas.' : 'All fleets sank!',
      },
    };
  }

  return {
    toAct: [v.turn],
    scores,
    status: v.shotsRemaining > 1 ? `Salvo: ${v.shotsRemaining} shots remaining` : undefined,
    outcome: null,
    // Pass & play: let the shooter watch their own shot land before the device changes hands.
    ...(v.lastFeedback && v.myFleet?.seat === v.lastFeedback.shooter ? { lingerMs: 1900 } : {}),
  };
}

export const engine: GameEngine<BSState, BSAction, BSView, BSSettings> = {
  init,
  parseAction,
  apply,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng) => botMove(s, seat, level, rng),
  botDelayMs: 400,
};
