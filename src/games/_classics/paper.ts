/**
 * Notebook Classics kit: graph paper, gel pens, highlighters and ink dots, shared by Dots and Boxes,
 * Tic-Tac-Toe, Ultimate and SOS. Everything is deterministic (seeded) so redraws never shimmer.
 */

/** Small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One highlighter per seat, picked to stay readable under the seat's ink initial. */
export const HILITE = ['#7dd3fc', '#fda4af', '#bef264', '#d8b4fe', '#fdba74', '#fde047'] as const;
export const hilite = (seat: number): string => HILITE[seat % HILITE.length]!;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A sheet of maths graph paper lying on a desk: soft shadow, fine blue grid, a little grain.
 * `step` = grid spacing in px (a heavier line every 5th).
 */
export function graphPaper(g: CanvasRenderingContext2D, r: Rect, step: number, seed = 1): void {
  g.save();
  g.shadowColor = 'rgba(60, 45, 20, .28)';
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  g.fillStyle = '#fbf8ee';
  g.fillRect(r.x, r.y, r.w, r.h);
  g.restore();
  g.save();
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();
  const grad = g.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, 'rgba(255,255,255,.35)');
  grad.addColorStop(1, 'rgba(200,185,150,.18)');
  g.fillStyle = grad;
  g.fillRect(r.x, r.y, r.w, r.h);
  const s = Math.max(6, step);
  let i = 0;
  g.lineWidth = 1;
  for (let x = r.x + (r.w % s) / 2; x <= r.x + r.w; x += s, i++) {
    g.strokeStyle = i % 5 === 0 ? 'rgba(70,120,200,.34)' : 'rgba(70,120,200,.17)';
    g.beginPath();
    g.moveTo(Math.round(x) + 0.5, r.y);
    g.lineTo(Math.round(x) + 0.5, r.y + r.h);
    g.stroke();
  }
  i = 0;
  for (let y = r.y + (r.h % s) / 2; y <= r.y + r.h; y += s, i++) {
    g.strokeStyle = i % 5 === 0 ? 'rgba(70,120,200,.34)' : 'rgba(70,120,200,.17)';
    g.beginPath();
    g.moveTo(r.x, Math.round(y) + 0.5);
    g.lineTo(r.x + r.w, Math.round(y) + 0.5);
    g.stroke();
  }
  // Grain: faint specks.
  const rnd = rng(seed);
  const n = Math.min(900, Math.round((r.w * r.h) / 700));
  for (let k = 0; k < n; k++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(120,100,60,.07)' : 'rgba(255,255,255,.35)';
    g.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, 1 + rnd() * 1.2, 1 + rnd() * 1.2);
  }
  g.restore();
  g.save();
  g.strokeStyle = 'rgba(120,100,60,.25)';
  g.lineWidth = 1;
  g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  g.restore();
}

export interface GelOpts {
  color: string;
  width: number;
  seed?: number;
  /** 0..1 draw-on progress. */
  progress?: number;
  alpha?: number;
}

/** A gel-pen stroke: tapered ends, slight pressure variation, a faint bow; draws on with `progress`. */
export function gelStroke(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, o: GelOpts): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const rnd = rng(o.seed ?? 0);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const N = Math.max(6, Math.min(28, Math.round(len / 6)));
  const bow = (rnd() - 0.5) * Math.min(3, len * 0.04);
  const ph = rnd() * 6;
  const pts: { x: number; y: number; w: number }[] = [];
  const end = Math.ceil(N * p);
  for (let i = 0; i <= end; i++) {
    const t = Math.min(p, i / N);
    const full = i / N;
    const taper = Math.min(1, 0.45 + Math.min(full, 1 - full) * 6); // thin start and end
    const press = 0.86 + 0.14 * Math.sin(full * 5 + ph);
    const off = Math.sin(full * Math.PI) * bow;
    pts.push({ x: x1 + (x2 - x1) * t + nx * off, y: y1 + (y2 - y1) * t + ny * off, w: o.width * taper * press });
  }
  g.save();
  g.globalAlpha = o.alpha ?? 1;
  g.fillStyle = o.color;
  g.strokeStyle = o.color;
  g.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    g.lineWidth = (a.w + b.w) / 2;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
  // Ink pooling at the start.
  g.beginPath();
  g.arc(pts[0]!.x, pts[0]!.y, o.width * 0.55, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** A dot with a touch of ink bleed: a soft halo and an uneven blob. */
export function inkDot(g: CanvasRenderingContext2D, x: number, y: number, r: number, color = '#2a2a33', seed = 0): void {
  const rnd = rng(seed * 31 + Math.round(x * 7 + y * 13));
  g.save();
  g.fillStyle = color;
  g.globalAlpha = 0.18;
  g.beginPath();
  g.arc(x, y, r * 1.55, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 0.95;
  g.beginPath();
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.9 + rnd() * 0.22);
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  g.restore();
}

/**
 * Highlighter fill of a rectangle with rough, slightly overshooting edges. `progress` sweeps the marker
 * left to right (0..1). Uses multiply so the grid shows through.
 */
export function highlighterFill(g: CanvasRenderingContext2D, r: Rect, color: string, seed: number, progress = 1, alpha = 0.55): void {
  if (progress <= 0) return;
  const rnd = rng(seed * 977 + 5);
  const j = Math.max(1.2, Math.min(r.w, r.h) * 0.045);
  const pad = j * 0.4;
  const jit = () => (rnd() - 0.5) * 2 * j;
  const x0 = r.x + pad;
  const y0 = r.y + pad;
  const x1 = r.x + r.w - pad;
  const y1 = r.y + r.h - pad;
  g.save();
  const clipR = r.x - j * 3 + (r.w + j * 6) * Math.min(1, progress);
  g.beginPath();
  g.rect(r.x - j * 3, r.y - j * 3, clipR - (r.x - j * 3), r.h + j * 6);
  g.clip();
  g.globalCompositeOperation = 'multiply';
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.strokeStyle = color;
  g.beginPath();
  const steps = 4;
  g.moveTo(x0 + jit(), y0 + jit());
  for (let i = 1; i <= steps; i++) g.lineTo(x0 + ((x1 - x0) * i) / steps + jit(), y0 + jit());
  for (let i = 1; i <= steps; i++) g.lineTo(x1 + jit(), y0 + ((y1 - y0) * i) / steps + jit());
  for (let i = 1; i <= steps; i++) g.lineTo(x1 - ((x1 - x0) * i) / steps + jit(), y1 + jit());
  for (let i = 1; i < steps; i++) g.lineTo(x0 + jit(), y1 - ((y1 - y0) * i) / steps + jit());
  g.closePath();
  g.fill();
  // Darker band along the edges, like a second pass of the marker.
  g.globalAlpha = alpha * 0.35;
  g.lineWidth = j * 0.9;
  g.stroke();
  g.restore();
}
