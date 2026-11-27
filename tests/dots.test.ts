import { describe, expect, it } from 'vitest';
import game from '../src/games/dots-and-boxes';
import { boxLines, drawLine, init, isOver, scores, type DBState } from '../src/games/dots-and-boxes/engine';
import { MatchRunner } from '../src/shell/runner';
import type { PlayerInfo } from '../src/games/types';

const players = (n: number, bot = false): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: bot ? 'bot' : 'human', botLevel: bot ? 'normal' : undefined }));

describe('dots and boxes engine', () => {
  it('completing a box scores it and keeps the turn', () => {
    let s: DBState = { ...init(players(2), { cols: 2, rows: 2, turnSec: 0 }, 1, 0), turn: 0 };
    const [t, b, l, r] = boxLines(2, 2, 0);
    s = drawLine(s, t, 0)!; // P0
    s = drawLine(s, b, 0)!; // P1
    s = drawLine(s, l, 0)!; // P0
    expect(s.turn).toBe(1);
    s = drawLine(s, r, 0)!; // P1 closes box 0
    expect(s.boxes[0]).toBe(1);
    expect(s.turn).toBe(1);
    expect(s.lastBoxes).toEqual([0]);
    expect(drawLine(s, r, 0)).toBeNull(); // already drawn
  });

  it('rejects moves out of turn and parses views', () => {
    const s = { ...init(players(3), { cols: 3, rows: 3, turnSec: 0 }, 7, 0), turn: 0 };
    expect(game.engine.apply(s, 1, { line: 0 }, 0)).toBeNull();
    expect(game.engine.apply(s, 0, { line: 0 }, 0)).not.toBeNull();
    const v = game.engine.view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.parseView({ ...v, lines: [1, 2] })).toBeNull();
  });

  it('turn timer plays a move when time runs out', () => {
    const s = init(players(2), { cols: 3, rows: 3, turnSec: 10 }, 3, 1000);
    expect(game.engine.tick!(s, 5000)).toBeNull();
    const t = game.engine.tick!(s, 11_500)!;
    expect(t.moves).toBe(1);
  });

  it.each([2, 3, 6])('bots finish a %i-player game', async (n) => {
    const r = new MatchRunner(game, players(n, true), { cols: 4, rows: 4 }, { manual: true });
    for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    const st = r.state as DBState;
    expect(isOver(st)).toBe(true);
    expect(scores(st).reduce((a, b) => a + b, 0)).toBe(16);
    r.stop();
  });

  it('hard bot beats easy bot most of the time', async () => {
    let hardWins = 0;
    for (let g = 0; g < 12; g++) {
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'easy', kind: 'bot', botLevel: 'easy' },
      ];
      const r = new MatchRunner(game, ps, { cols: 4, rows: 4 }, { manual: true });
      for (let i = 0; i < 500 && !r.over; i++) await Promise.resolve();
      const sc = scores(r.state as DBState);
      if (sc[0]! > sc[1]!) hardWins++;
      r.stop();
    }
    expect(hardWins).toBeGreaterThanOrEqual(9);
  });
});
