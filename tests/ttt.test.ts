import { describe, expect, it } from 'vitest';
import game from '../src/games/tic-tac-toe';
import {
  DEFAULT_SETTINGS,
  getWinningLines,
  init,
  playCell,
  type TTTState,
} from '../src/games/tic-tac-toe/engine';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (botLevel?: 'easy' | 'normal' | 'hard'): PlayerInfo[] => [
  { seat: 0, name: 'P0', kind: botLevel ? 'bot' : 'human', botLevel },
  { seat: 1, name: 'P1', kind: botLevel ? 'bot' : 'human', botLevel },
];

describe('tic-tac-toe engine', () => {
  it('correctly calculates winning lines for 3x3, 4x4, and 5x5', () => {
    expect(getWinningLines(3, 3).length).toBe(8); // 3 rows, 3 cols, 2 diags
    expect(getWinningLines(4, 4).length).toBe(10); // 4 rows, 4 cols, 2 diags
    expect(getWinningLines(5, 4).length).toBe(28); // 10 rows, 10 cols, 4 diags, 4 anti-diags
  });

  it('detects a row win on 3x3', () => {
    let s: TTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    s = playCell(s, 0, 0, 0)!; // P0 at (0,0)
    s = playCell(s, 1, 3, 0)!; // P1 at (1,0)
    s = playCell(s, 0, 1, 0)!; // P0 at (0,1)
    s = playCell(s, 1, 4, 0)!; // P1 at (1,1)
    s = playCell(s, 0, 2, 0)!; // P0 at (0,2) -> win!
    expect(s.roundOver).toBe(true);
    expect(s.roundWinner).toBe(0);
    expect(s.winningLine).toEqual([0, 1, 2]);
    expect(s.scores).toEqual([1, 0]);

    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome).not.toBeNull();
    expect(sum.outcome?.winners).toEqual([0]);
  });

  it('detects diagonal win on 4x4 (needs 4 in a row)', () => {
    let s: TTTState = {
      ...init(players(), { size: 4, bestOf: 1, firstMove: 'alternate' }, 1, 0),
      turn: 0,
    };
    // P0 plays diagonal 0, 5, 10, 15
    s = playCell(s, 0, 0, 0)!; // P0
    s = playCell(s, 1, 1, 0)!; // P1
    s = playCell(s, 0, 5, 0)!; // P0
    s = playCell(s, 1, 2, 0)!; // P1
    s = playCell(s, 0, 10, 0)!; // P0
    s = playCell(s, 1, 3, 0)!; // P1
    s = playCell(s, 0, 15, 0)!; // P0 -> 4 in a row!
    expect(s.roundOver).toBe(true);
    expect(s.roundWinner).toBe(0);
    expect(s.winningLine).toEqual([0, 5, 10, 15]);
  });

  it('detects 4-in-a-row win on 5x5', () => {
    let s: TTTState = {
      ...init(players(), { size: 5, bestOf: 1, firstMove: 'alternate' }, 1, 0),
      turn: 0,
    };
    // P0 plays row 1: cells 6, 7, 8, 9
    s = playCell(s, 0, 6, 0)!;
    s = playCell(s, 1, 0, 0)!;
    s = playCell(s, 0, 7, 0)!;
    s = playCell(s, 1, 1, 0)!;
    s = playCell(s, 0, 8, 0)!;
    s = playCell(s, 1, 2, 0)!;
    s = playCell(s, 0, 9, 0)!;
    expect(s.roundOver).toBe(true);
    expect(s.roundWinner).toBe(0);
    expect(s.winningLine).toEqual([6, 7, 8, 9]);
  });

  it('detects draw when full without winner', () => {
    let s: TTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Draw pattern:
    // X O X
    // X X O
    // O X O
    const moves = [0, 1, 2, 5, 3, 6, 4, 8, 7];
    for (const m of moves) {
      s = playCell(s, s.turn, m, 0)!;
    }
    expect(s.roundOver).toBe(true);
    expect(s.roundDraw).toBe(true);
    expect(s.roundWinner).toBeNull();
    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome?.winners).toEqual([]);
  });

  it('handles best-of-3 multi-round matches', () => {
    let s: TTTState = {
      ...init(players(), { size: 3, bestOf: 3, firstMove: 'alternate' }, 1, 0),
      turn: 0,
      roundStarter: 0,
    };
    // Round 1: P0 wins
    s = playCell(s, 0, 0, 0)!;
    s = playCell(s, 1, 3, 0)!;
    s = playCell(s, 0, 1, 0)!;
    s = playCell(s, 1, 4, 0)!;
    s = playCell(s, 0, 2, 0)!;
    expect(s.roundOver).toBe(true);
    expect(s.scores).toEqual([1, 0]);

    // Match not over yet (best of 3 needs 2 wins)
    let sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome).toBeNull();
    expect(sum.toAct).toEqual([1]); // next round starter

    // Next round action
    const s2 = game.engine.apply(s, 1, { next: true }, 0)!;
    expect(s2.round).toBe(1);
    expect(s2.turn).toBe(1);
    expect(s2.scores).toEqual([1, 0]);
    expect(s2.board.every((c) => c === -1)).toBe(true);

    // Round 2: P0 wins again
    let s3 = playCell(s2, 1, 3, 0)!;
    s3 = playCell(s3, 0, 0, 0)!;
    s3 = playCell(s3, 1, 4, 0)!;
    s3 = playCell(s3, 0, 1, 0)!;
    s3 = playCell(s3, 1, 6, 0)!;
    s3 = playCell(s3, 0, 2, 0)!;
    expect(s3.scores).toEqual([2, 0]);
    sum = game.engine.summary(game.engine.view(s3, null));
    expect(sum.outcome).not.toBeNull();
    expect(sum.outcome?.winners).toEqual([0]);
  });

  it('rejects illegal moves (out of turn, occupied, out of range)', () => {
    const s: TTTState = { ...init(players(), DEFAULT_SETTINGS, 1, 0), turn: 0 };
    // Not their turn
    expect(game.engine.apply(s, 1, { cell: 0 }, 0)).toBeNull();
    // Valid move
    const s2 = game.engine.apply(s, 0, { cell: 0 }, 0)!;
    expect(s2).not.toBeNull();
    // Cell already occupied
    expect(game.engine.apply(s2, 1, { cell: 0 }, 0)).toBeNull();
    // Out of bounds
    expect(game.engine.apply(s2, 1, { cell: 9 }, 0)).toBeNull();
    expect(game.engine.apply(s2, 1, { cell: -1 }, 0)).toBeNull();
  });

  it('parses views correctly and rejects malformed views', () => {
    const s = init(players(), DEFAULT_SETTINGS, 1, 0);
    const v = game.engine.view(s, null);
    const parsed = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(parsed).toEqual(v);

    // Rejections
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, size: 6 })).toBeNull();
    expect(game.engine.parseView({ ...v, board: [0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...v, scores: [-1, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 5 })).toBeNull();
  });
});

describe('tic-tac-toe bots', () => {
  it.each([3, 4, 5])('bots finish full games on %ix%i grid', async (size) => {
    const r = new MatchRunner(
      game,
      players('normal'),
      { size, bestOf: 1, firstMove: 'alternate' },
      { manual: true },
    );
    for (let i = 0; i < 300 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    r.stop();
  });

  it('bots finish multi-round best-of-3 game', async () => {
    const r = new MatchRunner(
      game,
      players('normal'),
      { size: 3, bestOf: 3, firstMove: 'alternate' },
      { manual: true },
    );
    for (let i = 0; i < 600 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    r.stop();
  });

  it('hard bot never loses to easy bot on 3x3', async () => {
    let hardLosses = 0;
    // Play 16 games: 8 with Hard as P0, 8 with Hard as P1
    for (let g = 0; g < 16; g++) {
      const hardSeat = g % 2;
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'P0', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: 'P1', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      const r = new MatchRunner(
        game,
        ps,
        { size: 3, bestOf: 1, firstMove: 'alternate' },
        { manual: true },
      );
      for (let i = 0; i < 200 && !r.over; i++) await Promise.resolve();
      expect(r.over).toBe(true);
      const sum = r.summary();
      const easySeat = 1 - hardSeat;
      if (sum.outcome?.winners.includes(easySeat)) {
        hardLosses++;
      }
      r.stop();
    }
    expect(hardLosses).toBe(0);
  });
});

describe('tic-tac-toe regressions', () => {
  it('random first-move: summary toAct at round end matches who actually starts next', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s: TTTState = init(players(), { size: 3, bestOf: 3, firstMove: 'random' }, seed, 0);
      const a = s.turn;
      const b = (a + 1) % 2;
      // starter wins the top row
      for (const [seat, cell] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]] as const) s = playCell(s, seat, cell, 0)!;
      expect(s.roundOver).toBe(true);
      const v = game.engine.view(s, null);
      const sum = game.engine.summary(v);
      const n = game.engine.apply(s, 0, { next: true }, 0)!;
      expect(sum.toAct).toEqual([n.turn]);
      expect(JSON.parse(JSON.stringify(v))).toEqual(v);
      expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    }
  });

  it('apply does not mutate its input and rejects moves after game over', () => {
    let s = init(players(), DEFAULT_SETTINGS, 3, 0);
    const snap = JSON.stringify(s);
    expect(game.engine.apply(s, s.turn, { cell: 4 }, 0)).not.toBeNull();
    expect(JSON.stringify(s)).toBe(snap);
    for (const [seat, cell] of [[0, 0], [1, 3], [0, 1], [1, 4], [0, 2]] as const) s = playCell(s, seat, cell, 0)!;
    expect(game.engine.apply(s, 1, { cell: 8 }, 0)).toBeNull();
    expect(game.engine.apply(s, 0, { next: true }, 0)).toBeNull(); // match over (bestOf 1)
  });

  it('parseView rejects inconsistent views', () => {
    const v = game.engine.view(init(players(), DEFAULT_SETTINGS, 1, 0), null);
    expect(game.engine.parseView({ ...v, round: 1 })).toBeNull(); // round >= bestOf
    expect(game.engine.parseView({ ...v, roundWinner: 0 })).toBeNull(); // winner without line
    expect(game.engine.parseView({ ...v, nextStarter: 7 })).toBeNull();
  });
});
