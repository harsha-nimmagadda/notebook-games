/**
 * SOS bots.
 *  easy:   mostly random; occasionally takes a scoring move when available.
 *  normal: takes any scoring move (highest score first); otherwise avoids setting up
 *          SO_, S_S, or S__ patterns for the next player; minimizes sacrifice if forced.
 *  hard:   normal + 1-2 ply lookahead with chain optimization: chains multiple scores
 *          to maximize points, controls safe-move tempo, and minimizes opponent chain on sacrifices.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { cellIndex, findNewLines, type SOSAction, type SOSLetter, type SOSState } from './engine';

export interface CandidateMove {
  row: number;
  col: number;
  letter: SOSLetter;
  score: number;
}

/** Max empty cells for the hard bot's opponent-safe-move lookahead (keeps a move well under ~100 ms). */
const TEMPO_MAX_EMPTY = 36;

const ALL_LETTERS: readonly SOSLetter[] = ['S', 'O'];


function pick<T>(arr: readonly T[], rng: Rng): T {
  return arr[rng.int(arr.length)]!;
}

/** Get all possible candidate moves on empty cells with their immediate score. */
export function getCandidateMoves(grid: readonly string[], size: number, seat: Seat): CandidateMove[] {
  const moves: CandidateMove[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[cellIndex(size, r, c)] === '') {
        for (const letter of ALL_LETTERS) {
          const lines = findNewLines(grid, size, r, c, letter, seat);
          moves.push({ row: r, col: c, letter, score: lines.length });
        }
      }
    }
  }
  return moves;
}

/** Checks whether any move on `grid` can score an SOS for `seat`. */
export function countImmediateScores(grid: readonly string[], size: number, seat: Seat): number {
  let total = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[cellIndex(size, r, c)] === '') {
        for (const letter of ALL_LETTERS) {
          total += findNewLines(grid, size, r, c, letter, seat).length;
        }
      }
    }
  }
  return total;
}

/**
 * Counts lines of 3 cells that have pattern S _ _ (or _ _ S / _ S _),
 * i.e. exactly one 'S' and two empty cells.
 */
export function countS_Patterns(grid: readonly string[], size: number): number {
  let count = 0;
  // Check horizontal
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 3; c++) {
      const c1 = grid[cellIndex(size, r, c)]!;
      const c2 = grid[cellIndex(size, r, c + 1)]!;
      const c3 = grid[cellIndex(size, r, c + 2)]!;
      if (isS_Pattern(c1, c2, c3)) count++;
    }
  }
  // Check vertical
  for (let r = 0; r <= size - 3; r++) {
    for (let c = 0; c < size; c++) {
      const c1 = grid[cellIndex(size, r, c)]!;
      const c2 = grid[cellIndex(size, r + 1, c)]!;
      const c3 = grid[cellIndex(size, r + 2, c)]!;
      if (isS_Pattern(c1, c2, c3)) count++;
    }
  }
  // Check diagonal \
  for (let r = 0; r <= size - 3; r++) {
    for (let c = 0; c <= size - 3; c++) {
      const c1 = grid[cellIndex(size, r, c)]!;
      const c2 = grid[cellIndex(size, r + 1, c + 1)]!;
      const c3 = grid[cellIndex(size, r + 2, c + 2)]!;
      if (isS_Pattern(c1, c2, c3)) count++;
    }
  }
  // Check diagonal /
  for (let r = 0; r <= size - 3; r++) {
    for (let c = 2; c < size; c++) {
      const c1 = grid[cellIndex(size, r, c)]!;
      const c2 = grid[cellIndex(size, r + 1, c - 1)]!;
      const c3 = grid[cellIndex(size, r + 2, c - 2)]!;
      if (isS_Pattern(c1, c2, c3)) count++;
    }
  }
  return count;
}

function isS_Pattern(c1: string, c2: string, c3: string): boolean {
  const chars = [c1, c2, c3];
  const sCount = chars.filter((x) => x === 'S').length;
  const emptyCount = chars.filter((x) => x === '').length;
  return sCount === 1 && emptyCount === 2;
}

/** Simulate applying a move on a shallow copy of the grid. */
function applyMoveToGrid(grid: readonly string[], size: number, r: number, c: number, letter: SOSLetter): string[] {
  const next = grid.slice();
  next[cellIndex(size, r, c)] = letter;
  return next;
}

/**
 * Normal bot logic:
 * 1. Grabs highest scoring move if any exist.
 * 2. Otherwise filters for safe moves that give away 0 immediate scores (no SO_ or S_S).
 * 3. Among safe moves, chooses ones with minimum S__ setups.
 * 4. If no safe moves exist, picks the sacrifice that gives away the fewest scores.
 */
function normalMove(s: SOSState, rng: Rng): SOSAction {
  const candidates = getCandidateMoves(s.grid, s.size, s.turn);
  const scoring = candidates.filter((m) => m.score > 0);

  if (scoring.length > 0) {
    const maxScore = Math.max(...scoring.map((m) => m.score));
    const best = scoring.filter((m) => m.score === maxScore);
    const chosen = pick(best, rng);
    return { row: chosen.row, col: chosen.col, letter: chosen.letter };
  }

  // No scoring moves. Evaluate safety against next player's opportunities.
  const nextSeat = (s.turn + 1) % s.n;
  const evaluated = candidates.map((m) => {
    const nextGrid = applyMoveToGrid(s.grid, s.size, m.row, m.col, m.letter);
    const giveaways = countImmediateScores(nextGrid, s.size, nextSeat);
    const sPatterns = countS_Patterns(nextGrid, s.size);
    return { ...m, giveaways, sPatterns };
  });

  const safe = evaluated.filter((m) => m.giveaways === 0);
  if (safe.length > 0) {
    // Avoid setting up S__ patterns: choose moves that minimize S__ patterns.
    const minSPatterns = Math.min(...safe.map((m) => m.sPatterns));
    const bestSafe = safe.filter((m) => m.sPatterns === minSPatterns);
    const chosen = pick(bestSafe, rng);
    return { row: chosen.row, col: chosen.col, letter: chosen.letter };
  }

  // All moves are giveaways. Pick the smallest sacrifice.
  const minGiveaways = Math.min(...evaluated.map((m) => m.giveaways));
  const smallestSacrifice = evaluated.filter((m) => m.giveaways === minGiveaways);
  const chosen = pick(smallestSacrifice, rng);
  return { row: chosen.row, col: chosen.col, letter: chosen.letter };
}

/**
 * Greedily chains all available scoring moves from `grid` for `seat`,
 * returning total points scored and the resulting grid.
 */
function simulateScoringChain(
  grid: readonly string[],
  size: number,
  seat: Seat,
): { chainScore: number; finalGrid: string[]; firstMove: CandidateMove | null } {
  let currentGrid = grid.slice();
  let chainScore = 0;
  let firstMove: CandidateMove | null = null;

  for (;;) {
    const moves = getCandidateMoves(currentGrid, size, seat).filter((m) => m.score > 0);
    if (moves.length === 0) break;

    // Pick highest scoring move (or first)
    let best = moves[0]!;
    for (const m of moves) {
      if (m.score > best.score) best = m;
    }

    if (firstMove === null) firstMove = best;
    chainScore += best.score;
    currentGrid = applyMoveToGrid(currentGrid, size, best.row, best.col, best.letter);
  }

  return { chainScore, finalGrid: currentGrid, firstMove };
}

/**
 * Hard bot logic:
 * - 1-2 ply lookahead and chain optimization.
 * - If scoring moves are available:
 *     Explores candidate scoring moves to find the one that begins the most profitable
 *     scoring chain while leaving the opponent with the least counter-scoring opportunity.
 * - If no scoring moves:
 *     Looks 1-2 ply ahead:
 *     Among safe moves, simulates opponent's safe responses and chooses the move that
 *     minimizes opponent's safe options (forcing opponent into a sacrifice) and minimizes S__ patterns.
 *     If forced to sacrifice, simulates the opponent's full response chain and picks the move
 *     that minimizes the opponent's total chained points.
 */
function hardMove(s: SOSState, rng: Rng): SOSAction {
  const candidates = getCandidateMoves(s.grid, s.size, s.turn);
  const scoring = candidates.filter((m) => m.score > 0);
  const nextSeat = (s.turn + 1) % s.n;
  const emptyCells = s.grid.reduce((n, c) => n + (c === '' ? 1 : 0), 0);

  if (scoring.length > 0) {
    if (!s.extraTurn) {
      // Without extra turn, pick highest score that gives away least
      let bestMove = scoring[0]!;
      let bestVal = -Infinity;
      for (const m of scoring) {
        const nextGrid = applyMoveToGrid(s.grid, s.size, m.row, m.col, m.letter);
        const oppScores = countImmediateScores(nextGrid, s.size, nextSeat);
        const val = m.score * 10 - oppScores * 8;
        if (val > bestVal) {
          bestVal = val;
          bestMove = m;
        }
      }
      return { row: bestMove.row, col: bestMove.col, letter: bestMove.letter };
    }

    // With extra turn, evaluate which scoring move leads to the best chain
    let bestMove = scoring[0]!;
    let bestNet = -Infinity;

    for (const m of scoring) {
      const g1 = applyMoveToGrid(s.grid, s.size, m.row, m.col, m.letter);
      const chain = simulateScoringChain(g1, s.size, s.turn);
      const totalMyChain = m.score + chain.chainScore;

      // Opponent response on the board left after our chain finishes
      const oppChain = simulateScoringChain(chain.finalGrid, s.size, nextSeat);
      const oppPoints = oppChain.chainScore;

      // Net score for this line
      const net = totalMyChain * 10 - oppPoints * 8;
      if (net > bestNet) {
        bestNet = net;
        bestMove = m;
      }
    }

    return { row: bestMove.row, col: bestMove.col, letter: bestMove.letter };
  }

  // No immediate scoring moves.
  // Evaluate each candidate move.
  const evaluated = candidates.map((m) => {
    const nextGrid = applyMoveToGrid(s.grid, s.size, m.row, m.col, m.letter);
    const oppChain = simulateScoringChain(nextGrid, s.size, nextSeat);
    const oppGiveaway = oppChain.chainScore;
    const sPatterns = countS_Patterns(nextGrid, s.size);

    // Number of safe moves left for the opponent
    let oppSafeMoves = 0;
    // Tempo lookahead is O(cells^3): only worth (and affordable) once the board is fairly full.
    if (oppGiveaway === 0 && emptyCells <= TEMPO_MAX_EMPTY) {
      const oppCandidates = getCandidateMoves(nextGrid, s.size, nextSeat);
      for (const om of oppCandidates) {
        const g2 = applyMoveToGrid(nextGrid, s.size, om.row, om.col, om.letter);
        if (countImmediateScores(g2, s.size, s.turn) === 0) {
          oppSafeMoves++;
        }
      }
    }

    return { ...m, oppGiveaway, sPatterns, oppSafeMoves };
  });

  const safe = evaluated.filter((m) => m.oppGiveaway === 0);
  if (safe.length > 0) {
    // We want to force the opponent into running out of safe moves,
    // so fewer oppSafeMoves is better, and fewer S__ patterns is better.
    let bestVal = -Infinity;
    let bestMoves: typeof safe = [];

    for (const m of safe) {
      // Score: fewer S patterns (+), fewer opp safe moves (+)
      const val = -m.sPatterns * 3 - m.oppSafeMoves;
      if (val > bestVal) {
        bestVal = val;
        bestMoves = [m];
      } else if (val === bestVal) {
        bestMoves.push(m);
      }
    }

    const chosen = pick(bestMoves, rng);
    return { row: chosen.row, col: chosen.col, letter: chosen.letter };
  }

  // All moves are sacrifices. Minimize the opponent's chained points!
  let minGiveaway = Infinity;
  let minSacrifices: typeof evaluated = [];
  for (const m of evaluated) {
    if (m.oppGiveaway < minGiveaway) {
      minGiveaway = m.oppGiveaway;
      minSacrifices = [m];
    } else if (m.oppGiveaway === minGiveaway) {
      minSacrifices.push(m);
    }
  }

  const chosen = pick(minSacrifices, rng);
  return { row: chosen.row, col: chosen.col, letter: chosen.letter };
}

export function botMove(s: SOSState, level: BotLevel, rng: Rng): SOSAction | null {
  const candidates = getCandidateMoves(s.grid, s.size, s.turn);
  if (candidates.length === 0) return null;

  if (level === 'easy') {
    const scoring = candidates.filter((m) => m.score > 0);
    // Easy grabs a score 40% of the time, otherwise plays randomly
    if (scoring.length > 0 && rng.next() < 0.4) {
      const chosen = pick(scoring, rng);
      return { row: chosen.row, col: chosen.col, letter: chosen.letter };
    }
    const chosen = pick(candidates, rng);
    return { row: chosen.row, col: chosen.col, letter: chosen.letter };
  }

  if (level === 'normal') {
    return normalMove(s, rng);
  }

  return hardMove(s, rng);
}
