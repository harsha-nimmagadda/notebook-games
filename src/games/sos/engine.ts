/** SOS rules. Pure, deterministic. */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, clampInt, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

export type SOSLetter = 'S' | 'O';

export interface SOSSettings {
  /** Grid dimension (size × size). 5, 6, 8, 10. */
  size: number;
  /** Extra turn after scoring (default true). */
  extraTurn: boolean;
  /** Seconds per move, 0 = no limit. 0, 15, 30. */
  turnSec: number;
}

export const SIZES = [5, 6, 8, 10] as const;
export const TURN_SECS = [0, 15, 30] as const;

export const DEFAULT_SETTINGS: SOSSettings = {
  size: 6,
  extraTurn: true,
  turnSec: 0,
};

export function parseSettings(x: unknown): SOSSettings {
  const o = isObj(x) ? x : {};
  const s = clampInt(o.size, 5, 10, DEFAULT_SETTINGS.size);
  const size = (SIZES as readonly number[]).includes(s) ? s : DEFAULT_SETTINGS.size;
  const turn = clampInt(o.turnSec, 0, 60, 0);
  const turnSec = (TURN_SECS as readonly number[]).includes(turn) ? turn : 0;
  const extraTurn = bool(o.extraTurn, DEFAULT_SETTINGS.extraTurn);
  return { size, extraTurn, turnSec };
}

export interface SOSLine {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
  r3: number;
  c3: number;
  seat: Seat;
}

export interface SOSMoveRecord {
  row: number;
  col: number;
  letter: SOSLetter;
  seat: Seat;
}

export interface SOSBestMove extends SOSMoveRecord {
  /** SOS lines completed by that one move. */
  count: number;
}

export interface SOSState {
  size: number;
  n: number;
  extraTurn: boolean;
  /** Flattened row-major grid: '' | 'S' | 'O'. */
  grid: string[];
  /** Seat that placed each letter, or -1 for empty cells. */
  owners: number[];
  /** Scored SOS lines so far. */
  lines: SOSLine[];
  /** Current scores per seat. */
  scores: number[];
  /** Seat whose turn it is. */
  turn: Seat;
  /** Last move made. */
  lastMove: SOSMoveRecord | null;
  /** SOS lines scored on the last move. */
  lastLines: SOSLine[];
  /** Highest-scoring single move so far (for the results panel). */
  best: SOSBestMove | null;
  moves: number;
  turnMs: number;
  turnStart: number;
  rng: number;
}

export type SOSView = Omit<SOSState, 'turnStart' | 'rng'>;

export interface SOSAction {
  row: number;
  col: number;
  letter: SOSLetter;
}

// ---- geometry and scoring ----------------------------------------------------------------------

export const cellIndex = (size: number, r: number, c: number): number => r * size + c;

export const isOver = (v: { grid: readonly string[] }): boolean => v.grid.every((c) => c !== '');

const DIRS: readonly [number, number][] = [
  [0, 1],   // East
  [0, -1],  // West
  [1, 0],   // South
  [-1, 0],  // North
  [1, 1],   // South-East
  [-1, -1], // North-West
  [1, -1],  // South-West
  [-1, 1],  // North-East
];

/**
 * Finds all newly completed SOS lines created by placing `letter` at `(row, col)`.
 * Canonical endpoints: (r1, c1) is always strictly before (r3, c3) in reading order.
 */
export function findNewLines(
  grid: readonly string[],
  size: number,
  row: number,
  col: number,
  letter: SOSLetter,
  seat: Seat,
): SOSLine[] {
  const lines: SOSLine[] = [];

  if (letter === 'O') {
    // 'O' is the center of the SOS. Check the 4 bidirectional axes.
    const axes: readonly [number, number][] = [
      [0, 1],  // horizontal: (r, c-1) and (r, c+1)
      [1, 0],  // vertical: (r-1, c) and (r+1, c)
      [1, 1],  // diagonal \: (r-1, c-1) and (r+1, c+1)
      [1, -1], // diagonal /: (r-1, c+1) and (r+1, c-1)
    ];

    for (const [dr, dc] of axes) {
      const r1 = row - dr;
      const c1 = col - dc;
      const r3 = row + dr;
      const c3 = col + dc;
      if (r1 >= 0 && r1 < size && c1 >= 0 && c1 < size && r3 >= 0 && r3 < size && c3 >= 0 && c3 < size) {
        if (grid[cellIndex(size, r1, c1)] === 'S' && grid[cellIndex(size, r3, c3)] === 'S') {
          // Normalize so (r1, c1) <= (r3, c3)
          let startR = r1;
          let startC = c1;
          let endR = r3;
          let endC = c3;
          if (startR > endR || (startR === endR && startC > endC)) {
            startR = r3;
            startC = c3;
            endR = r1;
            endC = c1;
          }
          lines.push({ r1: startR, c1: startC, r2: row, c2: col, r3: endR, c3: endC, seat });
        }
      }
    }
  } else {
    // letter === 'S': The new 'S' is an endpoint. Check all 8 directions for 'O' then 'S'.
    for (const [dr, dc] of DIRS) {
      const r2 = row + dr;
      const c2 = col + dc;
      const r3 = row + 2 * dr;
      const c3 = col + 2 * dc;
      if (r3 >= 0 && r3 < size && c3 >= 0 && c3 < size) {
        if (grid[cellIndex(size, r2, c2)] === 'O' && grid[cellIndex(size, r3, c3)] === 'S') {
          let startR = row;
          let startC = col;
          let endR = r3;
          let endC = c3;
          if (startR > endR || (startR === endR && startC > endC)) {
            startR = r3;
            startC = c3;
            endR = row;
            endC = col;
          }
          lines.push({ r1: startR, c1: startC, r2, c2, r3: endR, c3: endC, seat });
        }
      }
    }
  }

  return lines;
}

// ---- rules -------------------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: SOSSettings, seed: number, now: number): SOSState {
  const { size, extraTurn, turnSec } = settings;
  const total = size * size;
  return {
    size,
    n: players.length,
    extraTurn,
    grid: new Array<string>(total).fill(''),
    owners: new Array<number>(total).fill(-1),
    lines: [],
    scores: new Array<number>(players.length).fill(0),
    turn: makeRng(seed).int(players.length),
    lastMove: null,
    lastLines: [],
    best: null,
    moves: 0,
    turnMs: turnSec * 1000,
    turnStart: now,
    rng: seed,
  };
}

export function applyMove(s: SOSState, row: number, col: number, letter: SOSLetter, now: number): SOSState | null {
  if (isOver(s)) return null;
  if (!isInt(row, 0, s.size - 1) || !isInt(col, 0, s.size - 1)) return null;
  if (letter !== 'S' && letter !== 'O') return null;

  const idx = cellIndex(s.size, row, col);
  if (s.grid[idx] !== '') return null; // cell already occupied

  const grid = s.grid.slice();
  grid[idx] = letter;
  const owners = s.owners.slice();
  owners[idx] = s.turn;

  const newLines = findNewLines(grid, s.size, row, col, letter, s.turn);
  const scored = newLines.length > 0;

  const scores = s.scores.slice();
  if (scored) {
    scores[s.turn] = (scores[s.turn] ?? 0) + newLines.length;
  }

  const nextTurn = scored && s.extraTurn ? s.turn : (s.turn + 1) % s.n;

  return {
    ...s,
    grid,
    owners,
    lines: newLines.length > 0 ? [...s.lines, ...newLines] : s.lines,
    scores,
    turn: nextTurn,
    lastMove: { row, col, letter, seat: s.turn },
    lastLines: newLines,
    best: newLines.length > (s.best?.count ?? 0) ? { row, col, letter, seat: s.turn, count: newLines.length } : s.best,
    moves: s.moves + 1,
    turnStart: now,
  };
}

function summary(v: SOSView): ViewSummary {
  const sc = v.scores;
  if (isOver(v)) {
    const best = Math.max(...sc);
    const winners = sc.flatMap((x, i) => (x === best ? [i] : []));
    const ranked = sc
      .slice()
      .sort((a, b) => b - a)
      .join(' – ');
    return {
      toAct: [],
      scores: sc,
      outcome: {
        winners: winners.length === v.n ? [] : winners,
        text: `Final score: ${ranked}`,
      },
    };
  }
  return { toAct: [v.turn], scores: sc, outcome: null };
}

function isValidLine(l: unknown, grid: readonly unknown[], size: number, n: number): l is SOSLine {
  if (!isObj(l)) return false;
  if (
    !isInt(l.r1, 0, size - 1) ||
    !isInt(l.c1, 0, size - 1) ||
    !isInt(l.r2, 0, size - 1) ||
    !isInt(l.c2, 0, size - 1) ||
    !isInt(l.r3, 0, size - 1) ||
    !isInt(l.c3, 0, size - 1) ||
    !isInt(l.seat, 0, n - 1)
  ) {
    return false;
  }
  // Must be a real S-O-S: the middle cell is the midpoint of two distinct ends, and the letters match the grid.
  if (l.r1 + l.r3 !== 2 * l.r2 || l.c1 + l.c3 !== 2 * l.c2) return false;
  if (Math.abs(l.r3 - l.r1) > 2 || Math.abs(l.c3 - l.c1) > 2) return false;
  if (l.r1 === l.r3 && l.c1 === l.c3) return false;
  return (
    grid[cellIndex(size, l.r1, l.c1)] === 'S' &&
    grid[cellIndex(size, l.r2, l.c2)] === 'O' &&
    grid[cellIndex(size, l.r3, l.c3)] === 'S'
  );
}

function isValidMove(m: unknown, size: number, n: number): m is SOSMoveRecord {
  if (m === null) return true;
  if (!isObj(m)) return false;
  return (
    isInt(m.row, 0, size - 1) &&
    isInt(m.col, 0, size - 1) &&
    (m.letter === 'S' || m.letter === 'O') &&
    isInt(m.seat, 0, n - 1)
  );
}

function parseView(x: unknown): SOSView | null {
  if (!isObj(x)) return null;
  const { size, n, extraTurn, moves, turnMs, turn } = x;
  if (!isInt(size, 5, 10) || !isInt(n, 2, 6)) return null;
  if (typeof extraTurn !== 'boolean') return null;
  if (!isInt(turn, 0, n - 1) || !isInt(moves, 0, 100_000) || !isInt(turnMs, 0, 600_000)) return null;

  const total = size * size;
  if (
    !Array.isArray(x.grid) ||
    x.grid.length !== total ||
    !x.grid.every((c) => c === '' || c === 'S' || c === 'O')
  ) {
    return null;
  }
  if (!isIntArray(x.owners, total, -1, n - 1)) return null;
  // A cell has an owner exactly when it holds a letter.
  if (!x.grid.every((c, i) => (c === '') === ((x.owners as number[])[i] === -1))) return null;
  if (!isIntArray(x.scores, n, 0, 10_000)) return null;

  if (!Array.isArray(x.lines) || !x.lines.every((l) => isValidLine(l, x.grid as string[], size, n))) return null;
  if (!Array.isArray(x.lastLines) || !x.lastLines.every((l) => isValidLine(l, x.grid as string[], size, n))) return null;
  if (!isValidMove(x.lastMove, size, n)) return null;

  // Cosmetic only: a missing or malformed best move is dropped rather than rejecting the view.
  const b = x.best;
  const best = isObj(b) && isInt(b.count, 1, 8) && isValidMove(b, size, n) ? (b as unknown as SOSBestMove) : null;

  return {
    size,
    n,
    extraTurn,
    grid: x.grid as string[],
    owners: x.owners,
    lines: x.lines as SOSLine[],
    scores: x.scores,
    turn,
    lastMove: x.lastMove as SOSMoveRecord | null,
    lastLines: x.lastLines as SOSLine[],
    best,
    moves,
    turnMs,
  };
}

export const engine: GameEngine<SOSState, SOSAction, SOSView, SOSSettings> = {
  init,
  parseAction: (x) => {
    if (!isObj(x)) return null;
    if (isInt(x.row, 0, 20) && isInt(x.col, 0, 20) && (x.letter === 'S' || x.letter === 'O')) {
      return { row: x.row, col: x.col, letter: x.letter };
    }
    return null;
  },
  apply(s, seat, a, now) {
    if (seat !== s.turn) return null;
    return applyMove(s, a.row, a.col, a.letter, now);
  },
  tick(s, now) {
    if (s.turnMs <= 0 || isOver(s) || now - s.turnStart < s.turnMs) return null;
    // Out of time: a random move is played for the player.
    const r = makeRng(s.rng);
    const free: number[] = [];
    for (let i = 0; i < s.grid.length; i++) {
      if (s.grid[i] === '') free.push(i);
    }
    if (free.length === 0) return null;
    const chosen = free[r.int(free.length)]!;
    const row = Math.floor(chosen / s.size);
    const col = chosen % s.size;
    const letter: SOSLetter = r.next() < 0.5 ? 'S' : 'O';
    const next = applyMove(s, row, col, letter, now);
    return next && { ...next, rng: r.state() };
  },
  view: (s) => {
    const { turnStart: _t, rng: _r, ...v } = s;
    // Fresh copies so a view never aliases engine state.
    return JSON.parse(JSON.stringify(v)) as SOSView;
  },
  parseView,
  summary,
  bot: (s, seat, level, rng) => (seat === s.turn ? botMove(s, level, rng) : null),
  botDelayMs: 400,
};
