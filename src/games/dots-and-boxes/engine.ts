/** Dots and Boxes rules. Pure, deterministic. */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

export interface DBSettings {
  /** Boxes across. */
  cols: number;
  /** Boxes down. */
  rows: number;
  /** Seconds per move, 0 = no limit. On time-out a random move is played for you. */
  turnSec: number;
}

export const SIZES = [3, 4, 5, 6, 7, 8, 10] as const;
export const TURN_SECS = [0, 10, 20, 30, 60] as const;

export const DEFAULT_SETTINGS: DBSettings = { cols: 5, rows: 5, turnSec: 0 };

export function parseSettings(x: unknown): DBSettings {
  const o = isObj(x) ? x : {};
  const turn = clampInt(o.turnSec, 0, 120, 0);
  return {
    cols: clampInt(o.cols, 2, 12, DEFAULT_SETTINGS.cols),
    rows: clampInt(o.rows, 2, 12, DEFAULT_SETTINGS.rows),
    turnSec: (TURN_SECS as readonly number[]).includes(turn) ? turn : 0,
  };
}

export interface DBState {
  cols: number;
  rows: number;
  n: number;
  /** Per line: seat who drew it, or -1. Horizontal lines first, then vertical (see lineCount()). */
  lines: number[];
  /** Per box: owner seat, or -1. */
  boxes: number[];
  turn: Seat;
  /** Last line drawn (-1 = none) and the boxes it completed. */
  last: number;
  lastBoxes: number[];
  moves: number;
  turnMs: number;
  /** Host time the current turn started (for the turn timer). */
  turnStart: number;
  rng: number;
}

/** What players see: everything except the host clock and rng (no hidden information in this game). */
export type DBView = Omit<DBState, 'turnStart' | 'rng'>;

export type DBAction = { line: number };

// ---- geometry ----------------------------------------------------------------------------------

export const hCount = (cols: number, rows: number) => (rows + 1) * cols;
export const lineCount = (cols: number, rows: number) => hCount(cols, rows) + rows * (cols + 1);

/** The 4 lines around box b: top, bottom, left, right. */
export function boxLines(cols: number, rows: number, b: number): [number, number, number, number] {
  const r = Math.floor(b / cols);
  const c = b % cols;
  const H = hCount(cols, rows);
  return [r * cols + c, (r + 1) * cols + c, H + r * (cols + 1) + c, H + r * (cols + 1) + c + 1];
}

/** Boxes on either side of a line (1 or 2). */
export function lineBoxes(cols: number, rows: number, l: number): number[] {
  const H = hCount(cols, rows);
  const out: number[] = [];
  if (l < H) {
    const r = Math.floor(l / cols);
    const c = l % cols;
    if (r > 0) out.push((r - 1) * cols + c);
    if (r < rows) out.push(r * cols + c);
  } else {
    const k = l - H;
    const r = Math.floor(k / (cols + 1));
    const c = k % (cols + 1);
    if (c > 0) out.push(r * cols + c - 1);
    if (c < cols) out.push(r * cols + c);
  }
  return out;
}

/** Endpoints of a line in dot coordinates (x = column of dots, y = row of dots). */
export function lineDots(cols: number, rows: number, l: number): { x1: number; y1: number; x2: number; y2: number } {
  const H = hCount(cols, rows);
  if (l < H) {
    const r = Math.floor(l / cols);
    const c = l % cols;
    return { x1: c, y1: r, x2: c + 1, y2: r };
  }
  const k = l - H;
  const r = Math.floor(k / (cols + 1));
  const c = k % (cols + 1);
  return { x1: c, y1: r, x2: c, y2: r + 1 };
}

export function sidesDrawn(lines: readonly number[], cols: number, rows: number, b: number): number {
  let n = 0;
  for (const l of boxLines(cols, rows, b)) if (lines[l]! >= 0) n++;
  return n;
}

export function scores(v: { boxes: readonly number[]; n: number }): number[] {
  const s = new Array<number>(v.n).fill(0);
  for (const o of v.boxes) if (o >= 0) s[o]!++;
  return s;
}

export const isOver = (v: { boxes: readonly number[] }): boolean => v.boxes.every((o) => o >= 0);

// ---- rules ---------------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: DBSettings, seed: number, now: number): DBState {
  const { cols, rows } = settings;
  return {
    cols,
    rows,
    n: players.length,
    lines: new Array<number>(lineCount(cols, rows)).fill(-1),
    boxes: new Array<number>(cols * rows).fill(-1),
    turn: makeRng(seed).int(players.length),
    last: -1,
    lastBoxes: [],
    moves: 0,
    turnMs: settings.turnSec * 1000,
    turnStart: now,
    rng: seed,
  };
}

/** Draw `line` for the player whose turn it is. Completing a box scores it and grants another turn. */
export function drawLine(s: DBState, line: number, now: number): DBState | null {
  if (isOver(s) || !isInt(line, 0, s.lines.length - 1) || s.lines[line] !== -1) return null;
  const lines = s.lines.slice();
  lines[line] = s.turn;
  const boxes = s.boxes.slice();
  const done: number[] = [];
  for (const b of lineBoxes(s.cols, s.rows, line)) {
    if (sidesDrawn(lines, s.cols, s.rows, b) === 4) {
      boxes[b] = s.turn;
      done.push(b);
    }
  }
  return {
    ...s,
    lines,
    boxes,
    turn: done.length > 0 ? s.turn : (s.turn + 1) % s.n,
    last: line,
    lastBoxes: done,
    moves: s.moves + 1,
    turnStart: now,
  };
}

function summary(v: DBView): ViewSummary {
  const sc = scores(v);
  if (isOver(v)) {
    const best = Math.max(...sc);
    const winners = sc.flatMap((x, i) => (x === best ? [i] : []));
    const ranked = sc
      .map((x, i) => ({ x, i }))
      .sort((a, b) => b.x - a.x)
      .map((p) => p.x)
      .join(' – ');
    return { toAct: [], scores: sc, outcome: { winners: winners.length === v.n ? [] : winners, text: `Final boxes: ${ranked}` } };
  }
  return { toAct: [v.turn], scores: sc, outcome: null };
}

function parseView(x: unknown): DBView | null {
  if (!isObj(x)) return null;
  const { cols, rows, n } = x;
  if (!isInt(cols, 2, 12) || !isInt(rows, 2, 12) || !isInt(n, 2, 6)) return null;
  if (!isIntArray(x.lines, lineCount(cols, rows), -1, n - 1) || !isIntArray(x.boxes, cols * rows, -1, n - 1)) return null;
  if (!isInt(x.turn, 0, n - 1) || !isInt(x.last, -1, lineCount(cols, rows) - 1) || !isIntArray(x.lastBoxes, null, 0, cols * rows - 1)) return null;
  if (!isInt(x.moves, 0, 1e6) || !isInt(x.turnMs, 0, 600_000)) return null;
  return { cols, rows, n, lines: x.lines, boxes: x.boxes, turn: x.turn, last: x.last, lastBoxes: x.lastBoxes, moves: x.moves, turnMs: x.turnMs };
}

export const engine: GameEngine<DBState, DBAction, DBView, DBSettings> = {
  init,
  parseAction: (x) => (isObj(x) && isInt(x.line, 0, 10_000) ? { line: x.line } : null),
  apply(s, seat, a, now) {
    if (seat !== s.turn) return null;
    return drawLine(s, a.line, now);
  },
  tick(s, now) {
    if (s.turnMs <= 0 || isOver(s) || now - s.turnStart < s.turnMs) return null;
    // Out of time: a random move is drawn for the player.
    const r = makeRng(s.rng);
    const free = s.lines.flatMap((o, i) => (o === -1 ? [i] : []));
    const next = drawLine(s, free[r.int(free.length)]!, now);
    return next && { ...next, rng: r.state() };
  },
  view: (s) => {
    const { turnStart: _t, rng: _r, ...v } = s;
    return v;
  },
  parseView,
  summary,
  bot: (s, seat, level, rng) => (seat === s.turn ? { line: botMove(s, level, rng) } : null),
  botDelayMs: 450,
};
