/**
 * Ultimate Tic-Tac-Toe engine. Pure, deterministic.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';

export interface UTTTSettings {
  firstMove: 'alternate' | 'random';
}

export const FIRST_MOVES = ['alternate', 'random'] as const;

export const DEFAULT_SETTINGS: UTTTSettings = {
  firstMove: 'alternate',
};

export function parseSettings(x: unknown): UTTTSettings {
  const o = isObj(x) ? x : {};
  const firstMove = pick(o.firstMove, FIRST_MOVES, DEFAULT_SETTINGS.firstMove);
  return { firstMove };
}

export const LINES_3X3: readonly [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8], // rows
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8], // cols
  [0, 4, 8],
  [2, 4, 6], // diags
];

export interface UTTTState {
  /** 81 cells (9 boards x 9 cells): -1 (empty), 0 (seat 0), 1 (seat 1). */
  cells: number[];
  /** 9 small boards: -1 (open), 0 (won by seat 0), 1 (won by seat 1), 2 (draw/full). */
  boards: number[];
  /** For each won small board, the winning line [c1, c2, c3] of cell indices within that board (0..8), or null. */
  winLines: (number[] | null)[];
  /** Currently active board (0..8) or -1 if the player may choose any open board. */
  activeBoard: number;
  /** Whose turn it is now (0 or 1). */
  turn: Seat;
  /** Overall game winner: 0, 1, 2 for draw, or -1 if in progress. */
  winner: number;
  /** Winning boards in 3-in-a-row for the overall game: [b1, b2, b3] or null. */
  winningBoards: number[] | null;
  /** Last move played: { board: number, cell: number } or null. */
  lastMove: { board: number; cell: number } | null;
  moves: number;
  rng: number;
}

export type UTTTView = Omit<UTTTState, 'rng'>;

export type UTTTAction = { board: number; cell: number };

export function check3x3Win(grid: readonly number[]): { winner: Seat; line: [number, number, number] } | null {
  for (const line of LINES_3X3) {
    const v = grid[line[0]]!;
    if ((v === 0 || v === 1) && grid[line[1]] === v && grid[line[2]] === v) {
      return { winner: v as Seat, line };
    }
  }
  return null;
}

export function isBoardFull(cells: readonly number[], boardIndex: number): boolean {
  const start = boardIndex * 9;
  for (let i = 0; i < 9; i++) {
    if (cells[start + i] === -1) return false;
  }
  return true;
}

export function getLegalMoves(state: { cells: readonly number[]; boards: readonly number[]; activeBoard: number }): { board: number; cell: number }[] {
  const moves: { board: number; cell: number }[] = [];
  const { cells, boards, activeBoard } = state;

  if (activeBoard >= 0 && activeBoard < 9 && boards[activeBoard] === -1) {
    // Only in activeBoard
    const start = activeBoard * 9;
    for (let c = 0; c < 9; c++) {
      if (cells[start + c] === -1) {
        moves.push({ board: activeBoard, cell: c });
      }
    }
  } else {
    // Any open board
    for (let b = 0; b < 9; b++) {
      if (boards[b] === -1) {
        const start = b * 9;
        for (let c = 0; c < 9; c++) {
          if (cells[start + c] === -1) {
            moves.push({ board: b, cell: c });
          }
        }
      }
    }
  }

  return moves;
}

export function init(_players: PlayerInfo[], settings: UTTTSettings, seed: number, _now: number): UTTTState {
  const r = makeRng(seed);
  const turn: Seat = settings.firstMove === 'random' ? (r.int(2) as Seat) : 0;

  return {
    cells: new Array<number>(81).fill(-1),
    boards: new Array<number>(9).fill(-1),
    winLines: new Array<number[] | null>(9).fill(null),
    activeBoard: -1, // first player may choose any board
    turn,
    winner: -1,
    winningBoards: null,
    lastMove: null,
    moves: 0,
    rng: r.state(),
  };
}

export function applyMove(s: UTTTState, seat: Seat, board: number, cell: number): UTTTState | null {
  if (s.winner !== -1 || seat !== s.turn) return null;
  if (!isInt(board, 0, 8) || !isInt(cell, 0, 8)) return null;

  // Board must be open
  if (s.boards[board] !== -1) return null;

  // If specific board is required, must match
  if (s.activeBoard !== -1 && board !== s.activeBoard) return null;

  const idx = board * 9 + cell;
  if (s.cells[idx] !== -1) return null;

  const cells = s.cells.slice();
  cells[idx] = seat;

  const boards = s.boards.slice();
  const winLines = s.winLines.slice();

  // Check if small board is won
  const smallBoardCells = cells.slice(board * 9, board * 9 + 9);
  const smallWin = check3x3Win(smallBoardCells);
  if (smallWin) {
    boards[board] = seat;
    winLines[board] = [smallWin.line[0], smallWin.line[1], smallWin.line[2]];
  } else if (isBoardFull(cells, board)) {
    boards[board] = 2; // draw / full
  }

  // Check overall game win
  let winner = -1;
  let winningBoards: number[] | null = null;
  const macroWin = check3x3Win(boards);
  if (macroWin) {
    winner = macroWin.winner;
    winningBoards = [macroWin.line[0], macroWin.line[1], macroWin.line[2]];
  } else if (boards.every((b) => b !== -1)) {
    // All 9 boards finished without 3 in a row -> count boards
    let p0 = 0;
    let p1 = 0;
    for (const b of boards) {
      if (b === 0) p0++;
      else if (b === 1) p1++;
    }
    if (p0 > p1) winner = 0;
    else if (p1 > p0) winner = 1;
    else winner = 2; // draw
  }

  // Next active board is `cell` unless it is won or full
  let nextActive = -1;
  if (winner === -1) {
    if (boards[cell] === -1) {
      nextActive = cell;
    } else {
      nextActive = -1; // may play anywhere
    }
  }

  return {
    ...s,
    cells,
    boards,
    winLines,
    activeBoard: nextActive,
    turn: ((s.turn + 1) % 2) as Seat,
    winner,
    winningBoards,
    lastMove: { board, cell },
    moves: s.moves + 1,
  };
}

export function summary(v: UTTTView): ViewSummary {
  let p0 = 0;
  let p1 = 0;
  for (const b of v.boards) {
    if (b === 0) p0++;
    else if (b === 1) p1++;
  }
  const scores = [p0, p1];

  if (v.winner !== -1) {
    let winners: Seat[];
    let text: string;
    if (v.winner === 0) {
      winners = [0];
      text = v.winningBoards ? 'Blue won 3 boards in a row!' : `Blue won ${p0} boards to ${p1}`;
    } else if (v.winner === 1) {
      winners = [1];
      text = v.winningBoards ? 'Red won 3 boards in a row!' : `Red won ${p1} boards to ${p0}`;
    } else {
      winners = [];
      text = 'Draw (boards tied)';
    }
    return {
      toAct: [],
      scores,
      status: 'Game over',
      outcome: { winners, text },
    };
  }

  const activeText = v.activeBoard === -1 ? 'Any open board' : `Board ${v.activeBoard + 1}`;
  return {
    toAct: [v.turn],
    scores,
    status: `${v.turn === 0 ? 'Blue' : 'Red'}'s turn · ${activeText}`,
    outcome: null,
  };
}

export function parseView(x: unknown): UTTTView | null {
  if (!isObj(x)) return null;
  const { cells, boards, winLines, activeBoard, turn, winner, winningBoards, lastMove, moves } = x;

  if (!isIntArray(cells, 81, -1, 1)) return null;
  if (!isIntArray(boards, 9, -1, 2)) return null;
  if (!Array.isArray(winLines) || winLines.length !== 9) return null;
  for (const wl of winLines) {
    if (wl !== null && !isIntArray(wl, 3, 0, 8)) return null;
  }
  if (!isInt(activeBoard, -1, 8)) return null;
  if (turn !== 0 && turn !== 1) return null;
  if (!isInt(winner, -1, 2)) return null;
  if (winningBoards !== null && !isIntArray(winningBoards, 3, 0, 8)) return null;
  if (lastMove !== null) {
    if (!isObj(lastMove) || !isInt(lastMove.board, 0, 8) || !isInt(lastMove.cell, 0, 8)) return null;
  }
  if (!isInt(moves, 0, 1_000_000)) return null;

  return {
    cells,
    boards,
    winLines,
    activeBoard,
    turn,
    winner,
    winningBoards,
    lastMove: lastMove ? { board: lastMove.board as number, cell: lastMove.cell as number } : null,
    moves,
  };
}

export const engine: GameEngine<UTTTState, UTTTAction, UTTTView, UTTTSettings> = {
  init,
  parseAction(x: unknown): UTTTAction | null {
    if (!isObj(x)) return null;
    if (isInt(x.board, 0, 8) && isInt(x.cell, 0, 8)) {
      return { board: x.board, cell: x.cell };
    }
    return null;
  },
  apply(s, seat, a) {
    return applyMove(s, seat, a.board, a.cell);
  },
  view(s) {
    const { rng: _r, ...v } = s;
    return v;
  },
  parseView,
  summary,
  bot(s, seat, level, rng) {
    if (seat !== s.turn || s.winner !== -1) return null;
    return botMove(s, seat, level, rng);
  },
  botDelayMs: 450,
};
