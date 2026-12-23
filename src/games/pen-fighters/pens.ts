/**
 * Six glossy toy pens drawn in code and cached as sprites, plus the desk obstacles.
 * Every pen fills the physics capsule (half length 32 + radius 7.5), so what you see is what collides.
 * Local frame: pen axis along +x, tip at +x.
 */
import { penColor } from '../../paper/pen';
import { PEN_HALF_LEN, PEN_RADIUS, type Obstacle } from './physics';

const L = PEN_HALF_LEN + PEN_RADIUS;
const R = PEN_RADIUS;
const PAD = 4;

export const PEN_TYPES = ['Ballpoint', 'Gel pen', 'Highlighter', 'Fountain pen', 'Crayon', 'Pencil'] as const;
export const penType = (seat: number): string => PEN_TYPES[seat % PEN_TYPES.length]!;

/** Mix a #rrggbb colour toward white (amt > 0) or black (amt < 0). */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = amt > 0 ? 255 : 0;
  const k = Math.abs(amt);
  const c = (v: number) => Math.round(v + (to - v) * k);
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Cylinder shading across the barrel. */
function cyl(g: CanvasRenderingContext2D, color: string, r = R): CanvasGradient {
  const gr = g.createLinearGradient(0, -r, 0, r);
  gr.addColorStop(0, shade(color, -0.15));
  gr.addColorStop(0.25, shade(color, 0.45));
  gr.addColorStop(0.5, color);
  gr.addColorStop(1, shade(color, -0.45));
  return gr;
}

function part(
  g: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  r: number,
  color: string,
  radius: number | number[] = 2,
): void {
  g.fillStyle = cyl(g, color, r);
  g.beginPath();
  g.roundRect(x0, -r, x1 - x0, r * 2, radius);
  g.fill();
  g.stroke();
}

/** A tapered nose from (x0, ±r0) to (x1, ±r1). */
function cone(g: CanvasRenderingContext2D, x0: number, x1: number, r0: number, r1: number, color: string): void {
  g.fillStyle = cyl(g, color, r0);
  g.beginPath();
  g.moveTo(x0, -r0);
  g.lineTo(x1, -r1);
  g.lineTo(x1, r1);
  g.lineTo(x0, r0);
  g.closePath();
  g.fill();
  g.stroke();
}

function gloss(g: CanvasRenderingContext2D, x0: number, x1: number): void {
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.beginPath();
  g.roundRect(x0, -R * 0.62, x1 - x0, 1.8, 1);
  g.fill();
  g.beginPath();
  g.arc(x1 + 3, -R * 0.62 + 0.9, 1, 0, Math.PI * 2);
  g.fill();
}

const painters: ((g: CanvasRenderingContext2D, ink: string) => void)[] = [
  // Ballpoint: clicker, clear barrel with ink tube, metal cone.
  (g, ink) => {
    part(g, -L, -L + 8, 4.5, ink, [4, 1, 1, 4]);
    part(g, -L + 6, 22, R, '#e8eef5', 3);
    g.fillStyle = cyl(g, ink, 2.6);
    g.fillRect(-L + 12, -2.6, 46, 5.2);
    part(g, 8, 22, R, ink, 2);
    cone(g, 22, L - 4, R - 0.5, 2.4, '#c3cad3');
    cone(g, L - 4, L, 2.2, 0.6, ink);
    part(g, -L + 9, -L + 35, 2, '#dfe5ec', 1.5);
    gloss(g, -L + 10, 4);
  },
  // Gel pen: chunky coloured body, rubber grip ridges.
  (g, ink) => {
    part(g, -L, -L + 11, 6, '#2b2f36', [5, 1, 1, 5]);
    part(g, -L + 9, 6, R, ink, 3);
    part(g, 6, 24, R, '#30343c', 2);
    g.beginPath();
    for (let x = 9; x < 23; x += 3) {
      g.moveTo(x, -R + 1);
      g.lineTo(x, R - 1);
    }
    g.stroke();
    cone(g, 24, L - 5, R - 1, 2.6, ink);
    cone(g, L - 5, L, 2.2, 0.8, '#c9d0d8');
    part(g, -L + 12, -L + 36, 2.2, '#dfe5ec', 1.5);
    gloss(g, -18, 2);
  },
  // Highlighter: fat fluorescent barrel, white label, chisel tip.
  (g, ink) => {
    part(g, -L, -L + 9, R - 1, '#2f333b', [6, 1, 1, 6]);
    part(g, -L + 8, 22, R, ink, 3.5);
    part(g, -16, 10, R, '#f4f4ee', 0);
    g.fillStyle = ink;
    g.fillRect(-10, -1.5, 14, 3);
    part(g, 22, 30, R - 1.5, '#2f333b', 1.5);
    g.fillStyle = cyl(g, ink, 4.5);
    g.beginPath();
    g.moveTo(30, -4.5);
    g.lineTo(L, -3);
    g.lineTo(L - 4, 4.5);
    g.lineTo(30, 4.5);
    g.closePath();
    g.fill();
    g.stroke();
    gloss(g, -L + 11, -20);
  },
  // Fountain pen: lacquered body, gold bands and a gold nib.
  (g, ink) => {
    part(g, -L, 2, R, ink, [R, 1, 1, R]);
    part(g, 2, 6, R, '#e8b93c', 0);
    part(g, 6, 20, R - 1, ink, 1);
    part(g, 20, 24, R - 2, '#e8b93c', 1);
    g.fillStyle = cyl(g, '#f0c64a', 6);
    g.beginPath();
    g.moveTo(24, -4);
    g.quadraticCurveTo(32, -6.5, L, 0);
    g.quadraticCurveTo(32, 6.5, 24, 4);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(30, 0);
    g.lineTo(L, 0);
    g.stroke();
    g.beginPath();
    g.arc(29.5, 0, 1.3, 0, Math.PI * 2);
    g.stroke();
    part(g, -L + 9, -L + 33, 2, '#f0c64a', 2);
    part(g, -26, -23, R, '#e8b93c', 0);
    gloss(g, -L + 8, -4);
  },
  // Crayon: waxy stick in a paper wrapper with zigzag bands.
  (g, ink) => {
    part(g, -L, 24, R, ink, [3, 1, 1, 3]);
    part(g, -28, 18, R, '#f3ead2', 0);
    g.strokeStyle = ink;
    g.lineWidth = 2;
    g.beginPath();
    for (const x0 of [-24, 13]) {
      g.moveTo(x0, -R);
      for (let i = 1; i <= 5; i++) g.lineTo(x0 + (i % 2 ? 2.5 : -0.5), -R + i * 3);
    }
    g.stroke();
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(-5, 0, 13, 4.6, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(20,14,8,0.75)';
    g.lineWidth = 1.2;
    cone(g, 24, L - 2.5, R - 1.5, 2.8, ink);
    part(g, L - 3.5, L, 2.8, ink, [0, 3, 3, 0]);
  },
  // Mechanical pencil: eraser, metal ferrule, hex barrel, knurled grip, lead.
  (g, ink) => {
    part(g, -L, -L + 8, 5.5, '#f08c9c', [5, 1, 1, 5]);
    part(g, -L + 8, -L + 13, 6.5, '#c3cad3', 1);
    part(g, -L + 13, 12, R - 0.5, ink, 1);
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.moveTo(-L + 14, 2);
    g.lineTo(11, 2);
    g.stroke();
    g.strokeStyle = 'rgba(20,14,8,0.75)';
    part(g, 12, 26, R, '#aab2bd', 2);
    g.beginPath();
    for (let x = 14; x < 26; x += 2.4) {
      g.moveTo(x, -R + 1);
      g.lineTo(x + 2, R - 1);
    }
    g.stroke();
    cone(g, 26, 35, R - 1.5, 2, '#d3d9e0');
    part(g, 35, L - 1, 1.3, '#aab2bd', 0.5);
    g.fillStyle = '#222';
    g.fillRect(L - 1.5, -0.7, 1.5, 1.4);
    part(g, -L + 15, -L + 39, 1.8, '#dfe5ec', 1.5);
    gloss(g, -12, 4);
  },
];

const cache = new Map<string, HTMLCanvasElement>();

function sprite(seat: number, res: number): HTMLCanvasElement {
  const key = `${seat % 6}|${res}`;
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 24) cache.clear();
  c = document.createElement('canvas');
  c.width = Math.ceil((L + PAD) * 2 * res);
  c.height = Math.ceil((R + PAD) * 2 * res);
  const g = c.getContext('2d')!;
  g.setTransform(res, 0, 0, res, c.width / 2, c.height / 2);
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(20,14,8,0.75)';
  g.lineWidth = 1.2;
  painters[seat % 6]!(g, penColor(seat));
  cache.set(key, c);
  return c;
}

/** Soft contact shadow under a pen, offset by (ox, oy) world units, shrinking with `k`. */
export function drawShadow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  a: number,
  ox: number,
  oy: number,
  k = 1,
  alpha = 1,
): void {
  g.save();
  g.translate(x + ox, y + oy);
  g.rotate(a);
  g.scale(k, k);
  g.globalAlpha *= alpha;
  g.fillStyle = 'rgba(35,15,0,0.13)';
  for (const grow of [3, 1.4, 0]) {
    g.beginPath();
    g.roundRect(-L - grow, -R - grow, (L + grow) * 2, (R + grow) * 2, R + grow);
    g.fill();
  }
  g.restore();
}

/** Draw the pen body centred on the current origin, axis along +x. `px` = device pixels per world unit. */
export function drawPenBody(g: CanvasRenderingContext2D, seat: number, px: number): void {
  const res = Math.max(1, Math.min(6, Math.ceil(px * 2) / 2));
  const c = sprite(seat, res);
  g.drawImage(c, -c.width / res / 2, -c.height / res / 2, c.width / res, c.height / res);
}

/** Round seat badge with the player's initial, always upright. Call with the origin at the pen centre. */
export function drawBadge(g: CanvasRenderingContext2D, seat: number, name: string): void {
  g.fillStyle = '#fff8e7';
  g.strokeStyle = shade(penColor(seat), -0.3);
  g.lineWidth = 1.8;
  g.beginPath();
  g.arc(0, 0, 6.4, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#1d1a16';
  g.font = "800 9px 'Baloo 2', sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(Array.from(name.trim())[0]?.toUpperCase() ?? '?', 0, 0.7);
}

export function drawObstacle(g: CanvasRenderingContext2D, o: Obstacle, sh: { x: number; y: number }): void {
  const box = (dx: number, dy: number, r: number) => {
    g.save();
    g.translate(o.x + dx, o.y + dy);
    g.rotate(o.a);
    g.beginPath();
    g.roundRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2, r);
    g.restore();
  };
  const r = o.kind === 'eraser' ? 4 : 2;
  g.fillStyle = 'rgba(35,15,0,0.3)';
  box(sh.x * 1.3, sh.y * 1.3, r);
  g.fill();

  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.a);
  g.beginPath();
  g.roundRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2, r);
  g.clip();
  const lg = g.createLinearGradient(0, -o.hh, 0, o.hh);
  if (o.kind === 'eraser') {
    lg.addColorStop(0, '#ffc2cc');
    lg.addColorStop(1, '#e56b82');
    g.fillStyle = lg;
    g.fillRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2);
    g.fillStyle = '#2463c9';
    g.fillRect(-o.hw * 0.45, -o.hh, o.hw * 1.05, o.hh * 2);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(-o.hw * 0.45, -o.hh + 2, o.hw * 1.05, 3);
    g.fillStyle = '#fff';
    g.font = "800 7px 'Baloo 2', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('ERASE', o.hw * 0.08, 1);
  } else {
    lg.addColorStop(0, '#ffe9a8');
    lg.addColorStop(0.5, '#f2cd68');
    lg.addColorStop(1, '#c99a34');
    g.fillStyle = lg;
    g.fillRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2);
    g.strokeStyle = '#4a3300';
    g.lineWidth = 0.8;
    g.beginPath();
    for (let x = -o.hw + 4, i = 0; x <= o.hw - 3; x += 4, i++) {
      g.moveTo(x, -o.hh);
      g.lineTo(x, -o.hh + (i % 5 === 0 ? 6 : 3.4));
    }
    g.stroke();
    g.fillStyle = '#4a3300';
    g.font = "800 6px 'Baloo 2', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let x = -o.hw + 4, n = 0; x < o.hw - 8; x += 20, n++) g.fillText(String(n), x + 1, 2);
  }
  g.restore();
  g.strokeStyle = '#3a1c10';
  g.lineWidth = 1.4;
  box(0, 0, r);
  g.stroke();
}

/** Badge text for a seat: the player's initial, or the seat number when several players share that initial. */
export function badgeLabel(players: readonly { name: string }[], seat: number): string {
  const first = (n: string | undefined) => (n?.trim().charAt(0) || '?').toUpperCase();
  const mine = first(players[seat]?.name);
  return players.filter((p) => first(p.name) === mine).length > 1 ? String(seat + 1) : mine;
}
