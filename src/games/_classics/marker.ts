/**
 * Notebook Classics kit, marker edition: fat felt markers, highlighter swipes and sticky notes.
 * Generic and deterministic (seeded), shared by the Classics that are played on sticky notes.
 */
import { rng, type Rect } from './paper';

export interface Pt {
  x: number;
  y: number;
}

/** A slightly wobbly polyline from (x1,y1) to (x2,y2); deterministic for a seed. */
export function wobblePts(x1: number, y1: number, x2: number, y2: number, seed: number, amp = 1.2, n = 0): Pt[] {
  const rnd = rng(seed * 131 + 7);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const N = n || Math.max(3, Math.min(24, Math.round(len / 14)));
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const ph = rnd() * 6;
  const out: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const off = (Math.sin(t * 5 + ph) * 0.6 + (rnd() - 0.5) * 0.8) * amp * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.1));
    out.push({ x: x1 + (x2 - x1) * t + nx * off, y: y1 + (y2 - y1) * t + ny * off });
  }
  return out;
}

export interface MarkerOpts {
  color: string;
  width: number;
  /** 0..1 draw-on progress along the path. */
  progress?: number;
  alpha?: number;
}

/** A fat felt-marker stroke along a polyline: round caps, a faint bleed halo, draws on with `progress`. */
export function markerPath(g: CanvasRenderingContext2D, pts: readonly Pt[], o: MarkerOpts): void {
  const p = o.progress ?? 1;
  if (p <= 0 || pts.length < 2) return;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  const left = total * Math.min(1, p);
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = o.color;
  const trace = () => {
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
  };
  g.globalAlpha = (o.alpha ?? 1) * 0.22;
  g.lineWidth = o.width * 1.3;
  trace();
  g.globalAlpha = o.alpha ?? 1;
  g.lineWidth = o.width;
  trace();
  g.restore();
}

/** Convenience: a wobbly marker line. */
export function markerLine(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, o: MarkerOpts & { seed?: number; wobble?: number }): void {
  markerPath(g, wobblePts(x1, y1, x2, y2, o.seed ?? 0, o.wobble ?? 1.2), o);
}

/** A wide translucent highlighter swipe (chisel tip, multiply) from one point to another. */
export function highlighterSwipe(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, o: MarkerOpts & { seed?: number }): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const rnd = rng((o.seed ?? 0) * 53 + 3);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const over = o.width * 0.35;
  const sx = x1 - ux * over + (rnd() - 0.5) * 2;
  const sy = y1 - uy * over + (rnd() - 0.5) * 2;
  const ex = sx + (x2 + ux * over - sx) * Math.min(1, p);
  const ey = sy + (y2 + uy * over - sy) * Math.min(1, p);
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.lineCap = 'butt';
  g.strokeStyle = o.color;
  g.globalAlpha = o.alpha ?? 0.6;
  g.lineWidth = o.width;
  g.beginPath();
  g.moveTo(sx, sy);
  g.lineTo(ex, ey);
  g.stroke();
  g.globalAlpha = (o.alpha ?? 0.6) * 0.5;
  g.lineWidth = o.width * 0.55;
  g.beginPath();
  g.moveTo(sx + 1.5, sy + 1);
  g.lineTo(ex + 1.5, ey + 1);
  g.stroke();
  g.restore();
}

export interface NoteOpts {
  color: string;
  /** Rotation in radians about the note centre. */
  rot?: number;
  /** Shadow strength 0..1 (default 1). */
  shadow?: number;
  /** Draw the glue strip along the top edge (default true). */
  glue?: boolean;
}

/** Lighten (k>0) or darken (k<0) a #rrggbb colour. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/**
 * A sticky note with a soft shadow, a gradient, a glue strip and a curled lower edge. After drawing, `inner`
 * (if given) runs in the note's own frame: origin at the note's top-left, rotated with it.
 */
export function stickyNote(g: CanvasRenderingContext2D, r: Rect, o: NoteOpts, inner?: (g: CanvasRenderingContext2D) => void): void {
  g.save();
  g.translate(r.x + r.w / 2, r.y + r.h / 2);
  g.rotate(o.rot ?? 0);
  g.translate(-r.w / 2, -r.h / 2);
  const sh = o.shadow ?? 1;
  g.save();
  g.shadowColor = `rgba(50, 35, 15, ${0.34 * sh})`;
  g.shadowBlur = 16 * sh;
  g.shadowOffsetY = 6 * sh;
  g.shadowOffsetX = 1;
  g.fillStyle = o.color;
  g.fillRect(0, 0, r.w, r.h);
  g.restore();
  const grad = g.createLinearGradient(0, 0, 0, r.h);
  grad.addColorStop(0, shade(o.color, 0.1));
  grad.addColorStop(0.7, o.color);
  grad.addColorStop(1, shade(o.color, -0.08));
  g.fillStyle = grad;
  g.fillRect(0, 0, r.w, r.h);
  if (o.glue !== false) {
    const gh = Math.max(8, r.h * 0.085);
    const gg = g.createLinearGradient(0, 0, 0, gh);
    gg.addColorStop(0, 'rgba(0,0,0,.10)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gg;
    g.fillRect(0, 0, r.w, gh);
    g.fillStyle = 'rgba(255,255,255,.28)';
    g.fillRect(0, gh, r.w, 1);
  }
  const ch = r.h * 0.06;
  const curl = g.createLinearGradient(0, r.h - ch, 0, r.h);
  curl.addColorStop(0, 'rgba(0,0,0,0)');
  curl.addColorStop(1, 'rgba(0,0,0,.09)');
  g.fillStyle = curl;
  g.fillRect(0, r.h - ch, r.w, ch);
  inner?.(g);
  g.restore();
}
