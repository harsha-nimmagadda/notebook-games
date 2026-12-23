/**
 * Paper Racing rules engine. Pure, deterministic, no DOM.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isObj, pick } from '../util';
import { botMove } from './bot';
import { addTurn, parseStats, startStats, type CarStats } from './stats';
import {
  advanceGates,
  getTrack,
  isPointOnTrack,
  isSegmentOnTrack,
  TRACK_IDS,
  trackDistanceToFinish,
  type Point,
  type Track,
  type TrackId,
} from './tracks';

/** Trails are cosmetic; only the newest points are kept so views stay small (a few KB) in long races. */
export const MAX_TRAIL = 40;

export type CrashPenalty = 0 | 1 | 2 | 3; // 0 = out of the race, 1..3 = lose N turns

export interface PRSettings {
  track: TrackId;
  laps: number;
  crashTurns: CrashPenalty;
}

export const LAPS_OPTIONS = [1, 2, 3] as const;
export const CRASH_OPTIONS: readonly { value: CrashPenalty; text: string }[] = [
  { value: 1, text: 'Lose 1 turn' },
  { value: 2, text: 'Lose 2' },
  { value: 3, text: 'Lose 3' },
  { value: 0, text: 'Out of race' },
];

export const DEFAULT_SETTINGS: PRSettings = {
  track: 'oval',
  laps: 1,
  crashTurns: 1,
};

export function parseSettings(x: unknown): PRSettings {
  const o = isObj(x) ? x : {};
  const track = pick(o.track, TRACK_IDS, DEFAULT_SETTINGS.track);
  const laps = clampInt(o.laps, 1, 3, DEFAULT_SETTINGS.laps);
  const rawCrash = clampInt(o.crashTurns, 0, 3, DEFAULT_SETTINGS.crashTurns);
  const crashTurns = ([0, 1, 2, 3].includes(rawCrash) ? rawCrash : 1) as CrashPenalty;
  return { track, laps, crashTurns };
}

export interface CarState {
  pos: Point;
  vel: Point;
  trail: Point[];
  lapsDone: number;
  cp: number;
  skipTurns: number;
  crashes: number;
  out: boolean;
  finished: boolean;
  finishDist: number;
  /** Figures for the results page; absent in views from older hosts. */
  stats?: CarStats;
}

export interface PRState {
  track: TrackId;
  trackSeed: number;
  laps: number;
  crashTurns: CrashPenalty;
  n: number;
  cars: CarState[];
  turn: Seat;
  round: number;
  roundFirst: Seat;
  finishingRound: boolean;
  winners: Seat[] | null;
  moves: number;
  rng: number;
}

export type PRView = Omit<PRState, 'rng'>;

export interface PRAction {
  ax: -1 | 0 | 1;
  ay: -1 | 0 | 1;
}

export interface CandidateMove {
  ax: -1 | 0 | 1;
  ay: -1 | 0 | 1;
  next: Point;
  vel: Point;
  legal: boolean;
  offTrack: boolean;
  occupied: boolean;
}

const ACCELS: readonly (-1 | 0 | 1)[] = [-1, 0, 1];

export function trackFor(s: { track: TrackId; trackSeed: number }): Track {
  return getTrack(s.track, s.trackSeed);
}

/** All 9 candidate points for `seat` on the current state. */
export function candidatesFor(s: Pick<PRState, 'track' | 'trackSeed' | 'cars'>, seat: Seat): CandidateMove[] {
  const track = trackFor(s);
  const car = s.cars[seat]!;
  const out: CandidateMove[] = [];
  for (const ay of ACCELS) {
    for (const ax of ACCELS) {
      const nvx = car.vel.x + ax;
      const nvy = car.vel.y + ay;
      const next = { x: car.pos.x + nvx, y: car.pos.y + nvy };
      const offTrack = !isSegmentOnTrack(track, car.pos, next);
      const occupied = s.cars.some((other, i) => i !== seat && !other.out && other.pos.x === next.x && other.pos.y === next.y);
      out.push({
        ax,
        ay,
        next,
        vel: { x: nvx, y: nvy },
        legal: !offTrack && !occupied,
        offTrack,
        occupied,
      });
    }
  }
  return out;
}

export function init(players: PlayerInfo[], settings: PRSettings, seed: number, _now: number): PRState {
  const trackSeed = seed >>> 0;
  const track = getTrack(settings.track, trackSeed);
  const n = players.length;
  const cars: CarState[] = Array.from({ length: n }, (_, i) => {
    const sp = track.startPoints[i]!;
    return {
      pos: { x: sp.x, y: sp.y },
      vel: { x: 0, y: 0 },
      trail: [{ x: sp.x, y: sp.y }],
      lapsDone: 0,
      cp: 0,
      skipTurns: 0,
      crashes: 0,
      out: false,
      finished: false,
      finishDist: 0,
      stats: startStats(sp),
    };
  });
  return {
    track: settings.track,
    trackSeed,
    laps: settings.laps,
    crashTurns: settings.crashTurns,
    n,
    cars,
    turn: 0,
    round: 0,
    roundFirst: 0,
    finishingRound: false,
    winners: null,
    moves: 0,
    rng: trackSeed,
  };
}

function resolveWinners(cars: readonly CarState[]): Seat[] {
  let maxDist = -Infinity;
  for (const c of cars) {
    if (c.finished && c.finishDist > maxDist) maxDist = c.finishDist;
  }
  const winners: Seat[] = [];
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i]!;
    if (c.finished && Math.abs(c.finishDist - maxDist) <= 1e-6) winners.push(i);
  }
  return winners;
}

function advanceTurn(
  cars: CarState[],
  curSeat: Seat,
  round: number,
  roundFirst: Seat,
  finishingRound: boolean,
): { turn: Seat; round: number; winners: Seat[] | null } {
  const n = cars.length;
  if (cars.every((c) => c.out)) return { turn: curSeat, round, winners: [] };

  let seat = curSeat;
  let r = round;
  // Bounded loop: max penalty is 3 turns per car, so <= 4 * n steps.
  const limit = 5 * n + 2;
  for (let step = 0; step < limit; step++) {
    seat = (seat + 1) % n;
    if (seat === roundFirst) {
      if (finishingRound) {
        return { turn: curSeat, round: r, winners: resolveWinners(cars) };
      }
      r++;
      if (cars.every((c) => c.out || c.finished)) {
        return { turn: curSeat, round: r, winners: resolveWinners(cars) };
      }
    }
    const c = cars[seat]!;
    if (c.out || c.finished) continue;
    if (c.skipTurns > 0) {
      cars[seat] = { ...c, skipTurns: c.skipTurns - 1 };
      continue;
    }
    return { turn: seat, round: r, winners: null };
  }
  return { turn: curSeat, round: r, winners: resolveWinners(cars) };
}

/** Apply `seat`'s move `{ ax, ay }`. Returns null if illegal. */
export function applyMove(s: PRState, seat: Seat, a: PRAction): PRState | null {
  if (s.winners !== null || seat !== s.turn) return null;
  const car = s.cars[seat];
  if (!car || car.out || car.finished) return null;

  const track = trackFor(s);
  const cands = candidatesFor(s, seat);
  const chosen = cands.find((c) => c.ax === a.ax && c.ay === a.ay);
  if (!chosen) return null;

  const hasLegal = cands.some((c) => c.legal);
  const cars = s.cars.slice();
  let finishingRound = s.finishingRound;

  if (hasLegal) {
    if (!chosen.legal) return null;
    const gates = advanceGates(track, car.pos, chosen.next, car.cp, s.laps, car.lapsDone);
    const finished = gates.lapsDone >= s.laps;
    if (finished) finishingRound = true;
    cars[seat] = {
      ...car,
      pos: chosen.next,
      vel: chosen.vel,
      trail: [...(car.trail.length >= MAX_TRAIL ? car.trail.slice(car.trail.length - MAX_TRAIL + 1) : car.trail), chosen.next],
      lapsDone: gates.lapsDone,
      cp: gates.cp,
      finished,
      finishDist: finished ? gates.finishDist : 0,
    };
  } else {
    // Every option crashes: zero velocity at last legal point + apply crash penalty.
    cars[seat] = {
      ...car,
      vel: { x: 0, y: 0 },
      crashes: car.crashes + 1,
      out: s.crashTurns === 0,
      skipTurns: s.crashTurns === 0 ? 0 : s.crashTurns,
    };
  }

  if (car.stats) {
    const moved = cars[seat]!;
    cars[seat] = { ...moved, stats: addTurn(car.stats, moved.pos, moved.vel) };
  }

  const next = advanceTurn(cars, seat, s.round, s.roundFirst, finishingRound);
  return {
    ...s,
    cars,
    turn: next.turn,
    round: next.round,
    finishingRound,
    winners: next.winners,
    moves: s.moves + 1,
  };
}

function isPoint(x: unknown, maxX: number, maxY: number): x is Point {
  return isObj(x) && isInt(x.x, 0, maxX) && isInt(x.y, 0, maxY);
}

function parseCar(x: unknown, track: Track, laps: number): CarState | null {
  if (!isObj(x)) return null;
  const cols = track.cols;
  const rows = track.rows;
  const numCp = track.checkpoints.length;
  if (!isPoint(x.pos, cols, rows) || !isPointOnTrack(track, x.pos)) return null;
  if (!isObj(x.vel) || !isInt(x.vel.x, -40, 40) || !isInt(x.vel.y, -40, 40)) return null;
  if (!Array.isArray(x.trail) || x.trail.length < 1 || x.trail.length > MAX_TRAIL) return null;
  const trail: Point[] = [];
  for (const p of x.trail) {
    if (!isPoint(p, cols, rows)) return null;
    trail.push({ x: p.x, y: p.y });
  }
  const last = trail[trail.length - 1]!;
  if (last.x !== x.pos.x || last.y !== x.pos.y) return null;
  if (!isInt(x.lapsDone, 0, laps) || !isInt(x.cp, 0, numCp)) return null;
  if (!isInt(x.skipTurns, 0, 3) || !isInt(x.crashes, 0, 5000)) return null;
  if (typeof x.out !== 'boolean' || typeof x.finished !== 'boolean') return null;
  if (x.finished && (x.out || x.lapsDone !== laps)) return null;
  if (!x.finished && x.lapsDone >= laps) return null;
  if (typeof x.finishDist !== 'number' || !Number.isFinite(x.finishDist) || Math.abs(x.finishDist) > 100) return null;
  const stats = x.stats === undefined ? undefined : parseStats(x.stats, cols, rows);
  if (stats === null) return null;
  return {
    ...(stats ? { stats } : {}),
    pos: { x: x.pos.x, y: x.pos.y },
    vel: { x: x.vel.x, y: x.vel.y },
    trail,
    lapsDone: x.lapsDone,
    cp: x.cp,
    skipTurns: x.skipTurns,
    crashes: x.crashes,
    out: x.out,
    finished: x.finished,
    finishDist: x.finishDist,
  };
}

export function parseView(x: unknown): PRView | null {
  if (!isObj(x)) return null;
  if (!TRACK_IDS.includes(x.track as TrackId)) return null;
  if (typeof x.trackSeed !== 'number' || !Number.isInteger(x.trackSeed) || x.trackSeed < 0 || x.trackSeed > 0xffffffff) return null;
  if (!isInt(x.laps, 1, 3) || !isInt(x.crashTurns, 0, 3)) return null;
  if (!isInt(x.n, 2, 6)) return null;
  const track = getTrack(x.track as TrackId, x.trackSeed);
  if (!Array.isArray(x.cars) || x.cars.length !== x.n) return null;
  const cars: CarState[] = [];
  for (const c of x.cars) {
    const parsed = parseCar(c, track, x.laps);
    if (!parsed) return null;
    cars.push(parsed);
  }
  if (!isInt(x.turn, 0, x.n - 1) || !isInt(x.round, 0, 10_000) || !isInt(x.roundFirst, 0, x.n - 1)) return null;
  if (typeof x.finishingRound !== 'boolean') return null;
  let winners: Seat[] | null = null;
  if (x.winners !== null) {
    if (!Array.isArray(x.winners) || x.winners.length > x.n) return null;
    for (const w of x.winners) {
      if (!isInt(w, 0, x.n - 1) || !cars[w]!.finished) return null;
    }
    winners = x.winners.slice();
    if (new Set(winners).size !== winners.length) return null;
  }
  const seen = new Set<number>();
  for (const c of cars) {
    if (c.out) continue;
    const k = c.pos.y * (track.cols + 1) + c.pos.x;
    if (seen.has(k)) return null;
    seen.add(k);
  }
  if (!isInt(x.moves, 0, 100_000)) return null;
  return {
    track: x.track as TrackId,
    trackSeed: x.trackSeed,
    laps: x.laps,
    crashTurns: x.crashTurns as CrashPenalty,
    n: x.n,
    cars,
    turn: x.turn,
    round: x.round,
    roundFirst: x.roundFirst,
    finishingRound: x.finishingRound,
    winners,
    moves: x.moves,
  };
}

export const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;

/** Seats in race order: finishers by distance past the line, then by distance still to drive, then retired cars. */
export function standings(v: Pick<PRView, 'track' | 'trackSeed' | 'cars' | 'laps'>): Seat[] {
  const track = trackFor(v);
  const rank = v.cars.map((c) => {
    if (c.finished) return -1000 - c.finishDist;
    const rem = trackDistanceToFinish(track, c.pos, c.cp, c.lapsDone, v.laps);
    return c.out ? 1e6 + rem : rem;
  });
  return v.cars.map((_, i) => i).sort((a, b) => rank[a]! - rank[b]! || a - b);
}

function summary(v: PRView): ViewSummary {
  const order = standings(v);
  // Timing tower: position, then lap (or why the car is stopped).
  const scores = v.cars.map((c, i) => {
    if (c.out) return 'OUT';
    const place = ordinal(order.indexOf(i) + 1);
    if (c.finished) return `${place} 🏁`;
    if (c.skipTurns > 0) return `${place} PIT ${c.skipTurns}`;
    return `${place} L${Math.min(v.laps, c.lapsDone + 1)}/${v.laps}`;
  });

  if (v.winners !== null) {
    const text =
      v.winners.length === 0
        ? 'All cars crashed out!'
        : v.winners.length === 1
          ? `${v.laps} lap${v.laps > 1 ? 's' : ''} in ${v.round + 1} rounds`
          : `Photo finish in ${v.round + 1} rounds!`;
    return { toAct: [], scores, outcome: { winners: v.winners, text } };
  }

  const cands = candidatesFor(v, v.turn);
  const forcedCrash = cands.every((c) => !c.legal);
  const status = forcedCrash ? 'No safe move — crash!' : undefined;
  return { toAct: [v.turn], scores, status, outcome: null };
}

export const engine: GameEngine<PRState, PRAction, PRView, PRSettings> = {
  init,
  parseAction: (x) => {
    if (!isObj(x)) return null;
    if (!isInt(x.ax, -1, 1) || !isInt(x.ay, -1, 1)) return null;
    return { ax: x.ax as -1 | 0 | 1, ay: x.ay as -1 | 0 | 1 };
  },
  apply: (s, seat, a) => applyMove(s, seat, a),
  view: (s) => {
    const { rng: _r, ...v } = s;
    return v;
  },
  parseView,
  summary,
  bot: (s, seat, level, rng) => (s.winners === null && seat === s.turn ? botMove(s, seat, level, rng) : null),
  botDelayMs: 380,
};
