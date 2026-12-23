/**
 * Pen Fighters engine. Pure, deterministic.
 * Simulates each flick at 1/120 s in `apply`, stores compact 30 fps keyframes in state/view,
 * and advances the turn (plus sudden-death shrinking and respawns) in `tick` after replayUntil.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, clampInt, isInt, isObj, pick } from '../util';
import { botMove } from './bot';
import {
  buildObstacles,
  buildSpawns,
  clamp,
  clonePens,
  DESK_DIMS,
  findRespawnSpot,
  isSpotFree,
  MIN_POWER,
  round1,
  round3,
  simulateFlick,
  wrapAngle,
  type DeskSize,
  type FallEvent,
  type FlickInput,
  type Impact,
  MAX_IMPACTS,
  type Keyframe,
  type Obstacle,
  type PenBody,
} from './physics';
import { buildTimeline } from './replay';

export interface PFSettings {
  lives: 1 | 2 | 3;
  size: DeskSize;
  eraser: boolean;
  ruler: boolean;
}

export const LIVES_OPTIONS = [1, 2, 3] as const;
export const DESK_SIZES: readonly DeskSize[] = ['small', 'normal', 'big'];

export const DEFAULT_SETTINGS: PFSettings = {
  lives: 2,
  size: 'normal',
  eraser: false,
  ruler: false,
};

export function parseSettings(x: unknown): PFSettings {
  const o = isObj(x) ? x : {};
  return {
    lives: clampInt(o.lives, 1, 3, DEFAULT_SETTINGS.lives) as 1 | 2 | 3,
    size: pick(o.size, DESK_SIZES, DEFAULT_SETTINGS.size),
    eraser: bool(o.eraser, DEFAULT_SETTINGS.eraser),
    ruler: bool(o.ruler, DEFAULT_SETTINGS.ruler),
  };
}

/** Per-seat match figures for the results panel. */
export interface PFStats {
  /** Rivals knocked off (the desk) by this seat's flicks. */
  ko: number;
  /** Times this seat's pen left the desk, for any reason. */
  falls: number;
  /** Fastest pen-on-pen hit by this seat's own pen on its own flick (closing speed, px/s). */
  best: number;
}

export interface PFState {
  n: number;
  maxLives: number;
  size: DeskSize;
  eraser: boolean;
  ruler: boolean;
  hw: number;
  hh: number;
  initHw: number;
  initHh: number;
  pens: PenBody[];
  obstacles: Obstacle[];
  turn: Seat;
  moves: number;
  suddenDeathAt: number;
  /** Host timestamp (ms) when the current replay finishes; 0 when idle. */
  replayUntil: number;
  replayId: number;
  replayDurMs: number;
  frames: Keyframe[];
  hits: number[];
  falls: FallEvent[];
  /** Contact points and strengths of the last flick, for effects. */
  impacts: Impact[];
  lastFlickSeat: number;
  stats: PFStats[];
  rng: number;
}

export type PFView = Omit<PFState, 'rng' | 'replayUntil' | 'stats'> & { replaying: boolean; stats?: PFStats[] };

export type PFAction = FlickInput;

export function suddenDeathTurn(n: number): number {
  return Math.max(12, n * 4);
}

export function isMatchOver(s: { pens: readonly { lives: number }[]; replaying?: boolean; replayUntil?: number }): boolean {
  const replaying = s.replaying ?? (s.replayUntil !== undefined && s.replayUntil > 0);
  if (replaying) return false;
  let alive = 0;
  for (const p of s.pens) if (p.lives > 0) alive++;
  return alive <= 1;
}

export function init(players: PlayerInfo[], settings: PFSettings, seed: number, _now: number): PFState {
  const n = players.length;
  const { hw, hh } = DESK_DIMS[settings.size];
  const spawns = buildSpawns(n, settings.size);
  const pens: PenBody[] = spawns.map((sp, i) => ({
    seat: i,
    x: sp.x,
    y: sp.y,
    a: sp.a,
    vx: 0,
    vy: 0,
    omega: 0,
    lives: settings.lives,
    onDesk: true,
    blockedTurns: 0,
    eliminatedAt: 0,
    spawnX: sp.x,
    spawnY: sp.y,
    spawnA: sp.a,
  }));
  return {
    n,
    maxLives: settings.lives,
    size: settings.size,
    eraser: settings.eraser,
    ruler: settings.ruler,
    hw,
    hh,
    initHw: hw,
    initHh: hh,
    pens,
    obstacles: buildObstacles(settings.size, settings.eraser, settings.ruler),
    turn: makeRng(seed).int(n),
    moves: 0,
    suddenDeathAt: suddenDeathTurn(n),
    replayUntil: 0,
    replayId: 0,
    replayDurMs: 0,
    frames: [],
    hits: [],
    falls: [],
    impacts: [],
    lastFlickSeat: -1,
    stats: players.map(() => ({ ko: 0, falls: 0, best: 0 })),
    rng: seed,
  };
}

function finishReplay(s: PFState): PFState {
  let hw = s.hw;
  let hh = s.hh;
  const pens = clonePens(s.pens);
  let obstacles = s.obstacles;
  const stats = s.stats.map((t) => ({ ...t }));

  // Sudden death: shrink desk after turn limit and knock off stranded pens.
  if (s.moves >= s.suddenDeathAt) {
    const shrinkX = Math.max(10, Math.round(s.initHw * 0.055));
    const shrinkY = Math.max(7, Math.round(s.initHh * 0.055));
    hw = Math.max(65, hw - shrinkX);
    hh = Math.max(45, hh - shrinkY);
    obstacles = obstacles.filter((o) => Math.abs(o.x) <= hw - 6 && Math.abs(o.y) <= hh - 6);
    for (const p of pens) {
      if (!p.onDesk) continue;
      if (Math.abs(p.x) > hw || Math.abs(p.y) > hh) {
        p.onDesk = false;
        stats[p.seat]!.falls++;
        p.lives = Math.max(0, p.lives - 1);
        if (p.lives === 0) {
          p.eliminatedAt = s.moves * 10_000 + 9999;
        }
      }
    }
  }

  const aliveCount = pens.filter((p) => p.lives > 0).length;
  let nextTurn = s.turn;

  if (aliveCount > 1) {
    // Respawn pens with remaining lives at their start spot (scaled inside desk if shrunk) when free.
    for (const p of pens) {
      if (p.lives <= 0 || p.onDesk) continue;
      const inBounds = Math.abs(p.spawnX) <= hw - 12 && Math.abs(p.spawnY) <= hh - 12;
      const tx = inBounds ? p.spawnX : round1((p.spawnX * (hw - 16)) / s.initHw);
      const ty = inBounds ? p.spawnY : round1((p.spawnY * (hh - 16)) / s.initHh);
      if (isSpotFree(tx, ty, p.spawnA, p.seat, pens, obstacles, hw, hh)) {
        p.x = tx;
        p.y = ty;
        p.a = p.spawnA;
        p.vx = 0;
        p.vy = 0;
        p.omega = 0;
        p.onDesk = true;
        p.blockedTurns = 0;
      }
    }

    // Advance turn to the next alive on-desk player; unblock pens stuck off-desk >1 cycle.
    const onDeskCount = () => pens.filter((p) => p.lives > 0 && p.onDesk).length;
    for (let k = 1; k <= s.n; k++) {
      const cand = (s.turn + k) % s.n;
      const p = pens[cand]!;
      if (p.lives <= 0) continue;
      if (p.onDesk) {
        nextTurn = cand;
        break;
      }
      p.blockedTurns++;
      if (p.blockedTurns >= 2 || onDeskCount() === 0) {
        const tx = round1(clamp(p.spawnX, -hw + 14, hw - 14));
        const ty = round1(clamp(p.spawnY, -hh + 14, hh - 14));
        const free = findRespawnSpot(tx, ty, p.spawnA, p.seat, pens, obstacles, hw, hh);
        if (free) {
          p.x = free.x;
          p.y = free.y;
          p.a = p.spawnA;
          p.vx = 0;
          p.vy = 0;
          p.omega = 0;
          p.onDesk = true;
          p.blockedTurns = 0;
          nextTurn = cand;
          break;
        }
      }
    }
  }

  // Safety net: never hand the turn to a pen that cannot act (would stall the match).
  if (aliveCount > 1) {
    const cur = pens[nextTurn]!;
    if (cur.lives <= 0 || !cur.onDesk) {
      const idx = pens.findIndex((p) => p.lives > 0 && p.onDesk);
      if (idx >= 0) {
        nextTurn = idx;
      } else {
        const idx2 = pens.findIndex((p) => p.lives > 0);
        const p = pens[idx2]!;
        p.x = round1(clamp(p.spawnX, -hw + 14, hw - 14));
        p.y = round1(clamp(p.spawnY, -hh + 14, hh - 14));
        p.a = p.spawnA;
        p.onDesk = true;
        p.blockedTurns = 0;
        nextTurn = idx2;
      }
    }
  }

  // The final flick's trajectory is kept once the match is over, for the results replay.
  const cleared = aliveCount > 1 ? { replayDurMs: 0, frames: [], hits: [], falls: [], impacts: [] } : null;

  return {
    ...s,
    hw,
    hh,
    pens,
    obstacles,
    stats,
    turn: nextTurn,
    replayUntil: 0,
    ...cleared,
  };
}

function isFiniteNum(x: unknown, min: number, max: number): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
}

function parseAction(x: unknown): PFAction | null {
  if (!isObj(x)) return null;
  const { hit, angle, power } = x;
  // Reject NaN / Infinity / non-numbers; clamp everything else into the legal range.
  if (typeof hit !== 'number' || !Number.isFinite(hit)) return null;
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return null;
  if (typeof power !== 'number' || !Number.isFinite(power)) return null;
  return {
    hit: round3(clamp(hit, -1, 1)),
    angle: round3(wrapAngle(angle)),
    power: round3(clamp(power, MIN_POWER, 1)),
  };
}

function parsePen(x: unknown, seat: number): PenBody | null {
  if (!isObj(x)) return null;
  if (x.seat !== seat) return null;
  if (
    !isFiniteNum(x.x, -2000, 2000) ||
    !isFiniteNum(x.y, -2000, 2000) ||
    !isFiniteNum(x.a, -100, 100) ||
    !isFiniteNum(x.vx, -5000, 5000) ||
    !isFiniteNum(x.vy, -5000, 5000) ||
    !isFiniteNum(x.omega, -500, 500) ||
    !isInt(x.lives, 0, 3) ||
    typeof x.onDesk !== 'boolean' ||
    !isInt(x.blockedTurns, 0, 10_000) ||
    !isFiniteNum(x.eliminatedAt, 0, 1e11) ||
    !isFiniteNum(x.spawnX, -2000, 2000) ||
    !isFiniteNum(x.spawnY, -2000, 2000) ||
    !isFiniteNum(x.spawnA, -100, 100)
  ) {
    return null;
  }
  return {
    seat,
    x: x.x,
    y: x.y,
    a: x.a,
    vx: x.vx,
    vy: x.vy,
    omega: x.omega,
    lives: x.lives,
    onDesk: x.onDesk,
    blockedTurns: x.blockedTurns,
    eliminatedAt: x.eliminatedAt,
    spawnX: x.spawnX,
    spawnY: x.spawnY,
    spawnA: x.spawnA,
  };
}

function parseObstacle(x: unknown): Obstacle | null {
  if (!isObj(x)) return null;
  if (x.kind !== 'eraser' && x.kind !== 'ruler') return null;
  if (
    !isFiniteNum(x.x, -1000, 1000) ||
    !isFiniteNum(x.y, -1000, 1000) ||
    !isFiniteNum(x.hw, 1, 500) ||
    !isFiniteNum(x.hh, 1, 500) ||
    !isFiniteNum(x.a, -100, 100) ||
    !isFiniteNum(x.restitution, 0, 1.5)
  ) {
    return null;
  }
  return { kind: x.kind, x: x.x, y: x.y, hw: x.hw, hh: x.hh, a: x.a, restitution: x.restitution };
}

function parseFrame(x: unknown, n: number): Keyframe | null {
  if (!isObj(x) || !isInt(x.t, 0, 20_000) || !Array.isArray(x.p) || x.p.length !== n) return null;
  const p: ([number, number, number] | null)[] = [];
  for (const item of x.p) {
    if (item === null) {
      p.push(null);
      continue;
    }
    if (!Array.isArray(item) || item.length !== 3) return null;
    if (!isFiniteNum(item[0], -2000, 2000) || !isFiniteNum(item[1], -2000, 2000) || !isFiniteNum(item[2], -500, 500)) {
      return null;
    }
    p.push([item[0], item[1], item[2]]);
  }
  return { t: x.t, p };
}

function parseView(x: unknown): PFView | null {
  if (!isObj(x)) return null;
  const { n, maxLives, size } = x;
  if (!isInt(n, 2, 6) || !isInt(maxLives, 1, 3)) return null;
  if (size !== 'small' && size !== 'normal' && size !== 'big') return null;
  if (typeof x.eraser !== 'boolean' || typeof x.ruler !== 'boolean') return null;
  if (!isFiniteNum(x.initHw, 100, 600) || !isFiniteNum(x.initHh, 80, 500)) return null;
  if (!isFiniteNum(x.hw, 30, x.initHw) || !isFiniteNum(x.hh, 30, x.initHh)) return null;
  if (!Array.isArray(x.pens) || x.pens.length !== n) return null;
  const pens: PenBody[] = [];
  for (let i = 0; i < n; i++) {
    const p = parsePen(x.pens[i], i);
    if (!p) return null;
    if (p.lives > maxLives) return null;
    pens.push(p);
  }
  if (!Array.isArray(x.obstacles) || x.obstacles.length > 4) return null;
  const obstacles: Obstacle[] = [];
  for (const rawO of x.obstacles) {
    const o = parseObstacle(rawO);
    if (!o) return null;
    obstacles.push(o);
  }
  if (
    !isInt(x.turn, 0, n - 1) ||
    !isInt(x.moves, 0, 100_000) ||
    !isInt(x.suddenDeathAt, 1, 10_000) ||
    typeof x.replaying !== 'boolean' ||
    !isInt(x.replayId, 0, 100_000) ||
    !isInt(x.replayDurMs, 0, 20_000) ||
    !isInt(x.lastFlickSeat, -1, n - 1)
  ) {
    return null;
  }
  if (!Array.isArray(x.frames) || x.frames.length > 220) return null;
  const frames: Keyframe[] = [];
  for (const rawF of x.frames) {
    const f = parseFrame(rawF, n);
    if (!f) return null;
    frames.push(f);
  }
  if (!Array.isArray(x.hits) || x.hits.length > 40 || !x.hits.every((t) => isInt(t, 0, 20_000))) return null;
  if (!Array.isArray(x.falls) || x.falls.length > n) return null;
  const falls: FallEvent[] = [];
  for (const rawFall of x.falls) {
    if (!isObj(rawFall)) return null;
    if (
      !isInt(rawFall.t, 0, 20_000) ||
      !isInt(rawFall.seat, 0, n - 1) ||
      !isFiniteNum(rawFall.x, -2000, 2000) ||
      !isFiniteNum(rawFall.y, -2000, 2000)
    ) {
      return null;
    }
    falls.push({ t: rawFall.t, seat: rawFall.seat, x: rawFall.x, y: rawFall.y });
  }

  const impacts: Impact[] = [];
  if (x.impacts !== undefined) {
    if (!Array.isArray(x.impacts) || x.impacts.length > MAX_IMPACTS) return null;
    for (const raw of x.impacts) {
      if (
        !isObj(raw) ||
        !isInt(raw.t, 0, 20_000) ||
        !isFiniteNum(raw.x, -2000, 2000) ||
        !isFiniteNum(raw.y, -2000, 2000) ||
        !isFiniteNum(raw.s, 0, 5000) ||
        !isInt(raw.a, 0, n - 1) ||
        !isInt(raw.b, -2, n - 1)
      ) {
        return null;
      }
      impacts.push({ t: raw.t, x: raw.x, y: raw.y, s: raw.s, a: raw.a, b: raw.b });
    }
  }

  let stats: PFStats[] | undefined;
  if (x.stats !== undefined) {
    if (!Array.isArray(x.stats) || x.stats.length !== n) return null;
    stats = [];
    for (const raw of x.stats) {
      if (!isObj(raw) || !isInt(raw.ko, 0, 100_000) || !isInt(raw.falls, 0, 100_000) || !isInt(raw.best, 0, 5000)) return null;
      stats.push({ ko: raw.ko, falls: raw.falls, best: raw.best });
    }
  }

  return {
    ...(stats ? { stats } : null),
    n,
    maxLives,
    size,
    eraser: x.eraser,
    ruler: x.ruler,
    hw: x.hw,
    hh: x.hh,
    initHw: x.initHw,
    initHh: x.initHh,
    pens,
    obstacles,
    turn: x.turn,
    moves: x.moves,
    suddenDeathAt: x.suddenDeathAt,
    replaying: x.replaying,
    replayId: x.replayId,
    replayDurMs: x.replayDurMs,
    frames,
    hits: x.hits,
    falls,
    impacts,
    lastFlickSeat: x.lastFlickSeat,
  };
}

function summary(v: PFView): ViewSummary {
  const scores = v.pens.map((p) => (p.lives > 0 ? '♥'.repeat(p.lives) : 'Out'));
  if (v.replaying) {
    return { toAct: [], scores, status: 'Flick!', outcome: null };
  }
  const alive = v.pens.filter((p) => p.lives > 0);
  if (alive.length === 1) {
    const w = alive[0]!;
    return {
      toAct: [],
      scores,
      outcome: {
        winners: [w.seat],
        text: v.maxLives > 1 ? `Last pen on the desk (${w.lives} ${w.lives === 1 ? 'life' : 'lives'} left)` : 'Last pen on the desk!',
      },
    };
  }
  if (alive.length === 0) {
    const best = Math.max(...v.pens.map((p) => p.eliminatedAt));
    const winners = v.pens.filter((p) => p.eliminatedAt === best).map((p) => p.seat);
    if (winners.length === v.n) {
      return { toAct: [], scores, outcome: { winners: [], text: 'Everyone fell off together!' } };
    }
    return {
      toAct: [],
      scores,
      outcome: {
        winners,
        text: winners.length === 1 ? 'Survived longest on the desk!' : 'Simultaneous knockout!',
      },
    };
  }
  return {
    toAct: [v.turn],
    scores,
    outcome: null,
  };
}

export const engine: GameEngine<PFState, PFAction, PFView, PFSettings> = {
  init,
  parseAction,
  apply(s, seat, a, now) {
    if (s.replayUntil > 0 || isMatchOver(s) || seat !== s.turn) return null;
    const active = s.pens[seat];
    if (!active || !active.onDesk || active.lives <= 0) return null;

    const moveSeq = s.moves + 1;
    const sim = simulateFlick(s.pens, seat, a, s.hw, s.hh, s.obstacles, moveSeq, true);
    const replayDurMs = buildTimeline(sim).total;

    const stats = s.stats.map((t) => ({ ...t }));
    for (const f of sim.falls) {
      stats[f.seat]!.falls++;
      if (f.seat !== seat) stats[seat]!.ko++;
    }
    for (const hit of sim.impacts) {
      if (hit.b >= 0 && (hit.a === seat || hit.b === seat)) stats[seat]!.best = Math.max(stats[seat]!.best, hit.s);
    }

    return {
      ...s,
      stats,
      pens: sim.pens,
      moves: moveSeq,
      replayUntil: now + replayDurMs,
      replayId: s.replayId + 1,
      replayDurMs,
      frames: sim.frames,
      hits: sim.hits,
      falls: sim.falls,
      impacts: sim.impacts,
      lastFlickSeat: seat,
    };
  },
  tick(s, now) {
    if (s.replayUntil <= 0 || now < s.replayUntil) return null;
    return finishReplay(s);
  },
  view(s) {
    const { rng: _r, replayUntil, ...rest } = s;
    return {
      ...rest,
      replaying: replayUntil > 0,
    };
  },
  parseView,
  summary,
  bot(s, seat, level, rng) {
    if (s.replayUntil > 0 || isMatchOver(s) || seat !== s.turn) return null;
    return botMove(s, seat, level, rng);
  },
  botDelayMs: 500,
};
