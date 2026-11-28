import { describe, expect, it } from 'vitest';
import game from '../src/games/pen-fighters';
import {
  DEFAULT_SETTINGS,
  engine,
  init,
  isMatchOver,
  parseSettings,
  type PFState,
} from '../src/games/pen-fighters/engine';
import {
  buildObstacles,
  DESK_DIMS,
  DT,
  isSpotFree,
  PEN_INERTIA,
  PEN_MASS,
  resolveRigidImpulse,
  round3,
  simulateFlick,
  stepWorld,
  type PenBody,
} from '../src/games/pen-fighters/physics';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, level: 'easy' | 'normal' | 'hard' = 'normal'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: 'bot',
    botLevel: level,
  }));

describe('pen fighters engine & physics', () => {
  it('spawns do not overlap each other or obstacles for 2..6 players', () => {
    for (const size of ['small', 'normal', 'big'] as const) {
      const { hw, hh } = DESK_DIMS[size];
      for (const [eraser, ruler] of [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        const obstacles = buildObstacles(size, eraser, ruler);
        for (let n = 2; n <= 6; n++) {
          const s = init(players(n), { lives: 2, size, eraser, ruler }, 1, 0);
          for (const p of s.pens) {
            expect(isSpotFree(p.x, p.y, p.a, p.seat, s.pens, obstacles, hw, hh)).toBe(true);
          }
        }
      }
    }
  });

  it('flick simulation is strictly deterministic and center vs end adds spin', () => {
    const s = { ...init(players(2), DEFAULT_SETTINGS, 7, 0), turn: 0 };
    const spinAction = { hit: 0.9, angle: 0, power: 0.9 };
    const a = engine.apply(s, 0, spinAction, 1000)!;
    const b = engine.apply(s, 0, spinAction, 1000)!;
    expect(a).toEqual(b);

    // Center vs off-center angular velocity check
    const centerPen: PenBody = { ...s.pens[0]!, x: 0, y: 0, a: Math.PI / 2 };
    const endPen: PenBody = { ...centerPen };
    const resCenter = simulateFlick([centerPen, s.pens[1]!], 0, { hit: 0, angle: 0, power: 0.8 }, 270, 180, [], 1, true);
    const resEnd = simulateFlick([endPen, s.pens[1]!], 0, { hit: 0.9, angle: 0, power: 0.8 }, 270, 180, [], 1, true);
    expect(Math.abs(resCenter.pens[0]!.a - round3(Math.PI / 2))).toBeLessThan(1e-6);
    expect(Math.abs(resEnd.pens[0]!.a - Math.PI / 2)).toBeGreaterThan(0.5);
  });

  it('roughly conserves linear and angular momentum across pen-pen collision', () => {
    const p0: PenBody = {
      seat: 0,
      x: -52,
      y: 0,
      a: Math.PI / 2,
      vx: 300,
      vy: 15,
      omega: 2,
      lives: 1,
      onDesk: true,
      blockedTurns: 0,
      eliminatedAt: 0,
      spawnX: -52,
      spawnY: 0,
      spawnA: Math.PI / 2,
    };
    const p1: PenBody = {
      seat: 1,
      x: 0,
      y: 14,
      a: 0.2,
      vx: -40,
      vy: -10,
      omega: -1,
      lives: 1,
      onDesk: true,
      blockedTurns: 0,
      eliminatedAt: 0,
      spawnX: 0,
      spawnY: 14,
      spawnA: 0.2,
    };

    const mom = (pens: PenBody[]) => {
      let px = 0;
      let py = 0;
      let L = 0;
      for (const p of pens) {
        px += PEN_MASS * p.vx;
        py += PEN_MASS * p.vy;
        L += PEN_INERTIA * p.omega + PEN_MASS * (p.x * p.vy - p.y * p.vx);
      }
      return { px, py, L };
    };

    // Exact conservation in impulse solver
    const ip0 = { ...p0, x: -10 };
    const ip1 = { ...p1, x: 4 };
    const beforeImp = mom([ip0, ip1]);
    const dyn1 = { ...ip1, invMass: 1 / PEN_MASS, invInertia: 1 / PEN_INERTIA };
    expect(resolveRigidImpulse(ip0, dyn1, 1, 0, -3, 7, 0.72, 0.14)).toBe(true);
    ip1.vx = dyn1.vx;
    ip1.vy = dyn1.vy;
    ip1.omega = dyn1.omega;
    const afterImp = mom([ip0, ip1]);
    expect(afterImp.px).toBeCloseTo(beforeImp.px, 8);
    expect(afterImp.py).toBeCloseTo(beforeImp.py, 8);
    expect(afterImp.L).toBeCloseTo(beforeImp.L, 8);

    // Rough conservation across stepWorld integration
    const pens = [p0, p1];
    const before = mom(pens);
    let collided = false;
    for (let i = 0; i < 120; i++) {
      const step = stepWorld(pens, [], DT * 0.5, false);
      if (step.collided) collided = true;
    }
    const after = mom(pens);

    expect(collided).toBe(true);
    expect(after.px).toBeCloseTo(before.px, 5);
    expect(after.py).toBeCloseTo(before.py, 5);
    // Small drift comes only from positional overlap separation during impact
    expect(Math.abs(after.L - before.L)).toBeLessThan(80);
  });

  it('empties toAct during replay and advances turn only after replayUntil via tick', () => {
    const s0 = { ...init(players(2), DEFAULT_SETTINGS, 3, 0), turn: 0 };
    const s1 = engine.apply(s0, 0, { hit: 0, angle: 0, power: 0.4 }, 1000)!;
    expect(s1).not.toBeNull();
    // Out-of-turn or acting during replay is rejected
    expect(engine.apply(s1, 1, { hit: 0, angle: 0, power: 0.4 }, 1050)).toBeNull();
    expect(engine.summary(engine.view(s1, null)).toAct).toEqual([]);

    // Too early to finish replay
    expect(engine.tick!(s1, 1050)).toBeNull();

    // After replayUntil, tick completes replay and advances turn
    const s2 = engine.tick!(s1, 1000 + s1.replayDurMs + 10)!;
    expect(s2).not.toBeNull();
    expect(engine.summary(engine.view(s2, null)).toAct).toEqual([1]);
    expect(s2.frames).toEqual([]);
  });

  it('handles falling off, life loss, respawn when start spot is free, and waiting when occupied', () => {
    // 2 lives: P0 flicks straight left off the desk and respawns at its start spot
    const s0 = { ...init(players(2), { lives: 2, size: 'small', eraser: false, ruler: false }, 2, 0), turn: 0 };
    const s1 = engine.apply(s0, 0, { hit: 0, angle: Math.PI, power: 1 }, 1000)!;
    expect(s1.pens[0]!.onDesk).toBe(false);
    expect(s1.pens[0]!.lives).toBe(1);

    const s2 = engine.tick!(s1, 10_000)!;
    expect(s2.pens[0]!.onDesk).toBe(true);
    expect(s2.pens[0]!.x).toBe(s0.pens[0]!.spawnX);
    expect(s2.pens[0]!.y).toBe(s0.pens[0]!.spawnY);

    // Now block P0's spawn spot with P1's pen, knock P0 off again (with 3 lives so P0 survives)
    const sBlocked: PFState = {
      ...init(players(2), { lives: 3, size: 'small', eraser: false, ruler: false }, 2, 0),
      turn: 0,
    };
    sBlocked.pens[1]!.x = sBlocked.pens[0]!.spawnX;
    sBlocked.pens[1]!.y = sBlocked.pens[0]!.spawnY;
    const sb1 = engine.apply(sBlocked, 0, { hit: 0, angle: Math.PI, power: 1 }, 1000)!;
    const sb2 = engine.tick!(sb1, 10_000)!;
    // P1 is blocking P0's start spot, so P0 stays off-desk waiting to respawn
    expect(sb2.pens[0]!.lives).toBe(2);
    expect(sb2.pens[0]!.onDesk).toBe(false);
    expect(sb2.turn).toBe(1);

    // 1 life: falling off eliminates the pen and ends the match
    const sOne = { ...init(players(2), { lives: 1, size: 'small', eraser: false, ruler: false }, 2, 0), turn: 0 };
    const sOne1 = engine.apply(sOne, 0, { hit: 0, angle: Math.PI, power: 1 }, 1000)!;
    const sOne2 = engine.tick!(sOne1, 10_000)!;
    expect(sOne2.pens[0]!.lives).toBe(0);
    expect(sOne2.pens[0]!.onDesk).toBe(false);
    expect(isMatchOver(sOne2)).toBe(true);
    expect(engine.summary(engine.view(sOne2, null)).outcome?.winners).toEqual([1]);
  });

  it('shrinks desk in sudden death after the turn limit', () => {
    const s0 = { ...init(players(2), { lives: 2, size: 'normal', eraser: false, ruler: false }, 4, 0), turn: 0 };
    const sNear: PFState = { ...s0, moves: s0.suddenDeathAt - 1 };
    const s1 = engine.apply(sNear, 0, { hit: 0, angle: 0, power: 0.1 }, 1000)!;
    const s2 = engine.tick!(s1, 10_000)!;
    expect(s2.hw).toBeLessThan(s0.hw);
    expect(s2.hh).toBeLessThan(s0.hh);
  });

  it('keeps view size under 30 KB and validates parseView / parseAction / parseSettings', () => {
    const s0 = { ...init(players(6), { lives: 3, size: 'big', eraser: true, ruler: true }, 11, 0), turn: 0 };
    const s1 = engine.apply(s0, 0, { hit: 0.85, angle: 0.15, power: 1 }, 1000)!;
    const v = engine.view(s1, null);
    const json = JSON.stringify(v);
    expect(json.length).toBeLessThan(30_000);
    expect(engine.parseView(JSON.parse(json))).toEqual(v);

    // Rejections
    expect(engine.parseView(null)).toBeNull();
    expect(engine.parseView({ ...v, n: 7 })).toBeNull();
    expect(engine.parseView({ ...v, pens: v.pens.slice(1) })).toBeNull();
    expect(engine.parseView({ ...v, pens: v.pens.map((p, i) => (i === 0 ? { ...p, seat: 1 } : p)) })).toBeNull();
    expect(engine.parseView({ ...v, hw: 9999 })).toBeNull();
    expect(engine.parseView({ ...v, frames: [{ t: -5, p: [] }] })).toBeNull();
    expect(engine.parseView({ ...v, hits: [-1] })).toBeNull();
    expect(engine.parseView({ ...v, falls: [{ t: 10, seat: 9, x: 0, y: 0 }] })).toBeNull();
    expect(engine.parseView({ ...v, obstacles: [{ kind: 'book', x: 0, y: 0, hw: 10, hh: 10, a: 0, restitution: 0.5 }] })).toBeNull();

    expect(engine.parseAction({ hit: 0.5, angle: 1, power: 0.5 })).not.toBeNull();
    expect(engine.parseAction({ hit: 2, angle: 1, power: 0.5 })).toBeNull();
    expect(engine.parseAction({ hit: 0, angle: 1, power: 0.01 })).toBeNull();
    expect(engine.parseAction({ hit: 0, angle: Number.NaN, power: 0.5 })).toBeNull();

    expect(parseSettings({ lives: 99, size: 'huge', eraser: 'yes' })).toEqual({
      lives: 3,
      size: 'normal',
      eraser: false,
      ruler: false,
    });
  });

  it('hard bot respects its time budget (plus one simulation of slack under test load)', () => {
    const s = init(players(6, 'hard'), { lives: 2, size: 'normal', eraser: true, ruler: true }, 9, 0);
    const rng = makeRng(42);
    // Warm up JIT once, then time 6 moves across seats
    engine.bot(s, s.turn, 'hard', rng, 0);
    for (let seat = 0; seat < 6; seat++) {
      const st = { ...s, turn: seat };
      const t0 = performance.now();
      const move = engine.bot(st, seat, 'hard', rng, 0);
      const elapsed = performance.now() - t0;
      expect(move).not.toBeNull();
      // The bot stops searching at HARD_BUDGET_MS (50 ms); allow slack for a loaded test machine.
      expect(elapsed).toBeLessThan(250);
    }
  });

  it('hard bot beats easy bot most of the time', async () => {
    let hardWins = 0;
    for (let g = 0; g < 8; g++) {
      let clock = 1000;
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'easy', kind: 'bot', botLevel: 'easy' },
      ];
      const r = new MatchRunner(game, ps, { lives: 2, size: 'normal', eraser: false, ruler: false }, { manual: true, now: () => clock });
      for (let i = 0; i < 400 && !r.over; i++) {
        await Promise.resolve();
        clock += 600;
        r.tick();
      }
      if (r.summary().outcome?.winners.includes(0)) hardWins++;
      r.stop();
    }
    expect(hardWins).toBeGreaterThanOrEqual(5);
  });

  it.each([2, 6])('bots finish a %i-player match', async (n) => {
    let clock = 1000;
    const r = new MatchRunner(
      game,
      players(n, n === 2 ? 'hard' : 'normal'),
      { lives: 2, size: 'small', eraser: true, ruler: true },
      { manual: true, now: () => clock },
    );
    for (let i = 0; i < 600 && !r.over; i++) {
      await Promise.resolve();
      clock += 600;
      r.tick();
    }
    expect(r.over).toBe(true);
    r.stop();
  });
});
