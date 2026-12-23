/** Aiming: screen drag -> flick, and the rubber band / power ring / direction and spin arrows. No prediction. */
import { MIN_POWER, PEN_HALF_LEN, PEN_RADIUS, clamp, wrapAngle } from './physics';

/** Releasing within this many screen px of where the drag started cancels the flick. */
export const CANCEL_PX = 24;

export interface Aim {
  angle: number;
  power: number;
  /** False while the finger is (back) inside the cancel zone. */
  valid: boolean;
  /** Pull vector in world units, clamped to full power. */
  pullX: number;
  pullY: number;
}

/** Turn a screen-space drag (from the touch-down point) into a flick. */
export function aimFromDrag(dx: number, dy: number, scale: number, rot: boolean): Aim {
  const dist = Math.hypot(dx, dy);
  const maxPx = clamp(110 * scale, 90, 170);
  const k = dist > maxPx ? maxPx / dist : 1;
  const wx = ((rot ? dy : dx) * k) / scale;
  const wy = ((rot ? -dx : dy) * k) / scale;
  return {
    angle: wrapAngle(Math.atan2(-wy, -wx)),
    power: clamp((dist - CANCEL_PX) / (maxPx - CANCEL_PX), MIN_POWER, 1),
    valid: dist >= CANCEL_PX,
    pullX: wx,
    pullY: wy,
  };
}

/** Sense of the spin a flick will give: +1 / -1 (world angle increasing / decreasing), 0 if nearly none. */
export function spinSense(penAngle: number, hit: number, flickAngle: number): -1 | 0 | 1 {
  const lever = hit * Math.sin(flickAngle - penAngle);
  return Math.abs(lever) < 0.16 ? 0 : lever > 0 ? 1 : -1;
}

export interface AimScene {
  /** Strike point on the pen (world). */
  gx: number;
  gy: number;
  hit: number;
  pen: { x: number; y: number; a: number };
  ink: string;
  aim: Aim;
  /** True once the drag has left the cancel zone at least once. */
  armed: boolean;
  /** Screen px per world unit, to keep controls finger sized. */
  scale: number;
}

type Upright = (x: number, y: number, fn: () => void) => void;

function label(g: CanvasRenderingContext2D, text: string, size: number, color: string): void {
  g.font = `${size}px 'Bangers', 'Impact', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.28;
  g.strokeStyle = '#1d1a16';
  g.strokeText(text, 0, 0);
  g.fillStyle = color;
  g.fillText(text, 0, 0);
}

function arrowHead(g: CanvasRenderingContext2D, x: number, y: number, a: number, s: number): void {
  g.beginPath();
  g.moveTo(x + Math.cos(a) * s * 0.6, y + Math.sin(a) * s * 0.6);
  g.lineTo(x + Math.cos(a + 2.5) * s, y + Math.sin(a + 2.5) * s);
  g.lineTo(x + Math.cos(a - 2.5) * s, y + Math.sin(a - 2.5) * s);
  g.closePath();
}

export function drawAim(g: CanvasRenderingContext2D, s: AimScene, upright: Upright): void {
  const { gx, gy, aim, ink } = s;
  const px = 1 / s.scale;
  const ringR = 19 * px;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';

  if (aim.valid) {
    // Rubber band stretched back to the finger.
    const ex = gx + aim.pullX;
    const ey = gy + aim.pullY;
    const nx = Math.cos(aim.angle + Math.PI / 2) * 7;
    const ny = Math.sin(aim.angle + Math.PI / 2) * 7;
    const thick = (5.5 - aim.power * 2.5) * px;
    for (const [color, width] of [
      ['#3b1505', thick + 2 * px],
      ['#e2733b', thick],
    ] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(gx + nx, gy + ny);
      g.lineTo(ex, ey);
      g.lineTo(gx - nx, gy - ny);
      g.stroke();
    }
    g.fillStyle = '#fff8e7';
    g.strokeStyle = '#1d1a16';
    g.lineWidth = 2 * px;
    g.beginPath();
    g.arc(ex, ey, 6 * px, 0, Math.PI * 2);
    g.fill();
    g.stroke();

    // Direction arrow only.
    const len = 30 + aim.power * 78;
    const ax = gx + Math.cos(aim.angle) * len;
    const ay = gy + Math.sin(aim.angle) * len;
    g.beginPath();
    g.moveTo(gx + Math.cos(aim.angle) * ringR, gy + Math.sin(aim.angle) * ringR);
    g.lineTo(ax, ay);
    g.strokeStyle = '#1d1a16';
    g.lineWidth = 6.5 * px;
    g.stroke();
    g.strokeStyle = '#fff8e7';
    g.lineWidth = 3 * px;
    g.stroke();
    arrowHead(g, ax, ay, aim.angle, 11 * px);
    g.fillStyle = '#fff8e7';
    g.strokeStyle = '#1d1a16';
    g.lineWidth = 2 * px;
    g.fill();
    g.stroke();

    // Power ring.
    const color = aim.power < 0.45 ? '#7ee04a' : aim.power < 0.8 ? '#ffd60a' : '#ff5b3d';
    g.strokeStyle = 'rgba(20,12,4,0.65)';
    g.lineWidth = 7 * px;
    g.beginPath();
    g.arc(gx, gy, ringR, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = 4 * px;
    g.beginPath();
    g.arc(gx, gy, ringR, -Math.PI / 2, -Math.PI / 2 + aim.power * Math.PI * 2);
    g.stroke();
    upright(ax + Math.cos(aim.angle) * 22 * px, ay + Math.sin(aim.angle) * 22 * px, () =>
      label(g, `${Math.round(aim.power * 100)}%`, 18 * px, color),
    );

    // Spin arrow around the end being struck.
    const sense = spinSense(s.pen.a, s.hit, aim.angle);
    if (sense !== 0) {
      const r = PEN_HALF_LEN + PEN_RADIUS + 10;
      const from = s.pen.a + (s.hit < 0 ? Math.PI : 0) - sense * 0.75;
      const to = from + sense * 1.5;
      g.strokeStyle = '#1d1a16';
      g.lineWidth = 6 * px;
      g.beginPath();
      g.arc(s.pen.x, s.pen.y, r, from, to, sense < 0);
      g.stroke();
      g.strokeStyle = '#5fe0ff';
      g.lineWidth = 3 * px;
      g.stroke();
      arrowHead(g, s.pen.x + Math.cos(to) * r, s.pen.y + Math.sin(to) * r, to + (sense * Math.PI) / 2, 9 * px);
      g.fillStyle = '#5fe0ff';
      g.strokeStyle = '#1d1a16';
      g.lineWidth = 1.6 * px;
      g.fill();
      g.stroke();
      upright(s.pen.x + Math.cos(from) * (r + 14 * px), s.pen.y + Math.sin(from) * (r + 14 * px), () =>
        label(g, 'SPIN', 13 * px, '#5fe0ff'),
      );
    }
  } else {
    g.setLineDash([5 * px, 5 * px]);
    g.strokeStyle = s.armed ? '#ff8a7a' : '#fff8e7';
    g.lineWidth = 2.5 * px;
    g.beginPath();
    g.arc(gx, gy, CANCEL_PX * 1.4 * px, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    upright(gx, gy, () => {
      g.translate(0, -46 * px);
      label(g, s.armed ? '✕ CANCEL' : 'PULL BACK', 17 * px, s.armed ? '#ff8a7a' : '#fff8e7');
    });
  }

  // Strike point reticle.
  g.strokeStyle = '#1d1a16';
  g.lineWidth = 4 * px;
  g.beginPath();
  g.arc(gx, gy, 6 * px, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#fff8e7';
  g.lineWidth = 2 * px;
  g.stroke();
  g.fillStyle = ink;
  g.beginPath();
  g.arc(gx, gy, 3 * px, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
