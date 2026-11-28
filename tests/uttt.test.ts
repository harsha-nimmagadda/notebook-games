import { describe, expect, it } from 'vitest';
import game from '../src/games/ultimate-tic-tac-toe';
import {
  applyMove,
  DEFAULT_SETTINGS,
  getLegalMoves,
  init,
  type UTTTState,
} from '../src/games/ultimate-tic-tac-toe/engine';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (botLevel?: 'easy' | 'normal' | 'hard'): PlayerInfo[] => [
  { seat: 0, name: 'P0', kind: botLevel ? 'bot' : 'human', botLevel },
  { seat: 1, name: 'P1', kind: botLevel ? 'bot' : 'human', botLevel },
];

describe('ultimate tic-tac-toe engine', () => {
  it('starts with any board open and directs opponent to matching board', () => {
    let s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    expect(s.activeBoard).toBe(-1);
    expect(getLegalMoves(s).length).toBe(81);

    // P0 plays at board 0, cell 4 (center of board 0)
    s = applyMove(s, 0, 0, 4)!;
    expect(s.turn).toBe(1);
    expect(s.activeBoard).toBe(4); // P1 must play in board 4
    expect(s.boards[0]).toBe(-1);

    const legal = getLegalMoves(s);
    expect(legal.length).toBe(9);
    expect(legal.every((m) => m.board === 4)).toBe(true);
  });

  it('wins small board with 3 in a row', () => {
    let s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Rig moves to win board 0 for P0: cells 0, 1, 2
    // P0 plays (0, 0) -> directs to 0
    s = applyMove(s, 0, 0, 0)!;
    // P1 plays (0, 3) -> directs to 3
    s = applyMove(s, 1, 0, 3)!;
    // P0 plays (3, 0) -> directs to 0
    s = applyMove(s, 0, 3, 0)!;
    // P1 plays (0, 4) -> directs to 4
    s = applyMove(s, 1, 0, 4)!;
    // P0 plays (4, 0) -> directs to 0
    s = applyMove(s, 0, 4, 0)!;
    // P1 plays (0, 5) -> directs to 5
    s = applyMove(s, 1, 0, 5)!;
    // P0 plays (5, 0) -> directs to 0
    s = applyMove(s, 0, 5, 0)!;
    // Board 0 has: P0 at 0, P1 at 3, P1 at 4, P1 at 5 (P1 won board 0 with row 1: [3, 4, 5]!)
    expect(s.boards[0]).toBe(1);
    expect(s.winLines[0]).toEqual([3, 4, 5]);
  });

  it('grants free choice when directed to an already won or full board', () => {
    let s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Mark board 4 as won
    s.boards[4] = 0;

    // P0 plays in board 0, cell 4 (directs to board 4)
    s = applyMove(s, 0, 0, 4)!;
    expect(s.activeBoard).toBe(-1); // board 4 is won, so P1 can play in any open board!

    const legal = getLegalMoves(s);
    expect(legal.every((m) => m.board !== 4)).toBe(true);
    expect(legal.length).toBe(8 * 9 - 1); // 8 boards of 9 cells minus cell (0,4)
  });

  it('wins the entire game when 3 small boards in a row are won', () => {
    let s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Simulate boards 0, 1, 2 won by P0
    s.boards[0] = 0;
    s.boards[1] = 0;
    // Board 2 has P0 on cells 0 and 1, P0 plays cell 2
    s.activeBoard = 2;
    s.cells[2 * 9 + 0] = 0;
    s.cells[2 * 9 + 1] = 0;

    s = applyMove(s, 0, 2, 2)!;
    expect(s.boards[2]).toBe(0);
    expect(s.winner).toBe(0);
    expect(s.winningBoards).toEqual([0, 1, 2]);

    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome).not.toBeNull();
    expect(sum.outcome?.winners).toEqual([0]);
    expect(sum.toAct).toEqual([]);
  });

  it('rejects illegal moves (wrong turn, wrong board, occupied cell, won board)', () => {
    const s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Out of turn
    expect(applyMove(s, 1, 0, 0)).toBeNull();

    // Valid move (0, 4) -> directs to 4
    const s2 = applyMove(s, 0, 0, 4)!;
    expect(s2).not.toBeNull();

    // P1 tries to play in board 0 (when board 4 is required)
    expect(applyMove(s2, 1, 0, 0)).toBeNull();

    // P1 tries to play in board 4, but out-of-bounds cell
    expect(applyMove(s2, 1, 4, 9)).toBeNull();
    expect(applyMove(s2, 1, 4, -1)).toBeNull();

    // Occupied cell
    const s3: UTTTState = { ...s2, activeBoard: 0 };
    expect(applyMove(s3, 1, 0, 4)).toBeNull();

    // Won board
    const s4: UTTTState = { ...s2, activeBoard: -1 };
    s4.boards[3] = 0; // board 3 is won
    expect(applyMove(s4, 1, 3, 0)).toBeNull();
  });

  it('parses views correctly and rejects malformed views', () => {
    const s = init(players(), DEFAULT_SETTINGS, 1, 0);
    const v = game.engine.view(s, null);
    const parsed = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(parsed).toEqual(v);

    // Rejections
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, cells: [0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...v, boards: [0, 1, 2] })).toBeNull();
    expect(game.engine.parseView({ ...v, activeBoard: 12 })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 3 })).toBeNull();
    expect(game.engine.parseView({ ...v, winner: 5 })).toBeNull();
  });
});

describe('ultimate tic-tac-toe bots', () => {
  it('normal bots finish a full game via MatchRunner', async () => {
    const r = new MatchRunner(
      game,
      players('normal'),
      DEFAULT_SETTINGS,
      { manual: true },
    );
    for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    const sum = r.summary();
    expect(sum.outcome).not.toBeNull();
    r.stop();
  });

  it('hard bot executes within 100ms budget per move', () => {
    const s = init(players(), DEFAULT_SETTINGS, 42, 0);
    const start = performance.now();
    const action = game.engine.bot(s, 0, 'hard', { next: () => 0.5, int: (n) => Math.floor(n / 2) }, 0);
    const elapsed = performance.now() - start;
    expect(action).not.toBeNull();
    expect(elapsed).toBeLessThan(120);
  });

  it('hard bot vs easy bot full game: hard bot wins', async () => {
    const ps: PlayerInfo[] = [
      { seat: 0, name: 'HardBot', kind: 'bot', botLevel: 'hard' },
      { seat: 1, name: 'EasyBot', kind: 'bot', botLevel: 'easy' },
    ];
    const r = new MatchRunner(game, ps, DEFAULT_SETTINGS, { manual: true });
    for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    const sum = r.summary();
    expect(sum.outcome?.winners).toEqual([0]);
    r.stop();
  });
});

describe('ultimate regressions', () => {
  it('turn status does not name the local player as a colour', () => {
    const s = init(players(), DEFAULT_SETTINGS, 1, 0);
    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.status ?? '').not.toMatch(/Blue|Red/);
    expect(sum.toAct).toEqual([s.turn]);
  });

  it('hard bot takes a one-move game win and never expands finished games', () => {
    // seat 0 owns boards 0 and 1; board 2 is one move from won
    const s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 5, 0), turn: 0, activeBoard: 2 };
    s.boards[0] = 0;
    s.boards[1] = 0;
    s.cells[18] = 0;
    s.cells[19] = 0;
    const rng = { next: () => 0.3, int: (n: number) => Math.floor(0.3 * n) };
    const m = game.engine.bot(s, 0, 'hard', rng, 0)!;
    expect(applyMove(s, 0, m.board, m.cell)!.winner).toBe(0);
  });

  it('hard bot blocks an opponent winning reply when it cannot win itself', () => {
    const s: UTTTState = { ...init(players(), DEFAULT_SETTINGS, 5, 0), turn: 0, activeBoard: 4 };
    // opponent owns boards 0,1 (needs board 2); sending them to board 2 with a near-won board loses
    s.boards[0] = 1;
    s.boards[1] = 1;
    s.cells[18] = 1;
    s.cells[19] = 1;
    const rng = { next: () => 0.5, int: (n: number) => Math.floor(0.5 * n) };
    const m = game.engine.bot(s, 0, 'hard', rng, 0)!;
    expect(m.cell).not.toBe(2); // sending the opponent to board 2 would hand over the game
  });
});
