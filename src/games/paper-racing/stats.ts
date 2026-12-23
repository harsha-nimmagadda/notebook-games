/**
 * Exact per-car race figures for the results page. The racing line is kept as a small string: two characters per
 * grid point, thinned to every 2nd, 4th... turn so it never exceeds PATH_POINTS points.
 */
import type { Point } from './tracks';

export interface CarStats {
  /** Turns this car has taken, crashes included. */
  moves: number;
  /** Fastest speed reached, squared (an exact integer). */
  top: number;
  /** Positions after turn 0, s, 2s... where s is `pathStride(moves)`. */
  path: string;
}

export const PATH_POINTS = 128;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

export function pathStride(moves: number): number {
  let s = 1;
  while (Math.floor(moves / s) + 1 > PATH_POINTS) s *= 2;
  return s;
}

const encode = (p: Point): string => CHARS[p.x]! + CHARS[p.y]!;

export function startStats(pos: Point): CarStats {
  return { moves: 0, top: 0, path: encode(pos) };
}

export function addTurn(s: CarStats, pos: Point, vel: Point): CarStats {
  const moves = s.moves + 1;
  const stride = pathStride(moves);
  // When the stride doubles, keep every other point.
  let path = stride > pathStride(s.moves) ? s.path.replace(/(..)(..)?/g, '$1') : s.path;
  if (moves % stride === 0) path += encode(pos);
  return { moves, top: Math.max(s.top, vel.x * vel.x + vel.y * vel.y), path };
}

export function decodePath(path: string): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < path.length; i += 2) out.push({ x: CHARS.indexOf(path[i]!), y: CHARS.indexOf(path[i + 1]!) });
  return out;
}

/** Validate stats from the wire; null if malformed. */
export function parseStats(x: unknown, cols: number, rows: number): CarStats | null {
  if (typeof x !== 'object' || x === null) return null;
  const { moves, top, path } = x as Record<string, unknown>;
  if (typeof moves !== 'number' || !Number.isInteger(moves) || moves < 0 || moves > 100_000) return null;
  if (typeof top !== 'number' || !Number.isInteger(top) || top < 0 || top > 3200) return null;
  if (typeof path !== 'string' || path.length !== 2 * (Math.floor(moves / pathStride(moves)) + 1)) return null;
  if (!decodePath(path).every((p) => p.x >= 0 && p.x <= cols && p.y >= 0 && p.y <= rows)) return null;
  return { moves, top, path };
}
