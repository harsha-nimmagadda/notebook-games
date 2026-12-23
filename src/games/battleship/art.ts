/** Battleship art: blueprint chart, dark sea, ship line drawings (cached sprites) and shot markers. */

export interface Board {
  x: number;
  y: number;
  /** Side length in CSS px. */
  s: number;
  n: number;
  cell: number;
}

export const INK = {
  line: '#eaf3ff',
  blue: '#8fb7e3',
  paper: '#0d2a4a',
  sea: '#061a2b',
  sonar: '#7cf5c8',
  hit: '#ff5d3a',
  flame: '#ffc247',
  label: '#a9cdf0',
  bad: '#ff8a80',
};

export const MONO = "'IBM Plex Mono', ui-monospace, monospace";
export const STENCIL = "'Saira Stencil One', 'Arial Black', sans-serif";

export const boardAt = (x: number, y: number, s: number, n: number): Board => ({ x, y, s, n, cell: s / n });
export const cellName = (row: number, col: number): string => `${String.fromCharCode(65 + col)}${row + 1}`;

// ---- Static backgrounds ------------------------------------------------------------------------

function gridLines(g: CanvasRenderingContext2D, b: Board, step: number, color: string, width: number): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (let p = 0; p <= b.s + 0.5; p += step) {
    g.moveTo(b.x, b.y + p);
    g.lineTo(b.x + b.s, b.y + p);
    g.moveTo(b.x + p, b.y);
    g.lineTo(b.x + p, b.y + b.s);
  }
  g.stroke();
}

/** Your own chart: naval blueprint paper with fine grid, fold creases and white technical linework. */
export function paintBlueprint(g: CanvasRenderingContext2D, b: Board): void {
  g.save();
  g.fillStyle = INK.paper;
  g.fillRect(b.x, b.y, b.s, b.s);
  gridLines(g, b, b.cell / 4, 'rgba(91,143,199,0.16)', 0.6);
  gridLines(g, b, b.cell, 'rgba(143,183,227,0.55)', 1);
  // Fold creases: a lit edge beside a shaded one.
  for (const f of [1 / 3, 2 / 3]) {
    const p = Math.round(b.s * f);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(b.x + p, b.y, 3, b.s);
    g.fillRect(b.x, b.y + p, b.s, 3);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(b.x + p + 3, b.y, 2, b.s);
    g.fillRect(b.x, b.y + p + 3, b.s, 2);
  }
  g.strokeStyle = INK.line;
  g.lineWidth = 1.6;
  g.strokeRect(b.x, b.y, b.s, b.s);
  // Registration ticks at the corners.
  g.lineWidth = 1;
  g.beginPath();
  for (const [cx, dx] of [[b.x, -1], [b.x + b.s, 1]] as const) {
    for (const [cy, dy] of [[b.y, -1], [b.y + b.s, 1]] as const) {
      g.moveTo(cx, cy);
      g.lineTo(cx + dx * 4, cy);
      g.moveTo(cx, cy);
      g.lineTo(cx, cy + dy * 4);
    }
  }
  g.stroke();
  g.restore();
}

/** The enemy waters: dark sea with depth blotches, swell marks and sonar range rings. */
export function paintSea(g: CanvasRenderingContext2D, b: Board): void {
  g.save();
  g.beginPath();
  g.rect(b.x, b.y, b.s, b.s);
  g.clip();
  g.fillStyle = INK.sea;
  g.fillRect(b.x, b.y, b.s, b.s);
  // Deterministic pseudo-random depth texture.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 16; i++) {
    const cx = b.x + rnd() * b.s;
    const cy = b.y + rnd() * b.s;
    const r = b.s * (0.1 + rnd() * 0.22);
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, i % 2 ? 'rgba(24,86,112,0.34)' : 'rgba(0,6,16,0.45)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  g.strokeStyle = 'rgba(140,200,220,0.13)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 60; i++) {
    const x = b.x + rnd() * b.s;
    const y = b.y + rnd() * b.s;
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 4, y - 3, x + 8, y);
  }
  g.stroke();
  g.strokeStyle = 'rgba(124,245,200,0.2)';
  for (let i = 1; i <= 4; i++) {
    g.beginPath();
    g.arc(b.x + b.s / 2, b.y + b.s / 2, (b.s / 8) * i * 1.15, 0, Math.PI * 2);
    g.stroke();
  }
  gridLines(g, b, b.cell, 'rgba(93,160,190,0.34)', 1);
  g.restore();
  g.save();
  g.strokeStyle = 'rgba(124,245,200,0.6)';
  g.lineWidth = 1.4;
  g.strokeRect(b.x, b.y, b.s, b.s);
  g.restore();
}

/** A-J across the top, 1-10 down the left. Needs ~14 px of room above and left of the board. */
export function paintLabels(g: CanvasRenderingContext2D, b: Board): void {
  g.save();
  g.fillStyle = INK.label;
  g.font = `500 ${Math.round(Math.max(8, Math.min(13, b.cell * 0.36)))}px ${MONO}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < b.n; i++) {
    g.fillText(String.fromCharCode(65 + i), b.x + (i + 0.5) * b.cell, b.y - 8);
    g.fillText(String(i + 1), b.x - 8, b.y + (i + 0.5) * b.cell);
  }
  g.restore();
}

// ---- Ships --------------------------------------------------------------------------------------

export type ShipStyle = 'blueprint' | 'wreck' | 'ghost' | 'bad';

const STYLE: Record<ShipStyle, { line: string; fill: string }> = {
  blueprint: { line: INK.line, fill: 'rgba(143,183,227,0.24)' },
  wreck: { line: '#ff9a80', fill: 'rgba(140,40,24,0.6)' },
  ghost: { line: INK.sonar, fill: 'rgba(124,245,200,0.16)' },
  bad: { line: INK.bad, fill: 'rgba(255,90,80,0.18)' },
};

/** Draws a ship lying horizontally, bow to the right, in a box `len` x `w`. */
function drawHull(g: CanvasRenderingContext2D, name: string, len: number, w: number, fill: string): void {
  const u = w; // one cell
  const mid = w / 2;
  const poly = (pts: number[]) => {
    g.beginPath();
    g.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
    g.closePath();
  };
  const both = () => {
    g.fill();
    g.stroke();
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };
  const circle = (x: number, y: number, r: number) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    both();
  };
  const rect = (x: number, y: number, rw: number, rh: number) => {
    g.beginPath();
    g.rect(x, y, rw, rh);
    both();
  };
  const turret = (x: number, dir: number) => {
    line(x, mid - u * 0.06, x + dir * u * 0.42, mid - u * 0.06);
    line(x, mid + u * 0.06, x + dir * u * 0.42, mid + u * 0.06);
    circle(x, mid, u * 0.17);
  };
  g.fillStyle = fill;
  const p = u * 0.1;

  if (name === 'Carrier') {
    // Flat flight deck: blunt, angled corners, runway markings and an island to one side.
    poly([p, u * 0.2, len * 0.3, u * 0.08, len - u * 0.45, u * 0.08, len - p, u * 0.3, len - p, u * 0.72, len - u * 0.5, u * 0.9, p, u * 0.82]);
    both();
    g.setLineDash([u * 0.18, u * 0.12]);
    line(u * 0.3, mid, len - u * 0.3, mid);
    g.setLineDash([]);
    line(u * 0.35, u * 0.74, len * 0.62, u * 0.18);
    rect(len * 0.56, u * 0.66, u * 0.85, u * 0.18);
    circle(len * 0.56 + u * 0.3, u * 0.75, u * 0.05);
    rect(len * 0.24, u * 0.2, u * 0.3, u * 0.18);
    rect(len * 0.74, u * 0.6, u * 0.3, u * 0.18);
    line(len - u * 0.7, u * 0.36, len - u * 0.25, u * 0.36);
    line(len - u * 0.7, u * 0.64, len - u * 0.25, u * 0.64);
  } else if (name === 'Battleship') {
    // Broad hull, sharp bow, three big twin turrets and a tall superstructure.
    g.beginPath();
    g.moveTo(u * 0.3, u * 0.18);
    g.lineTo(len * 0.62, u * 0.12);
    g.quadraticCurveTo(len * 0.88, u * 0.18, len - p, mid);
    g.quadraticCurveTo(len * 0.88, u * 0.82, len * 0.62, u * 0.88);
    g.lineTo(u * 0.3, u * 0.82);
    g.quadraticCurveTo(p, mid, u * 0.3, u * 0.18);
    both();
    poly([len * 0.36, u * 0.28, len * 0.5, u * 0.28, len * 0.56, mid, len * 0.5, u * 0.72, len * 0.36, u * 0.72]);
    both();
    circle(len * 0.43, mid, u * 0.1);
    turret(len * 0.66, 1);
    turret(len * 0.8, 1);
    turret(len * 0.22, -1);
  } else if (name === 'Cruiser') {
    // Slim hull, one gun, missile cell grid aft, bridge and radar.
    poly([p, u * 0.26, len * 0.66, u * 0.22, len - p, mid, len * 0.66, u * 0.78, p, u * 0.74]);
    both();
    turret(len * 0.74, 1);
    poly([len * 0.42, u * 0.3, len * 0.6, mid, len * 0.42, u * 0.7]);
    both();
    circle(len * 0.46, mid, u * 0.08);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) rect(u * 0.28 + i * u * 0.2, u * 0.34 + j * u * 0.18, u * 0.14, u * 0.12);
    }
    line(len * 0.36, u * 0.3, len * 0.36, u * 0.7);
  } else if (name === 'Submarine') {
    // Cigar pressure hull, conning tower, dive planes and a screw.
    line(p, u * 0.28, p, u * 0.72);
    line(p, mid, u * 0.3, mid);
    poly([u * 0.38, u * 0.34, u * 0.52, u * 0.12, u * 0.66, u * 0.34]);
    both();
    poly([u * 0.38, u * 0.66, u * 0.52, u * 0.88, u * 0.66, u * 0.66]);
    both();
    g.beginPath();
    g.moveTo(u * 0.25, mid);
    g.bezierCurveTo(u * 0.8, u * 0.14, len * 0.7, u * 0.2, len - u * 0.45, u * 0.26);
    g.bezierCurveTo(len - u * 0.02, u * 0.34, len - u * 0.02, u * 0.66, len - u * 0.45, u * 0.74);
    g.bezierCurveTo(len * 0.7, u * 0.8, u * 0.8, u * 0.86, u * 0.25, mid);
    both();
    g.beginPath();
    g.ellipse(len * 0.56, mid, u * 0.36, u * 0.17, 0, 0, Math.PI * 2);
    both();
    circle(len * 0.6, mid, u * 0.06);
    line(u * 0.6, mid, len * 0.56 - u * 0.36, mid);
    line(len - u * 0.5, mid, len - u * 0.2, mid);
  } else {
    // Destroyer: short dagger hull, one gun, a funnel and depth charge rails.
    poly([p, u * 0.3, len * 0.48, u * 0.2, len - p, mid, len * 0.48, u * 0.8, p, u * 0.7]);
    both();
    turret(len * 0.66, 1);
    g.beginPath();
    g.ellipse(len * 0.38, mid, u * 0.17, u * 0.12, 0, 0, Math.PI * 2);
    both();
    for (let x = u * 0.2; x < u * 0.55; x += u * 0.12) line(x, u * 0.38, x, u * 0.62);
  }
}

const sprites = new Map<string, HTMLCanvasElement>();

/** Horizontal ship sprite, size*px by px CSS pixels (cached per class, size, style and DPR). */
function shipSprite(name: string, size: number, px: number, style: ShipStyle): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${name}|${size}|${px.toFixed(1)}|${style}|${dpr}`;
  let c = sprites.get(key);
  if (c) return c;
  if (sprites.size > 120) sprites.clear();
  c = document.createElement('canvas');
  c.width = Math.ceil(size * px * dpr);
  c.height = Math.ceil(px * dpr);
  const g = c.getContext('2d');
  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.strokeStyle = STYLE[style].line;
    g.lineWidth = Math.max(0.8, Math.min(1.8, px * 0.045));
    g.lineJoin = 'round';
    g.lineCap = 'round';
    drawHull(g, name, size * px, px, STYLE[style].fill);
  }
  sprites.set(key, c);
  return c;
}

export interface ShipShape {
  name: string;
  size: number;
  horizontal: boolean;
}

/**
 * Draws a ship with its top-left cell at (x, y). `broken` (0..1) splits it into two jagged, skewed halves,
 * the look of a sunk ship.
 */
export function drawShip(
  g: CanvasRenderingContext2D,
  ship: ShipShape,
  x: number,
  y: number,
  cell: number,
  style: ShipStyle = 'blueprint',
  broken = 0,
): void {
  const len = ship.size * cell;
  const img = shipSprite(ship.name, ship.size, cell, style);
  g.save();
  g.translate(x, y);
  if (!ship.horizontal) {
    g.translate(cell, 0);
    g.rotate(Math.PI / 2);
  }
  if (broken <= 0) {
    g.drawImage(img, 0, 0, len, cell);
  } else {
    const cut = len * 0.47;
    const z = cell * 0.13;
    for (const side of [-1, 1]) {
      g.save();
      g.translate(cut + side * cell * 0.07 * broken, cell / 2 + side * cell * 0.05 * broken);
      g.rotate(side * 0.07 * broken);
      g.translate(-cut, -cell / 2);
      const edge = side < 0 ? 0 : len;
      g.beginPath();
      g.moveTo(edge, 0);
      g.lineTo(cut + z, 0);
      g.lineTo(cut - z, cell * 0.33);
      g.lineTo(cut + z, cell * 0.66);
      g.lineTo(cut - z, cell);
      g.lineTo(edge, cell);
      g.closePath();
      g.clip();
      g.drawImage(img, 0, 0, len, cell);
      g.restore();
    }
  }
  g.restore();
}

// ---- Shot markers -------------------------------------------------------------------------------

/** Hit: a burning cross with a flame above it. */
export function drawHit(g: CanvasRenderingContext2D, cx: number, cy: number, cell: number): void {
  const r = cell * 0.3;
  g.save();
  g.lineCap = 'round';
  g.fillStyle = 'rgba(255,93,58,0.3)';
  g.beginPath();
  g.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
  g.fill();
  for (const [color, width] of [['#3a0d05', 0.22], [INK.hit, 0.15], [INK.flame, 0.05]] as const) {
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, cell * width);
    g.beginPath();
    g.moveTo(cx - r, cy - r);
    g.lineTo(cx + r, cy + r);
    g.moveTo(cx + r, cy - r);
    g.lineTo(cx - r, cy + r);
    g.stroke();
  }
  g.fillStyle = INK.flame;
  g.beginPath();
  g.moveTo(cx, cy - cell * 0.48);
  g.quadraticCurveTo(cx + cell * 0.17, cy - cell * 0.22, cx, cy - cell * 0.14);
  g.quadraticCurveTo(cx - cell * 0.17, cy - cell * 0.22, cx, cy - cell * 0.48);
  g.fill();
  g.restore();
}

/** Miss: hollow ripple rings. */
export function drawMiss(g: CanvasRenderingContext2D, cx: number, cy: number, cell: number): void {
  g.save();
  g.strokeStyle = INK.line;
  g.lineWidth = Math.max(1, cell * 0.06);
  g.beginPath();
  g.arc(cx, cy, cell * 0.17, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 0.45;
  g.lineWidth = Math.max(0.8, cell * 0.035);
  g.beginPath();
  g.arc(cx, cy, cell * 0.34, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
