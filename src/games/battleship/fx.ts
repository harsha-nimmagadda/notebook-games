/** Canvas effects: shell arc, splash, fireball with smoke, sonar sweep. Cheap flat fills only. */
import { INK, type Board } from './art';

const TAU = Math.PI * 2;

/** A shell on a lobbed arc from (x0, y0) to (x1, y1); p is 0..1. */
export function drawShell(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, p: number): void {
  const mx = (x0 + x1) / 2;
  const my = Math.min(y0, y1) - 60;
  const at = (t: number) => ({
    x: (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1,
    y: (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1,
  });
  g.save();
  for (let i = 5; i >= 0; i--) {
    const q = at(Math.max(0, p - i * 0.045));
    g.globalAlpha = 1 - i * 0.16;
    g.fillStyle = i ? INK.flame : INK.line;
    g.beginPath();
    g.arc(q.x, q.y, (3 + Math.sin(Math.PI * p) * 3) * (1 - i * 0.12), 0, TAU);
    g.fill();
  }
  g.restore();
}

/** Water column and spreading ripples; p is 0..1. */
export function drawSplash(g: CanvasRenderingContext2D, x: number, y: number, cell: number, p: number): void {
  g.save();
  g.strokeStyle = INK.line;
  g.fillStyle = INK.line;
  g.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const q = p * 1.4 - i * 0.2;
    if (q <= 0 || q >= 1) continue;
    g.globalAlpha = 1 - q;
    g.beginPath();
    g.arc(x, y, cell * (0.2 + q * 1.3), 0, TAU);
    g.stroke();
  }
  g.globalAlpha = Math.max(0, 1 - p * 1.3);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.3;
    const d = cell * p * (0.8 + (i % 3) * 0.3);
    g.beginPath();
    g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d - Math.sin(Math.PI * p) * cell * 0.7, cell * 0.08, 0, TAU);
    g.fill();
  }
  g.restore();
}

/** Fireball, sparks and rising smoke; p is 0..1. */
export function drawBlast(g: CanvasRenderingContext2D, x: number, y: number, cell: number, p: number): void {
  g.save();
  for (let i = 0; i < 5; i++) {
    g.globalAlpha = Math.max(0, 0.5 - p * 0.45);
    g.fillStyle = '#6f7885';
    g.beginPath();
    g.arc(x + (i - 2) * cell * 0.22, y - p * cell * (0.8 + (i % 3) * 0.4), cell * (0.18 + p * 0.35), 0, TAU);
    g.fill();
  }
  g.globalAlpha = Math.max(0, 1 - p * 1.5);
  for (const [color, r] of [['#b3261e', 1], [INK.hit, 0.72], [INK.flame, 0.45], ['#fff6cf', 0.2]] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, cell * r * (0.4 + Math.min(1, p * 2.2)), 0, TAU);
    g.fill();
  }
  g.globalAlpha = Math.max(0, 1 - p);
  g.strokeStyle = INK.flame;
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const d = cell * (0.5 + p * 1.5);
    g.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    g.lineTo(x + Math.cos(a) * (d + cell * 0.25), y + Math.sin(a) * (d + cell * 0.25));
  }
  g.stroke();
  g.restore();
}

/** One turn of the sonar beam over a board; p is 0..1. */
export function drawSweep(g: CanvasRenderingContext2D, b: Board, p: number): void {
  const cx = b.x + b.s / 2;
  const cy = b.y + b.s / 2;
  const end = p * TAU - Math.PI / 2;
  g.save();
  g.beginPath();
  g.rect(b.x, b.y, b.s, b.s);
  g.clip();
  g.fillStyle = INK.sonar;
  const fade = Math.min(1, (1 - p) * 3);
  for (let i = 0; i < 6; i++) {
    g.globalAlpha = 0.19 * (1 - i / 6) * fade;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, b.s * 0.72, end - (i + 1) * 0.14, end - i * 0.14);
    g.fill();
  }
  g.restore();
}
