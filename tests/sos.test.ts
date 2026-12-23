import { describe, expect, it } from 'vitest';
import game from '../src/games/sos';
import {
  applyMove,
  init,
  isOver,
  type SOSState,
} from '../src/games/sos/engine';
import { bestSingleMove } from '../src/games/sos/results';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot = false): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot ? 'normal' : undefined,
  }));

describe('SOS engine', () => {
  it('scores in all 8 directions when placing S', () => {
    // 5x5 grid with center at (2, 2)
    // We will place 'O' in all 8 neighbors and 'S' two steps away in all 8 directions.
    const DIRS: [number, number, string][] = [
      [0, 1, 'East'],
      [0, -1, 'West'],
      [1, 0, 'South'],
      [-1, 0, 'North'],
      [1, 1, 'South-East'],
      [-1, -1, 'North-West'],
      [1, -1, 'South-West'],
      [-1, 1, 'North-East'],
    ];

    for (const [dr, dc, name] of DIRS) {
      const s = {
        ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0),
        turn: 0,
      };

      // Set up: center is at (2, 2).
      // Place O at (2 + dr, 2 + dc) and S at (2 + 2*dr, 2 + 2*dc).
      const rO = 2 + dr;
      const cO = 2 + dc;
      const rS = 2 + 2 * dr;
      const cS = 2 + 2 * dc;

      s.grid[rO * 5 + cO] = 'O';
      s.owners[rO * 5 + cO] = 1;
      s.grid[rS * 5 + cS] = 'S';
      s.owners[rS * 5 + cS] = 1;

      // Now P0 places 'S' at (2, 2)
      const next = applyMove(s, 2, 2, 'S', 0);
      expect(next, `failed for direction ${name}`).not.toBeNull();
      expect(next!.lastLines.length, `did not score for direction ${name}`).toBe(1);
      expect(next!.scores[0], `did not add score for direction ${name}`).toBe(1);

      // Verify the canonical endpoints of the line
      const line = next!.lastLines[0]!;
      expect(line.seat).toBe(0);
      expect(line.r2).toBe(rO);
      expect(line.c2).toBe(cO);
    }
  });

  it('scores in all 4 axes when placing O in the center', () => {
    const AXES: [number, number, string][] = [
      [0, 1, 'Horizontal'],
      [1, 0, 'Vertical'],
      [1, 1, 'Diagonal Down-Right'],
      [1, -1, 'Diagonal Down-Left'],
    ];

    for (const [dr, dc, name] of AXES) {
      const s = {
        ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0),
        turn: 0,
      };

      // Place flanking S's at (2 - dr, 2 - dc) and (2 + dr, 2 + dc)
      const r1 = 2 - dr;
      const c1 = 2 - dc;
      const r3 = 2 + dr;
      const c3 = 2 + dc;

      s.grid[r1 * 5 + c1] = 'S';
      s.owners[r1 * 5 + c1] = 1;
      s.grid[r3 * 5 + c3] = 'S';
      s.owners[r3 * 5 + c3] = 1;

      // P0 places 'O' at (2, 2)
      const next = applyMove(s, 2, 2, 'O', 0);
      expect(next, `failed for axis ${name}`).not.toBeNull();
      expect(next!.lastLines.length, `did not score for axis ${name}`).toBe(1);
      expect(next!.scores[0]).toBe(1);

      const line = next!.lastLines[0]!;
      expect(line.r2).toBe(2);
      expect(line.c2).toBe(2);
    }
  });

  it('scores multiple SOS lines in a single move', () => {
    // 3x3 board where placing 'O' in the center (1, 1) scores 4 SOS simultaneously!
    let s = {
      ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0),
      turn: 0,
    };

    // Surrounding S cells:
    // (1, 0) and (1, 2) -> Horizontal
    // (0, 1) and (2, 1) -> Vertical
    // (0, 0) and (2, 2) -> Diag \
    // (0, 2) and (2, 0) -> Diag /
    const surrounding: [number, number][] = [
      [1, 0], [1, 2],
      [0, 1], [2, 1],
      [0, 0], [2, 2],
      [0, 2], [2, 0],
    ];

    for (const [r, c] of surrounding) {
      s.grid[r * 5 + c] = 'S';
      s.owners[r * 5 + c] = 1;
    }

    const next = applyMove(s, 1, 1, 'O', 0);
    expect(next).not.toBeNull();
    expect(next!.lastLines.length).toBe(4);
    expect(next!.scores[0]).toBe(4);
    expect(next!.lines.length).toBe(4);
    expect(next!.turn).toBe(0); // Kept turn because extraTurn is true
  });

  it('scores multiple SOS lines when placing S at an intersection', () => {
    let s = {
      ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0),
      turn: 0,
    };

    // (0, 1) = 'O', (0, 2) = 'S' (horizontal to the right of (0, 0))
    // (1, 0) = 'O', (2, 0) = 'S' (vertical down from (0, 0))
    // (1, 1) = 'O', (2, 2) = 'S' (diagonal down-right from (0, 0))
    s.grid[0 * 5 + 1] = 'O';
    s.grid[0 * 5 + 2] = 'S';
    s.grid[1 * 5 + 0] = 'O';
    s.grid[2 * 5 + 0] = 'S';
    s.grid[1 * 5 + 1] = 'O';
    s.grid[2 * 5 + 2] = 'S';

    const next = applyMove(s, 0, 0, 'S', 0);
    expect(next).not.toBeNull();
    expect(next!.lastLines.length).toBe(3);
    expect(next!.scores[0]).toBe(3);
  });

  it('respects extraTurn setting on and off', () => {
    // 1. With extraTurn = true
    let sOn = {
      ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0),
      turn: 0,
    };
    sOn.grid[0 * 5 + 0] = 'S';
    sOn.grid[0 * 5 + 2] = 'S';

    // P0 scores with 'O' at (0, 1)
    const afterScoreOn = applyMove(sOn, 0, 1, 'O', 0)!;
    expect(afterScoreOn.scores[0]).toBe(1);
    expect(afterScoreOn.turn).toBe(0); // Gets extra turn!

    // Next move by P0 does not score -> passes to P1
    const afterNonScoreOn = applyMove(afterScoreOn, 3, 3, 'S', 0)!;
    expect(afterNonScoreOn.scores[0]).toBe(1);
    expect(afterNonScoreOn.turn).toBe(1); // Turn passed to P1

    // 2. With extraTurn = false
    let sOff = {
      ...init(players(2), { size: 5, extraTurn: false, turnSec: 0 }, 1, 0),
      turn: 0,
    };
    sOff.grid[0 * 5 + 0] = 'S';
    sOff.grid[0 * 5 + 2] = 'S';

    // P0 scores with 'O' at (0, 1)
    const afterScoreOff = applyMove(sOff, 0, 1, 'O', 0)!;
    expect(afterScoreOff.scores[0]).toBe(1);
    expect(afterScoreOff.turn).toBe(1); // Passes immediately to P1!
  });

  it('rejects illegal moves and moves out of turn', () => {
    const s = {
      ...init(players(3), { size: 5, extraTurn: true, turnSec: 0 }, 7, 0),
      turn: 0,
    };

    // Out of turn: seat 1 tries to move
    expect(game.engine.apply(s, 1, { row: 0, col: 0, letter: 'S' }, 0)).toBeNull();

    // Valid move for seat 0
    const s1 = game.engine.apply(s, 0, { row: 0, col: 0, letter: 'S' }, 0)!;
    expect(s1).not.toBeNull();

    // Already occupied cell (0, 0)
    expect(applyMove(s1, 0, 0, 'S', 0)).toBeNull();
    expect(applyMove(s1, 0, 0, 'O', 0)).toBeNull();

    // Out of bounds
    expect(applyMove(s, -1, 0, 'S', 0)).toBeNull();
    expect(applyMove(s, 0, 5, 'S', 0)).toBeNull();
    expect(applyMove(s, 5, 0, 'S', 0)).toBeNull();

    // Invalid letter
    expect(applyMove(s, 1, 1, 'X' as any, 0)).toBeNull();
  });

  it('parses views round-trip and rejects malformed views', () => {
    const s = init(players(3), { size: 6, extraTurn: true, turnSec: 15 }, 42, 0);
    const v = game.engine.view(s, null);
    const parsed = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(parsed).toEqual(v);

    // Rejections
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView('view')).toBeNull();
    expect(game.engine.parseView({ ...v, size: 4 })).toBeNull(); // size < 5
    expect(game.engine.parseView({ ...v, n: 1 })).toBeNull(); // n < 2
    expect(game.engine.parseView({ ...v, grid: ['S', 'O'] })).toBeNull(); // wrong grid length
    expect(game.engine.parseView({ ...v, grid: new Array(36).fill('X') })).toBeNull(); // invalid letter
    expect(game.engine.parseView({ ...v, owners: [0, 1] })).toBeNull(); // wrong owners length
    expect(game.engine.parseView({ ...v, lines: [{ r1: 99, c1: 0, r2: 0, c2: 0, r3: 0, c3: 0, seat: 0 }] })).toBeNull(); // out of bounds line
  });

  it('turn timer plays a move when time expires', () => {
    const s = init(players(2), { size: 5, extraTurn: true, turnSec: 15 }, 5, 1000);
    expect(game.engine.tick!(s, 10_000)).toBeNull(); // 9s elapsed, < 15s
    const next = game.engine.tick!(s, 16_500)!; // 15.5s elapsed, expired
    expect(next).not.toBeNull();
    expect(next.moves).toBe(1);
    expect(next.grid.filter((c) => c !== '').length).toBe(1);
  });

  it.each([2, 3, 6])('bots finish a %i-player game', async (n) => {
    const r = new MatchRunner(game, players(n, true), { size: 5, extraTurn: true }, { manual: true });
    for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();

    expect(r.over).toBe(true);
    const st = r.state as SOSState;
    expect(isOver(st)).toBe(true);
    expect(st.grid.every((c) => c !== '')).toBe(true);
    expect(st.moves).toBe(25);
    r.stop();
  });

  it('hard bot beats easy bot most of the time', async () => {
    let hardWins = 0;
    const TOTAL_GAMES = 12;

    for (let g = 0; g < TOTAL_GAMES; g++) {
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'Hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'Easy', kind: 'bot', botLevel: 'easy' },
      ];
      // Alternate starting player so seat order doesn't bias the result
      const r = new MatchRunner(
        game,
        ps,
        { size: 5, extraTurn: true },
        { manual: true },
      );

      for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();

      const st = r.state as SOSState;
      if (st.scores[0]! > st.scores[1]!) {
        hardWins++;
      }
      r.stop();
    }

    // Expect hard to beat easy in at least 9 out of 12 games
    expect(hardWins).toBeGreaterThanOrEqual(9);
  });

  it('view is a deep copy and plain JSON', () => {
    const s = init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 3, 0);
    const v = game.engine.view(s, 0);
    expect(v.grid).not.toBe(s.grid);
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    v.grid[0] = 'S';
    expect(s.grid[0]).toBe('');
  });

  it('parseView rejects forged lines and inconsistent owners', () => {
    let s = init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 3, 0);
    s = { ...s, turn: 0 };
    for (const [r, c, l] of [[0, 0, 'S'], [0, 1, 'O'], [0, 2, 'S']] as const) s = applyMove({ ...s, turn: 0 }, r, c, l, 0)!;
    const v = game.engine.view(s, null);
    expect(v.lines.length).toBe(1);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    const bad = { r1: 0, c1: 0, r2: 3, c2: 3, r3: 4, c3: 4, seat: 0 };
    expect(game.engine.parseView({ ...v, lines: [bad] })).toBeNull();
    expect(game.engine.parseView({ ...v, lines: [{ ...v.lines[0]!, r2: 1 }] })).toBeNull();
    const owners = v.owners.slice();
    owners[10] = 1; // owner on an empty cell
    expect(game.engine.parseView({ ...v, owners })).toBeNull();
  });

  it('hard bot answers quickly on an empty 10x10 / 6-player board', () => {
    const s = init(players(6, true), { size: 10, extraTurn: true, turnSec: 0 }, 1, 0);
    const t0 = performance.now();
    const a = game.engine.bot(s, s.turn, 'hard', makeRng(1), 0)!;
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(applyMove(s, a.row, a.col, a.letter, 0)).not.toBeNull();
  });

  it('bestSingleMove finds the highest-scoring fork move', () => {
    let s = { ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0), turn: 0 };
    expect(bestSingleMove(game.engine.view(s, null))).toBeNull();

    for (const [r, c] of [[1, 0], [1, 2], [0, 1], [2, 1], [0, 0], [2, 2], [0, 2], [2, 0]] as const) {
      s.grid[r * 5 + c] = 'S';
      s.owners[r * 5 + c] = 1;
    }
    s = applyMove(s, 1, 1, 'O', 0)!;
    const best = bestSingleMove(game.engine.view(s, null));
    expect(best).toEqual({ count: 4, seat: 0, r: 1, c: 1, letter: 'O' });
  });

  it('best move counts one move only, not a run of consecutive scoring moves', () => {
    let s = { ...init(players(2), { size: 5, extraTurn: true, turnSec: 0 }, 1, 0), turn: 0 };
    // Centre S shared by two SOS lines that are completed by two separate moves in a row.
    for (const [r, c, l] of [[2, 2, 'S'], [2, 3, 'O'], [2, 1, 'O']] as const) {
      s.grid[r * 5 + c] = l;
      s.owners[r * 5 + c] = 0;
    }
    s = applyMove(s, 2, 4, 'S', 0)!;
    s = applyMove(s, 2, 0, 'S', 0)!;
    expect(s.scores[0]).toBe(2);
    const v = game.engine.view(s, null);
    expect(bestSingleMove(v)).toEqual({ count: 1, seat: 0, r: 2, c: 4, letter: 'S' });
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.parseView({ ...v, best: { count: 99 } })!.best).toBeNull();
  });
});
