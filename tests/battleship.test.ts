import { describe, expect, it } from 'vitest';
import game from '../src/games/battleship';
import { easyShot, hardShot } from '../src/games/battleship/bot';
import {
  canPlaceShip,
  countShipsAfloat,
  engine,
  generateRandomFleet,
  getShipCells,
  getSunkShips,
  init,
  parseSettings,
  validateFleet,
  type PlacedShip,
  type PlayerFleetState,
} from '../src/games/battleship/engine';
import { rotateAround } from '../src/games/battleship/place';
import { report } from '../src/games/battleship/results';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const makePlayers = (n: number, botLevel?: 'easy' | 'normal' | 'hard'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `Player ${i + 1}`,
    kind: botLevel ? 'bot' : 'human',
    botLevel,
  }));

describe('battleship placement validation', () => {
  it('validates standard 10x10 and 8x8 fleets', () => {
    const rng = makeRng(42);
    const fleet10 = generateRandomFleet(10, false, rng);
    expect(validateFleet(fleet10, 10, false)).toBe(true);
    expect(fleet10.length).toBe(5);

    const fleet8 = generateRandomFleet(8, false, rng);
    expect(validateFleet(fleet8, 8, false)).toBe(true);
    expect(fleet8.length).toBe(4);
  });

  it('rejects out-of-bounds ship placements', () => {
    const invalidShip: PlacedShip = {
      id: 0,
      name: 'Carrier',
      size: 5,
      row: 0,
      col: 7, // 7 + 5 = 12 > 10
      horizontal: true,
    };
    expect(canPlaceShip(invalidShip, [], 10, false)).toBe(false);

    const validShip: PlacedShip = {
      id: 0,
      name: 'Carrier',
      size: 5,
      row: 0,
      col: 5, // 5 + 5 = 10 <= 10
      horizontal: true,
    };
    expect(canPlaceShip(validShip, [], 10, false)).toBe(true);
  });

  it('rejects overlapping ships', () => {
    const s1: PlacedShip = { id: 0, name: 'Carrier', size: 5, row: 2, col: 2, horizontal: true };
    const s2: PlacedShip = { id: 1, name: 'Battleship', size: 4, row: 1, col: 3, horizontal: false }; // crosses at (2, 3)
    expect(canPlaceShip(s2, [s1], 10, true)).toBe(false);
  });

  it('respects allowTouch setting', () => {
    const s1: PlacedShip = { id: 0, name: 'Carrier', size: 5, row: 2, col: 0, horizontal: true };
    const s2: PlacedShip = { id: 1, name: 'Battleship', size: 4, row: 3, col: 0, horizontal: true }; // directly touches row 2

    // When touching is forbidden
    expect(canPlaceShip(s2, [s1], 10, false)).toBe(false);
    // When touching is allowed
    expect(canPlaceShip(s2, [s1], 10, true)).toBe(true);
  });

  it('rejects incomplete fleets or mismatched ship types', () => {
    const fleet = [
      { id: 0, name: 'Carrier', size: 5, row: 0, col: 0, horizontal: true },
      { id: 1, name: 'Battleship', size: 4, row: 2, col: 0, horizontal: true },
    ];
    expect(validateFleet(fleet, 10, false)).toBe(false);
  });
});

describe('battleship shot resolution and sinking', () => {
  it('handles hits, misses, duplicate shots, and turn alternation', () => {
    const settings = parseSettings({ gridSize: 10, salvo: false, extraShotOnHit: false });
    let s = init(makePlayers(2), settings, 123, 0);

    const rng = makeRng(99);
    const f0 = generateRandomFleet(10, false, rng);
    const f1 = generateRandomFleet(10, false, rng);

    // Both players ready up
    s = game.engine.apply(s, 0, { type: 'ready', fleet: f0 }, 0)!;
    expect(s.phase).toBe('placement');
    s = game.engine.apply(s, 1, { type: 'ready', fleet: f1 }, 0)!;
    expect(s.phase).toBe('battle');
    expect(s.turn).toBe(0);

    // Seat 1 shooting on Seat 0's turn is rejected
    expect(game.engine.apply(s, 1, { type: 'shoot', target: 0, row: 0, col: 0 }, 0)).toBeNull();

    // Shooting oneself is rejected
    expect(game.engine.apply(s, 0, { type: 'shoot', target: 0, row: 0, col: 0 }, 0)).toBeNull();

    // Out of bounds shot is rejected
    expect(game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 10, col: 0 }, 0)).toBeNull();

    // Seat 0 shoots at a known cell of Seat 1's first ship
    const targetCell = getShipCells(f1[0]!)[0]!;
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: targetCell.row, col: targetCell.col }, 0)!;
    expect(s).not.toBeNull();
    expect(s.fleets[1]!.shotsReceived[0]!.hit).toBe(true);
    expect(s.fleets[1]!.shotsReceived[0]!.shooter).toBe(0);

    // Turn moves to Seat 1 (since extraShotOnHit is false)
    expect(s.turn).toBe(1);

    // Duplicate shot on the same cell is rejected
    // Wait until Seat 0 gets to shoot again:
    // Seat 1 shoots a miss
    s = game.engine.apply(s, 1, { type: 'shoot', target: 0, row: 9, col: 9 }, 0)!;
    expect(s.turn).toBe(0);

    // Duplicate shot from Seat 0
    expect(game.engine.apply(s, 0, { type: 'shoot', target: 1, row: targetCell.row, col: targetCell.col }, 0)).toBeNull();
  });

  it('detects sinking when all cells of a ship are hit', () => {
    const settings = parseSettings({ gridSize: 10 });
    let s = init(makePlayers(2), settings, 1, 0);
    const rng = makeRng(5);
    const f0 = generateRandomFleet(10, false, rng);
    // Controlled placement for seat 1: place destroyer (size 2) at (0,0) and (0,1)
    const f1: PlacedShip[] = [
      { id: 0, name: 'Carrier', size: 5, row: 2, col: 0, horizontal: true },
      { id: 1, name: 'Battleship', size: 4, row: 4, col: 0, horizontal: true },
      { id: 2, name: 'Cruiser', size: 3, row: 6, col: 0, horizontal: true },
      { id: 3, name: 'Submarine', size: 3, row: 8, col: 0, horizontal: true },
      { id: 4, name: 'Destroyer', size: 2, row: 0, col: 0, horizontal: true },
    ];
    s = game.engine.apply(s, 0, { type: 'ready', fleet: f0 }, 0)!;
    s = game.engine.apply(s, 1, { type: 'ready', fleet: f1 }, 0)!;

    // Shot 1 on Destroyer (0, 0)
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 0 }, 0)!;
    expect(s.lastFeedback?.hit).toBe(true);
    expect(s.lastFeedback?.sunkShipName).toBeUndefined();
    expect(getSunkShips(s.fleets[1]!).length).toBe(0);

    // Seat 1 passes turn by shooting (9, 9)
    s = game.engine.apply(s, 1, { type: 'shoot', target: 0, row: 9, col: 9 }, 0)!;

    // Shot 2 on Destroyer (0, 1) -> Sinks it!
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 1 }, 0)!;
    expect(s.lastFeedback?.hit).toBe(true);
    expect(s.lastFeedback?.sunkShipName).toBe('Destroyer');
    expect(getSunkShips(s.fleets[1]!).map((sh) => sh.name)).toContain('Destroyer');
  });
});

describe('battleship salvo and extra shot modes', () => {
  it('salvo mode grants shots equal to ships afloat', () => {
    const settings = parseSettings({ salvo: true, extraShotOnHit: false });
    let s = init(makePlayers(2), settings, 1, 0);
    const rng = makeRng(10);
    s = game.engine.apply(s, 0, { type: 'ready', fleet: generateRandomFleet(10, false, rng) }, 0)!;
    s = game.engine.apply(s, 1, { type: 'ready', fleet: generateRandomFleet(10, false, rng) }, 0)!;

    expect(s.shotsRemaining).toBe(5);
    expect(s.turn).toBe(0);

    // Fire 4 shots
    for (let c = 0; c < 4; c++) {
      s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: c }, 0)!;
      expect(s.turn).toBe(0);
      expect(s.shotsRemaining).toBe(5 - (c + 1));
    }

    // 5th shot completes the salvo -> turn passes to seat 1
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 4 }, 0)!;
    expect(s.turn).toBe(1);
    expect(s.shotsRemaining).toBe(5);
  });

  it('extraShotOnHit grants another shot immediately upon hitting', () => {
    const settings = parseSettings({ salvo: false, extraShotOnHit: true });
    let s = init(makePlayers(2), settings, 1, 0);
    const f0: PlacedShip[] = [
      { id: 0, name: 'Carrier', size: 5, row: 0, col: 0, horizontal: true },
      { id: 1, name: 'Battleship', size: 4, row: 2, col: 0, horizontal: true },
      { id: 2, name: 'Cruiser', size: 3, row: 4, col: 0, horizontal: true },
      { id: 3, name: 'Submarine', size: 3, row: 6, col: 0, horizontal: true },
      { id: 4, name: 'Destroyer', size: 2, row: 8, col: 0, horizontal: true },
    ];
    s = game.engine.apply(s, 0, { type: 'ready', fleet: f0 }, 0)!;
    s = game.engine.apply(s, 1, { type: 'ready', fleet: f0 }, 0)!;

    // Shot 1 is a hit at (0, 0)
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 0 }, 0)!;
    expect(s.lastFeedback?.hit).toBe(true);
    expect(s.turn).toBe(0); // retains turn!

    // Shot 2 is a miss at (9, 9)
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 9, col: 9 }, 0)!;
    expect(s.lastFeedback?.hit).toBe(false);
    expect(s.turn).toBe(1); // turn passes
  });
});

describe('battleship view redaction', () => {
  it('never reveals unhit or unsunk opponent ships in view(s, seat)', () => {
    const s0 = init(makePlayers(2), parseSettings({}), 42, 0);
    const rng = makeRng(77);
    const f0 = generateRandomFleet(10, false, rng);
    const f1 = generateRandomFleet(10, false, rng);
    let s = game.engine.apply(s0, 0, { type: 'ready', fleet: f0 }, 0)!;
    s = game.engine.apply(s, 1, { type: 'ready', fleet: f1 }, 0)!;

    // View from perspective of seat 0
    const v0 = game.engine.view(s, 0);
    expect(v0.viewer).toBe(0);
    expect(v0.myFleet?.ships).toEqual(f0);

    // Opponent 1's view
    const opp1 = v0.opponents.find((o) => o.seat === 1)!;
    expect(opp1).toBeDefined();
    expect(opp1.sunkShips.length).toBe(0);
    // The opp1 object must NOT contain opponent's unhit ships
    expect((opp1 as any).ships).toBeUndefined();

    // Test JSON serialization of view: ensure NO ship coordinates of Seat 1 leak
    const parsed = JSON.parse(JSON.stringify(v0));
    expect(parsed.opponents[0].ships).toBeUndefined();
    expect(parsed.opponents[0].sunkShips).toEqual([]);

    // view(s, null) is omniscient and reveals all fleets
    const vAll = game.engine.view(s, null);
    expect(vAll.viewer).toBeNull();
    expect(vAll.allFleets).toBeDefined();
    expect(vAll.allFleets![1]!.ships).toEqual(f1);
  });
});

describe('battleship 3-4 players free-for-all elimination', () => {
  it('eliminates players when all ships sink and passes turn among alive players', () => {
    const settings = parseSettings({ gridSize: 8 });
    let s = init(makePlayers(3), settings, 999, 0);

    // 8x8 fleet has 4 ships: Battleship (4), Cruiser (3), Submarine (3), Destroyer (2) = 12 cells
    const fleet: PlacedShip[] = [
      { id: 0, name: 'Battleship', size: 4, row: 0, col: 0, horizontal: true },
      { id: 1, name: 'Cruiser', size: 3, row: 2, col: 0, horizontal: true },
      { id: 2, name: 'Submarine', size: 3, row: 4, col: 0, horizontal: true },
      { id: 3, name: 'Destroyer', size: 2, row: 6, col: 0, horizontal: true },
    ];

    s = game.engine.apply(s, 0, { type: 'ready', fleet }, 0)!;
    s = game.engine.apply(s, 1, { type: 'ready', fleet }, 0)!;
    s = game.engine.apply(s, 2, { type: 'ready', fleet }, 0)!;
    expect(s.phase).toBe('battle');

    // Seat 0 targets Seat 1. Hit all 12 cells of Seat 1
    const p1Cells = fleet.flatMap((sh) => getShipCells(sh));
    for (let i = 0; i < p1Cells.length; i++) {
      const c = p1Cells[i]!;
      expect(s.turn).toBe(0);
      s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: c.row, col: c.col }, 0)!;

      const rMiss = 7 - Math.floor(i / 8);
      const cMiss = i % 8;
      if (!s.fleets[1]!.eliminated) {
        expect(s.turn).toBe(1);
        // Seat 1 fires a miss at Seat 2 on an unshot water cell
        s = game.engine.apply(s, 1, { type: 'shoot', target: 2, row: rMiss, col: cMiss }, 0)!;
      }
      expect(s.turn).toBe(2);
      // Seat 2 fires a miss at Seat 0 on an unshot water cell
      s = game.engine.apply(s, 2, { type: 'shoot', target: 0, row: rMiss, col: cMiss }, 0)!;
    }

    // Player 1 should now be eliminated!
    expect(s.fleets[1]!.eliminated).toBe(true);
    expect(countShipsAfloat(s.fleets[1]!)).toBe(0);

    // Turn should cycle between seat 0 and seat 2, skipping seat 1
    expect(s.turn).toBe(0);
    s = game.engine.apply(s, 0, { type: 'shoot', target: 2, row: 1, col: 0 }, 0)!;
    expect(s.turn).toBe(2); // Seat 1 was skipped!

    // Shooting eliminated seat 1 is rejected
    expect(game.engine.apply(s, 2, { type: 'shoot', target: 1, row: 0, col: 0 }, 0)).toBeNull();
  });
});

describe('battleship parseView validation', () => {
  it('round-trips valid views and rejects corrupted views', () => {
    const s = init(makePlayers(2), parseSettings({}), 55, 0);
    const v = game.engine.view(s, 0);
    const parsed = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(parsed).toEqual(v);

    // Corrupt view tests
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({})).toBeNull();
    expect(game.engine.parseView({ ...v, gridSize: 12 })).toBeNull();
    expect(game.engine.parseView({ ...v, phase: 'invalid' })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: -1 })).toBeNull();
    expect(game.engine.parseView({ ...v, opponents: 'not-an-array' })).toBeNull();
  });
});

describe('battleship bot matches and hard bot benchmark', () => {
  it('completes a full 2-player bot-vs-bot game via MatchRunner', async () => {
    const runner = new MatchRunner(game, makePlayers(2, 'normal'), {}, { manual: true });
    for (let i = 0; i < 600 && !runner.over; i++) {
      await Promise.resolve();
    }
    expect(runner.over).toBe(true);
    const sum = runner.summary();
    expect(sum.outcome?.winners.length).toBe(1);
    runner.stop();
  });

  it('completes a full 4-player FFA bot-vs-bot game via MatchRunner', async () => {
    const runner = new MatchRunner(game, makePlayers(4, 'normal'), { gridSize: 8 }, { manual: true });
    for (let i = 0; i < 1000 && !runner.over; i++) {
      await Promise.resolve();
    }
    expect(runner.over).toBe(true);
    const sum = runner.summary();
    expect(sum.outcome?.winners.length).toBe(1);
    runner.stop();
  });

  it('hard wins in fewer average shots than easy', () => {
    // Benchmark: measure the number of shots needed to sink an entire fleet for Hard vs Easy
    const rounds = 12;
    let totalHardShots = 0;
    let totalEasyShots = 0;

    for (let r = 0; r < rounds; r++) {
      const rngFleet = makeRng(1000 + r * 7);
      const fleet = generateRandomFleet(8, false, rngFleet);

      // 1. Simulate Hard bot sinking the fleet
      const hardFleetState: PlayerFleetState = {
        seat: 1,
        ready: true,
        eliminated: false,
        ships: fleet,
        shotsReceived: [],
      };
      const rngHard = makeRng(2000 + r);
      let hardShots = 0;
      while (countShipsAfloat(hardFleetState) > 0 && hardShots < 64) {
        const shot = hardShot(8, false, hardFleetState, rngHard);
        const hit = fleet.some((sh) => getShipCells(sh).some((c) => c.row === shot.r && c.col === shot.c));
        hardFleetState.shotsReceived.push({ row: shot.r, col: shot.c, hit, shooter: 0 });
        hardShots++;
      }
      totalHardShots += hardShots;

      // 2. Simulate Easy bot sinking the same fleet
      const easyFleetState: PlayerFleetState = {
        seat: 1,
        ready: true,
        eliminated: false,
        ships: fleet,
        shotsReceived: [],
      };
      const rngEasy = makeRng(3000 + r);
      let easyShots = 0;
      while (countShipsAfloat(easyFleetState) > 0 && easyShots < 64) {
        const shot = easyShot(8, easyFleetState, rngEasy);
        const hit = fleet.some((sh) => getShipCells(sh).some((c) => c.row === shot.r && c.col === shot.c));
        easyFleetState.shotsReceived.push({ row: shot.r, col: shot.c, hit, shooter: 0 });
        easyShots++;
      }
      totalEasyShots += easyShots;
    }

    const avgHard = totalHardShots / rounds;
    const avgEasy = totalEasyShots / rounds;

    // Hard bot (probability-density map with parity) sinks the fleet in substantially fewer shots than random shooting!
    expect(avgHard).toBeLessThan(avgEasy);
    expect(avgHard).toBeLessThan(avgEasy * 0.8);
  });
});

describe('battleship review regressions', () => {
  const setup = (n: number, over: Record<string, unknown> = {}) => {
    const settings = parseSettings(over);
    const rng = makeRng(5);
    let s = init(makePlayers(n), settings, 9, 0);
    for (let i = 0; i < n; i++) {
      s = game.engine.apply(s, i, { type: 'ready', fleet: generateRandomFleet(settings.gridSize, settings.allowTouch, rng) }, 0)!;
    }
    return s;
  };

  it('placement summary has no misleading scores', () => {
    const s0 = init(makePlayers(2), parseSettings({}), 1, 0);
    expect(game.engine.summary(game.engine.view(s0, 0)).scores).toBeUndefined();
  });

  it('opponent hit records do not leak shipId of ships still afloat', () => {
    let s = setup(2);
    const ship = s.fleets[1]!.ships[0]!;
    const c = getShipCells(ship)[0]!;
    s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: c.row, col: c.col }, 0)!;
    const v = game.engine.view(s, 0);
    expect(v.opponents[0]!.shotsReceived[0]!.hit).toBe(true);
    expect(v.opponents[0]!.shotsReceived[0]!.shipId).toBeUndefined();
  });

  it('game-over view excludes the viewer from opponents and round-trips with allFleets and feedback', () => {
    let s = setup(2, { gridSize: 8, extraShotOnHit: true });
    for (const ship of s.fleets[1]!.ships) {
      for (const c of getShipCells(ship)) {
        s = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: c.row, col: c.col }, 0) ?? s;
      }
    }
    expect(s.phase).toBe('over');
    const v = game.engine.view(s, 1);
    expect(v.opponents.map((o) => o.seat)).toEqual([0]);
    const parsed = game.engine.parseView(JSON.parse(JSON.stringify(v)))!;
    expect(parsed).toEqual(v);
    expect(parsed.allFleets).toBeDefined();
    expect(parsed.lastFeedback).toBeDefined();
  });

  it('parseView and parseAction reject malformed untrusted input', () => {
    const s = setup(2);
    const v = JSON.parse(JSON.stringify(game.engine.view(s, 0)));
    expect(game.engine.parseView({ ...v, opponents: [v.opponents[0], v.opponents[0]] })).toBeNull();
    expect(game.engine.parseView({ ...v, myFleet: { ...v.myFleet, ships: [{ ...v.myFleet.ships[0], col: 9, horizontal: true }] } })).toBeNull();
    expect(game.engine.parseView({ ...v, lastFeedback: { shooter: 9 } })).toBeNull();
    expect(game.engine.parseAction({ type: 'shoot', target: 5, row: 0, col: 0 })).toBeNull();
    expect(game.engine.parseAction({ type: 'ready', fleet: new Array(50).fill({}) })).toBeNull();
  });

  it('apply rejects illegal actions and does not mutate input', () => {
    let s = init(makePlayers(2), parseSettings({}), 1, 0);
    expect(game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 0 }, 0)).toBeNull(); // during placement
    s = setup(2);
    const before = JSON.stringify(s);
    expect(game.engine.apply(s, 0, { type: 'shoot', target: 0, row: 0, col: 0 }, 0)).toBeNull(); // own board
    expect(game.engine.apply(s, 1, { type: 'shoot', target: 0, row: 0, col: 0 }, 0)).toBeNull(); // wrong seat
    const s2 = game.engine.apply(s, 0, { type: 'shoot', target: 1, row: 0, col: 0 }, 0)!;
    expect(JSON.stringify(s)).toBe(before);
    expect(s2).not.toBe(s);
  });
});

describe('battleship tap-to-rotate', () => {
  const ship: PlacedShip = { id: 0, name: 'Carrier', size: 5, row: 9, col: 0, horizontal: true };

  it('rotates around the tapped cell and nudges back into bounds', () => {
    const r = rotateAround(ship, 9, 2, [ship], 10, false)!;
    expect(r.horizontal).toBe(false);
    expect(r.col).toBe(2);
    expect(r.row).toBe(5);
  });

  it('keeps clear of other ships, or gives up', () => {
    const wall: PlacedShip = { id: 1, name: 'Battleship', size: 4, row: 7, col: 1, horizontal: true };
    const r = rotateAround(ship, 9, 2, [ship, wall], 10, true);
    if (r) expect(canPlaceShip(r, [wall], 10, true)).toBe(true);
    expect(rotateAround(ship, 9, 2, [ship, wall], 10, true, 0)).toBeNull();
  });
});

describe('battleship after-action report', () => {
  it('counts shots, hits and losses per player from the final view', () => {
    let s = init(makePlayers(2), parseSettings({}), 3, 0);
    const fleet = generateRandomFleet(10, false, makeRng(5));
    s = engine.apply(s, 0, { type: 'ready', fleet }, 0)!;
    s = engine.apply(s, 1, { type: 'ready', fleet }, 0)!;
    const c = getShipCells(fleet[4]!)[0]!;
    s = engine.apply(s, 0, { type: 'shoot', target: 1, row: c.row, col: c.col }, 0)!;
    const [a, b] = report(engine.view(s, null).allFleets!);
    expect(a).toMatchObject({ shots: 1, hits: 1, lost: 0 });
    expect(b).toMatchObject({ shots: 0, hits: 0, lost: 0 });
  });
});
