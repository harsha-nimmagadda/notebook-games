/**
 * Notebook Classics kit, stamp edition: newsprint puzzle pages, crisp printed grids,
 * cached rubber-stamp letter sprites with uneven ink texture, and SOS highlighter stripes.
 * Everything is deterministic (seeded) so redraws never shimmer.
 */
import { highlighterSwipe } from './marker';
import { rng, type Rect } from './paper';

export const STAMP_FONT =
  '"Special Elite", "American Typewriter", "Rockwell", "Courier New", "Liberation Mono", ui-monospace, monospace';

/** Warm desk surface behind a puzzle-magazine page. */
export function deskBackground(g: CanvasRenderingContext2D, w: number, h: number, seed = 77): void {
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#d7c6a5');
  bg.addColorStop(1, '#c5b08a');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  const rnd = rng(seed);
  g.save();
  g.lineWidth = 1;
  for (let i = 0; i < 34; i++) {
    g.strokeStyle = rnd() < 0.5 ? 'rgba(105, 80, 42, .065)' : 'rgba(255, 255, 255, .075)';
    const y = rnd() * h;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(w * 0.3, y + rnd() * 8 - 4, w * 0.7, y + rnd() * 8 - 4, w, y + rnd() * 6 - 3);
    g.stroke();
  }
  g.restore();
}

/** Off-white newsprint sheet with desk shadow, warm tint and deterministic paper grain. */
export function newsprintPage(g: CanvasRenderingContext2D, r: Rect, seed = 11): void {
  g.save();
  g.shadowColor = 'rgba(42, 32, 16, 0.32)';
  g.shadowBlur = 18;
  g.shadowOffsetX = 1;
  g.shadowOffsetY = 6;
  g.fillStyle = '#f6f1e3';
  g.fillRect(r.x, r.y, r.w, r.h);
  g.restore();

  g.save();
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();

  const grad = g.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, 'rgba(255, 253, 246, 0.45)');
  grad.addColorStop(1, 'rgba(210, 196, 166, 0.22)');
  g.fillStyle = grad;
  g.fillRect(r.x, r.y, r.w, r.h);

  // Subtle newsprint grain and fibers
  const rnd = rng(seed * 97 + 3);
  const specks = Math.min(1100, Math.round((r.w * r.h) / 520));
  for (let i = 0; i < specks; i++) {
    g.fillStyle = rnd() < 0.62 ? 'rgba(90, 76, 52, 0.055)' : 'rgba(255, 255, 255, 0.32)';
    const sz = 0.8 + rnd() * 1.1;
    g.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, sz, sz);
  }
  const fibers = Math.min(36, Math.round((r.w + r.h) / 36));
  g.lineWidth = 0.7;
  for (let i = 0; i < fibers; i++) {
    const fx = r.x + rnd() * r.w;
    const fy = r.y + rnd() * r.h;
    const ang = rnd() * Math.PI * 2;
    const len = 3 + rnd() * 5;
    g.strokeStyle = 'rgba(110, 92, 62, 0.075)';
    g.beginPath();
    g.moveTo(fx, fy);
    g.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
    g.stroke();
  }
  g.restore();

  g.save();
  g.strokeStyle = 'rgba(92, 78, 52, 0.32)';
  g.lineWidth = 1;
  g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  g.restore();
}

/** Crisp printed black puzzle grid with a thicker outer frame. */
export function puzzleGrid(
  g: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  cols: number,
  rows: number,
  cell: number,
  opts: { lineColor?: string; frameColor?: string; lineWidth?: number; frameWidth?: number } = {},
): void {
  const bw = cols * cell;
  const bh = rows * cell;
  const lineW = opts.lineWidth ?? 1;
  const frameW = opts.frameWidth ?? Math.max(2.2, Math.min(3.5, cell * 0.065));

  g.save();
  // Slightly brighter paper well inside the printed puzzle grid
  g.fillStyle = '#fffdf7';
  g.fillRect(ox, oy, bw, bh);

  g.strokeStyle = opts.lineColor ?? 'rgba(34, 34, 38, 0.72)';
  g.lineWidth = lineW;
  g.beginPath();
  for (let r = 1; r < rows; r++) {
    const y = Math.round(oy + r * cell) + 0.5;
    g.moveTo(ox, y);
    g.lineTo(ox + bw, y);
  }
  for (let c = 1; c < cols; c++) {
    const x = Math.round(ox + c * cell) + 0.5;
    g.moveTo(x, oy);
    g.lineTo(x, oy + bh);
  }
  g.stroke();

  g.strokeStyle = opts.frameColor ?? '#222226';
  g.lineWidth = frameW;
  g.strokeRect(ox, oy, bw, bh);
  g.restore();
}

export const STAMP_SHAPES = ['circle', 'square', 'diamond', 'hexagon', 'double-ring', 'scalloped'] as const;
export type StampShape = (typeof STAMP_SHAPES)[number];

/** Deterministic stamp border shape for each seat (up to 6 distinguishable seats without colour alone). */
export const stampShape = (seat: number): StampShape => STAMP_SHAPES[((seat % STAMP_SHAPES.length) + STAMP_SHAPES.length) % STAMP_SHAPES.length]!;

/** Draws one of the six rubber-stamp border shapes centred at (cx, cy). */
export function drawStampBorder(
  g: CanvasRenderingContext2D,
  shape: StampShape,
  cx: number,
  cy: number,
  r: number,
  color: string,
  lw = Math.max(1.2, r * 0.1),
  alpha = 0.72,
): void {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.globalAlpha = alpha;

  switch (shape) {
    case 'circle': {
      g.beginPath();
      g.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      g.stroke();
      break;
    }
    case 'square': {
      const s = r * 0.85;
      const rad = Math.max(1.5, r * 0.15);
      g.beginPath();
      g.roundRect(cx - s, cy - s, s * 2, s * 2, rad);
      g.stroke();
      break;
    }
    case 'diamond': {
      const s = r * 0.98;
      g.beginPath();
      g.moveTo(cx, cy - s);
      g.lineTo(cx + s, cy);
      g.lineTo(cx, cy + s);
      g.lineTo(cx - s, cy);
      g.closePath();
      g.stroke();
      break;
    }
    case 'hexagon': {
      const hr = r * 0.97;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = cx + Math.cos(a) * hr;
        const py = cy + Math.sin(a) * hr;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
      break;
    }
    case 'double-ring': {
      g.beginPath();
      g.arc(cx, cy, r * 0.99, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = Math.max(1, lw * 0.72);
      g.beginPath();
      g.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      g.stroke();
      break;
    }
    case 'scalloped': {
      const lobes = 10;
      const steps = lobes * 6;
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wave = Math.abs(Math.sin((a * lobes) / 2));
        const rr = r * (0.84 + 0.16 * wave);
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
      break;
    }
  }
  g.restore();
}

export interface StampSpriteOpts {
  letter: string;
  color: string;
  cellPx: number;
  variant: number;
  shape?: StampShape;
  dpr?: number;
  /** Optional hook to draw a stamp border shape inside the sprite before ink mottling. */
  drawBorder?: (g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) => void;
}

/**
 * Offscreen sprite cache for rubber-stamped letters so per-frame rendering is a single drawImage
 * with zero per-frame noise work.
 */
export class StampSpriteCache {
  private sprites = new Map<string, HTMLCanvasElement>();
  private lastBucket = '';

  clear(): void {
    this.sprites.clear();
  }

  get(opts: StampSpriteOpts): HTMLCanvasElement {
    const dpr = Math.min(2, Math.max(1, opts.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));
    const px = Math.max(16, Math.round(opts.cellPx));
    const bucket = `${px}|${dpr}`;
    if (bucket !== this.lastBucket) {
      this.sprites.clear();
      this.lastBucket = bucket;
    }
    const key = `${opts.letter}|${opts.color}|${opts.shape ?? 'none'}|${opts.variant}`;
    const hit = this.sprites.get(key);
    if (hit) return hit;

    const sprite = renderStampSprite({ ...opts, cellPx: px, dpr });
    this.sprites.set(key, sprite);
    return sprite;
  }
}

function renderStampSprite(
  opts: Omit<StampSpriteOpts, 'cellPx' | 'dpr'> & { cellPx: number; dpr: number },
): HTMLCanvasElement {
  const side = Math.ceil(opts.cellPx * 1.12);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(side * opts.dpr));
  cv.height = Math.max(1, Math.round(side * opts.dpr));
  const g = cv.getContext('2d');
  if (!g) return cv;

  g.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
  const cx = side / 2;
  const cy = side / 2;
  const hasShape = !!opts.shape || !!opts.drawBorder;
  const fontSize = Math.max(10, Math.round(opts.cellPx * (hasShape ? 0.48 : 0.56)));
  const rnd = rng(opts.variant * 4099 + opts.letter.charCodeAt(0) * 131);

  // Subtle ink bleed / double-edge impression
  g.save();
  g.fillStyle = opts.color;
  g.font = `900 ${fontSize}px ${STAMP_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.globalAlpha = 0.24;
  g.fillText(opts.letter, cx + 0.65, cy + fontSize * 0.04 + 0.55);

  // Main bold slab/typewriter stamp
  g.globalAlpha = 0.94;
  g.fillText(opts.letter, cx, cy + fontSize * 0.04);
  g.restore();

  if (opts.shape) {
    drawStampBorder(g, opts.shape, cx, cy, opts.cellPx * 0.42, opts.color, Math.max(1.15, opts.cellPx * 0.042), 0.72);
  }
  if (opts.drawBorder) {
    opts.drawBorder(g, cx, cy, opts.cellPx * 0.41, opts.color);
  }

  // Deterministic uneven rubber-stamp ink texture (baked once into the sprite)
  g.save();
  g.globalCompositeOperation = 'destination-out';
  const r = opts.cellPx * 0.44;
  const holes = Math.max(24, Math.round(opts.cellPx * 1.4));
  for (let i = 0; i < holes; i++) {
    const px = cx + (rnd() - 0.5) * 2 * r;
    const py = cy + (rnd() - 0.5) * 2 * r;
    const w = 0.7 + rnd() * Math.max(1.1, opts.cellPx * 0.042);
    const h = 0.7 + rnd() * Math.max(1.1, opts.cellPx * 0.042);
    g.globalAlpha = 0.16 + rnd() * 0.36;
    g.fillRect(px, py, w, h);
  }
  // Slightly lighter dry-ink blotch
  for (let i = 0; i < 3; i++) {
    const bx = cx + (rnd() - 0.5) * r * 1.1;
    const by = cy + (rnd() - 0.5) * r * 1.1;
    const br = opts.cellPx * (0.09 + rnd() * 0.08);
    g.globalAlpha = 0.18;
    g.beginPath();
    g.arc(bx, by, br, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  return cv;
}

export interface DrawStampOpts {
  letter: string;
  color: string;
  cx: number;
  cy: number;
  cell: number;
  seed: number;
  shape?: StampShape;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  alpha?: number;
  drawBorder?: (g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) => void;
}

/** Draws a cached rubber-stamped letter with deterministic per-cell rotation and offset. */
export function drawCachedStamp(g: CanvasRenderingContext2D, cache: StampSpriteCache, o: DrawStampOpts): void {
  const variant = ((o.seed % 10) + 10) % 10;
  const sprite = cache.get({
    letter: o.letter,
    color: o.color,
    cellPx: o.cell,
    variant,
    shape: o.shape,
    drawBorder: o.drawBorder,
  });
  const rnd = rng(o.seed * 733 + 19);
  const rot = (rnd() - 0.5) * 0.15;
  const offX = (rnd() - 0.5) * Math.min(2.2, o.cell * 0.05);
  const offY = (rnd() - 0.5) * Math.min(2.2, o.cell * 0.05);
  const drawSide = o.cell * 1.12;
  const sx = o.scaleX ?? o.scale ?? 1;
  const sy = o.scaleY ?? o.scale ?? 1;

  g.save();
  if (o.alpha !== undefined) g.globalAlpha = o.alpha;
  g.translate(o.cx + offX, o.cy + offY);
  g.rotate(rot);
  if (sx !== 1 || sy !== 1) g.scale(sx, sy);
  g.drawImage(sprite, -drawSide / 2, -drawSide / 2, drawSide, drawSide);
  g.restore();
}

export interface SosStripeOpts {
  hiliteColor: string;
  inkColor: string;
  width: number;
  lineWidth?: number;
  progress?: number;
  seed?: number;
  alpha?: number;
}

/**
 * Translucent highlighter stripe + thin scorer's ink line for a completed SOS.
 * Drawn underneath the stamped letters so overlapping stripes stay readable and letters stay legible.
 */
export function sosStripe(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: SosStripeOpts,
): void {
  const p = o.progress ?? 1;
  if (p <= 0) return;

  // Translucent highlighter band (moderate alpha so multiple crossings stay bright & readable)
  highlighterSwipe(g, x1, y1, x2, y2, {
    color: o.hiliteColor,
    width: o.width,
    progress: p,
    alpha: o.alpha ?? 0.22,
    seed: o.seed,
  });

  // Thin crisp scorer's ink line along the SOS
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const over = o.width * 0.3;
  const sx = x1 - ux * over;
  const sy = y1 - uy * over;
  const ex = sx + (x2 + ux * over - sx) * Math.min(1, p);
  const ey = sy + (y2 + uy * over - sy) * Math.min(1, p);

  g.save();
  g.strokeStyle = o.inkColor;
  g.globalAlpha = 0.72;
  g.lineWidth = o.lineWidth ?? Math.max(1.4, o.width * 0.1);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(sx, sy);
  g.lineTo(ex, ey);
  g.stroke();
  g.restore();
}

/** Paper-coloured patch behind a letter that sits on scored stripes, so crossing lines never strike through it. */
export function letterPatch(g: CanvasRenderingContext2D, cx: number, cy: number, cell: number): void {
  g.save();
  g.fillStyle = 'rgba(255, 253, 246, 0.86)';
  g.beginPath();
  g.arc(cx, cy, cell * 0.29, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Cell indices covered by scored lines (a line spans three cells). */
export function stripedCells(size: number, lines: readonly { r1: number; c1: number; r3: number; c3: number }[]): Set<number> {
  const out = new Set<number>();
  for (const l of lines) {
    out.add(l.r1 * size + l.c1);
    out.add(((l.r1 + l.r3) / 2) * size + (l.c1 + l.c3) / 2);
    out.add(l.r3 * size + l.c3);
  }
  return out;
}
