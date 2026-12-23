/**
 * Static track art: graph paper, marker-drawn circuit, kerbs, finish line and trackside doodles.
 * Everything is drawn in world (grid) units, so a baked image can be scaled while a gesture runs.
 */
import { distPointToSegSq, pointInPoly, type Point, type Track } from './tracks';

export const PAPER = '#fbfbf6';
export const MARKER = '#1f1f1f';
export const KERB_RED = '#e63946';
export const ASPHALT = '#d6d4cd';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type G = CanvasRenderingContext2D;

/** Deterministic 0..1 noise so redraws never shimmer. */
export function noise(a: number, b = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function polyPath(g: G, pts: readonly Point[], wobble = 0, seed = 0): void {
  for (let i = 0; i <= pts.length; i++) {
    const k = i % pts.length;
    const p = pts[k]!;
    if (i === 0) {
      g.moveTo(p.x, p.y);
      continue;
    }
    if (wobble > 0) {
      const a = pts[i - 1]!;
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const bow = (noise(i, seed) - 0.5) * 2 * wobble;
      g.quadraticCurveTo((a.x + p.x) / 2 - (dy / len) * bow, (a.y + p.y) / 2 + (dx / len) * bow, p.x, p.y);
    } else g.lineTo(p.x, p.y);
  }
  g.closePath();
}

function area(poly: readonly Point[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) sum += poly[j]!.x * poly[i]!.y - poly[i]!.x * poly[j]!.y;
  return sum;
}

/**
 * Runs of boundary points around corners whose apex is on this boundary.
 * `convex`: true for the inner island (apex = convex corner), false for the outer wall (apex = concave corner).
 */
export function cornerRuns(poly: readonly Point[], convex: boolean, reach = 2.2): Point[][] {
  const n = poly.length;
  const sign = Math.sign(area(poly)) * (convex ? 1 : -1);
  const at = (i: number) => poly[((i % n) + n) % n]!;
  const isApex = (i: number) => {
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * sign > 0.08;
  };
  const toward = (a: Point, b: Point): Point => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const t = Math.min(1, reach / len);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  let start = 0;
  while (start < n && isApex(start)) start++;
  if (start === n) return [[...poly, poly[0]!]];
  const runs: Point[][] = [];
  let run: number[] = [];
  for (let k = 1; k <= n; k++) {
    const i = start + k;
    if (isApex(i)) run.push(i);
    else if (run.length) {
      const first = run[0]!;
      const last = run[run.length - 1]!;
      runs.push([toward(at(first), at(first - 1)), ...run.map(at), toward(at(last), at(last + 1))]);
      run = [];
    }
  }
  return runs;
}

function openPath(g: G, pts: readonly Point[]): void {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
}

function onAsphalt(track: Track, p: Point): boolean {
  return pointInPoly(p, track.outer) && !pointInPoly(p, track.inner);
}

/** True when a disc of radius `r` at `p` stays completely off the asphalt. */
export function clearOfTrack(track: Track, p: Point, r: number): boolean {
  if (onAsphalt(track, p)) return false;
  for (const poly of [track.outer, track.inner]) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if (distPointToSegSq(p, poly[j]!, poly[i]!) < r * r) return false;
    }
  }
  return true;
}

interface Decor {
  kind: 'tree' | 'tyres' | 'stand';
  x: number;
  y: number;
}

const decorCache = new WeakMap<Track, Decor[]>();

function decorFor(track: Track): Decor[] {
  let list = decorCache.get(track);
  if (list) return list;
  list = [];
  const taken: { x: number; y: number; r: number }[] = [];
  const place = (kind: Decor['kind'], x: number, y: number, r: number): boolean => {
    if (!clearOfTrack(track, { x, y }, r + 0.35)) return false;
    if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 0.3)) return false;
    taken.push({ x, y, r });
    list!.push({ kind, x, y });
    return true;
  };
  // Grandstand beside the start straight: three discs cover its 6 x 1.8 footprint.
  const [f0] = track.finishLine;
  for (const off of [1.7, 2.4, 3.1]) {
    const y = f0.y - off;
    const xs = [f0.x - 5, f0.x - 3, f0.x - 1];
    if (xs.every((x) => clearOfTrack(track, { x, y }, 1.3))) {
      list.push({ kind: 'stand', x: f0.x - 3, y });
      for (const x of xs) taken.push({ x, y, r: 1.3 });
      break;
    }
  }
  let trees = 0;
  let tyres = 0;
  for (let i = 0; i < 500 && (trees < 22 || tyres < 8); i++) {
    const x = -2 + noise(i, 1) * (track.cols + 4);
    const y = -2 + noise(i, 2) * (track.rows + 4);
    if (tyres < 8 && !clearOfTrack(track, { x, y }, 2.2)) {
      if (place('tyres', x, y, 0.6)) tyres++;
    } else if (trees < 22 && clearOfTrack(track, { x, y }, 2.2)) {
      if (place('tree', x, y, 0.9)) trees++;
    }
  }
  decorCache.set(track, list);
  return list;
}

function circle(g: G, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
}

function drawDecor(g: G, d: Decor): void {
  g.lineWidth = 0.07;
  g.strokeStyle = 'rgba(31,31,31,0.7)';
  if (d.kind === 'tree') {
    g.fillStyle = 'rgba(70,140,80,0.35)';
    for (let k = 0; k < 4; k++) {
      circle(g, d.x + Math.cos(k * 1.6 + d.x) * 0.3, d.y + Math.sin(k * 1.6 + d.x) * 0.3, 0.45);
      g.fill();
      g.stroke();
    }
    g.fillStyle = 'rgba(31,31,31,0.6)';
    circle(g, d.x, d.y, 0.1);
    g.fill();
  } else if (d.kind === 'tyres') {
    for (let k = 0; k < 3; k++) {
      const x = d.x + (k - 1) * 0.34;
      const y = d.y + (k === 1 ? -0.2 : 0.15);
      g.fillStyle = '#3a3a3a';
      circle(g, x, y, 0.27);
      g.fill();
      g.stroke();
      g.fillStyle = k === 1 ? KERB_RED : PAPER;
      circle(g, x, y, 0.11);
      g.fill();
    }
  } else {
    const x = d.x - 3;
    const y = d.y - 0.9;
    g.fillStyle = '#fffdf7';
    g.fillRect(x, y, 6, 1.8);
    g.strokeRect(x, y, 6, 1.8);
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 13; k++) {
        const c = noise(row * 17 + k, 5);
        g.fillStyle = c < 0.33 ? KERB_RED : c < 0.66 ? '#1d4ed8' : '#e9a800';
        circle(g, x + 0.35 + k * 0.44, y + 0.45 + row * 0.5, 0.15);
        g.fill();
      }
    }
    g.fillStyle = MARKER;
    g.fillRect(x - 0.15, y - 0.3, 6.3, 0.3);
  }
}

function drawGrid(g: G, r: Rect): void {
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  for (const major of [false, true]) {
    g.beginPath();
    for (let x = Math.ceil(r.x); x <= x1; x++) {
      if ((x % 5 === 0) !== major) continue;
      g.moveTo(x, r.y);
      g.lineTo(x, y1);
    }
    for (let y = Math.ceil(r.y); y <= y1; y++) {
      if ((y % 5 === 0) !== major) continue;
      g.moveTo(r.x, y);
      g.lineTo(x1, y);
    }
    g.strokeStyle = major ? 'rgba(60,110,190,0.38)' : 'rgba(60,110,190,0.24)';
    g.lineWidth = major ? 0.05 : 0.03;
    g.stroke();
  }
}

/** Paint the whole static scene into `g`, whose transform already maps world units to pixels. */
export function drawScene(g: G, track: Track, visible: Rect): void {
  g.fillStyle = PAPER;
  g.fillRect(visible.x, visible.y, visible.w, visible.h);
  drawGrid(g, visible);

  // Run-off hatching outside the outer wall's sweeping corners.
  g.strokeStyle = 'rgba(31,31,31,0.28)';
  g.lineWidth = 0.06;
  g.beginPath();
  const turn = Math.sign(area(track.outer));
  for (const run of cornerRuns(track.outer, true)) {
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1]!;
      const b = run[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.01) continue;
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const nx = uy * turn;
      const ny = -ux * turn;
      for (let t = 0.2; t < len; t += 0.45) {
        const x = a.x + ux * t;
        const y = a.y + uy * t;
        g.moveTo(x + nx * 0.25, y + ny * 0.25);
        g.lineTo(x + nx * 1.15 + ux * 0.4, y + ny * 1.15 + uy * 0.4);
      }
    }
  }
  g.stroke();

  for (const d of decorFor(track)) drawDecor(g, d);

  g.save();
  g.beginPath();
  polyPath(g, track.outer);
  polyPath(g, track.inner);
  g.clip('evenodd');
  g.fillStyle = ASPHALT;
  g.fillRect(-10, -10, track.cols + 20, track.rows + 20);
  // Marker-fill grain.
  g.lineCap = 'round';
  g.lineWidth = 0.55;
  g.strokeStyle = 'rgba(90,88,82,0.07)';
  g.beginPath();
  for (let i = 0, x = -track.rows; x < track.cols + 4; x += 0.85, i++) {
    g.moveTo(x + noise(i) * 0.4, -2);
    g.lineTo(x + track.rows + 4 + noise(i, 3) * 0.4, track.rows + 2);
  }
  g.stroke();
  drawGrid(g, visible);
  // Kerbs: white band with red dashes, clipped to the asphalt side of the wall.
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  g.lineWidth = 0.72;
  for (const run of [...cornerRuns(track.inner, true), ...cornerRuns(track.outer, false)]) {
    openPath(g, run);
    g.setLineDash([]);
    g.strokeStyle = '#fff';
    g.stroke();
    g.setLineDash([0.55, 0.55]);
    g.strokeStyle = KERB_RED;
    g.stroke();
  }
  g.setLineDash([]);
  g.restore();

  // Sector lines (checkpoints).
  g.strokeStyle = 'rgba(31,31,31,0.3)';
  g.lineWidth = 0.07;
  g.setLineDash([0.25, 0.35]);
  g.beginPath();
  for (const [a, b] of track.checkpoints) {
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
  }
  g.stroke();
  g.setLineDash([]);

  drawFinish(g, track);

  // Marker borders: one firm stroke and one lighter second pass.
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const [poly, seed] of [
    [track.outer, 3],
    [track.inner, 9],
  ] as const) {
    g.beginPath();
    polyPath(g, poly, 0.05, seed);
    g.strokeStyle = MARKER;
    g.lineWidth = 0.17;
    g.stroke();
    g.beginPath();
    polyPath(g, poly, 0.14, seed + 1);
    g.strokeStyle = 'rgba(31,31,31,0.4)';
    g.lineWidth = 0.06;
    g.stroke();
  }
}

function drawFinish(g: G, track: Track): void {
  const [a, b] = track.finishLine;
  const top = Math.min(a.y, b.y) + 0.35;
  const bottom = Math.max(a.y, b.y) - 0.35;
  const n = Math.max(6, Math.round((bottom - top) / 0.4));
  const s = (bottom - top) / n;
  for (let i = 0; i < n; i++) {
    for (let col = 0; col < 2; col++) {
      g.fillStyle = (i + col) % 2 ? '#fff' : MARKER;
      g.fillRect(a.x - s + col * s, top + i * s, s, s);
    }
  }
  const { x: nx, y: ny } = track.finishDir;
  const mx = a.x + nx * 1.1;
  const my = (top + bottom) / 2 + ny * 1.1;
  g.fillStyle = 'rgba(31,31,31,0.45)';
  for (let k = 0; k < 3; k++) {
    const x = mx + nx * k * 0.75;
    const y = my + ny * k * 0.75;
    openPath(g, [
      { x, y: y - 0.7 },
      { x: x + 0.55, y },
      { x, y: y + 0.7 },
      { x: x + 0.3, y },
    ]);
    g.fill();
  }
}

/** A canvas holding the scene for one world rectangle at `scale` device pixels per grid unit. */
export function bakeScene(track: Track, rect: Rect, scale: number, canvas = document.createElement('canvas')): HTMLCanvasElement {
  const w = Math.max(1, Math.round(rect.w * scale));
  const h = Math.max(1, Math.round(rect.h * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d');
  if (g) {
    g.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
    drawScene(g, track, rect);
  }
  return canvas;
}

/** Bounding box of the circuit, padded by `pad` grid units. */
export function trackBounds(track: Track, pad: number): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of track.outer) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

/**
 * Small whole-track picture for previews and the results map. Returns the canvas and the world-to-CSS-pixel mapping.
 */
export function miniTrack(track: Track, cssW: number, cssH: number): { canvas: HTMLCanvasElement; g: G | null; scale: number } {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const b = trackBounds(track, 1);
  const scale = Math.min(cssW / b.w, cssH / b.h);
  const rect = { x: b.x - (cssW / scale - b.w) / 2, y: b.y - (cssH / scale - b.h) / 2, w: cssW / scale, h: cssH / scale };
  const canvas = bakeScene(track, rect, scale * dpr);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  return { canvas, g: canvas.getContext('2d'), scale: scale * dpr };
}
