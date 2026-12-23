/**
 * Chalk-on-slate drawing kit for Hangman.
 * Self-contained procedural chalkboard, wooden frame & tray, deterministic chalk strokes,
 * offscreen chalk letter & finished-stroke caches, and child-friendly stick-figure helpers.
 */

export const CHALK_DISPLAY_FONT = '"Fredericka the Great", Georgia, serif';
export const CHALK_HAND_FONT = '"Gochi Hand", "Segoe Print", cursive';

export const CHALK_WHITE = '#f4f1e8';
export const CHALK_YELLOW = '#ffd166';
export const CHALK_PINK = '#ff8fab';

/** High-contrast pastel chalk colours on green slate (#243e33), one per seat. */
export const CHALK_PALETTE = [
  { name: 'White', color: '#f4f1e8' },
  { name: 'Yellow', color: '#ffd166' },
  { name: 'Pink', color: '#ff8fab' },
  { name: 'Sky', color: '#8ecae6' },
  { name: 'Mint', color: '#95d5b2' },
  { name: 'Peach', color: '#ffb774' },
] as const;

export const chalkColor = (seat: number): string =>
  CHALK_PALETTE[((seat % CHALK_PALETTE.length) + CHALK_PALETTE.length) % CHALK_PALETTE.length]!.color;

/** Tiny deterministic hash -> [0, 1). */
export function chalkHash(...nums: number[]): number {
  let h = 2166136261;
  for (const v of nums) {
    h ^= Math.round(v * 100);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Deterministic PRNG returning values in [0, 1). */
export function chalkRng(seed: number): () => number {
  let s = (seed | 0) ^ 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ChalkFrameMetrics {
  frame: number;
  trayH: number;
  slateX: number;
  slateY: number;
  slateW: number;
  slateH: number;
}

/** Computes inner slate bounds inside the wooden chalkboard frame and bottom tray. */
export function getBoardMetrics(w: number, h: number): ChalkFrameMetrics {
  const minDim = Math.min(w, h);
  const frame = Math.max(8, Math.min(14, Math.round(minDim * 0.036)));
  const trayH = Math.max(12, Math.min(18, Math.round(minDim * 0.045)));
  const slateX = frame;
  const slateY = frame;
  const slateW = Math.max(40, w - frame * 2);
  const slateH = Math.max(40, h - frame - trayH);
  return { frame, trayH, slateX, slateY, slateW, slateH };
}

/**
 * Draws the static classroom chalkboard layer: green slate with mottled texture,
 * faint ghosts of erased writing, wooden frame, and chalk tray with sticks & eraser.
 */
export function drawChalkboardStatic(g: CanvasRenderingContext2D, w: number, h: number, seed = 42): ChalkFrameMetrics {
  const m = getBoardMetrics(w, h);
  const rnd = chalkRng(seed * 131 + Math.round(w) * 7 + Math.round(h) * 13);

  // 1. Green slate background
  g.save();
  g.beginPath();
  g.rect(m.slateX, m.slateY, m.slateW, m.slateH);
  g.clip();

  const base = g.createRadialGradient(
    m.slateX + m.slateW * 0.48,
    m.slateY + m.slateH * 0.25,
    Math.min(m.slateW, m.slateH) * 0.08,
    m.slateX + m.slateW * 0.5,
    m.slateY + m.slateH * 0.5,
    Math.max(m.slateW, m.slateH) * 0.85,
  );
  base.addColorStop(0, '#325345');
  base.addColorStop(0.55, '#29463a');
  base.addColorStop(1, '#1e362c');
  g.fillStyle = base;
  g.fillRect(m.slateX, m.slateY, m.slateW, m.slateH);

  // Mottled slate clouds / chalk-dust smears
  const blotches = 18;
  for (let i = 0; i < blotches; i++) {
    const bx = m.slateX + rnd() * m.slateW;
    const by = m.slateY + rnd() * m.slateH;
    const rx = 28 + rnd() * Math.max(40, m.slateW * 0.18);
    const ry = 16 + rnd() * Math.max(24, m.slateH * 0.12);
    const light = rnd() < 0.55;
    g.save();
    g.translate(bx, by);
    g.rotate((rnd() - 0.5) * 0.7);
    g.scale(1, ry / rx);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, light ? 'rgba(235, 240, 228, 0.055)' : 'rgba(12, 24, 18, 0.09)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Faint ghosts of erased writing & horizontal eraser swipes
  g.save();
  for (let i = 0; i < 6; i++) {
    const wy = m.slateY + m.slateH * (0.14 + rnd() * 0.72);
    const wx = m.slateX + m.slateW * (0.08 + rnd() * 0.45);
    const ww = m.slateW * (0.18 + rnd() * 0.25);
    g.strokeStyle = 'rgba(244, 241, 232, 0.038)';
    g.lineWidth = 10 + rnd() * 14;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(wx, wy);
    g.quadraticCurveTo(wx + ww * 0.5, wy + (rnd() - 0.5) * 14, wx + ww, wy + (rnd() - 0.5) * 10);
    g.stroke();
  }

  const ghostNotes = ['A + B', '2 × 4 = 8', 'ABC', '★'];
  g.fillStyle = 'rgba(244, 241, 232, 0.045)';
  g.font = `400 ${Math.max(13, Math.round(Math.min(m.slateW, m.slateH) * 0.06))}px ${CHALK_HAND_FONT}`;
  g.textBaseline = 'middle';
  for (let i = 0; i < ghostNotes.length; i++) {
    const gx = m.slateX + m.slateW * (0.14 + ((i * 0.23) % 0.72));
    const gy = m.slateY + m.slateH * (0.18 + ((i * 0.29) % 0.68));
    g.save();
    g.translate(gx, gy);
    g.rotate((rnd() - 0.5) * 0.14);
    g.fillText(ghostNotes[i]!, 0, 0);
    g.restore();
  }
  g.restore();

  // Fine slate grain speckles
  const specks = Math.min(900, Math.round((m.slateW * m.slateH) / 450));
  for (let i = 0; i < specks; i++) {
    g.fillStyle = rnd() < 0.55 ? 'rgba(244, 241, 232, 0.045)' : 'rgba(10, 20, 15, 0.08)';
    const sz = 0.7 + rnd() * 1.1;
    g.fillRect(m.slateX + rnd() * m.slateW, m.slateY + rnd() * m.slateH, sz, sz);
  }

  // Soft chalk dust settling near the bottom ledge
  const ledgeDust = g.createLinearGradient(0, m.slateY + m.slateH - 18, 0, m.slateY + m.slateH);
  ledgeDust.addColorStop(0, 'rgba(244, 241, 232, 0)');
  ledgeDust.addColorStop(1, 'rgba(244, 241, 232, 0.09)');
  g.fillStyle = ledgeDust;
  g.fillRect(m.slateX, m.slateY + m.slateH - 18, m.slateW, 18);

  // Inner frame drop shadow on slate
  g.strokeStyle = 'rgba(0, 0, 0, 0.36)';
  g.lineWidth = 4;
  g.strokeRect(m.slateX + 1, m.slateY + 1, m.slateW - 2, m.slateH - 2);
  g.restore();

  // 2. Wooden frame
  const f = m.frame;
  const bottomY = m.slateY + m.slateH;
  const trayH = m.trayH;

  // Base wood fill for top, left, right, bottom
  g.save();
  g.fillStyle = '#7a4b2a';
  // Top rail
  g.fillRect(0, 0, w, f);
  // Left rail
  g.fillRect(0, 0, f, h);
  // Right rail
  g.fillRect(w - f, 0, f, h);
  // Bottom tray rail
  g.fillRect(0, bottomY, w, trayH);

  // Subtle wood grain lines
  g.strokeStyle = 'rgba(54, 28, 12, 0.3)';
  g.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const off = (i + 0.5) * (f / 4);
    // Top & bottom horizontal grain
    g.beginPath();
    g.moveTo(0, off);
    g.lineTo(w, off);
    g.moveTo(0, bottomY + off);
    g.lineTo(w, bottomY + off);
    // Left & right vertical grain
    g.moveTo(off, 0);
    g.lineTo(off, h);
    g.moveTo(w - f + off, 0);
    g.lineTo(w - f + off, h);
    g.stroke();
  }

  // Frame highlights and bevels
  g.fillStyle = 'rgba(255, 224, 185, 0.16)';
  g.fillRect(0, 0, w, 2);
  g.fillRect(0, 0, 2, h);
  g.fillStyle = 'rgba(38, 18, 8, 0.35)';
  g.fillRect(0, h - 2, w, 2);
  g.fillRect(w - 2, 0, 2, h);

  // Inner lip between wood and slate
  g.strokeStyle = '#472812';
  g.lineWidth = 1.5;
  g.strokeRect(m.slateX - 0.5, m.slateY - 0.5, m.slateW + 1, m.slateH + 1);

  // Mitered corner seams
  g.strokeStyle = 'rgba(48, 24, 10, 0.45)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(f, f);
  g.moveTo(w, 0);
  g.lineTo(w - f, f);
  g.moveTo(0, h);
  g.lineTo(f, bottomY);
  g.moveTo(w, h);
  g.lineTo(w - f, bottomY);
  g.stroke();

  // 3. Chalk tray shelf highlight & props (chalk sticks + felt eraser)
  const shelfY = bottomY + Math.max(2, Math.round(trayH * 0.22));
  g.fillStyle = '#8e5934';
  g.fillRect(f, bottomY, m.slateW, Math.max(3, Math.round(trayH * 0.28)));
  g.fillStyle = '#5c351b';
  g.fillRect(f, bottomY + trayH - 3, m.slateW, 3);

  // Chalk sticks on left side of tray
  const sticks = [
    { x: f + 14, len: 24, color: CHALK_WHITE, angle: -0.02 },
    { x: f + 44, len: 20, color: CHALK_YELLOW, angle: 0.03 },
    { x: f + 70, len: 18, color: CHALK_PINK, angle: -0.01 },
  ];
  const stickH = Math.max(4, Math.min(6.5, trayH * 0.42));
  for (const st of sticks) {
    if (st.x + st.len > w - f - 72) break;
    g.save();
    g.translate(st.x, shelfY + 1);
    g.rotate(st.angle);
    g.fillStyle = 'rgba(20, 10, 4, 0.35)';
    g.fillRect(1, 2, st.len, stickH);
    g.fillStyle = st.color;
    g.beginPath();
    g.roundRect(0, 0, st.len, stickH, 2);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.35)';
    g.fillRect(1, 0.6, st.len - 2, 1.3);
    g.restore();
  }

  // Chalkboard eraser on right side of tray
  const erW = Math.min(54, Math.max(38, m.slateW * 0.14));
  const erH = Math.max(8, Math.min(12, trayH * 0.72));
  const erX = w - f - erW - 14;
  const erY = bottomY + Math.max(1, (trayH - erH) * 0.45);
  if (erX > f + 20) {
    g.fillStyle = 'rgba(20, 10, 4, 0.4)';
    g.fillRect(erX + 1, erY + 2, erW, erH);
    // Felt bottom
    g.fillStyle = '#332f2c';
    g.beginPath();
    g.roundRect(erX, erY + erH * 0.45, erW, erH * 0.55, 2);
    g.fill();
    // Wooden handle top
    g.fillStyle = '#c49a6c';
    g.beginPath();
    g.roundRect(erX, erY, erW, erH * 0.56, 2);
    g.fill();
    // Dust streak on felt
    g.fillStyle = 'rgba(244, 241, 232, 0.45)';
    g.fillRect(erX + 3, erY + erH * 0.62, erW - 6, 1.5);
  }

  g.restore();
  return m;
}

export interface ChalkStrokeOpts {
  color?: string;
  width?: number;
  wobble?: number;
  seed?: number;
  progress?: number;
  alpha?: number;
}

/**
 * Draws a grainy, crumbly chalk line on slate. Deterministic so redraws never shimmer.
 * Returns the current tip point (useful for spawning chalk dust while animating).
 */
export function chalkLine(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: ChalkStrokeOpts = {},
): { x: number; y: number } {
  const prog = Math.max(0, Math.min(1, o.progress ?? 1));
  if (prog <= 0) return { x: x1, y: y1 };
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return { x: x2, y: y2 };

  const seed = o.seed ?? 0;
  const color = o.color ?? CHALK_WHITE;
  const width = o.width ?? 3;
  const baseAlpha = o.alpha ?? 0.92;
  const wob = o.wobble ?? Math.min(1.8, 0.45 + len * 0.009);
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const bow = (chalkHash(x1, y1, x2, y2, seed) - 0.5) * 2 * wob;

  const steps = Math.max(4, Math.ceil(len / 3));
  const maxStep = Math.max(1, Math.round(steps * prog));

  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  let tipX = x1;
  let tipY = y1;

  // Core chalk path (slightly broken opacity)
  for (let pass = 0; pass < 2; pass++) {
    const passOffset = pass === 0 ? 0 : width * 0.18;
    g.beginPath();
    for (let i = 0; i <= maxStep; i++) {
      const t = i / steps;
      const curve = Math.sin(t * Math.PI) * bow;
      const jit = i === 0 || i === steps ? 0 : (chalkHash(x1, y2, i, seed, pass) - 0.5) * wob * 0.7;
      const px = x1 + (x2 - x1) * t + nx * (curve + jit + passOffset);
      const py = y1 + (y2 - y1) * t + ny * (curve + jit + passOffset);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
      if (pass === 0 && i === maxStep) {
        tipX = px;
        tipY = py;
      }
    }
    g.globalAlpha = baseAlpha * (pass === 0 ? 0.58 : 0.34);
    g.lineWidth = Math.max(1, width * (pass === 0 ? 0.85 : 0.6));
    g.stroke();
  }

  // Deterministic grainy chalk dabs & broken edge speckles along the stroke
  const dabStep = Math.max(1, Math.floor(steps / Math.max(6, Math.ceil(len / 2.6))));
  for (let i = 0; i <= maxStep; i += dabStep) {
    const t = i / steps;
    const curve = Math.sin(t * Math.PI) * bow;
    const h1 = chalkHash(i, seed, 11);
    const h2 = chalkHash(i, seed, 23);
    const h3 = chalkHash(i, seed, 37);

    // Occasional tiny dry-chalk skip
    if (h1 < 0.16) continue;

    const cx = x1 + (x2 - x1) * t + nx * (curve + (h2 - 0.5) * width * 0.65);
    const cy = y1 + (y2 - y1) * t + ny * (curve + (h2 - 0.5) * width * 0.65);
    const r = Math.max(0.7, width * (0.24 + h3 * 0.3));
    g.globalAlpha = baseAlpha * (0.28 + h1 * 0.55);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();

    // Fine edge dust crumb
    if (h3 > 0.62) {
      const dx = (chalkHash(i, seed, 53) - 0.5) * width * 1.45;
      const dy = (chalkHash(i, seed, 71) - 0.5) * width * 1.45;
      g.globalAlpha = baseAlpha * 0.24;
      g.fillRect(cx + dx, cy + dy, Math.max(0.9, width * 0.22), Math.max(0.9, width * 0.22));
    }
  }

  g.restore();
  return { x: tipX, y: tipY };
}

/**
 * Draws a grainy chalk circle with slight organic wobble and overlap.
 * Returns the current tip point for particle emission during progress < 1.
 */
export function chalkCircle(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  o: ChalkStrokeOpts = {},
): { x: number; y: number } {
  const prog = Math.max(0, Math.min(1, o.progress ?? 1));
  if (prog <= 0 || r <= 0.5) return { x: cx + r, y: cy };

  const seed = o.seed ?? 0;
  const color = o.color ?? CHALK_WHITE;
  const width = o.width ?? 2.8;
  const baseAlpha = o.alpha ?? 0.92;
  const start = chalkHash(cx, cy, seed) * Math.PI * 2 - Math.PI / 2;
  const totalSweep = Math.PI * 2 * (1.03 + chalkHash(cy, cx, seed) * 0.05);
  const steps = Math.max(20, Math.ceil(r * 2.1));
  const maxStep = Math.max(1, Math.round(steps * prog));
  const wob = o.wobble ?? Math.max(0.55, r * 0.055);

  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  let tipX = cx + Math.cos(start) * r;
  let tipY = cy + Math.sin(start) * r;

  for (let pass = 0; pass < 2; pass++) {
    g.beginPath();
    for (let i = 0; i <= maxStep; i++) {
      const a = start + (i / steps) * totalSweep;
      const dr = (chalkHash(i, seed, pass, 9) - 0.5) * 2 * wob + (pass === 1 ? width * 0.14 : 0);
      const px = cx + Math.cos(a) * (r + dr);
      const py = cy + Math.sin(a) * (r + dr);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
      if (pass === 0 && i === maxStep) {
        tipX = px;
        tipY = py;
      }
    }
    g.globalAlpha = baseAlpha * (pass === 0 ? 0.58 : 0.32);
    g.lineWidth = Math.max(1, width * (pass === 0 ? 0.85 : 0.58));
    g.stroke();
  }

  for (let i = 0; i <= maxStep; i++) {
    const h1 = chalkHash(i, seed, 41);
    if (h1 < 0.2) continue;
    const a = start + (i / steps) * totalSweep;
    const h2 = chalkHash(i, seed, 61);
    const dr = (h2 - 0.5) * width * 0.7;
    const px = cx + Math.cos(a) * (r + dr);
    const py = cy + Math.sin(a) * (r + dr);
    g.globalAlpha = baseAlpha * (0.28 + h1 * 0.52);
    g.beginPath();
    g.arc(px, py, Math.max(0.7, width * (0.22 + h2 * 0.28)), 0, Math.PI * 2);
    g.fill();
  }

  g.restore();
  return { x: tipX, y: tipY };
}

/** Draws a grainy chalk X mark centered at (cx, cy). */
export function chalkCross(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  o: ChalkStrokeOpts = {},
): void {
  const seed = o.seed ?? 0;
  chalkLine(g, cx - r, cy - r, cx + r, cy + r, { ...o, seed });
  chalkLine(g, cx + r, cy - r, cx - r, cy + r, { ...o, seed: seed + 17 });
}

/** Draws a small grainy chalk dot. */
export function chalkDot(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color = CHALK_WHITE, seed = 0): void {
  const rnd = chalkRng(seed * 97 + 13);
  g.save();
  g.fillStyle = color;
  g.globalAlpha = 0.86;
  g.beginPath();
  g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 4; i++) {
    g.globalAlpha = 0.35 + rnd() * 0.35;
    g.beginPath();
    g.arc(cx + (rnd() - 0.5) * r * 0.9, cy + (rnd() - 0.5) * r * 0.9, Math.max(0.6, r * 0.45), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** Sweeping curved chalk underline flourish for solving a word. */
export function chalkFlourish(
  g: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  prog: number,
  color = CHALK_YELLOW,
  seed = 707,
): void {
  if (prog <= 0) return;
  const span = x2 - x1;
  if (span < 10) return;
  const p1 = Math.min(1, prog * 1.35);
  const midX = x1 + span * 0.52;
  // Main arc under the word
  chalkLine(g, x1, y, midX, y + 3, { color, width: 3.4, wobble: 1.4, seed, progress: p1 });
  if (p1 > 0.4) {
    const p2 = Math.min(1, (prog - 0.28) / 0.72);
    chalkLine(g, midX, y + 3, x2, y - 2, { color, width: 3.4, wobble: 1.4, seed: seed + 1, progress: p2 });
  }
  // Secondary swoop back
  if (prog > 0.55) {
    const p3 = Math.min(1, (prog - 0.55) / 0.45);
    chalkLine(g, x1 + span * 0.18, y + 7, x2 - span * 0.12, y + 5, {
      color,
      width: 2.2,
      wobble: 1,
      seed: seed + 2,
      progress: p3,
      alpha: 0.72,
    });
  }
}

/** Draws a crisp 5-point chalk star centered at (cx, cy). */
export function chalkStar(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color = CHALK_YELLOW,
  seed = 1,
  scale = 1,
  alpha = 0.92,
): void {
  if (scale <= 0.02 || alpha <= 0.02) return;
  const pts: { x: number; y: number }[] = [];
  const rot = (chalkHash(seed, 3) - 0.5) * 0.5;
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const rad = (i % 2 === 0 ? r : r * 0.42) * scale;
    pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
  }
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1.4, r * 0.18 * scale);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (i === 0) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  }
  g.closePath();
  g.globalAlpha = alpha * 0.25;
  g.fill();
  g.globalAlpha = alpha;
  g.stroke();
  g.restore();
}

/** Draws the wooden chalkboard eraser used for the end-of-round wipe. */
export function drawChalkEraser(g: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, angle = -0.15): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  // Shadow on board
  g.fillStyle = 'rgba(0, 0, 0, 0.32)';
  g.beginPath();
  g.roundRect(-w / 2 + 3, -h / 2 + 5, w, h, 4);
  g.fill();
  // Felt pad
  g.fillStyle = '#36322f';
  g.beginPath();
  g.roundRect(-w / 2, -h / 2 + h * 0.42, w, h * 0.58, 3);
  g.fill();
  // Chalk dust on felt
  g.fillStyle = 'rgba(244, 241, 232, 0.4)';
  g.fillRect(-w / 2 + 4, -h / 2 + h * 0.72, w - 8, 2.5);
  // Wood handle
  g.fillStyle = '#c49666';
  g.strokeStyle = '#6b4425';
  g.lineWidth = 1.4;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h * 0.54, 3);
  g.fill();
  g.stroke();
  g.restore();
}

export interface ChalkGlyphOpts {
  letter: string;
  color: string;
  size: number;
  font?: string;
  variant: number;
  dpr?: number;
}

/**
 * Offscreen sprite cache for chalk-textured letters so word blanks render with
 * crisp web fonts and zero per-frame grain computation.
 */
export class ChalkGlyphCache {
  private sprites = new Map<string, HTMLCanvasElement>();
  private lastDpr = 1;

  clear(): void {
    this.sprites.clear();
  }

  get(opts: ChalkGlyphOpts): HTMLCanvasElement {
    const dpr = Math.min(2, Math.max(1, opts.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));
    if (dpr !== this.lastDpr) {
      this.sprites.clear();
      this.lastDpr = dpr;
    }
    const px = Math.max(12, Math.round(opts.size));
    const font = opts.font ?? CHALK_DISPLAY_FONT;
    const key = `${opts.letter}|${font}|${opts.color}|${px}|${opts.variant}`;
    const hit = this.sprites.get(key);
    if (hit) return hit;

    const sprite = renderChalkGlyph({ ...opts, size: px, font, dpr });
    this.sprites.set(key, sprite);
    return sprite;
  }
}

function renderChalkGlyph(
  opts: ChalkGlyphOpts & { font: string; dpr: number },
): HTMLCanvasElement {
  const side = Math.ceil(opts.size * 1.45);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(side * opts.dpr));
  cv.height = Math.max(1, Math.round(side * opts.dpr));
  const g = cv.getContext('2d');
  if (!g) return cv;

  g.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
  const cx = side / 2;
  const cy = side / 2;
  const rnd = chalkRng(opts.variant * 4099 + opts.letter.charCodeAt(0) * 131);

  g.save();
  g.fillStyle = opts.color;
  g.font = `400 ${opts.size}px ${opts.font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Soft chalk dust halo
  g.globalAlpha = 0.22;
  g.fillText(opts.letter, cx + 0.7, cy + 0.5);
  g.fillText(opts.letter, cx - 0.6, cy - 0.4);

  // Main chalk glyph
  g.globalAlpha = 0.94;
  g.fillText(opts.letter, cx, cy);
  g.restore();

  // Deterministic porous chalk grain cutout
  g.save();
  g.globalCompositeOperation = 'destination-out';
  const r = opts.size * 0.48;
  const holes = Math.max(18, Math.round(opts.size * 1.1));
  for (let i = 0; i < holes; i++) {
    const px = cx + (rnd() - 0.5) * 2 * r;
    const py = cy + (rnd() - 0.5) * 2 * r;
    const sz = 0.6 + rnd() * Math.max(0.9, opts.size * 0.036);
    g.globalAlpha = 0.14 + rnd() * 0.34;
    g.fillRect(px, py, sz, sz);
  }
  g.restore();

  return cv;
}

/** Draws a cached chalk letter sprite centered at (cx, cy) with subtle deterministic tilt. */
export function drawCachedChalkLetter(
  g: CanvasRenderingContext2D,
  cache: ChalkGlyphCache,
  opts: {
    letter: string;
    color: string;
    cx: number;
    cy: number;
    size: number;
    seed: number;
    font?: string;
    scale?: number;
    alpha?: number;
  },
): void {
  const variant = ((opts.seed % 8) + 8) % 8;
  const sprite = cache.get({
    letter: opts.letter,
    color: opts.color,
    size: opts.size,
    font: opts.font,
    variant,
  });
  const side = Math.ceil(Math.max(12, Math.round(opts.size)) * 1.45);
  const tilt = (chalkHash(opts.seed, 19) - 0.5) * 0.08;
  const sc = opts.scale ?? 1;
  if (sc <= 0.01) return;

  g.save();
  if (opts.alpha !== undefined) g.globalAlpha = opts.alpha;
  g.translate(opts.cx, opts.cy);
  g.rotate(tilt);
  if (sc !== 1) g.scale(sc, sc);
  g.drawImage(sprite, -side / 2, -side / 2, side, side);
  g.restore();
}

/**
 * Offscreen cache for finished chalk strokes (gallows, completed figure limbs, word blanks)
 * so animating frames blit the completed chalk layer in a single drawImage.
 */
export class ChalkFinishedLayer {
  private canvas: HTMLCanvasElement | null = null;
  private key = '';

  clear(): void {
    this.key = '';
  }

  dispose(): void {
    this.canvas = null;
    this.key = '';
  }

  draw(
    target: CanvasRenderingContext2D,
    w: number,
    h: number,
    dpr: number,
    nextKey: string,
    renderFn: (g: CanvasRenderingContext2D) => void,
  ): void {
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (!this.canvas || this.canvas.width !== pw || this.canvas.height !== ph || this.key !== nextKey) {
      const c = this.canvas ?? document.createElement('canvas');
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
      const g = c.getContext('2d');
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        renderFn(g);
      }
      this.canvas = c;
      this.key = nextKey;
    }
    if (this.canvas) {
      target.drawImage(this.canvas, 0, 0, w, h);
    }
  }
}
