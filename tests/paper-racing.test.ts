import { describe, expect, it } from 'vitest';
import game from '../src/games/paper-racing';
import { frameTurn, PICK_ZOOM } from '../src/games/paper-racing/camera';
import { Gesture } from '../src/games/paper-racing/gesture';
import { addTurn, decodePath, PATH_POINTS, startStats } from '../src/games/paper-racing/stats';
import { applyMove, candidatesFor, DEFAULT_SETTINGS, init, MAX_TRAIL, parseSettings, type PRSettings, type PRState } from '../src/games/paper-racing/engine';
import { advanceGates, getTrack, isDrivableTrack, isPointOnTrack, isSegmentOnTrack, TRACK_IDS } from '../src/games/paper-racing/tracks';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot = false, level: BotLevel = 'normal'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot ? level : undefined,
  }));

describe('paper racing tracks', () => {
  it.each(['oval', 'hairpin', 'clover', 'street'] as const)('hand-designed track %s is drivable with 6 starts', (id) => {
    const track = getTrack(id, 1);
    expect(track.startPoints.length).toBe(6);
    const seen = new Set(track.startPoints.map((p) => `${p.x},${p.y}`));
    expect(seen.size).toBe(6);
    expect(isDrivableTrack(track)).toBe(true);
  });

  it('procedural random tracks from diverse seeds are drivable', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const track = getTrack('random', seed * 7919);
      expect(track.startPoints.length).toBe(6);
      expect(isDrivableTrack(track)).toBe(true);
    }
  });

  it('detects segment-vs-track wall collisions even when endpoints are on track', () => {
    const oval = getTrack('oval', 1);
    // Top straight and bottom straight are both on-track, but cutting across the inner island hits the inner wall.
    const topPt = { x: 21, y: 6 };
    const botPt = { x: 21, y: 22 };
    expect(isPointOnTrack(oval, topPt)).toBe(true);
    expect(isPointOnTrack(oval, botPt)).toBe(true);
    expect(isSegmentOnTrack(oval, topPt, botPt)).toBe(false);

    // A short segment along the top straight stays on track.
    expect(isSegmentOnTrack(oval, { x: 21, y: 6 }, { x: 24, y: 6 })).toBe(true);
  });
});

describe('paper racing engine', () => {
  it('enforces movement velocity, turn order, and distinct car endpoints', () => {
    let s = init(players(2), DEFAULT_SETTINGS, 42, 0);
    expect(s.turn).toBe(0);

    // Out-of-turn rejected.
    expect(game.engine.apply(s, 1, { ax: 1, ay: 0 }, 0)).toBeNull();

    // P0 accelerates (+1, 0) from startPoints[0].
    const p0Start = s.cars[0]!.pos;
    s = applyMove(s, 0, { ax: 1, ay: 0 })!;
    expect(s).not.toBeNull();
    expect(s.cars[0]!.pos).toEqual({ x: p0Start.x + 1, y: p0Start.y });
    expect(s.cars[0]!.vel).toEqual({ x: 1, y: 0 });
    expect(s.turn).toBe(1);

    // Check that candidatesFor marks P0's occupied square as illegal for P1.
    const s2 = init(players(2), DEFAULT_SETTINGS, 42, 0);
    const afterP0 = applyMove(s2, 0, { ax: 0, ay: 0 })!; // P0 stays at p0Start
    const candsP1 = candidatesFor(afterP0, 1);
    const collideCand = candsP1.find((c) => c.next.x === p0Start.x && c.next.y === p0Start.y)!;
    expect(collideCand).toBeDefined();
    expect(collideCand.occupied).toBe(true);
    expect(collideCand.legal).toBe(false);
    expect(applyMove(afterP0, 1, { ax: collideCand.ax, ay: collideCand.ay })).toBeNull();
  });

  it('rejects illegal wall moves when legal moves exist', () => {
    const s = init(players(2), DEFAULT_SETTINGS, 5, 0);
    // Force car 0 near the top wall at high upward velocity where up-moves crash but braking down is legal.
    const forced: PRState = {
      ...s,
      cars: [
        { ...s.cars[0]!, pos: { x: 21, y: 3 }, vel: { x: 0, y: -1 } },
        s.cars[1]!,
      ],
    };
    const cands = candidatesFor(forced, 0);
    const up = cands.find((c) => c.ax === 0 && c.ay === -1)!;
    const brake = cands.find((c) => c.ax === 0 && c.ay === 1)!;
    expect(up.legal).toBe(false);
    expect(brake.legal).toBe(true);
    expect(applyMove(forced, 0, { ax: 0, ay: -1 })).toBeNull();
    expect(applyMove(forced, 0, { ax: 0, ay: 1 })).not.toBeNull();
  });

  it('handles unavoidable crashes: lose N turns at zero speed, and out-of-race mode', () => {
    const s = init(players(2), { track: 'oval', laps: 1, crashTurns: 2 }, 7, 0);
    // Velocity (0, -8) from y=4: every ax,ay lands y <= -3 (off track) -> all 9 crash!
    const doomed: PRState = {
      ...s,
      cars: [
        { ...s.cars[0]!, pos: { x: 21, y: 4 }, vel: { x: 0, y: -8 } },
        s.cars[1]!,
      ],
    };
    expect(candidatesFor(doomed, 0).every((c) => !c.legal)).toBe(true);

    const crashed = applyMove(doomed, 0, { ax: 0, ay: 0 })!;
    expect(crashed.cars[0]!.crashes).toBe(1);
    expect(crashed.cars[0]!.vel).toEqual({ x: 0, y: 0 });
    expect(crashed.cars[0]!.pos).toEqual({ x: 21, y: 4 });
    expect(crashed.cars[0]!.skipTurns).toBe(2);
    expect(crashed.turn).toBe(1);

    // P1 moves twice while P0 skips 2 turns.
    const after1 = applyMove(crashed, 1, { ax: 1, ay: 0 })!;
    expect(after1.turn).toBe(1);
    expect(after1.cars[0]!.skipTurns).toBe(1);

    const after2 = applyMove(after1, 1, { ax: 0, ay: 0 })!;
    expect(after2.turn).toBe(1);
    expect(after2.cars[0]!.skipTurns).toBe(0);

    const after3 = applyMove(after2, 1, { ax: 0, ay: 0 })!;
    expect(after3.turn).toBe(0);

    // Out of the race mode (crashTurns: 0).
    const outInit: PRState = { ...doomed, crashTurns: 0 };
    const outRes = applyMove(outInit, 0, { ax: 0, ay: 0 })!;
    expect(outRes.cars[0]!.out).toBe(true);
    expect(outRes.turn).toBe(1);
    expect(outRes.winners).toBeNull();

    // If P1 also crashes out, all cars out -> race ends as draw.
    const bothDoomed: PRState = {
      ...outRes,
      cars: [
        outRes.cars[0]!,
        { ...outRes.cars[1]!, pos: { x: 21, y: 4 }, vel: { x: 0, y: -8 } },
      ],
    };
    const allOut = applyMove(bothDoomed, 1, { ax: 0, ay: 0 })!;
    expect(allOut.winners).toEqual([]);
  });

  it('requires checkpoints and laps, and breaks same-round ties by distance past finish line', () => {
    const track = getTrack('oval', 1);
    const base = init(players(2), { track: 'oval', laps: 2, crashTurns: 1 }, 9, 0);

    // Crossing finish line forward with cp=0 does NOT complete a lap.
    const noCp: PRState = {
      ...base,
      cars: [
        { ...base.cars[0]!, pos: { x: 19, y: 5 }, vel: { x: 2, y: 0 }, cp: 0, lapsDone: 0 },
        { ...base.cars[1]!, pos: { x: 21, y: 9 } },
      ],
    };
    const afterNoCp = applyMove(noCp, 0, { ax: 0, ay: 0 })!;
    expect(afterNoCp.cars[0]!.lapsDone).toBe(0);
    expect(afterNoCp.cars[0]!.finished).toBe(false);

    // Crossing finish line with all checkpoints done increments lapsDone (1 of 2).
    const cpDone1: PRState = {
      ...base,
      cars: [
        { ...base.cars[0]!, pos: { x: 19, y: 5 }, vel: { x: 2, y: 0 }, cp: track.checkpoints.length, lapsDone: 0 },
        { ...base.cars[1]!, pos: { x: 21, y: 9 } },
      ],
    };
    const lap1Done = applyMove(cpDone1, 0, { ax: 0, ay: 0 })!;
    expect(lap1Done.cars[0]!.lapsDone).toBe(1);
    expect(lap1Done.cars[0]!.cp).toBe(0);
    expect(lap1Done.cars[0]!.finished).toBe(false);

    // Both cars cross final finish line on the same round: P1 goes further past finishLine -> P1 wins tie-break!
    const finalRound: PRState = {
      ...base,
      cars: [
        { ...base.cars[0]!, pos: { x: 19, y: 5 }, vel: { x: 2, y: 0 }, cp: track.checkpoints.length, lapsDone: 1 },
        { ...base.cars[1]!, pos: { x: 19, y: 8 }, vel: { x: 4, y: 0 }, cp: track.checkpoints.length, lapsDone: 1 },
      ],
    };
    const p0Fin = applyMove(finalRound, 0, { ax: 0, ay: 0 })!;
    expect(p0Fin.cars[0]!.finished).toBe(true);
    expect(p0Fin.finishingRound).toBe(true);
    expect(p0Fin.winners).toBeNull(); // P1 still gets its turn in this round!
    expect(p0Fin.turn).toBe(1);

    const p1Fin = applyMove(p0Fin, 1, { ax: 0, ay: 0 })!;
    expect(p1Fin.cars[1]!.finished).toBe(true);
    expect(p1Fin.cars[1]!.finishDist).toBeGreaterThan(p1Fin.cars[0]!.finishDist);
    expect(p1Fin.winners).toEqual([1]);
  });

  it('round-trips parseView and rejects malformed views & settings never throw', () => {
    const s = init(players(3), { track: 'random', laps: 2, crashTurns: 3 }, 12345, 0);
    const v = game.engine.view(s, null);
    const rt = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(rt).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, track: 'bad' })).toBeNull();
    expect(game.engine.parseView({ ...v, n: 7 })).toBeNull();
    expect(game.engine.parseView({ ...v, cars: v.cars.slice(0, 2) })).toBeNull();
    expect(game.engine.parseView({ ...v, cars: [{ ...v.cars[0]!, vel: { x: 99, y: 0 } }, v.cars[1]!, v.cars[2]!] })).toBeNull();
    expect(game.engine.parseView({ ...v, laps: 4 })).toBeNull();
    expect(game.engine.parseView({ ...v, winners: [9] })).toBeNull();
    expect(game.engine.parseAction({ ax: 2, ay: 0 })).toBeNull();
    expect(game.engine.parseAction({ ax: -1, ay: 1 })).toEqual({ ax: -1, ay: 1 });

    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ track: 'nope', laps: 99, crashTurns: -5 })).toEqual({ track: 'oval', laps: 3, crashTurns: 0 });
  });
});

describe('paper racing bots', () => {
  it.each([2, 6])('bots finish a %i-player race', async (n) => {
    const cfg: PRSettings = { track: 'oval', laps: 1, crashTurns: 1 };
    const r = new MatchRunner(game, players(n, true, 'normal'), cfg, { manual: true });
    for (let i = 0; i < 600 && !r.over; i++) await Promise.resolve();
    expect(r.over).toBe(true);
    const st = r.state as PRState;
    expect(st.winners).not.toBeNull();
    expect(st.winners!.length).toBeGreaterThanOrEqual(1);
    r.stop();
  });

  it('hard bot runs within 50ms per move and beats easy bot on average', async () => {
    const tracks = TRACK_IDS.slice(0, 4); // oval, hairpin, clover, street
    let hardTotalRounds = 0;
    let easyTotalRounds = 0;
    let hardWins = 0;
    let maxHardMs = 0;

    for (let g = 0; g < 8; g++) {
      const track = tracks[g % tracks.length]!;
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'Hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'Easy', kind: 'bot', botLevel: 'easy' },
      ];
      const r = new MatchRunner(game, ps, { track, laps: 1, crashTurns: 1 }, { manual: true });
      for (let i = 0; i < 600 && !r.over; i++) await Promise.resolve();
      expect(r.over).toBe(true);
      const st = r.state as PRState;
      if (st.winners?.includes(0)) hardWins++;
      r.stop();

      // Also time solo race finish speed (hard vs easy on same track & seed).
      const runSolo = (level: BotLevel, seed: number) => {
        let s = init(players(2, true, level), { track, laps: 1, crashTurns: 1 }, seed, 0);
        const rng = makeRng(seed);
        let steps = 0;
        while (s.winners === null && steps < 300) {
          const t0 = performance.now();
          const a = game.engine.bot(s, s.turn, level, rng, 0)!;
          const dt = performance.now() - t0;
          if (level === 'hard' && dt > maxHardMs) maxHardMs = dt;
          s = applyMove(s, s.turn, a)!;
          steps++;
        }
        return s.round;
      };
      hardTotalRounds += runSolo('hard', g + 10);
      easyTotalRounds += runSolo('easy', g + 10);
    }

    expect(maxHardMs).toBeLessThanOrEqual(50);
    expect(hardWins).toBeGreaterThanOrEqual(6);
    expect(hardTotalRounds).toBeLessThan(easyTotalRounds);
  });
});


describe('paper racing regressions', () => {
  it('random tracks are really procedural (not the clover fallback) and differ by seed', () => {
    const clover = getTrack('clover', 1);
    const sigs = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const t = getTrack('random', seed * 7919);
      expect(JSON.stringify(t.outer)).not.toBe(JSON.stringify(clover.outer));
      sigs.add(JSON.stringify(t.outer));
    }
    expect(sigs.size).toBe(12);
  });

  it('checkpoints only count when crossed in the forward direction', () => {
    const track = getTrack('oval', 1);
    const gate = track.checkpoints[0]!;
    const dir = track.gateDirs[0]!;
    const mid = { x: (gate[0].x + gate[1].x) / 2, y: (gate[0].y + gate[1].y) / 2 };
    const before = { x: mid.x - dir.x * 2, y: mid.y - dir.y * 2 };
    const after = { x: mid.x + dir.x * 2, y: mid.y + dir.y * 2 };
    expect(advanceGates(track, before, after, 0, 1, 0).cp).toBe(1);
    expect(advanceGates(track, after, before, 0, 1, 0).cp).toBe(0);
  });

  it('apply never mutates its input state', () => {
    const s = init(players(3), DEFAULT_SETTINGS, 3, 0);
    const snap = JSON.stringify(s);
    const n = applyMove(s, 0, { ax: 1, ay: 0 });
    expect(n).not.toBeNull();
    expect(JSON.stringify(s)).toBe(snap);
  });

  it('keeps trails capped so a long 6-car race view stays small', () => {
    const ps = players(6, true, 'hard');
    let s = init(ps, { track: 'hairpin', laps: 3, crashTurns: 1 }, 99, 0);
    const rng = makeRng(5);
    let steps = 0;
    let maxView = 0;
    while (s.winners === null && steps < 2000) {
      s = applyMove(s, s.turn, game.engine.bot(s, s.turn, 'hard', rng, 0)!)!;
      steps++;
      maxView = Math.max(maxView, JSON.stringify(game.engine.view(s, null)).length);
    }
    expect(s.winners).not.toBeNull();
    for (const c of s.cars) expect(c.trail.length).toBeLessThanOrEqual(MAX_TRAIL);
    expect(maxView).toBeLessThan(8000);
    for (const c of s.cars) expect(c.stats!.moves).toBeGreaterThan(0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(game.engine.view(s, null))))).not.toBeNull();
  });

  it('parseView rejects inconsistent cars', () => {
    const s = init(players(3), DEFAULT_SETTINGS, 12, 0);
    const v = JSON.parse(JSON.stringify(game.engine.view(s, null)));
    const withCar = (i: number, patch: object) => ({ ...v, cars: v.cars.map((c: object, k: number) => (k === i ? { ...c, ...patch } : c)) });
    expect(game.engine.parseView(v)).not.toBeNull();
    expect(game.engine.parseView(withCar(0, { pos: { x: -3, y: 4 } }))).toBeNull();
    expect(game.engine.parseView(withCar(0, { pos: { x: 0, y: 0 }, trail: [{ x: 0, y: 0 }] }))).toBeNull(); // off track
    expect(game.engine.parseView(withCar(0, { trail: [{ x: 1, y: 1 }] }))).toBeNull(); // trail end != pos
    expect(game.engine.parseView(withCar(0, { pos: v.cars[1].pos, trail: v.cars[1].trail }))).toBeNull(); // shared point
    expect(game.engine.parseView(withCar(0, { finished: true }))).toBeNull();
    expect(game.engine.parseView(withCar(0, { trail: new Array(MAX_TRAIL + 1).fill(v.cars[0].pos) }))).toBeNull();
    expect(game.engine.parseView({ ...v, winners: [0, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v, winners: [0] })).toBeNull(); // winner not finished
  });
});

describe('paper racing move picker', () => {
  it('frames all nine points at tappable spacing on a small phone, including at speed', () => {
    for (const [w, h] of [[360, 440], [620, 260]] as const) {
      for (const vel of [{ x: 0, y: 0 }, { x: 3, y: -2 }, { x: 9, y: 0 }, { x: -7, y: 8 }]) {
        const cam = frameTurn({ x: 20, y: 10 }, vel, w, h);
        expect(cam.zoom).toBeGreaterThanOrEqual(PICK_ZOOM);
        for (const dx of [-1, 1]) {
          for (const dy of [-1, 1]) {
            const sx = w / 2 + (20 + vel.x + dx - cam.x) * cam.zoom;
            const sy = h / 2 + (10 + vel.y + dy - cam.y) * cam.zoom;
            expect(sx).toBeGreaterThan(20);
            expect(sx).toBeLessThan(w - 20);
            expect(sy).toBeGreaterThan(20);
            expect(sy).toBeLessThan(h - 20);
          }
        }
      }
    }
  });

  it('plays only on press and release of the same point', () => {
    const g = new Gesture();
    g.down(1, { x: 10, y: 10 }, 4);
    expect(g.preview).toBe(4);
    expect(g.up(1, 4).pick).toBe(4);

    g.down(1, { x: 10, y: 10 }, 4);
    g.move(1, { x: 80, y: 10 }, -1);
    expect(g.preview).toBe(-1);
    expect(g.up(1, -1).pick).toBe(-1);

    g.down(1, { x: 10, y: 10 }, 4);
    g.disarm();
    expect(g.up(1, 4).pick).toBe(-1);
  });

  it('never plays at the end of a pan or pinch', () => {
    const g = new Gesture();
    g.down(1, { x: 0, y: 0 }, -1);
    expect(g.move(1, { x: 60, y: 0 }, 4).type).toBe('pan');
    expect(g.up(1, 4)).toEqual({ pick: -1, tap: false });

    g.down(1, { x: 0, y: 0 }, 4);
    g.down(2, { x: 50, y: 0 }, 5);
    expect(g.move(2, { x: 100, y: 0 }, 5)).toMatchObject({ type: 'pinch', scale: 2 });
    expect(g.up(2, 5).pick).toBe(-1);
    expect(g.up(1, 4).pick).toBe(-1);
    expect(g.mode).toBe('idle');
  });
});

describe('paper racing results figures', () => {
  it('records turns, top speed and an exact thinned racing line', () => {
    let st = startStats({ x: 3, y: 4 });
    for (let i = 1; i <= 300; i++) st = addTurn(st, { x: i % 48, y: i % 38 }, { x: i === 7 ? 6 : 1, y: 0 });
    expect(st.moves).toBe(300);
    expect(st.top).toBe(36);
    const pts = decodePath(st.path);
    expect(pts.length).toBeLessThanOrEqual(PATH_POINTS);
    expect(pts[0]).toEqual({ x: 3, y: 4 });
    pts.slice(1).forEach((p, i) => expect(p).toEqual({ x: ((i + 1) * 4) % 48, y: ((i + 1) * 4) % 38 }));
  });

  it('counts crashes as turns, and views without figures still parse', () => {
    let s = init(players(2), DEFAULT_SETTINGS, 4, 0);
    s = applyMove(s, 0, { ax: 1, ay: 0 })!;
    expect(s.cars[0]!.stats).toMatchObject({ moves: 1, top: 1 });
    const v = JSON.parse(JSON.stringify(game.engine.view(s, null)));
    expect(game.engine.parseView(v)).toEqual(v);
    for (const c of v.cars) delete c.stats;
    expect(game.engine.parseView(v)).toEqual(v);
    v.cars[0].stats = { moves: 5, top: 1, path: 'AB' };
    expect(game.engine.parseView(v)).toBeNull();
  });

  it('keeps the largest possible 6-car view under 8 KB', () => {
    const s = init(players(6), { track: 'random', laps: 3, crashTurns: 3 }, 4294967295, 0);
    const worst = {
      ...game.engine.view(s, null),
      moves: 100000,
      cars: s.cars.map((c) => ({
        ...c,
        trail: new Array(MAX_TRAIL).fill({ x: 47, y: 37 }),
        finishDist: 12.345678901234567,
        crashes: 5000,
        stats: { moves: 100000, top: 3200, path: 'l'.repeat(PATH_POINTS * 2) },
      })),
    };
    expect(JSON.stringify(worst).length).toBeLessThan(8192);
  });
});
