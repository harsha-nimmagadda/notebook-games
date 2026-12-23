/**
 * Original top-down toy cars, drawn in code and cached as sprites. One per seat: its own colour, body shape,
 * stripe pattern and number, so cars stay distinguishable without colour.
 */
import { penColor } from '../../paper/pen';

/** Car length in grid units: cars on neighbouring points must not hide each other. */
export const CAR_LEN = 0.98;

const SIZE = 192;
const cache = new Map<number, HTMLCanvasElement>();

type G = CanvasRenderingContext2D;

function box(g: G, x: number, y: number, w: number, h: number, r: number, fill: string, stroke = true): void {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
  g.fillStyle = fill;
  g.fill();
  if (stroke) g.stroke();
}

function shape(g: G, pts: readonly (readonly [number, number])[], fill: string): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.stroke();
}

function wheels(g: G, front: number, rear: number, half: number, w: number, h: number): void {
  for (const x of [front, rear]) {
    for (const y of [-half, half]) box(g, x - w / 2, y - h / 2, w, h, 5, '#1b1b1b', false);
  }
}

/** Paint car `seat` pointing along +x, centred, in a 100-unit-long box. */
function paint(g: G, seat: number): void {
  const ink = penColor(seat);
  const glass = '#cfe6f5';
  g.lineJoin = 'round';
  g.lineWidth = 3.5;
  g.strokeStyle = '#151515';
  switch (seat % 6) {
    case 0: // open-wheel formula car
      wheels(g, 26, -28, 24, 22, 13);
      box(g, -50, -26, 11, 52, 3, ink);
      box(g, 36, -22, 10, 44, 3, ink);
      shape(g, [[48, -5], [48, 5], [8, 12], [-16, 19], [-42, 14], [-42, -14], [-16, -19], [8, -12]], ink);
      box(g, -14, -8, 24, 16, 8, '#222');
      break;
    case 1: // long GT coupe with a white centre stripe
      wheels(g, 28, -28, 25, 20, 10);
      box(g, -48, -25, 96, 50, 20, ink);
      box(g, -46, -6, 92, 12, 0, '#fff', false);
      box(g, -20, -17, 40, 34, 11, glass);
      box(g, -11, -15, 22, 30, 5, ink, false);
      break;
    case 2: // dune buggy: fat bare wheels and a roll cage
      wheels(g, 27, -26, 27, 28, 17);
      box(g, -40, -17, 82, 34, 12, ink);
      box(g, -24, -20, 34, 40, 4, '#333');
      g.strokeStyle = '#fff';
      g.beginPath();
      g.moveTo(-24, -20);
      g.lineTo(10, 20);
      g.moveTo(-24, 20);
      g.lineTo(10, -20);
      g.stroke();
      break;
    case 3: // boxy hatchback with twin stripes
      wheels(g, 26, -27, 27, 19, 10);
      box(g, -45, -28, 90, 56, 9, ink);
      box(g, -45, -15, 90, 7, 0, '#fff', false);
      box(g, -45, 8, 90, 7, 0, '#fff', false);
      box(g, 8, -22, 17, 44, 4, glass);
      box(g, -36, -22, 11, 44, 4, glass);
      break;
    case 4: // wedge with a big rear wing and side flashes
      wheels(g, 24, -26, 24, 19, 11);
      shape(g, [[50, -8], [50, 8], [20, 24], [-44, 24], [-44, -24], [20, -24]], ink);
      box(g, -36, -20, 56, 6, 2, '#151515', false);
      box(g, -36, 14, 56, 6, 2, '#151515', false);
      shape(g, [[26, -12], [26, 12], [6, 10], [6, -10]], glass);
      box(g, -51, -30, 11, 60, 3, '#151515');
      break;
    default: // round bubble car with polka dots
      wheels(g, 22, -22, 28, 20, 11);
      g.beginPath();
      g.ellipse(0, 0, 45, 30, 0, 0, Math.PI * 2);
      g.fillStyle = ink;
      g.fill();
      g.stroke();
      for (const [x, y] of [[-30, -10], [-30, 10], [-14, -20], [-14, 20], [32, -12], [32, 12]] as const) {
        g.beginPath();
        g.arc(x, y, 4.5, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
      }
      box(g, 12, -18, 12, 36, 6, glass);
  }
}

export function carSprite(seat: number): HTMLCanvasElement {
  let c = cache.get(seat);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d');
    if (g) {
      g.translate(SIZE / 2, SIZE / 2);
      g.scale(SIZE / 112, SIZE / 112);
      paint(g, seat);
    }
    cache.set(seat, c);
  }
  return c;
}

/** Draw car `seat` at (x, y) with heading `angle`; `unit` = pixels per grid unit of the current transform. */
export function drawCar(g: G, seat: number, x: number, y: number, angle: number, unit: number, alpha = 1): void {
  const side = CAR_LEN * unit * 1.12;
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.beginPath();
  g.ellipse(unit * 0.06, unit * 0.09, unit * 0.42, unit * 0.3, angle, 0, Math.PI * 2);
  g.fill();
  g.rotate(angle);
  g.drawImage(carSprite(seat), -side / 2, -side / 2, side, side);
  g.restore();
}

/** Upright race-number roundel, drawn over the car so it is readable at any heading. */
export function drawNumber(g: G, seat: number, x: number, y: number, unit: number): void {
  const r = Math.max(7, unit * 0.19);
  g.save();
  g.fillStyle = '#fff';
  g.strokeStyle = '#111';
  g.lineWidth = Math.max(1, r * 0.16);
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#111';
  g.font = `700 ${r * 1.4}px 'JetBrains Mono', monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(seat + 1), x, y + r * 0.08);
  g.restore();
}
