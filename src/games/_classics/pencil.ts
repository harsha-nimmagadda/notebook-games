/**
 * Notebook Classics kit, pencil edition: sharp graphite grids, coloured-pencil marks,
 * sweeping hatching, grey scribbles, dashed target outlines and hand-drawn arrows.
 * Deterministic (seeded) so redraws never shimmer.
 */
import { rng, type Rect } from './paper';
import { wobblePts, type Pt } from './marker';

export const GRAPHITE = '#2e2e36';
export const RED_PENCIL = '#e0245e';

export interface PencilOpts {
  color?: string;
  width?: number;
  seed?: number;
  wobble?: number;
  /** 0..1 draw-on progress. */
  progress?: number;
  alpha?: number;
  /** Optional dash pattern in px. */
  dash?: number[];
}

function tracePartial(g: CanvasRenderingContext2D, pts: readonly Pt[], left: number): void {
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  let rem = left;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (rem >= seg) {
      g.lineTo(b.x, b.y);
      rem -= seg;
    } else {
      const t = seg ? rem / seg : 0;
      g.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
      break;
    }
  }
  g.stroke();
}

/**
 * A pencil-textured stroke along a polyline: crisp graphite/pigment core plus a subtle
 * offset dry-tooth whisper pass. Draws on with `progress`.
 */
export function pencilPath(g: CanvasRenderingContext2D, pts: readonly Pt[], o: PencilOpts = {}): void {
  const p = o.progress ?? 1;
  if (p <= 0 || pts.length < 2) return;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  }
  if (total < 0.25) return;
  const left = total * Math.min(1, p);
  const color = o.color ?? GRAPHITE;
  const width = o.width ?? 2;
  const alpha = o.alpha ?? 1;

  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = color;
  if (o.dash) g.setLineDash(o.dash);

  // Subtle dry-tooth grain pass slightly offset
  if (!o.dash) {
    g.save();
    g.translate(0.45, 0.4);
    g.globalAlpha = alpha * 0.2;
    g.lineWidth = width * 1.4;
    tracePartial(g, pts, left);
    g.restore();
  }

  // Sharp pencil core
  g.globalAlpha = alpha * 0.92;
  g.lineWidth = width;
  tracePartial(g, pts, left);
  g.restore();
}

/** A hand-drawn pencil line from (x1, y1) to (x2, y2). */
export function pencilLine(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: PencilOpts = {},
): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  const n = Math.max(2, Math.min(18, Math.round(len / 14)));
  const pts = wobblePts(x1, y1, x2, y2, o.seed ?? 0, o.wobble ?? Math.min(1.4, 0.4 + len * 0.008), n);
  pencilPath(g, pts, o);
}

/** A hand-drawn pencil X centred at (cx, cy) with half-size `r`, drawn in two strokes. */
export function pencilCross(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, o: PencilOpts = {}): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const s = o.seed ?? 0;
  const wob = o.wobble ?? Math.max(0.6, r * 0.055);
  const p1 = Math.min(1, p * 2);
  pencilLine(g, cx - r, cy - r * 0.94, cx + r, cy + r * 0.94, { ...o, seed: s + 1, wobble: wob, progress: p1 });
  if (p > 0.5) {
    const p2 = Math.min(1, (p - 0.5) * 2);
    pencilLine(g, cx + r * 0.94, cy - r, cx - r * 0.94, cy + r, { ...o, seed: s + 7, wobble: wob, progress: p2 });
  }
}

/** A hand-drawn pencil O centred at (cx, cy) with radius `r`, drawn in one loop. */
export function pencilCircle(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, o: PencilOpts = {}): void {
  const p = o.progress ?? 1;
  if (p <= 0 || r < 1) return;
  const seed = o.seed ?? 0;
  const rnd = rng(seed * 19 + 3);
  const a0 = -Math.PI * (0.5 + rnd() * 0.35);
  const sweep = Math.PI * 2 * (1.03 + rnd() * 0.05);
  const N = Math.max(18, Math.min(36, Math.round(r * 1.1)));
  const wob = o.wobble ?? Math.max(0.5, r * 0.05);
  const pts: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const ang = a0 + sweep * t;
    const rr = r + Math.sin(t * 7 + seed) * wob * 0.5 + (t - 0.5) * wob * 0.6;
    pts.push({
      x: cx + Math.cos(ang) * rr * 1.02,
      y: cy + Math.sin(ang) * rr * 0.96,
    });
  }
  pencilPath(g, pts, o);
}

/** A hand-drawn pencil grid of `cols` x `rows` cells of size `cellSize`. */
export function pencilGrid(
  g: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  cols: number,
  rows: number,
  cellSize: number,
  o: PencilOpts = {},
): void {
  const w = cols * cellSize;
  const h = rows * cellSize;
  const seed = o.seed ?? 101;
  const ext = Math.max(2, cellSize * 0.08);
  for (let c = 1; c < cols; c++) {
    const x = ox + c * cellSize;
    pencilLine(g, x, oy - ext, x, oy + h + ext, { ...o, seed: seed + c * 7 });
  }
  for (let r = 1; r < rows; r++) {
    const y = oy + r * cellSize;
    pencilLine(g, ox - ext, y, ox + w + ext, y, { ...o, seed: seed + (cols + r) * 11 });
  }
}

export interface PencilHatchOpts {
  color: string;
  seed?: number;
  /** 0..1 sweep progress across the rect. */
  progress?: number;
  alpha?: number;
  /** Hatching diagonal direction: 1 = bottom-left to top-right (/), -1 = top-left to bottom-right (\). */
  dir?: 1 | -1;
  /** Spacing between pencil strokes in px. */
  density?: number;
  width?: number;
}

/**
 * Coloured-pencil hatching that sweeps diagonally across a rectangle (`progress` 0..1).
 * Uses multiply blending so underlying grid lines and marks show through cleanly.
 */
export function pencilHatch(g: CanvasRenderingContext2D, r: Rect, o: PencilHatchOpts): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const pad = Math.max(2, Math.min(r.w, r.h) * 0.055);
  const x0 = r.x + pad;
  const y0 = r.y + pad;
  const w = Math.max(1, r.w - pad * 2);
  const h = Math.max(1, r.h - pad * 2);
  const gap = o.density ?? Math.max(4.5, Math.min(w, h) * 0.075);
  const dir = o.dir ?? 1;
  const alpha = o.alpha ?? 0.34;
  const rnd = rng((o.seed ?? 0) * 101 + 17);

  g.save();
  g.beginPath();
  g.rect(x0, y0, w, h);
  g.clip();
  g.globalCompositeOperation = 'multiply';

  // Faint coloured-pencil wax wash underneath
  g.globalAlpha = alpha * 0.22 * Math.min(1, p * 1.4);
  g.fillStyle = o.color;
  g.fillRect(x0, y0, w * Math.min(1, p * 1.05), h);

  // Diagonal strokes
  g.strokeStyle = o.color;
  g.lineWidth = o.width ?? Math.max(1.2, Math.min(2.4, Math.min(w, h) * 0.02));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.globalAlpha = alpha;

  const total = w + h;
  const maxD = total * Math.min(1, p);
  g.beginPath();
  let started = false;
  for (let d = gap * 0.4, i = 0; d <= maxD; d += gap, i++) {
    const j1 = (rnd() - 0.5) * gap * 0.55;
    const j2 = (rnd() - 0.5) * gap * 0.55;
    let ax: number;
    let ay: number;
    let bx: number;
    let by: number;
    if (dir === 1) {
      ax = x0 + Math.max(0, d - h) + j1;
      ay = y0 + Math.min(h, d);
      bx = x0 + Math.min(w, d) + j2;
      by = y0 + Math.max(0, d - w);
    } else {
      ax = x0 + Math.max(0, d - h) + j1;
      ay = y0 + h - Math.min(h, d);
      bx = x0 + Math.min(w, d) + j2;
      by = y0 + h - Math.max(0, d - w);
    }
    if (!started) {
      g.moveTo(ax, ay);
      started = true;
    }
    if (i % 2 === 0) {
      g.lineTo(ax, ay);
      g.lineTo(bx, by);
    } else {
      g.lineTo(bx, by);
      g.lineTo(ax, ay);
    }
  }
  g.stroke();
  g.restore();
}

/** A grey pencil scribble-out across a drawn board, drawn stroke-by-stroke with `progress`. */
export function pencilScribble(g: CanvasRenderingContext2D, r: Rect, o: PencilOpts = {}): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const pad = Math.max(3, Math.min(r.w, r.h) * 0.1);
  const x0 = r.x + pad;
  const y0 = r.y + pad;
  const w = Math.max(1, r.w - pad * 2);
  const h = Math.max(1, r.h - pad * 2);
  const rnd = rng((o.seed ?? 0) * 67 + 29);
  const pts: Pt[] = [];
  const rows = 6;
  for (let i = 0; i <= rows; i++) {
    const y = y0 + (h * i) / rows + (rnd() - 0.5) * (h * 0.06);
    const x = i % 2 === 0 ? x0 + rnd() * (w * 0.08) : x0 + w - rnd() * (w * 0.08);
    pts.push({ x, y });
  }
  pencilPath(g, pts, {
    color: o.color ?? '#5e5e68',
    width: o.width ?? Math.max(2, Math.min(4, Math.min(w, h) * 0.045)),
    alpha: o.alpha ?? 0.55,
    progress: p,
  });
}

/** A red-pencil dashed rectangle outline around a board. */
export function pencilDashedRect(g: CanvasRenderingContext2D, r: Rect, o: PencilOpts = {}): void {
  const color = o.color ?? RED_PENCIL;
  const width = o.width ?? 2.2;
  const dash = o.dash ?? [7, 5];
  const seed = o.seed ?? 301;
  const wob = o.wobble ?? 0.8;
  const x0 = r.x;
  const y0 = r.y;
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  pencilLine(g, x0, y0, x1, y0, { ...o, color, width, dash, seed: seed + 1, wobble: wob });
  pencilLine(g, x1, y0, x1, y1, { ...o, color, width, dash, seed: seed + 2, wobble: wob });
  pencilLine(g, x1, y1, x0, y1, { ...o, color, width, dash, seed: seed + 3, wobble: wob });
  pencilLine(g, x0, y1, x0, y0, { ...o, color, width, dash, seed: seed + 4, wobble: wob });
}

/** A curved red-pencil arrow from (x1, y1) to (x2, y2) with a hand-drawn arrowhead. */
export function pencilArrow(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: PencilOpts & { headSize?: number; curve?: number } = {},
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const curve = o.curve ?? Math.min(24, len * 0.16);
  const cx = (x1 + x2) / 2 + nx * curve;
  const cy = (y1 + y2) / 2 + ny * curve;

  const N = 16;
  const pts: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
      y: mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
    });
  }
  const color = o.color ?? RED_PENCIL;
  const width = o.width ?? 2.2;
  pencilPath(g, pts, { ...o, color, width });

  const p = o.progress ?? 1;
  if (p >= 0.85) {
    const tx = x2 - cx;
    const ty = y2 - cy;
    const tl = Math.hypot(tx, ty) || 1;
    const hx = tx / tl;
    const hy = ty / tl;
    const hs = o.headSize ?? Math.max(7, width * 3.5);
    const a1 = { x: x2 - hx * hs + -hy * hs * 0.55, y: y2 - hy * hs + hx * hs * 0.55 };
    const a2 = { x: x2 - hx * hs - -hy * hs * 0.55, y: y2 - hy * hs - hx * hs * 0.55 };
    pencilLine(g, a1.x, a1.y, x2, y2, { ...o, color, width, progress: 1, seed: (o.seed ?? 0) + 31 });
    pencilLine(g, a2.x, a2.y, x2, y2, { ...o, color, width, progress: 1, seed: (o.seed ?? 0) + 37 });
  }
}
