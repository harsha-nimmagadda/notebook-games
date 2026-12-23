/** Draws a stored flick trajectory: interpolated poses, comic impact bursts, knockouts and shake. */
import { penColor } from '../../paper/pen';
import { screenVec } from './desk';
import { drawPenBody, drawShadow, shade } from './pens';
import { PEN_HALF_LEN, clamp, type FallEvent, type Impact, type Keyframe } from './physics';
import { FALL_MS, type Timeline } from './replay';

export interface Pose {
  x: number;
  y: number;
  a: number;
}

export interface PlaybackData {
  frames: readonly Keyframe[];
  impacts: readonly Impact[];
  falls: readonly FallEvent[];
  hw: number;
  hh: number;
}

export interface FxEnv {
  g: CanvasRenderingContext2D;
  rot: boolean;
  /** Device pixels per world unit (sprite resolution). */
  px: number;
  motion: boolean;
}

/** Poses at sim time `t`; pens that have fallen by then are null. */
export function posesAt(v: PlaybackData, t: number): (Pose | null)[] {
  const frames = v.frames;
  if (frames.length === 0) return [];
  let i = 0;
  while (i + 1 < frames.length && frames[i + 1]!.t <= t) i++;
  const f0 = frames[i]!;
  const f1 = frames[Math.min(frames.length - 1, i + 1)]!;
  const u = clamp((t - f0.t) / Math.max(1, f1.t - f0.t), 0, 1);
  return f0.p.map((p0, seat) => {
    if (!p0 || v.falls.some((f) => f.seat === seat && t >= f.t)) return null;
    const p1 = f1.p[seat] ?? p0;
    return { x: p0[0] + (p1[0] - p0[0]) * u, y: p0[1] + (p1[1] - p0[1]) * u, a: p0[2] + (p1[2] - p0[2]) * u };
  });
}

/** Angle and spin of a pen just before it left the desk. */
export function exitMotion(v: PlaybackData, fall: FallEvent): { a: number; omega: number } {
  let prev: { t: number; a: number } | null = null;
  let last: { t: number; a: number } | null = null;
  for (const f of v.frames) {
    const p = f.p[fall.seat];
    if (f.t >= fall.t || !p) break;
    prev = last;
    last = { t: f.t, a: p[2] };
  }
  if (!last) return { a: 0, omega: 0 };
  const omega = prev ? (last.a - prev.a) / Math.max(1, last.t - prev.t) : 0;
  return { a: last.a + omega * (fall.t - last.t), omega };
}

/** A pen tipping over the desk edge and dropping to the floor. `age` in wall ms. */
export function drawFall(
  env: FxEnv,
  fall: { seat: number; x: number; y: number; a: number; omega: number },
  hw: number,
  hh: number,
  age: number,
): void {
  if (age < 0 || age > FALL_MS + 220) return;
  const { g, rot } = env;
  const alongX = Math.abs(fall.x) / hw >= Math.abs(fall.y) / hh;
  const nx = alongX ? Math.sign(fall.x) || 1 : 0;
  const ny = alongX ? 0 : Math.sign(fall.y) || 1;
  const u = clamp(age / FALL_MS, 0, 1);
  const out = PEN_HALF_LEN * 1.5 * (1 - (1 - u) * (1 - u));
  const drop = screenVec(rot, 0, 30 * u * u);
  const x = fall.x + nx * out + drop.x;
  const y = fall.y + ny * out + drop.y;

  if (u < 1) {
    const spin = clamp(fall.omega * 300, -2.5, 2.5) * u + u * u * 1.4;
    const size = 1 - 0.55 * u * u;
    const sh = screenVec(rot, 6 + 22 * u, 10 + 34 * u);
    drawShadow(g, x, y, fall.a + spin, sh.x, sh.y, 1 - 0.7 * u, 1 - u);
    g.save();
    g.globalAlpha = 1 - clamp((u - 0.7) / 0.3, 0, 1);
    g.translate(x, y);
    // Foreshorten across the edge while the pen tips over it.
    const tip = 1 - 0.55 * Math.sin(clamp(u / 0.75, 0, 1) * Math.PI);
    g.scale(alongX ? tip : 1, alongX ? 1 : tip);
    g.rotate(fall.a + spin);
    g.scale(size, size);
    drawPenBody(g, fall.seat, env.px);
    g.restore();
  }

  // Dust where it lands.
  const d = (age - FALL_MS * 0.8) / 340;
  if (d > 0 && d < 1) {
    g.save();
    g.fillStyle = `rgba(232,214,190,${0.7 * (1 - d)})`;
    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * Math.PI * 2 + fall.seat;
      g.beginPath();
      g.arc(x + Math.cos(ang) * (6 + 22 * d), y + Math.sin(ang) * (5 + 16 * d), 3 + 5 * d, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  // "OUT!" stays on the desk, just inside the edge.
  if (age < 800) {
    g.save();
    g.translate(clamp(fall.x - nx * 34, -hw + 24, hw - 24), clamp(fall.y - ny * 34, -hh + 18, hh - 18));
    if (rot) g.rotate(-Math.PI / 2);
    g.globalAlpha = clamp((800 - age) / 200, 0, 1);
    word(g, 'OUT!', 22, shade(penColor(fall.seat), 0.55));
    g.restore();
  }
}

function word(g: CanvasRenderingContext2D, text: string, size: number, color: string): void {
  g.font = `${size}px 'Bangers', 'Impact', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.26;
  g.strokeStyle = '#1d1a16';
  g.strokeText(text, 0, 0);
  g.fillStyle = color;
  g.fillText(text, 0, 0);
}

export type Burst = 'BONK' | 'CLACK' | 'TINK' | null;

export const burstWord = (s: number): Burst => (s >= 300 ? 'BONK' : s >= 140 ? 'CLACK' : s >= 45 ? 'TINK' : null);

/** Impacts worth a word: weaker ones right next to a stronger one are dropped. */
export function burstImpacts(impacts: readonly Impact[]): Impact[] {
  return impacts.filter(
    (i) =>
      burstWord(i.s) !== null &&
      !impacts.some((o) => o !== i && (o.s > i.s || (o.s === i.s && o.t < i.t)) && Math.abs(o.t - i.t) < 220 && Math.hypot(o.x - i.x, o.y - i.y) < 55),
  );
}

const BURST_MS = 460;

export function drawBursts(env: FxEnv, v: PlaybackData, bursts: readonly Impact[], tl: Timeline, wall: number): void {
  const { g, rot } = env;
  for (const i of bursts) {
    const age = wall - tl.wallAt(i.t);
    if (age < 0 || age > BURST_MS) continue;
    const kind = burstWord(i.s)!;
    const size = kind === 'BONK' ? 25 : kind === 'CLACK' ? 19 : 13;
    const fade = clamp((BURST_MS - age) / 140, 0, 1);

    // Sparks at the contact point.
    if (age < 230) {
      const q = age / 230;
      g.save();
      g.lineCap = 'round';
      const count = kind === 'BONK' ? 10 : kind === 'CLACK' ? 7 : 4;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + i.t * 0.013;
        const r0 = 4 + q * size;
        const r1 = r0 + (1 - q) * size * 0.8;
        g.strokeStyle = k % 2 ? '#fff6c2' : '#ff9a1f';
        g.lineWidth = 2.4 * (1 - q) + 0.6;
        g.beginPath();
        g.moveTo(i.x + Math.cos(ang) * r0, i.y + Math.sin(ang) * r0);
        g.lineTo(i.x + Math.cos(ang) * r1, i.y + Math.sin(ang) * r1);
        g.stroke();
      }
      g.restore();
    }

    // The word sits beside the hit (above it where there is room), so it doesn't cover the action.
    let off = screenVec(rot, 0, -(size + 18));
    if (Math.abs(i.x + off.x) > v.hw || Math.abs(i.y + off.y) > v.hh) off = { x: -off.x, y: -off.y };
    g.save();
    g.globalAlpha = fade;
    g.translate(i.x + off.x, i.y + off.y);
    if (rot) g.rotate(-Math.PI / 2);
    g.rotate(((i.t % 7) - 3) * 0.05);
    const pop = env.motion && age < 120 ? 0.5 + (age / 120) * 0.65 : 1;
    g.scale(pop, pop);
    if (kind !== 'TINK') {
      g.beginPath();
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        const r = k % 2 ? 0.74 : 1 + ((k * 5) % 3) * 0.1;
        g[k ? 'lineTo' : 'moveTo'](Math.cos(ang) * size * 1.55 * r, Math.sin(ang) * size * 1.02 * r);
      }
      g.closePath();
      g.fillStyle = kind === 'BONK' ? '#ffd60a' : '#fff8e7';
      g.strokeStyle = '#1d1a16';
      g.lineWidth = 2;
      g.fill();
      g.stroke();
    }
    word(g, `${kind}!`, size, kind === 'BONK' ? '#e8321e' : kind === 'CLACK' ? '#ff9a1f' : '#fff8e7');
    g.restore();
  }
}

/** Screen-space camera shake in px. */
export function shakeAt(impacts: readonly Impact[], tl: Timeline, wall: number): { x: number; y: number } {
  let amp = 0;
  for (const i of impacts) {
    const age = wall - tl.wallAt(i.t);
    if (i.s >= 140 && age >= 0 && age < 200) amp = Math.max(amp, Math.min(5, i.s / 110) * (1 - age / 200));
  }
  return amp ? { x: Math.sin(wall * 0.11) * amp, y: Math.cos(wall * 0.093) * amp } : { x: 0, y: 0 };
}
