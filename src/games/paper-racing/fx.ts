/** Short-lived effects, all pure functions of elapsed time so no particle state is kept. */
import { noise } from './art';

type G = CanvasRenderingContext2D;

export const CRASH_MS = 440;
export const FINISH_MS = 1800;

/** Smoke puffs around (x, y); `t` runs 0..1. */
export function drawSmoke(g: G, x: number, y: number, unit: number, t: number): void {
  if (t >= 1) return;
  g.save();
  g.fillStyle = '#77777d';
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const d = unit * (0.15 + t * (0.5 + noise(i) * 0.7));
    g.globalAlpha = (1 - t) * 0.6;
    g.beginPath();
    g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d - t * unit * 0.3, unit * (0.14 + t * 0.28 * noise(i, 2) + t * 0.1), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** A waving chequered flag planted at (x, y); `phase` moves the cloth. */
export function drawFlag(g: G, x: number, y: number, size: number, phase: number): void {
  const cell = size / 4;
  g.save();
  g.fillStyle = '#111';
  g.fillRect(x - 1.5, y - size * 1.5, 3, size * 1.5);
  for (let c = 0; c < 5; c++) {
    const lift = Math.sin(phase + c * 0.9) * cell * 0.45 * (c / 4);
    for (let r = 0; r < 3; r++) {
      g.fillStyle = (r + c) % 2 ? '#fff' : '#111';
      g.fillRect(x + 1.5 + c * cell, y - size * 1.5 + r * cell + lift, cell + 0.5, cell + 0.5);
    }
  }
  g.restore();
}

export function drawConfetti(g: G, w: number, h: number, ms: number): void {
  if (ms >= FINISH_MS) return;
  const t = ms / 1000;
  const colors = ['#e63946', '#ffd60a', '#1d4ed8', '#15803d', '#141417'];
  g.save();
  g.globalAlpha = Math.min(1, (FINISH_MS - ms) / 400);
  for (let i = 0; i < 70; i++) {
    const x = noise(i) * w + Math.sin(t * 4 + i) * 14;
    const y = -20 - noise(i, 1) * h * 0.4 + t * (h * 0.55 + noise(i, 2) * h * 0.35);
    g.save();
    g.translate(x, y);
    g.rotate(t * 6 * (noise(i, 3) - 0.5) + i);
    g.fillStyle = colors[i % colors.length]!;
    g.fillRect(-4, -2.5, 8, 5);
    g.restore();
  }
  g.restore();
}
