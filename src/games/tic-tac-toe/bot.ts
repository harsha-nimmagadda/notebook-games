/**
 * Tic-Tac-Toe bots.
 * - easy: random with an occasional win (takes immediate win ~40% of the time).
 * - normal: wins or blocks immediately (100%), otherwise solid heuristics.
 * - hard: perfect (minimax with alpha-beta; depth limit plus heuristic on 4×4/5×5).
 */
import type { BotLevel, Rng, Seat } from '../types';
import { checkWin, getWinningLines, type TTTAction, type TTTState } from './engine';

function freeCells(board: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] === -1) out.push(i);
  }
  return out;
}

/** Check if placing at cell immediately wins for `seat`. */
function findWinningMove(board: number[], size: number, target: number, seat: Seat, candidates: number[]): number | null {
  for (const c of candidates) {
    board[c] = seat;
    const win = checkWin(board, size, target);
    board[c] = -1;
    if (win) return c;
  }
  return null;
}

// -------------------- 3×3 Perfect Minimax --------------------

function minimax3x3(
  board: number[],
  turn: Seat,
  mySeat: Seat,
  depth: number,
  alpha: number,
  beta: number,
): number {
  const win = checkWin(board, 3, 3);
  if (win) {
    return win.winner === mySeat ? 100 - depth : depth - 100;
  }
  let full = true;
  for (let i = 0; i < 9; i++) {
    if (board[i] === -1) {
      full = false;
      break;
    }
  }
  if (full) return 0;

  const isMaximizing = turn === mySeat;
  const opp = ((turn + 1) % 2) as Seat;
  let best = isMaximizing ? -Infinity : Infinity;

  // Good move order for 3×3: center, corners, edges
  const order = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  for (const c of order) {
    if (board[c] !== -1) continue;
    board[c] = turn;
    const val = minimax3x3(board, opp, mySeat, depth + 1, alpha, beta);
    board[c] = -1;

    if (isMaximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }

  return best;
}

function bestMove3x3(board: number[], seat: Seat, rng: Rng): number {
  const free = freeCells(board);
  // Opening book: center or corners
  if (free.length === 9) {
    const openings = [4, 0, 2, 6, 8];
    return openings[rng.int(openings.length)]!;
  }
  if (free.length === 8 && board[4] === -1) {
    return 4; // take center if open
  }

  const opp = ((seat + 1) % 2) as Seat;
  let bestScore = -Infinity;
  let bestMoves: number[] = [];

  const order = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  for (const c of order) {
    if (board[c] !== -1) continue;
    board[c] = seat;
    const score = minimax3x3(board, opp, seat, 0, -Infinity, Infinity);
    board[c] = -1;

    if (score > bestScore) {
      bestScore = score;
      bestMoves = [c];
    } else if (score === bestScore) {
      bestMoves.push(c);
    }
  }

  return bestMoves[rng.int(bestMoves.length)]!;
}

// -------------------- 4×4 & 5×5 Heuristic Minimax --------------------

function evaluateBoard(board: readonly number[], size: number, target: number, mySeat: Seat): number {
  const lines = getWinningLines(size, target);
  const oppSeat = ((mySeat + 1) % 2) as Seat;
  let score = 0;

  for (const line of lines) {
    let myCount = 0;
    let oppCount = 0;
    for (const c of line) {
      const v = board[c]!;
      if (v === mySeat) myCount++;
      else if (v === oppSeat) oppCount++;
    }

    if (myCount > 0 && oppCount > 0) continue; // blocked line
    if (myCount === target) return 10000;
    if (oppCount === target) return -10000;

    if (myCount > 0) {
      if (myCount === target - 1) score += 300;
      else if (myCount === target - 2) score += 35;
      else score += 4;
    } else if (oppCount > 0) {
      if (oppCount === target - 1) score -= 350;
      else if (oppCount === target - 2) score -= 40;
      else score -= 4;
    }
  }

  // Center proximity bonus
  const mid = (size - 1) / 2;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      const v = board[idx]!;
      if (v === -1) continue;
      const dist = Math.abs(r - mid) + Math.abs(c - mid);
      const bonus = Math.max(0, Math.round(5 - dist * 1.5));
      if (v === mySeat) score += bonus;
      else score -= bonus;
    }
  }

  return score;
}

/** Get cells within Chebyshev distance 2 of any existing mark (or center if board empty). */
function getActiveCandidates(board: readonly number[], size: number): number[] {
  const marked: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== -1) marked.push(i);
  }
  if (marked.length === 0) {
    const mid = Math.floor(size / 2);
    return [mid * size + mid];
  }

  const candidateSet = new Set<number>();
  for (const m of marked) {
    const mr = Math.floor(m / size);
    const mc = m % size;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nr = mr + dr;
        const nc = mc + dc;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          const idx = nr * size + nc;
          if (board[idx] === -1) candidateSet.add(idx);
        }
      }
    }
  }
  return Array.from(candidateSet);
}

function minimaxLarge(
  board: number[],
  size: number,
  target: number,
  turn: Seat,
  mySeat: Seat,
  depth: number,
  maxDepth: number,
  alpha: number,
  beta: number,
): number {
  const win = checkWin(board, size, target);
  if (win) {
    return win.winner === mySeat ? 10000 - depth : depth - 10000;
  }
  if (depth >= maxDepth) {
    return evaluateBoard(board, size, target, mySeat);
  }

  const candidates = getActiveCandidates(board, size);
  if (candidates.length === 0) return 0;

  const isMaximizing = turn === mySeat;
  const opp = ((turn + 1) % 2) as Seat;
  let best = isMaximizing ? -Infinity : Infinity;

  // Immediate win/block shortcut
  const immWin = findWinningMove(board, size, target, turn, candidates);
  if (immWin !== null) {
    return isMaximizing ? 10000 - depth : depth - 10000;
  }

  for (const c of candidates) {
    board[c] = turn;
    const val = minimaxLarge(board, size, target, opp, mySeat, depth + 1, maxDepth, alpha, beta);
    board[c] = -1;

    if (isMaximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }

  return best;
}

function bestMoveLarge(board: number[], size: number, target: number, seat: Seat, rng: Rng): number {
  const free = freeCells(board);
  const opp = ((seat + 1) % 2) as Seat;

  // 1. Immediate win
  const win = findWinningMove(board, size, target, seat, free);
  if (win !== null) return win;

  // 2. Immediate block
  const block = findWinningMove(board, size, target, opp, free);
  if (block !== null) return block;

  const candidates = getActiveCandidates(board, size);
  if (candidates.length === 0) return free[rng.int(free.length)]!;

  const maxDepth = size === 4 ? 4 : 3;
  let bestScore = -Infinity;
  let bestMoves: number[] = [];

  for (const c of candidates) {
    board[c] = seat;
    const score = minimaxLarge(board, size, target, opp, seat, 0, maxDepth, -Infinity, Infinity);
    board[c] = -1;

    if (score > bestScore) {
      bestScore = score;
      bestMoves = [c];
    } else if (score === bestScore) {
      bestMoves.push(c);
    }
  }

  return bestMoves.length > 0 ? bestMoves[rng.int(bestMoves.length)]! : free[rng.int(free.length)]!;
}

// -------------------- Normal Bot --------------------

function normalMove(board: number[], size: number, target: number, seat: Seat, rng: Rng): number {
  const free = freeCells(board);
  const opp = ((seat + 1) % 2) as Seat;

  // 1. Immediate win
  const win = findWinningMove(board, size, target, seat, free);
  if (win !== null) return win;

  // 2. Immediate block
  const block = findWinningMove(board, size, target, opp, free);
  if (block !== null) return block;

  // 3×3 heuristic
  if (size === 3) {
    // Prefer center
    if (board[4] === -1 && rng.next() < 0.75) return 4;
    // Prefer corners
    const corners = [0, 2, 6, 8].filter((c) => board[c] === -1);
    if (corners.length > 0 && rng.next() < 0.7) {
      return corners[rng.int(corners.length)]!;
    }
    return free[rng.int(free.length)]!;
  }

  // 4×4 & 5×5: depth-1 heuristic score
  let bestScore = -Infinity;
  let bestMoves: number[] = [];
  const candidates = getActiveCandidates(board, size);

  for (const c of candidates) {
    board[c] = seat;
    const score = evaluateBoard(board, size, target, seat);
    board[c] = -1;

    if (score > bestScore) {
      bestScore = score;
      bestMoves = [c];
    } else if (score === bestScore) {
      bestMoves.push(c);
    }
  }

  return bestMoves.length > 0 ? bestMoves[rng.int(bestMoves.length)]! : free[rng.int(free.length)]!;
}

// -------------------- Public API --------------------

export function botMove(s: TTTState, seat: Seat, level: BotLevel, rng: Rng): TTTAction {
  const board = s.board.slice();
  const free = freeCells(board);
  if (free.length === 0) return { cell: 0 };

  if (level === 'easy') {
    // Occasional immediate win (40%)
    const win = findWinningMove(board, s.size, s.target, seat, free);
    if (win !== null && rng.next() < 0.4) {
      return { cell: win };
    }
    return { cell: free[rng.int(free.length)]! };
  }

  if (level === 'normal') {
    return { cell: normalMove(board, s.size, s.target, seat, rng) };
  }

  // Hard
  if (s.size === 3) {
    return { cell: bestMove3x3(board, seat, rng) };
  }
  return { cell: bestMoveLarge(board, s.size, s.target, seat, rng) };
}
