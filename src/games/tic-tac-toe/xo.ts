/**
 * Shared X/O pen drawing helpers for Tic-Tac-Toe and Ultimate Tic-Tac-Toe.
 */
import { penCircle, penCross, penLine, penColor, PENCIL, StrokeOpts } from '../../paper/pen';
import type { Seat } from '../types';

export interface MarkOpts extends StrokeOpts {
  width?: number;
  alpha?: number;
  progress?: number;
  seed?: number;
}

/**
 * Draw a hand-drawn X (seat 0 in Blue) or O (seat 1 in Red).
 */
export function drawMark(
  ctx: CanvasRenderingContext2D,
  seat: Seat,
  cx: number,
  cy: number,
  radius: number,
  opts: MarkOpts = {},
): void {
  const color = opts.color ?? penColor(seat);
  const width = opts.width ?? Math.max(2.4, Math.min(5, radius * 0.16));
  const s = opts.seed ?? Math.round(cx * 11 + cy * 17);

  if (seat === 0) {
    penCross(ctx, cx, cy, radius, {
      color,
      width,
      progress: opts.progress ?? 1,
      seed: s,
      alpha: opts.alpha,
    });
  } else if (seat === 1) {
    penCircle(ctx, cx, cy, radius, {
      color,
      width,
      progress: opts.progress ?? 1,
      seed: s,
      alpha: opts.alpha,
    });
  }
}

/**
 * Draw a bold pen strike-through across a winning line with overshoot.
 */
export function drawWinningLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seat: Seat,
  opts: StrokeOpts = {},
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  // Overshoot by 18% of line length or at least 12px
  const ext = Math.max(14, len * 0.14);
  const nx = dx / len;
  const ny = dy / len;

  const sx = x1 - nx * ext;
  const sy = y1 - ny * ext;
  const ex = x2 + nx * ext;
  const ey = y2 + ny * ext;

  const color = opts.color ?? penColor(seat);
  const width = opts.width ?? Math.max(3.5, Math.min(7, len * 0.025));

  penLine(ctx, sx, sy, ex, ey, {
    color,
    width,
    seed: opts.seed ?? Math.round(x1 + y2 * 3),
    progress: opts.progress ?? 1,
    alpha: opts.alpha ?? 0.85,
    wobble: opts.wobble ?? 2.0,
  });
}

/**
 * Draw a hand-drawn pencil grid of given dimensions.
 */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  cols: number,
  rows: number,
  cellSize: number,
  opts: StrokeOpts = {},
): void {
  const w = cols * cellSize;
  const h = rows * cellSize;
  const color = opts.color ?? PENCIL;
  const width = opts.width ?? 2.4;
  const baseSeed = opts.seed ?? 101;

  // Vertical lines
  for (let c = 1; c < cols; c++) {
    const x = ox + c * cellSize;
    const overTop = 4 + (Math.sin(c * 17) * 2);
    const overBot = 4 + (Math.cos(c * 23) * 2);
    penLine(ctx, x, oy - overTop, x, oy + h + overBot, {
      color,
      width,
      seed: baseSeed + c * 7,
      progress: opts.progress,
      alpha: opts.alpha,
      wobble: opts.wobble,
    });
  }

  // Horizontal lines
  for (let r = 1; r < rows; r++) {
    const y = oy + r * cellSize;
    const overLeft = 4 + (Math.cos(r * 19) * 2);
    const overRight = 4 + (Math.sin(r * 29) * 2);
    penLine(ctx, ox - overLeft, y, ox + w + overRight, y, {
      color,
      width,
      seed: baseSeed + 50 + r * 7,
      progress: opts.progress,
      alpha: opts.alpha,
      wobble: opts.wobble,
    });
  }
}
