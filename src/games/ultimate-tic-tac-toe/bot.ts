/**
 * Ultimate Tic-Tac-Toe bots.
 * - easy: random legal move.
 * - normal: 1-2 ply heuristics.
 * - hard: MCTS with time budget <= 80 ms (fast flat rollouts).
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  check3x3Win,
  getLegalMoves,
  LINES_3X3,
  type UTTTAction,
  type UTTTState,
} from './engine';

// -------------------- Normal Bot --------------------

function simulateMove(
  cells: readonly number[],
  boards: readonly number[],
  seat: Seat,
  b: number,
  c: number,
): { wonSmall: boolean; wonGame: boolean; nextActive: number } {
  // Check if completes board b
  const small = cells.slice(b * 9, b * 9 + 9);
  small[c] = seat;
  const smallWin = check3x3Win(small);
  const wonSmall = smallWin !== null;

  let wonGame = false;
  const macro = boards.slice();
  if (wonSmall) {
    macro[b] = seat;
    wonGame = check3x3Win(macro) !== null;
  }

  const targetFull = c === b ? small.every((v) => v !== -1) : false;
  const nextActive = (wonSmall && c === b) || targetFull || macro[c] !== -1 ? -1 : c;
  return { wonSmall, wonGame, nextActive };
}

function normalBotMove(s: UTTTState, seat: Seat, rng: Rng): UTTTAction {
  const legal = getLegalMoves(s);
  if (legal.length === 0) return { board: 0, cell: 0 };
  if (legal.length === 1) return legal[0]!;

  const opp = ((seat + 1) % 2) as Seat;

  // 1. Immediate game win
  for (const m of legal) {
    const sim = simulateMove(s.cells, s.boards, seat, m.board, m.cell);
    if (sim.wonGame) return m;
  }

  // 2. Score each legal move
  let bestScore = -Infinity;
  let bestMoves: UTTTAction[] = [];

  for (const m of legal) {
    const sim = simulateMove(s.cells, s.boards, seat, m.board, m.cell);
    let score = 0;

    // Small board win
    if (sim.wonSmall) {
      score += 5000;
      // Bonus if this board is center or corner of the macro board
      if (m.board === 4) score += 500;
      else if ([0, 2, 6, 8].includes(m.board)) score += 250;
    }

    // Check if move blocks opponent from winning board m.board
    const smallOpp = s.cells.slice(m.board * 9, m.board * 9 + 9);
    smallOpp[m.cell] = opp;
    if (check3x3Win(smallOpp) !== null) {
      score += 2500; // blocked opponent board win!
    }

    // Evaluate target board we send opponent to
    if (sim.nextActive === -1) {
      // Free choice to opponent
      score -= sim.wonSmall ? 50 : 400;
    } else {
      // Opponent must play in sim.nextActive
      const targetBoard = sim.nextActive;
      const targetSmall = s.cells.slice(targetBoard * 9, targetBoard * 9 + 9);
      // Can opponent win targetBoard in one move?
      let oppCanWinTarget = false;
      for (let tc = 0; tc < 9; tc++) {
        if (targetSmall[tc] === -1) {
          targetSmall[tc] = opp;
          if (check3x3Win(targetSmall) !== null) {
            oppCanWinTarget = true;
            break;
          }
          targetSmall[tc] = -1;
        }
      }
      if (oppCanWinTarget) {
        score -= 1500; // dangerous!
      }
    }

    // Positional bonuses
    if (m.cell === 4) score += 40; // center cell
    else if ([0, 2, 6, 8].includes(m.cell)) score += 20; // corner cell

    if (m.board === 4) score += 30; // center board

    if (score > bestScore) {
      bestScore = score;
      bestMoves = [m];
    } else if (score === bestScore) {
      bestMoves.push(m);
    }
  }

  return bestMoves[rng.int(bestMoves.length)]!;
}

// -------------------- Hard Bot (MCTS) --------------------

interface FastSimState {
  cells: Int8Array;
  boards: Int8Array;
  activeBoard: number;
  turn: Seat;
}

function checkFastWin(grid: ArrayLike<number>): number {
  for (let i = 0; i < LINES_3X3.length; i++) {
    const [a, b, c] = LINES_3X3[i]!;
    const v = grid[a]!;
    if ((v === 0 || v === 1) && grid[b] === v && grid[c] === v) {
      return v;
    }
  }
  return -1;
}

function cloneFastState(s: FastSimState): FastSimState {
  return {
    cells: new Int8Array(s.cells),
    boards: new Int8Array(s.boards),
    activeBoard: s.activeBoard,
    turn: s.turn,
  };
}

class MCTSNode {
  parent: MCTSNode | null;
  move: { board: number; cell: number } | null;
  turn: Seat; // player whose turn it is to act from this node
  children: MCTSNode[] = [];
  untried: { board: number; cell: number }[];
  visits = 0;
  wins = 0;
  /** Known result (0/1 winner, -1 draw/cutoff) once the node is terminal; undefined otherwise. */
  result: number | undefined = undefined;

  constructor(
    parent: MCTSNode | null,
    move: { board: number; cell: number } | null,
    state: FastSimState,
  ) {
    this.parent = parent;
    this.move = move;
    this.turn = state.turn;
    this.untried = getFastLegalMoves(state);
  }

  selectChild(rootSeat: Seat, cParam = 1.414): MCTSNode {
    let bestScore = -Infinity;
    let bestChild = this.children[0]!;
    const logN = Math.log(this.visits);

    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i]!;
      // wins are stored from the root seat's view; the side to move here wants to minimise them for the opponent.
      const rate = child.wins / child.visits;
      const exploitation = this.turn === rootSeat ? rate : 1 - rate;
      const exploration = cParam * Math.sqrt(logN / child.visits);
      const score = exploitation + exploration;
      if (score > bestScore) {
        bestScore = score;
        bestChild = child;
      }
    }
    return bestChild;
  }
}

function getFastLegalMoves(s: FastSimState): { board: number; cell: number }[] {
  const moves: { board: number; cell: number }[] = [];
  if (s.activeBoard >= 0 && s.activeBoard < 9 && s.boards[s.activeBoard] === -1) {
    const start = s.activeBoard * 9;
    for (let c = 0; c < 9; c++) {
      if (s.cells[start + c] === -1) moves.push({ board: s.activeBoard, cell: c });
    }
  } else {
    for (let b = 0; b < 9; b++) {
      if (s.boards[b] === -1) {
        const start = b * 9;
        for (let c = 0; c < 9; c++) {
          if (s.cells[start + c] === -1) moves.push({ board: b, cell: c });
        }
      }
    }
  }
  return moves;
}

function applyFastMove(s: FastSimState, board: number, cell: number): number {
  const seat = s.turn;
  const idx = board * 9 + cell;
  s.cells[idx] = seat;

  // Check small board win
  const start = board * 9;
  let wonSmall = false;
  for (let i = 0; i < LINES_3X3.length; i++) {
    const [a, b, c] = LINES_3X3[i]!;
    if (s.cells[start + a] === seat && s.cells[start + b] === seat && s.cells[start + c] === seat) {
      s.boards[board] = seat;
      wonSmall = true;
      break;
    }
  }

  if (!wonSmall) {
    let full = true;
    for (let c = 0; c < 9; c++) {
      if (s.cells[start + c] === -1) {
        full = false;
        break;
      }
    }
    if (full) s.boards[board] = 2; // draw
  }

  // Check macro win
  const macroWin = checkFastWin(s.boards);
  if (macroWin !== -1) {
    return macroWin;
  }

  // Next active board
  s.activeBoard = s.boards[cell] === -1 ? cell : -1;
  s.turn = ((s.turn + 1) % 2) as Seat;
  return -1; // game not over
}

function rollout(state: FastSimState, maxSteps: number, rng: Rng): number {
  let steps = 0;
  while (steps < maxSteps) {
    const moves = getFastLegalMoves(state);
    if (moves.length === 0) break;
    const m = moves[rng.int(moves.length)]!;
    const res = applyFastMove(state, m.board, m.cell);
    if (res !== -1) return res;
    steps++;
  }

  // Cutoff evaluation
  let p0 = 0;
  let p1 = 0;
  for (let b = 0; b < 9; b++) {
    if (state.boards[b] === 0) p0++;
    else if (state.boards[b] === 1) p1++;
  }
  return p0 > p1 ? 0 : p1 > p0 ? 1 : -1;
}

function mctsBotMove(s: UTTTState, seat: Seat, rng: Rng): UTTTAction {
  const legal = getLegalMoves(s);
  if (legal.length === 0) return { board: 0, cell: 0 };
  if (legal.length === 1) return legal[0]!;

  // 1. Immediate game win shortcut
  for (const m of legal) {
    const sim = simulateMove(s.cells, s.boards, seat, m.board, m.cell);
    if (sim.wonGame) return m;
  }

  // Setup initial FastSimState
  const rootState: FastSimState = {
    cells: new Int8Array(s.cells),
    boards: new Int8Array(s.boards),
    activeBoard: s.activeBoard,
    turn: seat,
  };

  const root = new MCTSNode(null, null, rootState);

  // Time budget <= 70 ms or max 1200 simulations
  const start = performance.now();
  const TIME_BUDGET = 70;
  const MAX_SIMS = 1200;
  let sims = 0;

  while (sims < MAX_SIMS) {
    if ((sims & 63) === 0 && performance.now() - start > TIME_BUDGET) {
      break;
    }
    sims++;

    // 1. Selection
    let node = root;
    const simState = cloneFastState(rootState);

    while (node.untried.length === 0 && node.children.length > 0) {
      node = node.selectChild(seat);
      applyFastMove(simState, node.move!.board, node.move!.cell);
    }

    // 2. Expansion
    if (node.untried.length > 0) {
      const idx = rng.int(node.untried.length);
      const move = node.untried.splice(idx, 1)[0]!;
      const winner = applyFastMove(simState, move.board, move.cell);
      const child = new MCTSNode(node, move, simState);
      node.children.push(child);
      node = child;

      // 3. Simulation
      let outcome = winner;
      if (outcome !== -1) {
        child.untried = []; // game over: never expand
        child.result = outcome;
      } else {
        outcome = rollout(simState, 28, rng);
        if (child.untried.length === 0) child.result = outcome;
      }

      // 4. Backpropagation
      let curr: MCTSNode | null = node;
      while (curr !== null) {
        curr.visits++;
        // If outcome matches root seat, it's a win
        if (outcome === seat) {
          curr.wins += 1;
        } else if (outcome === -1) {
          curr.wins += 0.5; // draw
        }
        curr = curr.parent;
      }
    } else {
      // Terminal node: re-credit its known result.
      const outcome = node.result ?? -1;
      let curr: MCTSNode | null = node;
      while (curr !== null) {
        curr.visits++;
        if (outcome === seat) curr.wins += 1;
        else if (outcome === -1) curr.wins += 0.5;
        curr = curr.parent;
      }
    }
  }

  // Pick child with most visits
  let mostVisits = -1;
  let bestMove = legal[0]!;

  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i]!;
    if (child.visits > mostVisits) {
      mostVisits = child.visits;
      bestMove = child.move!;
    }
  }

  return bestMove;
}

// -------------------- Public API --------------------

export function botMove(s: UTTTState, seat: Seat, level: BotLevel, rng: Rng): UTTTAction {
  const legal = getLegalMoves(s);
  if (legal.length === 0) return { board: 0, cell: 0 };

  if (level === 'easy') {
    return legal[rng.int(legal.length)]!;
  }

  if (level === 'normal') {
    return normalBotMove(s, seat, rng);
  }

  // Hard
  return mctsBotMove(s, seat, rng);
}
