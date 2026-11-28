/**
 * Tic-Tac-Toe engine. Pure and deterministic.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Rng, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';

export interface TTTSettings {
  /** 3 (3×3), 4 (4×4), or 5 (5×5). */
  size: 3 | 4 | 5;
  /** Alternate starter or random. */
  firstMove: 'alternate' | 'random';
  /** Best-of rounds: 1, 3, or 5. */
  bestOf: 1 | 3 | 5;
}

export const SIZES = [3, 4, 5] as const;
export const FIRST_MOVES = ['alternate', 'random'] as const;
export const BEST_OFS = [1, 3, 5] as const;

export const DEFAULT_SETTINGS: TTTSettings = {
  size: 3,
  firstMove: 'alternate',
  bestOf: 1,
};

export function targetToWin(size: number): number {
  return size === 3 ? 3 : 4;
}

export function parseSettings(x: unknown): TTTSettings {
  const o = isObj(x) ? x : {};
  const sizeRaw = clampInt(o.size, 3, 5, DEFAULT_SETTINGS.size);
  const size = (SIZES as readonly number[]).includes(sizeRaw) ? (sizeRaw as 3 | 4 | 5) : 3;
  const firstMove = pick(o.firstMove, FIRST_MOVES, DEFAULT_SETTINGS.firstMove);
  const bestOfRaw = clampInt(o.bestOf, 1, 5, DEFAULT_SETTINGS.bestOf);
  const bestOf = (BEST_OFS as readonly number[]).includes(bestOfRaw) ? (bestOfRaw as 1 | 3 | 5) : 1;

  return { size, firstMove, bestOf };
}

/** Precomputed winning lines per board size. */
const winningLinesCache = new Map<number, number[][]>();

export function getWinningLines(size: number, target: number): number[][] {
  const key = size * 10 + target;
  const cached = winningLinesCache.get(key);
  if (cached) return cached;

  const lines: number[][] = [];
  // Rows
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - target; c++) {
      const line: number[] = [];
      for (let k = 0; k < target; k++) line.push(r * size + (c + k));
      lines.push(line);
    }
  }
  // Columns
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - target; r++) {
      const line: number[] = [];
      for (let k = 0; k < target; k++) line.push((r + k) * size + c);
      lines.push(line);
    }
  }
  // Diagonals (\)
  for (let r = 0; r <= size - target; r++) {
    for (let c = 0; c <= size - target; c++) {
      const line: number[] = [];
      for (let k = 0; k < target; k++) line.push((r + k) * size + (c + k));
      lines.push(line);
    }
  }
  // Anti-diagonals (/)
  for (let r = 0; r <= size - target; r++) {
    for (let c = target - 1; c < size; c++) {
      const line: number[] = [];
      for (let k = 0; k < target; k++) line.push((r + k) * size + (c - k));
      lines.push(line);
    }
  }

  winningLinesCache.set(key, lines);
  return lines;
}

export function checkWin(board: readonly number[], size: number, target: number): { winner: Seat; line: number[] } | null {
  const lines = getWinningLines(size, target);
  for (const line of lines) {
    const first = board[line[0]!]!;
    if (first !== -1 && line.every((c) => board[c] === first)) {
      return { winner: first as Seat, line };
    }
  }
  return null;
}

export interface TTTState {
  size: 3 | 4 | 5;
  target: number;
  firstMove: 'alternate' | 'random';
  bestOf: 1 | 3 | 5;
  round: number;
  roundStarter: Seat;
  /** Who starts the next round (decided when a round ends, so the view can show it). */
  nextStarter: Seat;
  board: number[];
  turn: Seat;
  scores: [number, number];
  roundWinner: Seat | null;
  roundDraw: boolean;
  winningLine: number[] | null;
  roundOver: boolean;
  roundOverAt: number;
  moves: number;
  lastCell: number;
  rng: number;
}

export type TTTView = Omit<TTTState, 'rng' | 'roundOverAt'>;

export type TTTAction = { cell: number } | { next: true };

export function isMatchOver(v: { bestOf: number; scores: [number, number]; round: number; roundOver: boolean }): boolean {
  const neededWins = Math.ceil(v.bestOf / 2);
  if (v.scores[0] >= neededWins || v.scores[1] >= neededWins) return true;
  if (!v.roundOver) return false;
  // If all rounds in best-of have completed
  if (v.round + 1 >= v.bestOf) return true;
  // If remaining rounds cannot change the outcome
  const remaining = v.bestOf - (v.round + 1);
  if (v.scores[0] > v.scores[1] + remaining) return true;
  if (v.scores[1] > v.scores[0] + remaining) return true;
  return false;
}

export function getNextStarter(s: { round: number; roundStarter: Seat; firstMove: 'alternate' | 'random'; rng?: number }, rng?: Rng): Seat {
  if (s.firstMove === 'random' && rng) {
    return rng.int(2) as Seat;
  }
  // Alternate from roundStarter
  return ((s.roundStarter + 1) % 2) as Seat;
}

export function init(_players: PlayerInfo[], settings: TTTSettings, seed: number, _now: number): TTTState {
  const r = makeRng(seed);
  const size = settings.size;
  const target = targetToWin(size);
  const starter: Seat = settings.firstMove === 'random' ? (r.int(2) as Seat) : 0;

  return {
    size,
    target,
    firstMove: settings.firstMove,
    bestOf: settings.bestOf,
    round: 0,
    roundStarter: starter,
    nextStarter: ((starter + 1) % 2) as Seat,
    board: new Array<number>(size * size).fill(-1),
    turn: starter,
    scores: [0, 0],
    roundWinner: null,
    roundDraw: false,
    winningLine: null,
    roundOver: false,
    roundOverAt: 0,
    moves: 0,
    lastCell: -1,
    rng: r.state(),
  };
}

export function startNextRound(s: TTTState, _now: number): TTTState {
  if (!s.roundOver || isMatchOver(s)) return s;
  const nextStarter = s.nextStarter;

  return {
    ...s,
    round: s.round + 1,
    roundStarter: nextStarter,
    board: new Array<number>(s.size * s.size).fill(-1),
    turn: nextStarter,
    roundWinner: null,
    roundDraw: false,
    winningLine: null,
    roundOver: false,
    roundOverAt: 0,
    moves: s.moves + 1,
    lastCell: -1,
  };
}

export function playCell(s: TTTState, seat: Seat, cell: number, now: number): TTTState | null {
  if (s.roundOver || isMatchOver(s) || seat !== s.turn) return null;
  if (!isInt(cell, 0, s.size * s.size - 1) || s.board[cell] !== -1) return null;

  const board = s.board.slice();
  board[cell] = seat;

  const full = board.every((c) => c !== -1);
  const win = checkWin(board, s.size, s.target);
  const ending = win !== null || full;
  let rngState = s.rng;
  let nextStarter = s.nextStarter;
  if (ending) {
    if (s.firstMove === 'random') {
      const r = makeRng(s.rng);
      nextStarter = r.int(2) as Seat;
      rngState = r.state();
    } else {
      nextStarter = ((s.roundStarter + 1) % 2) as Seat;
    }
  }
  if (win) {
    const scores: [number, number] = [s.scores[0], s.scores[1]];
    scores[seat]++;
    return {
      ...s,
      board,
      scores,
      roundWinner: seat,
      roundDraw: false,
      winningLine: win.line,
      roundOver: true,
      roundOverAt: now,
      moves: s.moves + 1,
      lastCell: cell,
      nextStarter,
      rng: rngState,
    };
  }

  // Check draw (board full)
  if (full) {
    return {
      ...s,
      board,
      roundWinner: null,
      roundDraw: true,
      winningLine: null,
      roundOver: true,
      roundOverAt: now,
      moves: s.moves + 1,
      lastCell: cell,
      nextStarter,
      rng: rngState,
    };
  }

  return {
    ...s,
    board,
    turn: ((s.turn + 1) % 2) as Seat,
    moves: s.moves + 1,
    lastCell: cell,
  };
}

export function summary(v: TTTView): ViewSummary {
  if (isMatchOver(v)) {
    let winners: Seat[];
    let text: string;
    if (v.scores[0] > v.scores[1]) {
      winners = [0];
      text = v.bestOf > 1 ? `Blue wins the series ${v.scores[0]} – ${v.scores[1]}` : 'Blue wins!';
    } else if (v.scores[1] > v.scores[0]) {
      winners = [1];
      text = v.bestOf > 1 ? `Red wins the series ${v.scores[1]} – ${v.scores[0]}` : 'Red wins!';
    } else {
      winners = [];
      text = v.bestOf > 1 ? `Series tied ${v.scores[0]} – ${v.scores[1]}` : 'Draw';
    }
    return {
      toAct: [],
      scores: v.scores,
      status: 'Match over',
      outcome: { winners, text },
    };
  }

  if (v.roundOver) {
    const nextStarter = v.nextStarter;
    const roundText =
      v.roundWinner !== null ? `${v.roundWinner === 0 ? 'Blue' : 'Red'} won round ${v.round + 1}` : `Round ${v.round + 1} draw`;
    return {
      toAct: [nextStarter],
      scores: v.scores,
      status: `${roundText} · Click for next round`,
      outcome: null,
    };
  }

  return {
    toAct: [v.turn],
    scores: v.scores,
    status: v.bestOf > 1 ? `Round ${v.round + 1} of ${v.bestOf}` : undefined,
    outcome: null,
  };
}

export function parseView(x: unknown): TTTView | null {
  if (!isObj(x)) return null;
  const { size, target, bestOf, firstMove, round, roundStarter, nextStarter, board, turn, scores, roundWinner, roundDraw, winningLine, roundOver, moves, lastCell } = x;

  if (size !== 3 && size !== 4 && size !== 5) return null;
  if (target !== 3 && target !== 4) return null;
  if (bestOf !== 1 && bestOf !== 3 && bestOf !== 5) return null;
  if (firstMove !== 'alternate' && firstMove !== 'random') return null;
  if (!isInt(round, 0, 4) || round >= bestOf) return null;
  if (roundStarter !== 0 && roundStarter !== 1) return null;
  if (nextStarter !== 0 && nextStarter !== 1) return null;
  if (!isIntArray(board, size * size, -1, 1)) return null;
  if (turn !== 0 && turn !== 1) return null;
  if (!isIntArray(scores, 2, 0, 100)) return null;
  if (roundWinner !== null && roundWinner !== 0 && roundWinner !== 1) return null;
  if (typeof roundDraw !== 'boolean') return null;
  if (winningLine !== null && !isIntArray(winningLine, target, 0, size * size - 1)) return null;
  if (typeof roundOver !== 'boolean') return null;
  if (roundWinner !== null && winningLine === null) return null;
  if (!isInt(moves, 0, 1_000_000)) return null;
  if (!isInt(lastCell, -1, size * size - 1)) return null;

  return {
    size,
    target,
    firstMove,
    bestOf,
    round,
    roundStarter,
    nextStarter,
    board,
    turn,
    scores: [scores[0]!, scores[1]!],
    roundWinner,
    roundDraw,
    winningLine,
    roundOver,
    moves,
    lastCell,
  };
}

export const engine: GameEngine<TTTState, TTTAction, TTTView, TTTSettings> = {
  init,
  parseAction(x: unknown): TTTAction | null {
    if (!isObj(x)) return null;
    if (x.next === true) return { next: true };
    if (isInt(x.cell, 0, 24)) return { cell: x.cell };
    return null;
  },
  apply(s, seat, a, now) {
    if ('next' in a && a.next === true) {
      if (!s.roundOver || isMatchOver(s)) return null;
      return startNextRound(s, now);
    }
    if ('cell' in a) {
      return playCell(s, seat, a.cell, now);
    }
    return null;
  },
  tick(s, now) {
    // If round is over and auto-advance delay (2200ms) has passed, advance round
    if (s.roundOver && !isMatchOver(s) && s.roundOverAt > 0 && now - s.roundOverAt >= 2200) {
      return startNextRound(s, now);
    }
    return null;
  },
  view(s) {
    const { rng: _r, roundOverAt: _ro, ...v } = s;
    return v;
  },
  parseView,
  summary,
  bot(s, seat, level, rng) {
    if (s.roundOver) {
      if (!isMatchOver(s)) return { next: true };
      return null;
    }
    if (seat !== s.turn) return null;
    return botMove(s, seat, level, rng);
  },
  botDelayMs: 400,
};
