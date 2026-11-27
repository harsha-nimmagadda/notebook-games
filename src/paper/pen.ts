/**
 * Pen-on-paper drawing kit (phase 1 "code art"). Every game draws with these so the collection looks like one notebook.
 * Strokes wobble slightly, deterministically (seeded by the stroke's own coordinates), so redraws don't shimmer.
 */

/** Ballpoint ink colours, one per seat. Index = seat. */
export const PEN = [
  { name: 'Blue', ink: '#1d4ed8', soft: 'rgba(29, 78, 216, 0.18)' },
  { name: 'Red', ink: '#d32f2f', soft: 'rgba(211, 47, 47, 0.18)' },
  { name: 'Green', ink: '#15803d', soft: 'rgba(21, 128, 61, 0.18)' },
  { name: 'Purple', ink: '#7e22ce', soft: 'rgba(126, 34, 206, 0.18)' },
  { name: 'Orange', ink: '#ea580c', soft: 'rgba(234, 88, 12, 0.2)' },
  { name: 'Pink', ink: '#db2777', soft: 'rgba(219, 39, 119, 0.18)' },
] as const;

/** Pencil / black ink used for the board itself (grids, dots, track outlines). */
export const PENCIL = '#3b3b3b';
export const PENCIL_LIGHT = 'rgba(59, 59, 59, 0.35)';
/** Ruled-line blue and margin red of the paper. */
export const RULE = 'rgba(80, 130, 200, 0.35)';
export const MARGIN = 'rgba(220, 70, 70, 0.55)';

export const HAND_FONT = "'Patrick Hand', 'Segoe Print', 'Comic Sans MS', cursive";

export const penColor = (seat: number): string => PEN[seat % PEN.length]!.ink;
export const penSoft = (seat: number): string => PEN[seat % PEN.length]!.soft;
export const penName = (seat: number): string => PEN[seat % PEN.length]!.name;

/** Tiny deterministic hash -> [0,1). */
function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    h ^= Math.round(v * 100);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export interface StrokeOpts {
  color?: string;
  width?: number;
  /** Max sideways wobble in px (default ~1.2 scaled with length). 0 = ruler-straight. */
  wobble?: number;
  /** Extra seed so two strokes over the same points differ. */
  seed?: number;
  /** 0..1 portion of the line to draw (for "being drawn" animations). */
  progress?: number;
  alpha?: number;
}

/** A hand-drawn straight line: slight bow + jitter, round caps, a touch of overshoot. */
export function penLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, o: StrokeOpts = {}): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  const seed = o.seed ?? 0;
  const wob = o.wobble ?? Math.min(2, 0.6 + len * 0.012);
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const bow = (hash(x1, y1, x2, y2, seed) - 0.5) * 2 * wob;
  const steps = Math.max(2, Math.ceil(len / 12));
  const prog = o.progress ?? 1;
  ctx.save();
  ctx.strokeStyle = o.color ?? PENCIL;
  ctx.lineWidth = o.width ?? 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  ctx.beginPath();
  const last = Math.max(1, Math.round(steps * prog));
  for (let i = 0; i <= last; i++) {
    const t = Math.min(1, i / steps);
    const curve = Math.sin(t * Math.PI) * bow;
    const jit = i === 0 || i === steps ? 0 : (hash(x1, y2, i, seed) - 0.5) * wob * 0.5;
    const x = x1 + (x2 - x1) * t + nx * (curve + jit);
    const y = y1 + (y2 - y1) * t + ny * (curve + jit);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Polyline through points with pen wobble. */
export function penPath(ctx: CanvasRenderingContext2D, pts: readonly { x: number; y: number }[], o: StrokeOpts = {}): void {
  for (let i = 1; i < pts.length; i++) penLine(ctx, pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y, { ...o, seed: (o.seed ?? 0) + i });
}

/** A hand-drawn circle (not quite closed, slight overlap) — the "O". */
export function penCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, o: StrokeOpts = {}): void {
  const seed = o.seed ?? 0;
  const start = hash(cx, cy, seed) * Math.PI * 2;
  const sweep = Math.PI * 2 * (1.04 + hash(cy, cx, seed) * 0.06) * (o.progress ?? 1);
  const steps = Math.max(16, Math.ceil(r * 1.2));
  const wob = o.wobble ?? Math.max(0.6, r * 0.06);
  ctx.save();
  ctx.strokeStyle = o.color ?? PENCIL;
  ctx.lineWidth = o.width ?? 2.4;
  ctx.lineCap = 'round';
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = start + sweep * t;
    const rr = r + Math.sin(t * Math.PI * 3 + seed) * wob * 0.5 + (t - 0.5) * wob;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * 0.96;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Hand-drawn X centred at (cx, cy), half-size r. */
export function penCross(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, o: StrokeOpts = {}): void {
  const p = o.progress ?? 1;
  const s = o.seed ?? 0;
  penLine(ctx, cx - r, cy - r, cx + r, cy + r, { ...o, seed: s + 1, progress: Math.min(1, p * 2) });
  if (p > 0.5) penLine(ctx, cx + r, cy - r * 0.95, cx - r * 0.95, cy + r, { ...o, seed: s + 2, progress: (p - 0.5) * 2 });
}

/** A filled pen dot (grid dots, pencil marks). */
export function penDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = PENCIL): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.9, hash(x, y) * Math.PI, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Scribble-fill a rectangle with diagonal back-and-forth strokes, like shading a claimed box.
 * `density` = gap between strokes in px.
 */
export function penHatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o: StrokeOpts & { density?: number } = {}): void {
  const gap = o.density ?? 7;
  const inset = Math.min(w, h) * 0.14;
  const x0 = x + inset;
  const y0 = y + inset;
  const ww = w - inset * 2;
  const hh = h - inset * 2;
  const seed = o.seed ?? 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, ww, hh);
  ctx.clip();
  ctx.strokeStyle = o.color ?? PENCIL;
  ctx.lineWidth = o.width ?? 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = o.alpha ?? 0.55;
  ctx.beginPath();
  const total = ww + hh;
  let first = true;
  const prog = o.progress ?? 1;
  for (let d = 0, i = 0; d <= total * prog; d += gap, i++) {
    const j = (hash(x, y, i, seed) - 0.5) * gap * 0.5;
    // Diagonal from bottom-left edge to top-right edge.
    const ax = x0 + Math.max(0, d - hh) + j;
    const ay = y0 + Math.min(hh, d);
    const bx = x0 + Math.min(ww, d) + j;
    const by = y0 + Math.max(0, d - ww);
    if (first) {
      ctx.moveTo(ax, ay);
      first = false;
    }
    if (i % 2 === 0) {
      ctx.lineTo(ax, ay);
      ctx.lineTo(bx, by);
    } else {
      ctx.lineTo(bx, by);
      ctx.lineTo(ax, ay);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** Handwritten text. */
export function penText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  o: { size?: number; color?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; seed?: number; alpha?: number } = {},
): void {
  ctx.save();
  ctx.font = `${o.size ?? 20}px ${HAND_FONT}`;
  ctx.fillStyle = o.color ?? PENCIL;
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = o.baseline ?? 'middle';
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  ctx.translate(x, y);
  ctx.rotate((hash(x, y, o.seed ?? 0) - 0.5) * 0.06);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** Inline SVG wobbly line (for icons / DOM decorations). Returns a path `d`. */
export function svgPenLine(x1: number, y1: number, x2: number, y2: number, seed = 0): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const bow = (hash(x1, y1, x2, y2, seed) - 0.5) * Math.min(3, len * 0.04);
  const mx = (x1 + x2) / 2 + nx * bow;
  const my = (y1 + y2) / 2 + ny * bow;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
